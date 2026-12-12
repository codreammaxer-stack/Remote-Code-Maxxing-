'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { sweep } = require('../src/cleanup');

test('sweep deletes only old audio files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vb-sweep-'));
  const old = Date.now() / 1000 - 7200;
  for (const n of ['old.mp3', 'old.txt']) { fs.writeFileSync(path.join(dir, n), 'x'); fs.utimesSync(path.join(dir, n), old, old); }
  fs.writeFileSync(path.join(dir, 'new.mp3'), 'x');
  assert.deepEqual(sweep(dir, 60 * 60 * 1000), ['old.mp3']);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['new.mp3', 'old.txt']);
  assert.deepEqual(sweep(dir, 0), []); // 0 turns cleanup off
  fs.rmSync(dir, { recursive: true, force: true });
});
