import * as fs from 'fs';
import * as path from 'path';
import { pathToFileURL } from 'url';

// Kept free of `vscode` imports so test/smoke.js can drive it from plain Node.

export const LANGUAGES = [
  'python',
  'javascript',
  'typescript',
  'ruby',
  'perl',
  'lua',
  'java',
  'kotlin',
  'c',
  'cpp',
  'go',
  'rust',
  'swift',
];

export interface Tools {
  python: string;
  node: string;
  ruby: string;
  perl: string;
  lua: string;
  javac: string;
  java: string;
  kotlinc: string;
  cc: string;
  cxx: string;
  go: string;
  rustc: string;
  swift: string;
  cFlags: string[];
  cxxFlags: string[];
}

export interface Step {
  cmd: string;
  args: string[];
  cwd: string;
}

export interface Plan {
  steps: Step[];
  /** Relative file paths in log records resolve against this. */
  baseDir: string;
  /** Temp copy holding the editor text; records naming it belong to the original file. */
  runFile: string;
  env: Record<string, string>;
}

/** Programs that run a file of each language, or compile it first. */
const RUN: Record<string, RegExp> = {
  python: /^(python[\d.]*|pypy[\d.]*|py|uv|poetry|pipenv)$/,
  javascript: /^(node|bun|deno)$/,
  typescript: /^(node|bun|deno|tsx|ts-node|npx)$/,
  ruby: /^ruby$/,
  perl: /^perl$/,
  lua: /^lua(jit)?[\d.]*$/,
  java: /^java$/,
  go: /^go$/,
  swift: /^swift$/,
};
const COMPILE: Record<string, RegExp> = {
  java: /^javac$/,
  kotlin: /^kotlinc$/,
  c: /^(cc|gcc|clang)[-\d.]*$/,
  cpp: /^(c\+\+|g\+\+|clang\+\+)[-\d.]*$/,
  rust: /^rustc$/,
};
/** With these the file is only checked, or is not the program. */
const NOT_A_RUN = /^(-m|-c|-e|--check|--test|--eval|-S|-E|-typecheck|-dump.*)$/;

/**
 * Whether a terminal command runs this file. Only commands that do count: `git add hello.py` or `rm hello.py` must
 * never start the program.
 */
export function runsFile(commandLine: string, file: string, languageId: string, cwd?: string): boolean {
  const name = (p: string) => p.split(/[\\/]/).pop() ?? '';
  const ext = path.extname(file);
  const parts = commandLine.split(/&&|\|\||[;|\n]/).map((part) => {
    const words = (part.match(/(?:"[^"]*"|'[^']*'|\\ |[^\s"'])+/g) ?? []).map((w) => w.replace(/["']/g, '').replace(/\\ /g, ' '));
    while (words.length > 0 && /^(\w+=.*|time|env|sudo|nohup|exec|&)$/.test(words[0])) {
      words.shift();
    }
    return words;
  });
  const moved = parts.some((w) => w[0] === 'cd' || w[0] === 'pushd');
  const isFile = (w: string) =>
    name(w) === name(file) && (!cwd || moved || path.resolve(cwd, w) === path.resolve(file));
  return parts.some((words, i) => {
    if (words.length === 0) {
      return false;
    }
    const tool = name(words[0]).replace(/\.exe$/i, '').toLowerCase();
    if (isFile(words[0])) {
      return /[\\/]/.test(words[0]); // ./hello.py
    }
    const at = words.findIndex((w, n) => n > 0 && !w.startsWith('-') && path.extname(w) === ext);
    if (at < 0 || !isFile(words[at]) || words.slice(1, at).some((w) => NOT_A_RUN.test(w))) {
      return false;
    }
    if (RUN[languageId]?.test(tool)) {
      return !['go', 'uv', 'poetry', 'pipenv', 'deno'].includes(tool) || words[1] === 'run';
    }
    // Compiling alone runs nothing. Something has to come after it.
    return Boolean(COMPILE[languageId]?.test(tool)) && i < parts.length - 1;
  });
}

/**
 * Builds the compile/run steps for one file. `source` is the editor text, run
 * from a temp copy so unsaved edits work. `workspaceDir` bounds which frames
 * count as user code in Python/Node/Ruby; `workDir` is a fresh temp dir.
 *
 * Interpreted languages run the original path through a bootstrap that reads
 * the temp copy (INLINE_OUTPUT_SOURCE), so relative imports keep working.
 */
export function buildPlan(
  languageId: string,
  file: string,
  source: string,
  workspaceDir: string,
  workDir: string,
  runtimeDir: string,
  tools: Tools,
): Plan {
  const dir = path.dirname(file);
  const exe = path.join(workDir, process.platform === 'win32' ? 'prog.exe' : 'prog');
  const header = path.join(runtimeDir, 'inline_output.h');
  const runtime = (name: string) => path.join(runtimeDir, name);
  const copy = (name: string, text: string) => {
    const target = path.join(workDir, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
    return target;
  };
  const interpreted = (cmd: string, args: string[]): Plan => {
    const runFile = copy(path.basename(file), source);
    return {
      baseDir: workspaceDir,
      runFile,
      env: { INLINE_OUTPUT_TARGET: file, INLINE_OUTPUT_SOURCE: runFile },
      steps: [{ cmd, args, cwd: dir }],
    };
  };

  switch (languageId) {
    case 'python': {
      const runFile = copy(path.basename(file), source);
      return {
        baseDir: workspaceDir,
        runFile,
        // Windows would otherwise refuse to print letters its old code page does not have.
        env: { INLINE_OUTPUT_SRCDIR: dir, PYTHONIOENCODING: 'utf-8' },
        steps: [{ cmd: tools.python, args: [runtime('il_boot.py'), runFile], cwd: dir }],
      };
    }

    case 'javascript':
    case 'typescript':
      return interpreted(tools.node, [
        '--disable-warning=ExperimentalWarning',
        // Most TypeScript only needs its types left out. These few things have to be rewritten.
        ...(languageId === 'typescript' ? [NEEDS_REWRITE.test(source) ? '--experimental-transform-types' : '--experimental-strip-types'] : []),
        '--import',
        pathToFileURL(runtime('il_node.mjs')).href,
        file,
      ]);

    case 'ruby':
      return interpreted(tools.ruby, [runtime('il_boot.rb'), file]);

    case 'perl':
      return interpreted(tools.perl, [runtime('il_boot.pl'), file]);

    case 'lua':
      return interpreted(tools.lua, [runtime('il_boot.lua'), file]);

    case 'c':
    case 'cpp': {
      const runFile = copy(path.basename(file), source);
      const compile =
        languageId === 'c'
          ? { cmd: tools.cc, args: [...tools.cFlags] }
          : { cmd: tools.cxx, args: ['-std=c++17', ...tools.cxxFlags] };
      return {
        baseDir: dir,
        runFile,
        env: {},
        steps: [
          { cmd: compile.cmd, args: [...compile.args, '-I', dir, '-include', header, runFile, '-o', exe], cwd: dir },
          { cmd: exe, args: [], cwd: dir },
        ],
      };
    }

    case 'java':
    case 'kotlin': {
      // Both run through the same launcher, which reports "pkg/path/File.ext"
      // relative to the source root.
      const pkg = /^\s*package\s+([\w.]+)\s*;?\s*$/m.exec(source)?.[1];
      const pkgPath = pkg ? pkg.split('.') : [];
      const root = path.resolve(dir, ...pkgPath.map(() => '..'));
      const runFile = copy(path.join('src', ...pkgPath, path.basename(file)), source);
      const classes = path.join(workDir, 'classes');
      const stem = path.basename(file, path.extname(file));
      const qualify = (cls: string) => (pkg ? `${pkg}.${cls}` : cls);

      if (languageId === 'java') {
        return {
          baseDir: root,
          runFile,
          env: {},
          steps: [
            {
              cmd: tools.javac,
              args: ['-encoding', 'UTF-8', '-d', classes, '-sourcepath', root, runFile, runtime('InlineOutputLauncher.java')],
              cwd: dir,
            },
            { cmd: tools.java, args: ['-cp', classes, 'InlineOutputLauncher', qualify(stem)], cwd: dir },
          ],
        };
      }
      const jar = path.join(workDir, 'app.jar');
      const mainClass = qualify(stem.charAt(0).toUpperCase() + stem.slice(1) + 'Kt');
      return {
        baseDir: root,
        runFile,
        env: {},
        steps: [
          { cmd: tools.kotlinc, args: [runFile, '-include-runtime', '-d', jar], cwd: dir },
          { cmd: tools.javac, args: ['-d', classes, runtime('InlineOutputLauncher.java')], cwd: dir },
          {
            cmd: tools.java,
            args: ['-cp', [jar, classes].join(path.delimiter), 'InlineOutputLauncher', mainClass],
            cwd: dir,
          },
        ],
      };
    }

    case 'go': {
      const runFile = copy(path.basename(file), rewriteGo(source));
      const helper = path.join(workDir, 'zz_inline_output.go');
      fs.copyFileSync(runtime('inline_output.go.txt'), helper);
      return {
        baseDir: dir,
        runFile,
        env: {},
        steps: [{ cmd: tools.go, args: ['run', runFile, helper], cwd: dir }],
      };
    }

    case 'rust': {
      const prelude = fs.readFileSync(runtime('prelude.rs.txt'), 'utf8');
      const runFile = copy('main.rs', insertRustPrelude(source, prelude));
      return {
        baseDir: dir,
        runFile,
        env: {},
        steps: [
          { cmd: tools.rustc, args: ['--edition', '2021', runFile, '-o', exe], cwd: dir },
          { cmd: exe, args: [], cwd: dir },
        ],
      };
    }

    case 'swift': {
      const prelude = fs.readFileSync(runtime('prelude.swift.txt'), 'utf8');
      const runFile = copy(path.basename(file), oneLine(prelude) + rewriteSwift(source));
      return {
        baseDir: dir,
        runFile,
        env: {},
        steps: [{ cmd: tools.swift, args: [runFile], cwd: dir }],
      };
    }

    default:
      throw new Error(`Unsupported language: ${languageId}`);
  }
}

const NEEDS_REWRITE = /\benum\s+\w+\s*\{|\b(namespace|module)\s+[\w.]+\s*\{|\bconstructor\s*\([^)]*\b(public|private|protected|readonly)\s/;

/** Texts and comments, which are left as they are. */
const SAID = /\/\/.*|\/\*[\s\S]*?\*\/|"""[\s\S]*?"""|"(?:\\.|[^"\\\n])*"|`[^`]*`/.source;

/** Replaces the calls outside texts and comments. */
function rewrite(src: string, call: RegExp, to: string): string {
  return src.replace(new RegExp(`${SAID}|(?<call>${call.source})`, 'g'), (...m) => {
    const groups = m[m.length - 1] as { call?: string };
    return groups.call === undefined ? m[0] : groups.call.replace(call, to);
  });
}

/** Collapses a prelude onto one line so prepending it keeps line numbers. */
function oneLine(prelude: string): string {
  return prelude.replace(/\s*\n\s*/g, ' ').trim() + ' ';
}

/** Swaps fmt.Print* for recording helpers without moving any line. */
export function rewriteGo(src: string): string {
  const out = rewrite(src, /\bfmt\.(Println|Printf|Print)\(/, '__il$1(');
  // Keep the fmt import used even if every call was rewritten.
  return out === src ? src : `${out}\nvar _ = fmt.Sprint\n`;
}

/** Swift ranks Swift.print above a same-named shadow, so calls are renamed instead. */
export function rewriteSwift(src: string): string {
  // A first line for the shell stays a comment behind the prelude.
  return rewrite(src.replace(/^#!/, '//'), /(?<![\w.]|func )print\(/, '__ilPrint(');
}

/**
 * Prepends the shadowing print!/println! macros to the first item line, after
 * any leading comments and inner attributes, so line numbers stay the same.
 */
export function insertRustPrelude(src: string, prelude: string): string {
  const lines = src.split('\n');
  const first = lines.findIndex((l) => {
    const t = l.trim();
    return t !== '' && !t.startsWith('//') && !t.startsWith('#![') && !t.startsWith('/*') && !t.startsWith('*');
  });
  if (first < 0) {
    return `${src}\n${oneLine(prelude)}`;
  }
  lines[first] = oneLine(prelude) + lines[first];
  return lines.join('\n');
}
