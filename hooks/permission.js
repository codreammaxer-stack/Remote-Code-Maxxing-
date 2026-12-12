#!/usr/bin/env node
// Claude Code PermissionRequest hook (approvals, plan review) and PreToolUse hook
// for AskUserQuestion. Shows the request on the phone and waits for the answer.
// If no phone is connected, or the phone says "answer on PC", or it times out,
// it prints nothing and the normal dialog appears in VS Code.
'use strict';
const { loadConfig } = require('../src/config');
const { readStdinJson, postBridge } = require('../src/hook-io');
const { hookOutput } = require('../src/asks');
const { modeFromHookInput } = require('../src/transcript');

(async () => {
  try {
    const input = await readStdinJson();
    const event = input.hook_event_name;
    const tool = input.tool_name;
    // AskUserQuestion is answered in PreToolUse; skip its PermissionRequest so it is never asked twice.
    if (event === 'PermissionRequest' && tool === 'AskUserQuestion') return;
    if (event === 'PreToolUse' && tool !== 'AskUserQuestion') return;

    const cfg = loadConfig();
    const res = await postBridge(cfg, '/ask', {
      event,
      tool,
      input: input.tool_input || {},
      mode: modeFromHookInput(input),
      transcript: input.transcript_path,
    }, (cfg.askTimeoutSec + 10) * 1000);

    const out = hookOutput(event, tool, input.tool_input || {}, input.permission_suggestions, res && res.answer);
    if (out) process.stdout.write(JSON.stringify(out));
  } catch {
    // Fall back to the normal dialog.
  }
})();
