'use strict';
const fs = require('fs');

/** Parsed entries of a Claude Code transcript (JSONL), newest first. */
function* entriesNewestFirst(transcriptPath) {
  const lines = fs.readFileSync(transcriptPath, 'utf8').trim().split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    try { yield JSON.parse(lines[i]); } catch { /* partial line */ }
  }
}

/** Text of the last assistant message. */
function lastAssistantText(transcriptPath) {
  for (const entry of entriesNewestFirst(transcriptPath)) {
    if (entry.type !== 'assistant' || !entry.message) continue;
    const { content } = entry.message;
    const text = typeof content === 'string'
      ? content
      : (content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
    if (text.trim()) return text;
  }
  return '';
}

/** Permission mode recorded with the last user prompt. */
function lastPermissionMode(transcriptPath) {
  for (const entry of entriesNewestFirst(transcriptPath)) {
    if (entry.type === 'user' && entry.permissionMode) return entry.permissionMode;
  }
  return '';
}

/** Current permission mode from a hook's stdin JSON, falling back to the transcript. */
function modeFromHookInput(input) {
  if (input.permission_mode) return input.permission_mode;
  try { return input.transcript_path ? lastPermissionMode(input.transcript_path) : ''; } catch { return ''; }
}

module.exports = { lastAssistantText, lastPermissionMode, modeFromHookInput };
