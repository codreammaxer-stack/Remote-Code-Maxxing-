'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { ROOT } = require('./config');

const AUDIO_EXT = /\.(wav|flac|mp3|ogg|opus|m4a)$/i;
const POLL_MS = 500;
const TIMEOUT_MS = 180000;

function loadWorkflow(cfg) {
  const file = path.resolve(ROOT, cfg.workflow);
  if (!fs.existsSync(file)) {
    throw new Error(`Workflow not found: ${cfg.workflow}. Export your TTS workflow from ComfyUI in API format.`);
  }
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** Node id that receives the text: from config, or the first node with a string input named textField. */
function findTextNode(workflow, cfg) {
  if (cfg.textNode) return cfg.textNode;
  const candidates = Object.entries(workflow).filter(
    ([, node]) => node && node.inputs && typeof node.inputs[cfg.textField] === 'string',
  );
  if (!candidates.length) {
    throw new Error(`No node with a "${cfg.textField}" text input in the workflow. Set textNode/textField in config.json.`);
  }
  const preferred = candidates.find(([, n]) => /tts|kokoro|speech|voice|chatterbox|f5/i.test(n.class_type));
  return (preferred || candidates[0])[0];
}

function findAudioOutput(outputs) {
  for (const out of Object.values(outputs || {})) {
    for (const items of Object.values(out)) {
      if (!Array.isArray(items)) continue;
      const hit = items.find((it) => it && typeof it.filename === 'string' && AUDIO_EXT.test(it.filename));
      if (hit) return hit;
    }
  }
  return null;
}

async function getJson(url, init) {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`ComfyUI ${res.status}: ${await res.text()}`);
  return res.json();
}

/** Run the TTS workflow on `text`; resolves to { buffer, ext }. */
async function synthesize(text, cfg) {
  const workflow = loadWorkflow(cfg);
  const nodeId = findTextNode(workflow, cfg);
  workflow[nodeId].inputs[cfg.textField] = text;

  const base = cfg.comfyUrl.replace(/\/+$/, '');
  const { prompt_id: id } = await getJson(`${base}/prompt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: workflow, client_id: crypto.randomUUID() }),
  });

  const deadline = Date.now() + TIMEOUT_MS;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, POLL_MS));
    const entry = (await getJson(`${base}/history/${id}`))[id];
    if (!entry) continue;
    if (entry.status && entry.status.status_str === 'error') {
      throw new Error('ComfyUI workflow failed; check the ComfyUI console.');
    }
    const audio = findAudioOutput(entry.outputs);
    if (!audio) {
      if (entry.status && entry.status.completed) throw new Error('Workflow finished without an audio output node.');
      continue;
    }
    const q = new URLSearchParams({ filename: audio.filename, subfolder: audio.subfolder || '', type: audio.type || 'output' });
    const res = await fetch(`${base}/view?${q}`);
    if (!res.ok) throw new Error(`ComfyUI /view ${res.status}`);
    return { buffer: Buffer.from(await res.arrayBuffer()), ext: path.extname(audio.filename).slice(1).toLowerCase() };
  }
  throw new Error('Timed out waiting for ComfyUI.');
}

module.exports = { synthesize, findTextNode, findAudioOutput };
