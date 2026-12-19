// Module load hook registered by il_node.mjs: swaps in the editor text for the
// file being run. Works for CommonJS, ESM and Node's built-in TypeScript.
let data;

export async function initialize(d) {
  data = d;
}

export async function load(url, context, next) {
  const result = await next(url, context);
  return url === data.url ? { ...result, source: data.source, shortCircuit: true } : result;
}
