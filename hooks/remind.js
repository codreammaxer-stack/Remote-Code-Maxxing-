#!/usr/bin/env node
// Claude Code UserPromptSubmit hook. While the bridge is running, asks Claude to
// end each reply with a summary that will be spoken on the phone, and reports
// the current permission mode. Prints nothing when the bridge is down.
'use strict';
const { loadConfig } = require('../src/config');
const { MARKER } = require('../src/summary');
const { readStdinJson, postBridge } = require('../src/hook-io');
const { modeFromHookInput } = require('../src/transcript');

const SUMMARY_STYLES = {
  short: `followed by one to three short, natural spoken sentences saying what you did or found and anything you need from the user.`,
  detailed: [
    'followed by a detailed spoken version of your reply, as several short paragraphs of natural speech:',
    'where things stand now (with the key numbers), what happened or what you changed and why,',
    'any checks, risks or leftovers worth knowing, and exactly what you need the user to do next.',
    'Cover everything a listener needs so they never have to read the screen, but keep sentences short and easy to follow by ear.',
  ].join(' '),
};

function instruction(style) {
  return [
    'Voice mode is on: the user is talking to you from their phone and will hear only the spoken summary of your reply.',
    'Write your normal, complete reply. Then end it with a final section that starts with exactly',
    `"${MARKER}" ${SUMMARY_STYLES[style] || SUMMARY_STYLES.detailed}`,
    'Do not put code, file paths, URLs, markdown, tables or lists in that summary; say names and numbers the way a person would speak them.',
    'The user\'s message was dictated by voice, so expect transcription mistakes and interpret them sensibly.',
  ].join(' ');
}

(async () => {
  try {
    const input = await readStdinJson();
    const cfg = loadConfig();
    const ok = await postBridge(cfg, '/hook', { event: 'UserPromptSubmit', mode: modeFromHookInput(input), transcript: input.transcript_path }, 500);
    if (!ok) return;
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: instruction(cfg.summaryStyle) },
    }));
  } catch {
    // Bridge not running or not configured: stay silent.
  }
})();
