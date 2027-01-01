// Inline Output preload for Node (loaded with --import). Two jobs:
// 1. Serve the editor's unsaved text in place of the file on disk, via a module
//    load hook, so relative imports still resolve from the real folder.
// 2. Wrap process.stdout.write and record each write against the user frame
//    that produced it.
// Record format (see src/logReader.ts): "IL <line> <byte-len> <file>\n" + bytes
import fs from 'node:fs';
import { findSourceMap, register } from 'node:module';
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

const NODE_MODULES = `${path.sep}node_modules${path.sep}`;

function isUser(file) {
  return file === target || (base && file !== self && file.startsWith(base + path.sep) && !file.includes(NODE_MODULES));
}

/** The user's line that led here. Asked from the engine itself: a path in a printed stack can hold anything. */
function callSite() {
  const { stackTraceLimit, prepareStackTrace } = Error;
  Error.stackTraceLimit = 50;
  Error.prepareStackTrace = (_, sites) => sites;
  const sites = new Error().stack;
  Error.stackTraceLimit = stackTraceLimit;
  Error.prepareStackTrace = prepareStackTrace;
  for (const site of Array.isArray(sites) ? sites : []) {
    const name = site.getFileName();
    if (!name || name.startsWith('node:')) {
      continue;
    }
    const file = name.startsWith('file://') ? fileURLToPath(name) : name;
    if (isUser(file)) {
      const line = site.getLineNumber();
      const column = site.getColumnNumber();
      // TypeScript that had to be rewritten has a map back to the real lines.
      const from = findSourceMap(name)?.findOrigin(line, column) ?? {};
      return { file, line: from.lineNumber ?? line };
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
