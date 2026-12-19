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
        env: { INLINE_OUTPUT_SRCDIR: dir, PYTHONUNBUFFERED: '1' },
        steps: [{ cmd: tools.python, args: [runtime('il_boot.py'), runFile], cwd: dir }],
      };
    }

    case 'javascript':
    case 'typescript':
      return interpreted(tools.node, [
        '--disable-warning=ExperimentalWarning',
        ...(languageId === 'typescript' ? ['--experimental-strip-types'] : []),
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
              args: ['-d', classes, '-sourcepath', root, runFile, runtime('InlineOutputLauncher.java')],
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

/** Collapses a prelude onto one line so prepending it keeps line numbers. */
function oneLine(prelude: string): string {
  return prelude.replace(/\s*\n\s*/g, ' ').trim() + ' ';
}

/** Swaps fmt.Print* for recording helpers without moving any line. */
export function rewriteGo(src: string): string {
  const out = src.replace(/\bfmt\.(Println|Printf|Print)\(/g, '__il$1(');
  // Keep the fmt import used even if every call was rewritten.
  return out === src ? src : `${out}\nvar _ = fmt.Sprint\n`;
}

/** Swift ranks Swift.print above a same-named shadow, so calls are renamed instead. */
export function rewriteSwift(src: string): string {
  return src.replace(/(?<![\w.])print\(/g, '__ilPrint(');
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
