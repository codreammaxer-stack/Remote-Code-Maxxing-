'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { parseEntry, promptText } = require('../src/activity');

test('assistant text and tool calls become activity events', () => {
  const events = parseEntry({
    type: 'assistant',
    message: { content: [
      { type: 'thinking', thinking: 'private' },
      { type: 'text', text: 'Let me check.' },
      { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls', description: 'List files' } },
    ] },
  });
  assert.deepStrictEqual(events, [
    { kind: 'text', text: 'Let me check.' },
    { kind: 'tool', id: 't1', tool: 'Bash', title: 'List files', detail: 'ls' },
  ]);
});

test('tool results are attached by id and long output is clipped', () => {
  const [ev] = parseEntry({
    type: 'user',
    message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'x'.repeat(5000) }] },
  });
  assert.strictEqual(ev.kind, 'result');
  assert.strictEqual(ev.id, 't1');
  assert.match(ev.text, /more characters\)$/);
});

test('user prompts drop IDE context and reminders', () => {
  assert.strictEqual(promptText([
    { type: 'text', text: '<ide_selection>stuff</ide_selection>' },
    { type: 'text', text: 'fix the bug' },
  ]), 'fix the bug');
  assert.deepStrictEqual(parseEntry({ type: 'user', message: { content: 'hello' } }), [{ kind: 'prompt', text: 'hello' }]);
});

test('meta and sidechain entries are ignored', () => {
  assert.deepStrictEqual(parseEntry({ type: 'user', isMeta: true, message: { content: 'x' } }), []);
  assert.deepStrictEqual(parseEntry({ type: 'assistant', isSidechain: true, message: { content: [{ type: 'text', text: 'x' }] } }), []);
  assert.deepStrictEqual(parseEntry({ type: 'summary' }), []);
});

test('isTranscriptPath only allows .jsonl files inside the projects folder', () => {
  const { isTranscriptPath } = require('../src/activity');
  const path = require('path');
  const root = path.resolve('/home/u/.claude/projects');
  assert.equal(isTranscriptPath(path.join(root, 'proj', 'abc.jsonl'), root), true);
  assert.equal(isTranscriptPath(path.join(root, 'proj', 'notes.txt'), root), false);
  assert.equal(isTranscriptPath(path.join(root, '..', 'settings.jsonl'), root), false);
  assert.equal(isTranscriptPath(path.resolve('/etc/passwd.jsonl'), root), false);
  assert.equal(isTranscriptPath(undefined, root), false);
});
