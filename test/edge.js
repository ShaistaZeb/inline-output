// Awkward programs: what each line must show. Languages that are not installed are skipped.
// Run: node test/edge.js, or for one language: node test/edge.js python
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { buildPlan } = require('../out/runners');
const { LogReader } = require('../out/logReader');
const { Results, summarize } = require('../out/results');

const windows = process.platform === 'win32';
const tools = { python: windows ? 'python' : 'python3', node: 'node', ruby: 'ruby', perl: 'perl', lua: 'lua', javac: 'javac', java: 'java', kotlinc: 'kotlinc', cc: windows ? 'gcc' : 'cc', cxx: windows ? 'g++' : 'c++', go: 'go', rustc: 'rustc', swift: 'swift', cFlags: [], cxxFlags: [] };
const needs = { python: 'python', javascript: 'node', typescript: 'node', ruby: 'ruby', perl: 'perl', lua: 'lua', java: 'javac', c: 'cc', cpp: 'cxx', go: 'go', rust: 'rustc', swift: 'swift' };

const beside = {
  'helper.py': 'def hi():\n    print("from helper")\n',
  'helper.mjs': 'export const hi = () => console.log("from helper");\n',
  'helper.cjs': 'exports.hi = () => console.log("from helper");\n',
  'util.h': '#define TWICE(x) ((x)*2)\n',
  'Other.java': 'class Other { static void hi() { System.out.println("other"); } }\n',
};

// [language, file, program, what each line shows, exit code, what a file beside it shows]
const cases = [
  ['python', 'unicode é 日本.py', 'print("héllo 日本 🎉")\nprint("a", "b", sep="\\n")\nprint()\nprint("no newline", end="")\n', { 1: 'héllo 日本 🎉', 2: 'a|b', 3: '', 4: 'no newline' }],
  ['python', 'crash.py', 'print("before")\nraise ValueError("x")\n', { 1: 'before' }, 1],
  ['python', 'half typed.py', 'print("a"\n', {}, 1],
  ['python', 'exit.py', 'import sys\nprint("bye")\nsys.exit(0)\n', { 2: 'bye' }],
  ['python', 'imports.py', 'import helper\nhelper.hi()\nprint(__name__)\n', { 3: '__main__' }, 0, { 'helper.py': { 2: 'from helper' } }],
  ['python', 'input.py', 'try:\n    input()\nexcept EOFError:\n    print("no input")\n', { 4: 'no input' }],
  ['python', 'future.py', 'from __future__ import annotations\nprint("ok")\n', { 2: 'ok' }],
  ['python', 'empty.py', '', {}],
  ['python', 'crlf.py', 'print("one")\r\nprint("two")\r\n', { 1: 'one', 2: 'two' }],
  ['python', 'bom.py', '\ufeffprint("bom")\n', { 1: 'bom' }],
  ['python', 'dots.py', 'for i in range(5):\n    print(".", end="")\nprint("x", "y", 3)\n', { 2: '.....', 3: 'x y 3' }],
  ['python', 'threads.py', 'import threading\ndef f():\n    for _ in range(300): print("one", "whole", "line")\nts = [threading.Thread(target=f) for _ in range(8)]\n[t.start() for t in ts]\n[t.join() for t in ts]\n', { 3: Array(2400).fill('one whole line').join('|') }],
  ...(windows ? [] : [['python', 'fork.py', 'import os\nprint("pre", end="")\nif os.fork() == 0:\n    os._exit(0)\nos.wait()\nprint("post")\n', { 2: 'pre', 6: 'post' }]]),
  ['javascript', 'esm.mjs', 'import { hi } from "./helper.mjs";\nhi();\nconsole.log(await Promise.resolve("top await"));\n', { 3: 'top await' }, 0, { 'helper.mjs': { 1: 'from helper' } }],
  ['javascript', 'cjs.cjs', 'const { hi } = require("./helper.cjs");\nhi();\nsetTimeout(() => console.log("later"), 50);\nconsole.log(require.main === module);\n', { 3: 'later', 4: 'true' }, 0, { 'helper.cjs': { 1: 'from helper' } }],
  ['javascript', path.join('copy (1)', 'in brackets.js'), 'console.log("brackets", "é");\n', { 1: 'brackets é' }],
  ['javascript', 'trace.js', 'Error.prepareStackTrace = () => "mine";\nconsole.log(new Error("x").stack);\n', { 2: 'mine' }],
  ['javascript', 'crash.js', 'console.log("x");\nthrow new Error("bad");\n', { 1: 'x' }, 1],
  ['typescript', 'types.ts', 'interface A { x: number }\nconst a: A = { x: 1 };\nconsole.log(a.x as number);\n', { 3: '1' }],
  ['typescript', 'enum.ts', '// one\nenum E { A = 1, B }\n\nclass P {\n  constructor(private x: number) {}\n  show() {\n    console.log("x", this.x, E.B);\n  }\n}\nnew P(3).show();\n', { 7: 'x 3 2' }],
  ['ruby', 'r.rb', 'puts [1, 2]\n$stdout.puts "é"\nputs DATA.read\n__END__\nhello\n', { 1: '1|2', 2: 'é', 3: 'hello' }],
  ['perl', 'data.pl', 'use strict; use warnings;\nmy @a = (1, 2);\nprint "@a\\n";\nprint while <DATA>;\n0;\n__DATA__\nhi\n', { 3: '1 2', 4: 'hi' }],
  ['perl', 'die.pl', 'print "a\\n";\ndie "oops";\n', { 1: 'a' }, 255],
  ['lua', 'shebang.lua', '#!/usr/bin/lua\nprint("hi")\n', { 2: 'hi' }],
  ['c', 'with space.c', '#include <stdio.h>\n#include "util.h"\nint main(void) {\n  printf("%d%%\\n", TWICE(4));\n  puts("x");\n  return 3;\n}\n', { 4: '8%', 5: 'x' }, 3],
  ['cpp', 'm.cpp', '#include <iostream>\n#include <iomanip>\nusing namespace std;\nint main() {\n  cout << fixed << setprecision(2) << 3.14159 << endl;\n  std::cout << "a" << 1\n            << "b" << "\\n";\n  for (int i = 1; i < 3; i++) cout << i << " ";\n  cout << hex << 255 << endl;\n}\n', { 5: '3.14', 6: 'a1b', 8: '1 2 ', 9: 'ff' }],
  ['java', path.join('sub', 'Pack.java'), 'package sub;\nclass Pack {\n  public static void main(String[] a) {\n    System.out.println("é");\n  }\n}\n', { 4: 'é' }],
  ['java', 'Use.java', 'public class Use {\n  public static void main(String[] a) {\n    Other.hi();\n    java.util.List.of(1, 2).forEach(System.out::println);\n  }\n}\n', { 4: '1|2' }, 0, { 'Other.java': { 1: 'other' } }],
  ['go', 'g.go', 'package main\n\nimport "fmt"\n\nfunc main() {\n\tfmt.Println("say fmt.Println(1)") // fmt.Print(\n}\n', { 6: 'say fmt.Println(1)' }],
  ['rust', 'r.rs', '#![allow(unused)]\n// first\nfn main() {\n    let n = 3;\n    print!("{n:>3}|");\n    println!();\n    println!("{}", "é");\n}\n', { 5: '  3|', 6: '', 7: 'é' }],
  ['swift', 's.swift', '#!/usr/bin/swift\nstruct S { func print() -> Int { 3 } }\nlet s = S()\nprint(s.print(), "é")\nprint("say print(x)")\n', { 4: '3 é', 5: 'say print(x)' }],
];

const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'inline output edge-'));
const run = (step, env) => new Promise((done) => {
  const child = spawn(step.cmd, step.args, { cwd: step.cwd, env, stdio: ['pipe', 'ignore', 'pipe'] });
  let errors = '';
  child.stdin.on('error', () => {});
  child.stdin.end();
  child.stderr.setEncoding('utf8').on('data', (d) => (errors += d));
  child.on('error', (e) => done([-1, e.message]));
  child.on('close', (code) => done([code, errors]));
});

async function check([lang, name, source, expected, exit = 0, others = {}]) {
  const file = path.join(root, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // What is on disk is older than what is in the editor.
  fs.writeFileSync(file, '');
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inline-output-edge-'));
  try {
    const log = path.join(workDir, 'output.log');
    const plan = buildPlan(lang, file, source, root, workDir, path.join(__dirname, '../runtime'), tools);
    let code, errors;
    for (const step of plan.steps) {
      [code, errors] = await run(step, { ...process.env, ...plan.env, INLINE_OUTPUT_LOG: log, INLINE_OUTPUT_BASE: plan.baseDir });
      if (code !== 0) break;
    }
    const results = new Results();
    const reader = new LogReader(log);
    do results.add(reader.read(), (f) => {
      const full = f === '-' ? plan.runFile : path.resolve(plan.baseDir, f);
      return full === plan.runFile ? file : full;
    }); while (reader.behind);
    const shown = (f) => Object.fromEntries([...(results.lines(f) ?? [])].sort((a, b) => a[0] - b[0]).map(([line, text]) => [line, summarize(text).all.join('|')]));
    const got = JSON.stringify([code, shown(file), ...Object.keys(others).map((f) => shown(path.join(root, f)))]);
    const want = JSON.stringify([exit, expected, ...Object.values(others)]);
    console.log(`${got === want ? 'PASS' : 'FAIL'} ${lang}: ${name}`);
    if (got !== want) console.log(`  want ${want.slice(0, 300)}\n  got  ${got.slice(0, 300)}\n  ${errors.trim().slice(-900)}`);
    return got === want;
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

(async () => {
  for (const [name, text] of Object.entries(beside)) fs.writeFileSync(path.join(root, name), text);
  const there = new Map();
  const queue = cases.filter(([lang]) => {
    if (process.argv[2] && process.argv[2] !== lang) return false;
    if (!there.has(lang)) {
      there.set(lang, !spawnSync(tools[needs[lang]], [lang === 'go' ? 'version' : '-v'], { stdio: 'ignore' }).error);
      if (!there.get(lang)) console.log(`SKIP ${lang} (not installed)`);
    }
    return there.get(lang);
  });
  let ok = true;
  await Promise.all([1, 2, 3].map(async () => {
    while (queue.length) ok = (await check(queue.shift())) && ok;
  }));
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  process.exit(ok ? 0 : 1);
})();
