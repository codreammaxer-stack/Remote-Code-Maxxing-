'use strict';
const path = require('path');
const { spawn } = require('child_process');

const SCRIPT = path.join(__dirname, 'inject.ps1');
let queue = Promise.resolve();

function runScript(cfg, extraArgs, stdinText) {
  return new Promise((resolve, reject) => {
    if (process.platform !== 'win32') {
      reject(new Error('Controlling VS Code is only implemented for Windows.'));
      return;
    }
    const ps = spawn('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-STA',
      '-File', SCRIPT, '-WindowTitle', cfg.windowTitle, '-FocusKeys', cfg.focusKeys, ...extraArgs,
    ], { windowsHide: true });
    let stderr = '';
    ps.stderr.on('data', (d) => { stderr += d; });
    ps.on('error', reject);
    ps.on('close', (code) => (code === 0 ? resolve() : reject(new Error(stderr.trim() || `inject exited ${code}`))));
    ps.stdin.end(stdinText, 'utf8');
  });
}

/** Serialize all keyboard actions so they never interleave. */
function enqueue(task) {
  const run = queue.then(task);
  queue = run.catch(() => {});
  return run;
}

/** Type `text` into the Claude Code input and submit it. */
function inject(text, cfg) {
  return enqueue(() => runScript(cfg, [], text));
}

/** Focus the Claude Code input and press Shift+Tab `count` times. */
function cycleMode(count, cfg) {
  if (count <= 0) return Promise.resolve();
  return enqueue(() => runScript(cfg, ['-Presses', String(count), '-PressKeys', '+{TAB}'], ''));
}

module.exports = { inject, cycleMode };
