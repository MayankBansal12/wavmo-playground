// Excalidraw passes its module URL through a worker pool. Turbopack needs
// a static URL at the constructor to serve that entry over HTTP.
module.exports = function drawingWorker(source) {
  if (!source.includes("subset-worker.chunk.js")) return source;
  // Loading the font subsetter and its WASM on a busy device can exceed
  // the one-second pool default, forcing a second pass on the UI thread.
  const { ttl } = this.getOptions();
  return source.replace(/(this\.workerTTL\s*=\s*\w+\.ttl\s*\|\|\s*)1e3/, (_, prefix) => prefix + ttl)
    .replace(/new Worker\(\w+,\s*\{\s*type:\s*"module"\s*\}\)/,
    'new Worker(new URL("./subset-worker.chunk.js", import.meta.url), { type: "module" })');
};
