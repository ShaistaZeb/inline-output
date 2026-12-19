// Inline Output preload for Node (loaded with --import). Two jobs:
// 1. Serve the editor's unsaved text in place of the file on disk, via a module
//    load hook, so relative imports still resolve from the real folder.
// 2. Wrap process.stdout.write and record each write against the user frame
//    that produced it.
// Record format (see src/logReader.ts): "IL <line> <byte-len> <file>\n" + bytes
import fs from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const target = process.env.INLINE_OUTPUT_TARGET;
const sourcePath = process.env.INLINE_OUTPUT_SOURCE;
const logPath = process.env.INLINE_OUTPUT_LOG;
const base = process.env.INLINE_OUTPUT_BASE;
const self = fileURLToPath(import.meta.url);

if (target && sourcePath) {
  register('./il_node_hooks.mjs', import.meta.url, {
    data: { url: pathToFileURL(target).href, source: fs.readFileSync(sourcePath, 'utf8') },
  });
}

// Matches "at fn (/path/file.js:3:9)", "at /path/file.js:3:9" and file:// URLs.
const FRAME = /(?:\(|at )((?:file:\/\/)?[^()\s][^()]*):(\d+):\d+\)?$/;
const NODE_MODULES = `${path.sep}node_modules${path.sep}`;

function isUser(file) {
  return file === target || (base && file !== self && file.startsWith(base + path.sep) && !file.includes(NODE_MODULES));
}

function callSite() {
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = 50;
  const stack = new Error().stack ?? '';
  Error.stackTraceLimit = limit;
  for (const frame of stack.split('\n').slice(1)) {
    const m = FRAME.exec(frame.trim());
    if (!m) {
      continue;
    }
    const file = m[1].startsWith('file://') ? fileURLToPath(m[1]) : m[1];
    if (isUser(file)) {
      return { file, line: Number(m[2]) };
    }
  }
  return undefined;
}

if (logPath) {
  const fd = fs.openSync(logPath, 'a');
  const write = process.stdout.write;
  process.stdout.write = function (chunk, encoding) {
    const site = callSite();
    if (site) {
      const data = Buffer.isBuffer(chunk)
        ? chunk
        : Buffer.from(String(chunk), typeof encoding === 'string' ? encoding : 'utf8');
      if (data.length > 0) {
        fs.writeSync(fd, `IL ${site.line} ${data.length} ${site.file}\n`);
        fs.writeSync(fd, data);
      }
    }
    return write.apply(this, arguments);
  };
}
