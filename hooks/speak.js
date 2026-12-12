#!/usr/bin/env node
// Claude Code Stop hook. Sends the spoken summary of Claude's last reply to the
// bridge, which turns it into audio for the phone. Never blocks or fails the session.
'use strict';
const { loadConfig } = require('../src/config');
const { extractSpoken } = require('../src/summary');
const { readStdinJson, postBridge } = require('../src/hook-io');
const { lastAssistantText, modeFromHookInput } = require('../src/transcript');

(async () => {
  try {
    const input = await readStdinJson();
    const cfg = loadConfig();
    const reply = (typeof input.last_assistant_message === 'string' && input.last_assistant_message)
      || (input.transcript_path ? lastAssistantText(input.transcript_path) : '');
    const text = extractSpoken(reply, cfg.maxSpeakChars);
    await postBridge(cfg, '/speak', { text, mode: modeFromHookInput(input), transcript: input.transcript_path }, 2000);
  } catch {
    // Bridge not running, or nothing to say: never disturb the Claude session.
  }
})();
