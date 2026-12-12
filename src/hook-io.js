'use strict';
// Small helpers shared by the Claude Code hook scripts.

function readStdinJson() {
  return new Promise((resolve) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => { data += c; });
    process.stdin.on('end', () => {
      try { resolve(JSON.parse(data || '{}')); } catch { resolve({}); }
    });
  });
}

/** POST JSON to the local bridge; resolves to the parsed response or null on any failure. */
async function postBridge(cfg, route, body, timeoutMs) {
  try {
    const res = await fetch(`http://127.0.0.1:${cfg.port}${route}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Token': cfg.token },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

module.exports = { readStdinJson, postBridge };
