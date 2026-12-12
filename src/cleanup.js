'use strict';
// Deletes old audio files so replies don't pile up on disk.
const fs = require('fs');
const path = require('path');

const AUDIO_EXT = /\.(mp3|wav|flac|ogg|opus|m4a)$/i;

/** Delete audio files in dir older than maxAgeMs. Returns the names removed. */
function sweep(dir, maxAgeMs, now = Date.now()) {
  if (!dir || !(maxAgeMs > 0)) return [];
  let names;
  try { names = fs.readdirSync(dir); } catch { return []; }
  const removed = [];
  for (const name of names) {
    if (!AUDIO_EXT.test(name)) continue;
    const file = path.join(dir, name);
    try {
      const st = fs.statSync(file);
      if (st.isFile() && now - st.mtimeMs > maxAgeMs) { fs.unlinkSync(file); removed.push(name); }
    } catch { /* in use or already gone */ }
  }
  return removed;
}

module.exports = { sweep };
