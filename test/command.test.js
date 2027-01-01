// A terminal command may start live output for a file only when it really runs that file.
const test = require('node:test');
const assert = require('node:assert');
const { runsFile } = require('../out/runners');

const at = '/work/shop';
const file = { python: 'hello.py', javascript: 'hello.js', typescript: 'hello.ts', ruby: 'hello.rb', java: 'Hello.java', c: 'hello.c', cpp: 'hello.cpp', go: 'hello.go', rust: 'hello.rs', swift: 'hello.swift' };
const runs = (lang, command, cwd = at) => runsFile(command, `${at}/${file[lang]}`, lang, cwd);

test('knows a command that runs the file', () => {
  for (const [lang, command] of [
    ['python', 'python3 hello.py'], ['python', 'python3.12 -u "/work/shop/hello.py" --fast'], ['python', '/usr/bin/python3 ./hello.py'],
    ['python', 'DEBUG=1 python hello.py'], ['python', 'uv run hello.py'], ['python', './hello.py'], ['python', 'cd /work && cd shop && python3 hello.py'],
    ['python', 'echo hi; time python3 hello.py | head'],
    ['javascript', 'node hello.js'], ['typescript', 'npx tsx hello.ts'], ['typescript', 'node --experimental-strip-types hello.ts'],
    ['ruby', 'ruby hello.rb'], ['java', 'java Hello.java'], ['java', 'javac Hello.java && java Hello'], ['go', 'go run hello.go'], ['swift', 'swift hello.swift'],
    ['c', 'cd "/work/shop/" && gcc hello.c -o hello && "/work/shop/"hello'], ['cpp', 'clang++ -std=c++17 hello.cpp && ./a.out'], ['rust', 'rustc hello.rs; ./hello'],
  ]) assert.equal(runs(lang, command), true, command);
});

test('never starts a program for a command that only names the file', () => {
  for (const [lang, command] of [
    ...['git add', 'rm', 'cat', 'vim', 'code', 'chmod +x', 'black', 'cp /tmp/a.py', 'mv', 'echo'].map((c) => ['python', `${c} hello.py`]),
    ['python', 'python3 build.py hello.py'], ['python', 'python3 -m py_compile hello.py'], ['python', 'python3 -m pytest hello.py'], ['python', 'python3 other.py'],
    ['python', 'hello.py'], ['python', 'uv add hello.py'], ['python', 'python3 old-hello.py'], ['python', 'python3 /elsewhere/hello.py'], ['python', ''],
    ['javascript', 'node --check hello.js'], ['javascript', 'npx eslint hello.js'], ['go', 'go fmt hello.go'], ['go', 'go vet hello.go'],
    ['c', 'gcc -c hello.c'], ['c', 'gcc hello.c -o hello'], ['java', 'javac Hello.java'], ['rust', 'rustc hello.rs'],
  ]) assert.equal(runs(lang, command), false, command);
  assert.equal(runs('python', 'python3 hello.py', '/other'), false, 'a file of the same name in another folder');
});
