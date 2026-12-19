// Runs every sample through the real runners and hooks, then checks which
// line each output landed on. Languages whose toolchain is missing are skipped.
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { buildPlan } = require('../out/runners');
const { LogReader } = require('../out/logReader');
const { Results, summarize } = require('../out/results');

const root = path.resolve(__dirname, '..');
const samples = path.join(__dirname, 'fixtures');
const tools = {
  python: 'python3', node: 'node', ruby: 'ruby', perl: 'perl', lua: 'lua', javac: 'javac', java: 'java',
  kotlinc: 'kotlinc', cc: 'cc', cxx: 'c++', go: 'go', rustc: 'rustc', swift: 'swift',
  cFlags: (process.env.SMOKE_CFLAGS || '').split(' ').filter(Boolean),
  cxxFlags: (process.env.SMOKE_CXXFLAGS || '').split(' ').filter(Boolean),
};

const cases = [
  { lang: 'python', file: 'hello.py', tool: 'python', expect: { 5: ['Hello, world!', 1], 7: ['square 4', 3], 9: ['total=45', 1] } },
  { lang: 'javascript', file: 'hello.js', tool: 'node', expect: { 3: ['Hello, world!', 1], 5: ['square 4', 3], 7: ['total=45', 1] } },
  { lang: 'typescript', file: 'hello.ts', tool: 'node', expect: { 4: ['Hello, world!', 1], 6: ['square 4', 3], 8: ['total=45', 1] } },
  { lang: 'ruby', file: 'hello.rb', tool: 'ruby', expect: { 4: ['Hello, world!', 1], 6: ['square 4', 3], 8: ['total=45', 1] } },
  { lang: 'perl', file: 'hello.pl', tool: 'perl', expect: { 4: ['Hello, world!', 1], 6: ['square 4', 3], 8: ['total=45', 1] } },
  { lang: 'lua', file: 'hello.lua', tool: 'lua', expect: { 4: ['Hello, world!', 1], 6: ['square 4', 3], 8: ['total=45', 1] } },
  { lang: 'java', file: 'Hello.java', tool: 'javac', expect: { 3: ['Hello, world!', 1], 5: ['square 4', 3], 7: ['total=45', 1] } },
  { lang: 'kotlin', file: 'Hello.kt', tool: 'kotlinc', expect: { 4: ['Hello, world!', 1], 6: ['square 4', 3], 8: ['total=45', 1] } },
  { lang: 'c', file: 'hello.c', tool: 'cc', expect: { 4: ['Hello, world!', 1], 6: ['square 4', 3], 8: ['total=45', 1] } },
  { lang: 'cpp', file: 'hello.cpp', tool: 'cxx', expect: { 5: ['Hello, world!', 1], 7: ['square 4', 3], 9: ['total=45', 1] } },
  { lang: 'go', file: 'hello.go', tool: 'go', expect: { 6: ['Hello, world!', 1], 8: ['square 4', 3], 10: ['total=45', 1] } },
  { lang: 'rust', file: 'hello.rs', tool: 'rustc', expect: { 2: ['Hello, world!', 1], 4: ['square 4', 3], 7: ['total=45', 1] } },
  { lang: 'swift', file: 'hello.swift', tool: 'swift', expect: { 4: ['Hello, world!', 1], 6: ['square 4', 3], 8: ['total=45', 1] } },
];

let failed = 0;
for (const c of cases) {
  if (spawnSync(tools[c.tool], ['-v']).error) {
    console.log(`SKIP ${c.lang} (${tools[c.tool]} not found)`);
    continue;
  }
  const file = path.join(samples, c.file);
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inline-output-smoke-'));
  const logPath = path.join(workDir, 'output.log');
  const plan = buildPlan(c.lang, file, fs.readFileSync(file, 'utf8'), samples, workDir, path.join(root, 'runtime'), tools);
  const env = { ...process.env, ...plan.env, INLINE_OUTPUT_LOG: logPath, INLINE_OUTPUT_BASE: plan.baseDir };

  let ok = true;
  for (const step of plan.steps) {
    const r = spawnSync(step.cmd, step.args, { cwd: step.cwd, env, encoding: 'utf8' });
    if (r.status !== 0) {
      console.log(`FAIL ${c.lang}: ${step.cmd} exited ${r.status}\n${r.stderr}`);
      ok = false;
      break;
    }
  }

  if (ok) {
    const results = new Results();
    results.add(new LogReader(logPath).read(), (f) => {
      const full = f === '-' ? plan.runFile : path.resolve(plan.baseDir, f);
      return full === plan.runFile ? file : full;
    });
    const got = Object.fromEntries(
      [...(results.lines(file) ?? [])].map(([line, text]) => {
        const s = summarize(text);
        return [line, [s.last, s.count]];
      }),
    );
    ok = JSON.stringify(got) === JSON.stringify(c.expect);
    console.log(`${ok ? 'PASS' : 'FAIL'} ${c.lang} ${JSON.stringify(got)}`);
  }
  if (!ok) failed++;
  fs.rmSync(workDir, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
