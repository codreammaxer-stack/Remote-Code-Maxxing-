#!/usr/bin/env node
// One-time setup:
//   node setup.js              create config.json, install Claude Code hooks and the VS Code keybinding
//   node setup.js --uninstall  remove the hooks and the keybinding (config.json is kept)
//   node setup.js --comfyui <ComfyUI folder>   install the Kokoro TTS node into ComfyUI
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { ROOT, CONFIG_PATH } = require('./src/config');

const CLAUDE_SETTINGS = path.join(os.homedir(), '.claude', 'settings.json');
const VSCODE_KEYBINDINGS = process.platform === 'win32'
  ? path.join(process.env.APPDATA || '', 'Code', 'User', 'keybindings.json')
  : process.platform === 'darwin'
    ? path.join(os.homedir(), 'Library', 'Application Support', 'Code', 'User', 'keybindings.json')
    : path.join(os.homedir(), '.config', 'Code', 'User', 'keybindings.json');

// Must match "focusKeys" in config.json (SendKeys notation: ^ ctrl, % alt, + shift).
const FOCUS_KEY = 'ctrl+shift+alt+f9';
const KEYBINDING_LINE = `  { "key": "${FOCUS_KEY}", "command": "claude-vscode.focus" }, // voice-bridge`;

const hookCommand = (file) => `node "${path.join(ROOT, 'hooks', file).replace(/\\/g, '/')}"`;
// Approval hooks wait for the phone, so they get Claude Code's maximum command-hook timeout.
const HOOKS = [
  { event: 'UserPromptSubmit', command: hookCommand('remind.js'), timeout: 10 },
  { event: 'Stop', command: hookCommand('speak.js'), timeout: 10 },
  { event: 'PermissionRequest', matcher: '*', command: hookCommand('permission.js'), timeout: 600 },
  { event: 'PreToolUse', matcher: 'AskUserQuestion', command: hookCommand('permission.js'), timeout: 600 },
];
const isOurs = (cmd) => /voice-bridge[\\/]+hooks[\\/]+(remind|speak|permission)\.js/.test(cmd)
  || HOOKS.some((h) => h.command === cmd);

function backup(file) {
  if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.bak-${Date.now()}`);
}

function createConfig() {
  if (fs.existsSync(CONFIG_PATH)) {
    console.log('✓ config.json already exists');
    return;
  }
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.example.json'), 'utf8'));
  cfg.token = crypto.randomBytes(24).toString('base64url');
  fs.writeFileSync(CONFIG_PATH, `${JSON.stringify(cfg, null, 2)}\n`);
  console.log('✓ created config.json with a new random token');
}

/** Remove our hook entries, then (when installing) add them back once. */
function updateClaudeHooks(install) {
  const settings = fs.existsSync(CLAUDE_SETTINGS) ? JSON.parse(fs.readFileSync(CLAUDE_SETTINGS, 'utf8')) : {};
  settings.hooks = settings.hooks || {};
  const events = new Set([...Object.keys(settings.hooks), ...HOOKS.map((h) => h.event)]);
  for (const event of events) {
    const groups = (settings.hooks[event] || [])
      .map((g) => ({ ...g, hooks: (g.hooks || []).filter((h) => !isOurs(h.command || '')) }))
      .filter((g) => g.hooks.length);
    if (install) {
      for (const h of HOOKS.filter((x) => x.event === event)) {
        groups.push({ ...(h.matcher && { matcher: h.matcher }), hooks: [{ type: 'command', command: h.command, timeout: h.timeout }] });
      }
    }
    if (groups.length) settings.hooks[event] = groups;
    else delete settings.hooks[event];
  }
  if (!Object.keys(settings.hooks).length) delete settings.hooks;
  backup(CLAUDE_SETTINGS);
  fs.mkdirSync(path.dirname(CLAUDE_SETTINGS), { recursive: true });
  fs.writeFileSync(CLAUDE_SETTINGS, `${JSON.stringify(settings, null, 2)}\n`);
  console.log(`✓ ${install ? 'installed' : 'removed'} Claude Code hooks in ${CLAUDE_SETTINGS}`);
}

/** keybindings.json is JSONC (comments allowed), so edit it as text, one tagged line. */
function updateKeybinding(install) {
  if (!fs.existsSync(path.dirname(VSCODE_KEYBINDINGS))) {
    console.log(`! VS Code user folder not found. Add this keybinding yourself:\n${KEYBINDING_LINE}`);
    return;
  }
  let text = fs.existsSync(VSCODE_KEYBINDINGS) ? fs.readFileSync(VSCODE_KEYBINDINGS, 'utf8') : '[\n]\n';
  const hadOurs = text.includes('// voice-bridge');
  text = text.split(/\r?\n/).filter((l) => !l.includes('// voice-bridge')).join('\n');
  if (install) {
    const open = text.indexOf('[');
    if (open < 0) {
      console.log(`! Could not parse ${VSCODE_KEYBINDINGS}. Add this keybinding yourself:\n${KEYBINDING_LINE}`);
      return;
    }
    // VS Code accepts trailing commas, so inserting right after "[" is always valid.
    text = `${text.slice(0, open + 1)}\n${KEYBINDING_LINE}${text.slice(open + 1)}`;
  } else if (!hadOurs) {
    return;
  }
  backup(VSCODE_KEYBINDINGS);
  fs.writeFileSync(VSCODE_KEYBINDINGS, text);
  console.log(`✓ ${install ? 'added' : 'removed'} VS Code keybinding ${FOCUS_KEY} → Claude Code: Focus Input`);
}

/**
 * Link comfyui-node/ into <ComfyUI>/custom_nodes and install its Python requirements
 * with ComfyUI's own interpreter (its .venv if present).
 */
function installComfyNode(comfyDir) {
  const customNodes = path.join(comfyDir, 'custom_nodes');
  if (!fs.existsSync(customNodes)) throw new Error(`Not a ComfyUI folder (no custom_nodes): ${comfyDir}`);
  const link = path.join(customNodes, 'voice-bridge-kokoro');
  if (!fs.existsSync(link)) fs.symlinkSync(path.join(ROOT, 'comfyui-node'), link, 'junction');
  console.log(`✓ linked ComfyUI node: ${link}`);

  const venvPy = process.platform === 'win32'
    ? path.join(comfyDir, '.venv', 'Scripts', 'python.exe')
    : path.join(comfyDir, '.venv', 'bin', 'python');
  const python = fs.existsSync(venvPy) ? venvPy : 'python';
  const reqs = path.join(ROOT, 'comfyui-node', 'requirements.txt');
  const pip = spawnSync(python, ['-m', 'pip', 'install', '-r', reqs], { stdio: 'inherit' });
  if (pip.status !== 0) throw new Error(`pip install failed (python: ${python})`);
  console.log('✓ installed node requirements. Restart ComfyUI to load "Kokoro TTS (voice-bridge)".');
}

const args = process.argv.slice(2);
const comfyIdx = args.indexOf('--comfyui');
if (comfyIdx >= 0) {
  installComfyNode(path.resolve(args[comfyIdx + 1] || '.'));
} else {
  const uninstall = args.includes('--uninstall');
  if (!uninstall) createConfig();
  updateClaudeHooks(!uninstall);
  updateKeybinding(!uninstall);
  if (!uninstall) console.log('\nNext: node setup.js --comfyui "<path to ComfyUI>", then "npm start".');
}
