'use strict';
// Follows the active Claude Code transcript (JSONL) and turns new entries into
// activity events for the phone: Claude's text, each tool call with its input,
// and each tool result, in the order they happen.
const fs = require('fs');
const os = require('os');
const nodePath = require('path');
const { describe } = require('./asks');

const MAX_RESULT = 4000;
const POLL_MS = 600;
const clip = (s, n) => (s.length > n ? `${s.slice(0, n)}\n… (${s.length - n} more characters)` : s);

/** Text of a user prompt, without IDE context or system reminders the harness adds. */
function promptText(content) {
  const parts = typeof content === 'string' ? [content] : (content || []).filter((c) => c.type === 'text').map((c) => c.text);
  return parts.filter((t) => !/^\s*<(ide_|system-reminder|command-|local-command)/.test(t)).join('\n').trim();
}

function resultText(content) {
  if (typeof content === 'string') return content;
  return (content || []).map((c) => (c.type === 'text' ? c.text : `[${c.type}]`)).join('\n');
}

/** Activity events for one transcript entry (possibly none). */
function parseEntry(entry) {
  if (!entry || entry.isSidechain || entry.isMeta || !entry.message) return [];
  const { content } = entry.message;
  const events = [];

  if (entry.type === 'assistant') {
    for (const part of Array.isArray(content) ? content : [{ type: 'text', text: String(content || '') }]) {
      if (part.type === 'text' && part.text.trim()) {
        events.push({ kind: 'text', text: part.text.trim() });
      } else if (part.type === 'tool_use') {
        const input = part.input || {};
        const view = describe(part.name, input);
        events.push({
          kind: 'tool',
          id: part.id,
          tool: part.name,
          title: input.description || view.title,
          detail: view.detail,
        });
      }
    }
  } else if (entry.type === 'user') {
    if (Array.isArray(content) && content.some((c) => c.type === 'tool_result')) {
      for (const r of content.filter((c) => c.type === 'tool_result')) {
        events.push({ kind: 'result', id: r.tool_use_id, error: !!r.is_error, text: clip(resultText(r.content).trim(), MAX_RESULT) });
      }
    } else {
      const text = promptText(content);
      if (text) events.push({ kind: 'prompt', text });
    }
  }
  return events;
}

const PROJECTS_DIR = nodePath.join(os.homedir(), '.claude', 'projects');

/** Only Claude Code session transcripts may be followed, never an arbitrary file. */
function isTranscriptPath(p, root = PROJECTS_DIR) {
  if (typeof p !== 'string' || !p.endsWith('.jsonl')) return false;
  const rel = nodePath.relative(root, nodePath.resolve(p));
  return !!rel && !rel.startsWith('..') && !nodePath.isAbsolute(rel);
}

/**
 * Tail a transcript file. follow(path) switches to a new file and starts at its
 * current end, so only new activity is reported.
 */
function createTail(onEvent) {
  let file = '';
  let offset = 0;
  let partial = '';
  let busy = false;

  function follow(path) {
    if (!isTranscriptPath(path) || path === file) return;
    file = path;
    partial = '';
    try { offset = fs.statSync(file).size; } catch { offset = 0; }
  }

  function poll() {
    if (!file || busy) return;
    busy = true;
    try {
      const size = fs.statSync(file).size;
      if (size < offset) offset = 0; // file was replaced
      if (size > offset) {
        const fd = fs.openSync(file, 'r');
        const buf = Buffer.alloc(size - offset);
        fs.readSync(fd, buf, 0, buf.length, offset);
        fs.closeSync(fd);
        offset = size;
        const lines = (partial + buf.toString('utf8')).split('\n');
        partial = lines.pop();
        for (const line of lines) {
          let entry;
          try { entry = JSON.parse(line); } catch { continue; }
          for (const ev of parseEntry(entry)) onEvent(ev);
        }
      }
    } catch { /* transcript temporarily unavailable */ }
    busy = false;
  }

  setInterval(poll, POLL_MS).unref();
  return { follow };
}

module.exports = { parseEntry, promptText, createTail, isTranscriptPath };
