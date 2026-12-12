'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { extractSpoken, stripMarkdown } = require('../src/summary');
const { findTextNode, findAudioOutput } = require('../src/comfy');

test('speaks only the text after the summary marker', () => {
  const reply = 'I changed `server.js`.\n\n```js\nconst x = 1;\n```\n\n🔊 Summary: I fixed the **login** bug. Please restart the server.';
  assert.strictEqual(extractSpoken(reply), 'I fixed the login bug. Please restart the server.');
});

test('uses the last summary marker when there are several', () => {
  assert.strictEqual(extractSpoken('🔊 Summary: old\n\nmore\n\n🔊 Summary: new one'), 'new one');
});

test('falls back to the last prose paragraph without a marker', () => {
  const reply = 'First paragraph.\n\nSecond paragraph with a [link](https://example.com).\n\n```\ncode\n```';
  assert.strictEqual(extractSpoken(reply), 'Second paragraph with a link.');
});

test('strips markdown structure', () => {
  assert.strictEqual(stripMarkdown('# Title\n- one\n- two\n> quote'), 'Title one two quote');
});

test('truncates long text at a sentence boundary', () => {
  const long = `🔊 Summary: ${'This is a sentence. '.repeat(20)}`;
  const out = extractSpoken(long, 100);
  assert.ok(out.length <= 100);
  assert.ok(out.endsWith('.'));
});

test('empty input gives empty output', () => {
  assert.strictEqual(extractSpoken(''), '');
  assert.strictEqual(extractSpoken(undefined), '');
});

test('finds the TTS text node, preferring TTS-looking class types', () => {
  const wf = {
    1: { class_type: 'PrimitiveString', inputs: { text: 'x' } },
    5: { class_type: 'KokoroTTS', inputs: { text: 'hello', voice: 'af_heart' } },
    9: { class_type: 'SaveAudio', inputs: { audio: ['5', 0] } },
  };
  assert.strictEqual(findTextNode(wf, { textField: 'text' }), '5');
  assert.strictEqual(findTextNode(wf, { textField: 'text', textNode: '1' }), '1');
  assert.throws(() => findTextNode(wf, { textField: 'prompt' }));
});

test('finds the audio file in ComfyUI history outputs', () => {
  const outputs = {
    3: { images: [{ filename: 'a.png' }] },
    9: { audio: [{ filename: 'ComfyUI_00001_.flac', subfolder: 'audio', type: 'output' }] },
  };
  assert.deepStrictEqual(findAudioOutput(outputs), { filename: 'ComfyUI_00001_.flac', subfolder: 'audio', type: 'output' });
  assert.strictEqual(findAudioOutput({}), null);
});
