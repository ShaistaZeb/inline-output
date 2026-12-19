import * as vscode from 'vscode';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ChildProcess, spawn } from 'child_process';
import { buildPlan, LANGUAGES, Plan, Step, Tools } from './runners';
import { LogReader } from './logReader';
import { Results, summarize, Summary } from './results';

const POLL_MS = 150;
const HOVER_LINES = 2000;

/** One compile+run. Starting a new one cancels the previous. */
interface Session {
  cancelled: boolean;
  timedOut: boolean;
  child?: ChildProcess;
}

let results = new Results();
let decoration: vscode.TextEditorDecorationType;
/** Dim "×3" after the value when a line printed more than once. */
let countDecoration: vscode.TextEditorDecorationType;
let output: vscode.OutputChannel;
let status: vscode.StatusBarItem;
let session: Session | undefined;
/** Per-document live on/off chosen with the toggle; otherwise the `live` setting decides. */
const liveOverride = new Map<string, boolean>();
/** Documents whose last live run failed. */
const failed = new Set<string>();
const debounce = new Map<string, NodeJS.Timeout>();

export function activate(context: vscode.ExtensionContext): void {
  createDecorations();
  output = vscode.window.createOutputChannel('Inline Output');
  status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  status.command = 'inlineOutput.toggleLive';

  context.subscriptions.push(
    { dispose: () => (decoration.dispose(), countDecoration.dispose()) },
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('inlineOutput.color')) {
        decoration.dispose();
        countDecoration.dispose();
        createDecorations();
        renderAll();
      }
    }),
    output,
    status,
    vscode.commands.registerCommand('inlineOutput.run', () => {
      const doc = activeSupportedDoc();
      if (doc) {
        startLive(context, doc, false);
      }
    }),
    // Running the file yourself (terminal, Code Runner, the Python Run button)
    // also switches on live output for it. Needs terminal shell integration.
    vscode.window.onDidStartTerminalShellExecution((e) => {
      const doc = findRunDocument(e.execution.commandLine.value);
      if (doc) {
        startLive(context, doc, true);
      }
    }),
    vscode.commands.registerCommand('inlineOutput.toggleLive', () => {
      const doc = activeSupportedDoc();
      if (!doc) {
        return;
      }
      const on = !isLive(doc);
      liveOverride.set(doc.uri.toString(), on);
      if (on) {
        execute(context, doc, true);
      } else {
        cancel();
      }
      updateStatus();
    }),
    vscode.commands.registerCommand('inlineOutput.stop', cancel),
    vscode.commands.registerCommand('inlineOutput.clear', () => {
      results.clear();
      renderAll();
    }),
    vscode.window.onDidChangeVisibleTextEditors(renderAll),
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      updateStatus();
      if (editor) {
        runIfLiveAndFresh(context, editor.document);
      }
    }),
    vscode.workspace.onDidChangeTextDocument((e) => {
      if (e.contentChanges.length === 0) {
        return;
      }
      // Keep output beside its code until the next run replaces it.
      results.shift(
        e.document.uri.fsPath,
        e.contentChanges.map((c) => ({
          startLine: c.range.start.line,
          startChar: c.range.start.character,
          endLine: c.range.end.line,
          endChar: c.range.end.character,
          text: c.text,
        })),
      );
      renderAll();
      const key = e.document.uri.toString();
      if (isLive(e.document)) {
        clearTimeout(debounce.get(key));
        const delay = vscode.workspace.getConfiguration('inlineOutput').get('liveDelay', 400);
        debounce.set(key, setTimeout(() => execute(context, e.document, true), delay));
      }
    }),
    vscode.workspace.onDidCloseTextDocument((doc) => {
      liveOverride.delete(doc.uri.toString());
      failed.delete(doc.uri.toString());
      updateStatus();
    }),
    vscode.workspace.onDidGrantWorkspaceTrust(() => {
      updateStatus();
      const doc = vscode.window.activeTextEditor?.document;
      if (doc) {
        runIfLiveAndFresh(context, doc);
      }
    }),
  );
  updateStatus();
  const doc = vscode.window.activeTextEditor?.document;
  if (doc) {
    runIfLiveAndFresh(context, doc);
  }
}

/**
 * A file goes live once the user has run it. The `live` setting makes every
 * file live from the start, but only in trusted workspaces: auto-running code
 * from a freshly cloned repo the moment it is opened would be a footgun.
 */
function isLive(doc: vscode.TextDocument): boolean {
  if (doc.isUntitled || !LANGUAGES.includes(doc.languageId)) {
    return false;
  }
  return (
    liveOverride.get(doc.uri.toString()) ??
    (vscode.workspace.isTrusted && vscode.workspace.getConfiguration('inlineOutput').get('live', false))
  );
}

/** Runs a file now and keeps rerunning it on every edit. */
function startLive(context: vscode.ExtensionContext, doc: vscode.TextDocument, quiet: boolean): void {
  liveOverride.set(doc.uri.toString(), true);
  updateStatus();
  execute(context, doc, quiet);
}

/** Finds the open supported file a terminal command line runs, preferring the active editor. */
function findRunDocument(commandLine: string): vscode.TextDocument | undefined {
  const active = vscode.window.activeTextEditor?.document;
  const candidates = [active, ...vscode.workspace.textDocuments].filter(
    (d): d is vscode.TextDocument => !!d && !d.isUntitled && LANGUAGES.includes(d.languageId),
  );
  return candidates.find((d) => {
    const name = path.basename(d.uri.fsPath).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[\\s/\\\\'"])${name}($|[\\s'"])`).test(commandLine);
  });
}

/** Shows output as soon as a live file is opened or focused, without waiting for an edit. */
function runIfLiveAndFresh(context: vscode.ExtensionContext, doc: vscode.TextDocument): void {
  if (isLive(doc) && !results.lines(doc.uri.fsPath) && !session) {
    execute(context, doc, true);
  }
}

/**
 * Styled like VS Code's own inlay hints (a soft rounded chip in theme colors)
 * so output reads as part of the editor rather than as code.
 */
function createDecorations(): void {
  const custom = vscode.workspace.getConfiguration('inlineOutput').get<string>('color', '');
  const color = custom || new vscode.ThemeColor('editorInlayHint.foreground');
  decoration = vscode.window.createTextEditorDecorationType({
    after: {
      color,
      backgroundColor: custom ? undefined : new vscode.ThemeColor('editorInlayHint.background'),
      margin: '0 0 0 1.5em',
      // `after` has no padding/radius options; textDecoration is the usual way in.
      textDecoration: 'none; padding: 0 0.45em; border-radius: 4px;',
    },
    rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
  });
  countDecoration = vscode.window.createTextEditorDecorationType({
    after: {
      color: new vscode.ThemeColor('descriptionForeground'),
      margin: '0 0 0 0.6em',
      textDecoration: 'none; opacity: 0.7;',
    },
    rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
  });
}

export function deactivate(): void {
  cancel();
}

function activeSupportedDoc(): vscode.TextDocument | undefined {
  const doc = vscode.window.activeTextEditor?.document;
  if (!doc) {
    return undefined;
  }
  if (!LANGUAGES.includes(doc.languageId)) {
    vscode.window.showWarningMessage(`Inline Output does not support ${doc.languageId} files.`);
    return undefined;
  }
  if (doc.isUntitled) {
    vscode.window.showWarningMessage('Inline Output: save the file once first.');
    return undefined;
  }
  return doc;
}

/**
 * Compiles and runs the editor's current text (unsaved edits included).
 * Manual runs clear old results straight away and report failures loudly.
 * Live runs stay quiet and only replace results once the new run produces
 * output or succeeds, so half-typed code does not wipe what is on screen.
 */
async function execute(context: vscode.ExtensionContext, doc: vscode.TextDocument, isLive: boolean): Promise<void> {
  cancel();
  const s: Session = { cancelled: false, timedOut: false };
  session = s;

  const file = doc.uri.fsPath;
  const workspaceDir = vscode.workspace.getWorkspaceFolder(doc.uri)?.uri.fsPath ?? path.dirname(file);
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inline-output-'));
  const logPath = path.join(workDir, 'output.log');
  const cfg = vscode.workspace.getConfiguration('inlineOutput');

  let plan: Plan;
  try {
    plan = buildPlan(
      doc.languageId,
      file,
      doc.getText(),
      workspaceDir,
      workDir,
      context.asAbsolutePath('runtime'),
      readTools(cfg),
    );
  } catch (err) {
    fs.rmSync(workDir, { recursive: true, force: true });
    vscode.window.showErrorMessage(`Inline Output: ${(err as Error).message}`);
    return;
  }

  const env = { ...process.env, ...plan.env, INLINE_OUTPUT_LOG: logPath, INLINE_OUTPUT_BASE: plan.baseDir };
  const reader = new LogReader(logPath);
  const resolve = (f: string) => {
    const full = f === '-' ? plan.runFile : path.resolve(plan.baseDir, f);
    return full === plan.runFile ? file : full;
  };
  const fresh = new Results();
  let gotOutput = false;
  const pump = () => {
    const records = reader.read();
    if (records.length > 0 && s === session) {
      fresh.add(records, resolve);
      gotOutput = true;
      results = fresh;
      renderAll();
    }
  };

  if (!isLive) {
    results = fresh;
    renderAll();
  }
  output.clear();
  updateStatus();
  const timer = setInterval(pump, POLL_MS);

  const steps = async (): Promise<boolean> => {
    for (const [i, step] of plan.steps.entries()) {
      output.appendLine(`$ ${[step.cmd, ...step.args].join(' ')}`);
      const isRun = i === plan.steps.length - 1;
      const timeout = isLive && isRun ? cfg.get('liveTimeout', 5000) : 0;
      const code = await runStep(s, step, env, timeout);
      if (s.cancelled) {
        output.appendLine(s.timedOut ? `[timed out after ${timeout} ms]` : '[stopped]');
        return false;
      }
      if (code !== 0) {
        output.appendLine(`[exited with code ${code}]`);
        if (!isLive) {
          const what = isRun ? `${path.basename(file)} exited with code ${code}` : 'build failed';
          vscode.window
            .showErrorMessage(`Inline Output: ${what}.`, 'Show Output')
            .then((choice) => choice && output.show(true));
        }
        return false;
      }
    }
    return true;
  };

  let ok = false;
  try {
    ok = isLive
      ? await steps()
      : await vscode.window.withProgress(
          { location: vscode.ProgressLocation.Window, title: `Inline Output: ${path.basename(file)}` },
          () => steps(),
        );
  } finally {
    clearInterval(timer);
    pump();
    fs.rmSync(workDir, { recursive: true, force: true });
    if (s === session) {
      session = undefined;
      // A clean run with no prints should clear old results too.
      if (ok && !gotOutput) {
        results = fresh;
        renderAll();
      }
      if (ok || s.cancelled) {
        failed.delete(doc.uri.toString());
      } else {
        failed.add(doc.uri.toString());
      }
      updateStatus();
    }
  }
}

function runStep(s: Session, step: Step, env: NodeJS.ProcessEnv, timeoutMs: number): Promise<number | null> {
  return new Promise((resolve) => {
    if (s.cancelled) {
      resolve(null);
      return;
    }
    const child = spawn(step.cmd, step.args, { cwd: step.cwd, env });
    s.child = child;
    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            s.timedOut = true;
            s.cancelled = true;
            child.kill();
          }, timeoutMs)
        : undefined;
    // No interactive input: closing stdin makes reads see EOF instead of hanging.
    child.stdin.end();
    child.stdout.setEncoding('utf8').on('data', (d: string) => output.append(d));
    child.stderr.setEncoding('utf8').on('data', (d: string) => output.append(d));
    child.on('error', (err) => {
      clearTimeout(timer);
      output.appendLine(`[could not start ${step.cmd}: ${err.message}]`);
      resolve(-1);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve(code);
    });
  });
}

function cancel(): void {
  if (session) {
    session.cancelled = true;
    session.child?.kill();
    session = undefined;
  }
}

function updateStatus(): void {
  const doc = vscode.window.activeTextEditor?.document;
  if (!doc || !LANGUAGES.includes(doc.languageId)) {
    status.hide();
    return;
  }
  if (isLive(doc)) {
    const didFail = failed.has(doc.uri.toString());
    status.text = session ? '$(sync~spin) Live' : didFail ? '$(warning) Live' : '$(zap) Live';
    status.tooltip = didFail
      ? 'Inline Output: last run failed (see the Inline Output panel). Click to turn live mode off.'
      : 'Inline Output: live mode on. Click to turn off.';
  } else {
    status.text = '$(circle-slash) Live';
    status.tooltip = vscode.workspace.isTrusted
      ? 'Inline Output: click to rerun this file on every edit.'
      : 'Inline Output: live mode is off by default in untrusted workspaces. Click to turn it on for this file.';
  }
  status.show();
}

function readTools(cfg: vscode.WorkspaceConfiguration): Tools {
  return {
    python: cfg.get('python', 'python3'),
    node: cfg.get('node', 'node'),
    ruby: cfg.get('ruby', 'ruby'),
    perl: cfg.get('perl', 'perl'),
    lua: cfg.get('lua', 'lua'),
    javac: cfg.get('javac', 'javac'),
    java: cfg.get('java', 'java'),
    kotlinc: cfg.get('kotlinc', 'kotlinc'),
    cc: cfg.get('cc', 'cc'),
    cxx: cfg.get('cxx', 'c++'),
    go: cfg.get('go', 'go'),
    rustc: cfg.get('rustc', 'rustc'),
    swift: cfg.get('swift', 'swift'),
    cFlags: cfg.get<string[]>('cFlags', []),
    cxxFlags: cfg.get<string[]>('cxxFlags', []),
  };
}

function renderAll(): void {
  const cfg = vscode.workspace.getConfiguration('inlineOutput');
  const maxLength = cfg.get('maxLength', 120);
  const maxValues = Math.max(2, cfg.get('maxInlineValues', 3));
  for (const editor of vscode.window.visibleTextEditors) {
    const doc = editor.document;
    const options: vscode.DecorationOptions[] = [];
    const counts: vscode.DecorationOptions[] = [];
    for (const [line, text] of results.lines(doc.uri.fsPath) ?? []) {
      if (line < 1 || line > doc.lineCount) {
        continue;
      }
      const s = summarize(text);
      const end = doc.lineAt(line - 1).range.end;
      const range = new vscode.Range(end, end);
      options.push({
        range,
        hoverMessage: hover(s),
        renderOptions: { after: { contentText: label(s, maxLength, maxValues) } },
      });
      if (s.count > 1) {
        counts.push({ range, renderOptions: { after: { contentText: `×${s.count}` } } });
      }
    }
    editor.setDecorations(decoration, options);
    editor.setDecorations(countDecoration, counts);
  }
}

/**
 * One print shows its value; a loop shows every value up to `maxValues`,
 * beyond that the first few, an ellipsis, and the last.
 */
function label(s: Summary, maxLength: number, maxValues: number): string {
  const show = (v: string) => (v.trim() === '' ? '(empty line)' : v.trim());
  let text: string;
  if (s.count <= maxValues && s.dropped === 0) {
    text = s.all.map(show).join('  |  ');
  } else {
    const head = s.dropped === 0 ? s.all.slice(0, maxValues - 1).map(show) : [];
    text = [...head, '…', show(s.last)].join('  |  ');
  }
  return text.length > maxLength ? text.slice(0, maxLength - 1) + '…' : text;
}

function hover(s: Summary): vscode.MarkdownString {
  const md = new vscode.MarkdownString();
  const shown = s.all.slice(-HOVER_LINES);
  const first = s.count - shown.length + 1;
  if (s.count === 1) {
    md.appendMarkdown('**Output**');
    md.appendCodeblock(shown[0], 'text');
    return md;
  }
  md.appendMarkdown(
    first > 1 ? `**${s.count} outputs**, showing #${first} to #${s.count}` : `**${s.count} outputs**`,
  );
  const width = String(s.count).length;
  md.appendCodeblock(shown.map((v, i) => `${String(first + i).padStart(width)}  ${v}`).join('\n'), 'text');
  return md;
}
