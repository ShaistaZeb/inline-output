// Runs every sample through the real runners and hooks, then checks which line each output landed on.
// Languages that are not installed are skipped, or count as failures with SMOKE_ALL=1.
// Run: npm run smoke, or for some languages: npm run smoke -- go rust
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { buildPlan, LANGUAGES } = require('../out/runners');
const { LogReader } = require('../out/logReader');
const { Results, summarize } = require('../out/results');

const windows = process.platform === 'win32';
const fixtures = path.join(__dirname, 'fixtures');
const flags = (name) => (process.env[name] || '').split(' ').filter(Boolean);
const tools = {
  python: windows ? 'python' : 'python3', node: 'node', ruby: 'ruby', perl: 'perl', lua: 'lua', javac: 'javac', java: 'java',
  kotlinc: 'kotlinc', cc: windows ? 'gcc' : 'cc', cxx: windows ? 'g++' : 'c++', go: 'go', rustc: 'rustc', swift: 'swift',
  cFlags: flags('SMOKE_CFLAGS'), cxxFlags: flags('SMOKE_CXXFLAGS'),
};

// Lines that must show "Hello, world!", "square 4" three times over, and "total=45".
const cases = {
  python: ['hello.py', 'python', 5, 7, 9],
  javascript: ['hello.js', 'node', 3, 5, 7],
  typescript: ['hello.ts', 'node', 4, 6, 8],
  ruby: ['hello.rb', 'ruby', 4, 6, 8],
  perl: ['hello.pl', 'perl', 4, 6, 8],
  lua: ['hello.lua', 'lua', 4, 6, 8],
  java: ['Hello.java', 'javac', 3, 5, 7],
  kotlin: ['Hello.kt', 'kotlinc', 4, 6, 8],
  c: ['hello.c', 'cc', 4, 6, 8],
  cpp: ['hello.cpp', 'cxx', 5, 7, 9],
  go: ['hello.go', 'go', 6, 8, 10],
  rust: ['hello.rs', 'rustc', 2, 4, 7],
  swift: ['hello.swift', 'swift', 4, 6, 8],
};

const run = (step, env) =>
  new Promise((done) => {
    const child = spawn(step.cmd, step.args, { cwd: step.cwd, env, stdio: ['ignore', 'ignore', 'pipe'] });
    let errors = '';
    child.stderr.setEncoding('utf8').on('data', (d) => (errors += d));
    child.on('error', (e) => done([-1, e.message]));
    child.on('close', (code) => done([code, errors]));
  });

async function check(lang) {
  const [name, tool, hello, square, total] = cases[lang];
  // Swift's first answer is slow, and `-v` is the one flag none of these take for a file.
  if (spawnSync(tools[tool], [lang === 'go' ? 'version' : '-v'], { stdio: 'ignore' }).error) {
    console.log(`SKIP ${lang} (${tools[tool]} not found)`);
    return !process.env.SMOKE_ALL;
  }
  const file = path.join(fixtures, name);
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inline-output-smoke-'));
  try {
    const logPath = path.join(workDir, 'output.log');
    const plan = buildPlan(lang, file, fs.readFileSync(file, 'utf8'), fixtures, workDir, path.join(__dirname, '../runtime'), tools);
    const env = { ...process.env, ...plan.env, INLINE_OUTPUT_LOG: logPath, INLINE_OUTPUT_BASE: plan.baseDir };
    for (const step of plan.steps) {
      const [code, errors] = await run(step, env);
      if (code !== 0) {
        console.log(`FAIL ${lang}: ${step.cmd} ended with ${code}\n${errors}`);
        return false;
      }
    }
    const results = new Results();
    results.add(new LogReader(logPath).read(), (f) => {
      const full = f === '-' ? plan.runFile : path.resolve(plan.baseDir, f);
      return full === plan.runFile ? file : full;
    });
    const got = Object.fromEntries([...(results.lines(file) ?? [])].map(([line, text]) => [line, (({ last, count }) => [last, count])(summarize(text))]));
    const ok = JSON.stringify(got) === JSON.stringify({ [hello]: ['Hello, world!', 1], [square]: ['square 4', 3], [total]: ['total=45', 1] });
    console.log(`${ok ? 'PASS' : 'FAIL'} ${lang} ${ok ? '' : JSON.stringify(got)}`);
    return ok;
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

(async () => {
  const wanted = process.argv.slice(2);
  const queue = LANGUAGES.filter((l) => wanted.length === 0 || wanted.includes(l));
  let ok = true;
  // A few at a time: compilers are heavy.
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (queue.length) ok = (await check(queue.shift())) && ok;
  }));
  process.exit(ok ? 0 : 1);
})();
