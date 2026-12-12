'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { ROOT, loadConfig } = require('./config');
const { synthesize } = require('./comfy');
const { inject, cycleMode } = require('./inject');
const { askKind, describe, spokenPrompt } = require('./asks');
const { LABELS, pressesBetween } = require('./modes');
const { createTail } = require('./activity');
const { sweep } = require('./cleanup');

const cfg = loadConfig();
const PUBLIC_DIR = path.join(ROOT, 'public');
const AUDIO_DIR = path.join(ROOT, 'audio');
const KEEP_AUDIO = 50;
const BACKLOG = 20;
const ACTIVITY_BACKLOG = 400;
const MAX_BODY = 64 * 1024;
const MIME = { wav: 'audio/wav', flac: 'audio/flac', mp3: 'audio/mpeg', ogg: 'audio/ogg', opus: 'audio/ogg', m4a: 'audio/mp4' };

fs.mkdirSync(AUDIO_DIR, { recursive: true });

// ---- events to connected phones (Server-Sent Events) ----
const clients = new Set();
const backlog = [];

function broadcast(event) {
  if (event.type === 'reply' || event.type === 'sent') {
    backlog.push(event);
    if (backlog.length > BACKLOG) backlog.shift();
  }
  const frame = `data: ${JSON.stringify(event)}\n\n`;
  for (const res of clients) res.write(frame);
}

// ---- live session activity (Claude's text, tool calls, results) from the transcript ----
const activity = [];
const recentSent = []; // prompts sent from the phone, so the transcript copy is not shown twice

const tail = createTail((ev) => {
  if (ev.kind === 'prompt') {
    const i = recentSent.findIndex((s) => s.text === ev.text);
    if (i >= 0) { recentSent.splice(i, 1); return; }
  }
  const event = { type: 'activity', ...ev, at: Date.now() };
  activity.push(event);
  if (activity.length > ACTIVITY_BACKLOG) activity.shift();
  broadcast(event);
});

// ---- permission mode, as last reported by a hook or set from the phone ----
let mode = '';

function setMode(next) {
  if (!next || next === mode) return;
  mode = next;
  broadcast({ type: 'mode', mode, label: LABELS[mode] || mode });
}

// ---- open approval requests / questions, waiting for the phone ----
const asks = new Map(); // id -> { event, resolve, timer }

/** Show an ask on the phone; returns its id and a promise of the phone's answer (null on timeout). */
function openAsk({ tool, input }) {
  const id = crypto.randomUUID();
  const view = { type: 'ask', id, kind: askKind(tool), tool, ...describe(tool, input), questions: input.questions || [], at: Date.now() };
  const answer = new Promise((resolve) => {
    const finish = (answer) => {
      clearTimeout(asks.get(id)?.timer);
      asks.delete(id);
      broadcast({ type: 'ask-closed', id });
      resolve(answer);
    };
    const timer = setTimeout(() => finish(null), cfg.askTimeoutSec * 1000);
    asks.set(id, { view, finish, timer });
    broadcast(view);
    enqueueSpeech(spokenPrompt(tool, input), { show: false });
  });
  return { id, answer };
}

// ---- speech queue: one ComfyUI job at a time ----
let speechQueue = Promise.resolve();

/** show=false plays the audio without adding it to the reply list (e.g. "Claude needs approval"). */
function enqueueSpeech(text, { show = true } = {}) {
  speechQueue = speechQueue.then(async () => {
    if (show) broadcast({ type: 'status', state: 'generating' });
    try {
      const { buffer, ext } = await synthesize(text, cfg);
      const name = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}.${ext}`;
      fs.writeFileSync(path.join(AUDIO_DIR, name), buffer);
      pruneAudio();
      broadcast(show ? { type: 'reply', text, audio: `/audio/${name}`, at: Date.now() } : { type: 'voice', audio: `/audio/${name}` });
    } catch (err) {
      console.error('[speak]', err.message);
      if (show) broadcast({ type: 'reply', text, error: err.message, at: Date.now() });
    } finally {
      if (show) broadcast({ type: 'status', state: 'idle' });
    }
  });
}

// Time-based cleanup of our copies and, if configured, ComfyUI's copies (only its voice-bridge subfolder).
function sweepOldAudio() {
  const maxAge = cfg.audioMaxAgeMin * 60 * 1000;
  const removed = sweep(AUDIO_DIR, maxAge);
  if (cfg.comfyOutputDir) removed.push(...sweep(path.join(cfg.comfyOutputDir, 'voice-bridge'), maxAge));
  if (removed.length) console.log(`[cleanup] deleted ${removed.length} audio file(s) older than ${cfg.audioMaxAgeMin} min`);
}
sweepOldAudio();
setInterval(sweepOldAudio, 5 * 60 * 1000).unref();

/** Backlog replies whose audio was cleaned up lose their Play button instead of 404ing. */
function withLiveAudio(events) {
  return events.map((e) => (e.audio && !fs.existsSync(path.join(AUDIO_DIR, path.basename(e.audio))) ? { ...e, audio: undefined } : e));
}

function pruneAudio() {
  const files = fs.readdirSync(AUDIO_DIR).sort();
  for (const f of files.slice(0, Math.max(0, files.length - KEEP_AUDIO))) {
    fs.unlink(path.join(AUDIO_DIR, f), () => {});
  }
}

// ---- helpers ----
function authorized(req, url) {
  const given = url.searchParams.get('t') || req.headers['x-token'] || '';
  const a = Buffer.from(String(given));
  const b = Buffer.from(cfg.token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('Body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(new Error('Invalid JSON')); }
    });
    req.on('error', reject);
  });
}

/** Serve a buffer or file honoring Range requests; iOS Safari will not play audio without them. */
function sendMedia(req, res, data, type) {
  const total = data.length;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
  if (!m) {
    res.writeHead(200, { ...headers, 'Content-Length': total });
    res.end(data);
    return;
  }
  let start = m[1] ? Number(m[1]) : Math.max(0, total - Number(m[2]));
  let end = m[1] && m[2] ? Number(m[2]) : total - 1;
  end = Math.min(end, total - 1);
  if (start > end || start >= total) {
    res.writeHead(416, { 'Content-Range': `bytes */${total}` });
    res.end();
    return;
  }
  res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${total}`, 'Content-Length': end - start + 1 });
  res.end(data.subarray(start, end + 1));
}

/** A short 16-bit mono sine beep as WAV, for testing playback on the phone. */
function beepWav(freq = 660, seconds = 0.35, rate = 22050) {
  const n = Math.floor(seconds * rate);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const fade = Math.min(1, i / 400, (n - i) / 400);
    buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freq * i) / rate) * 0.4 * fade * 32767), 44 + i * 2);
  }
  return buf;
}

// ---- routes ----
async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const route = `${req.method} ${url.pathname}`;

  if (route === 'GET /health') return sendJson(res, 200, { ok: true });
  if (!authorized(req, url)) return sendJson(res, 401, { error: 'Missing or wrong token' });

  if (route === 'GET /' || route === 'GET /index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(fs.readFileSync(path.join(PUBLIC_DIR, 'index.html')));
  }

  if (route === 'GET /events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    const openAsks = [...asks.values()].map((a) => a.view);
    res.write(`data: ${JSON.stringify({ type: 'backlog', events: withLiveAudio(backlog), activity, asks: openAsks, mode, label: LABELS[mode] || mode, modes: cfg.modeCycle.map((m) => ({ mode: m, label: LABELS[m] || m })) })}\n\n`);
    clients.add(res);
    const ping = setInterval(() => res.write(': ping\n\n'), 25000);
    req.on('close', () => { clearInterval(ping); clients.delete(res); });
    return undefined;
  }

  if (route === 'POST /send') {
    const { text } = await readJson(req);
    if (!text || !String(text).trim()) return sendJson(res, 400, { error: 'Empty message' });
    const clean = String(text).trim();
    console.log(`[send] ${clean.slice(0, 80)}${clean.length > 80 ? '…' : ''}`);
    await inject(clean, cfg);
    recentSent.push({ text: clean }); if (recentSent.length > 10) recentSent.shift();
    broadcast({ type: 'sent', text: clean, at: Date.now() });
    return sendJson(res, 200, { ok: true });
  }

  if (route === 'POST /speak') {
    const { text, mode: reported, transcript } = await readJson(req);
    tail.follow(transcript);
    setMode(reported);
    if (!text || !String(text).trim()) return sendJson(res, 200, { queued: false });
    enqueueSpeech(String(text).trim());
    return sendJson(res, 202, { queued: true });
  }

  // Post an existing file from audio/ to the phone as a reply (voice samples, tests).
  if (route === 'POST /play') {
    const { file, text } = await readJson(req);
    if (!/^[\w-]+\.(\w+)$/.test(file || '') || !fs.existsSync(path.join(AUDIO_DIR, file))) return sendJson(res, 404, { error: 'No such audio file' });
    broadcast({ type: 'reply', text: String(text || file), audio: `/audio/${file}`, at: Date.now() });
    return sendJson(res, 200, { ok: true });
  }

  // From hooks: report the current mode.
  if (route === 'POST /hook') {
    const { mode: reported, transcript } = await readJson(req);
    tail.follow(transcript);
    setMode(reported);
    return sendJson(res, 200, { ok: true });
  }

  // From the permission hook: long-polls until the phone answers. With no phone
  // connected it answers at once with null, so the normal VS Code dialog appears.
  if (route === 'POST /ask') {
    const body = await readJson(req);
    setMode(body.mode);
    tail.follow(body.transcript);
    if (!clients.size) return sendJson(res, 200, { answer: null });
    const { id, answer } = openAsk({ tool: body.tool, input: body.input || {} });
    res.on('close', () => { if (!res.writableFinished) asks.get(id)?.finish(null); }); // hook gave up
    console.log(`[ask] ${body.tool}`);
    return sendJson(res, 200, { answer: await answer });
  }

  // From the phone: answer an open ask.
  if (route === 'POST /answer') {
    const { id, answer } = await readJson(req);
    const ask = asks.get(id);
    if (!ask) return sendJson(res, 404, { error: 'This request was already answered or expired.' });
    if (ask.view.kind === 'plan' && answer && answer.mode) setMode(answer.mode);
    ask.finish(answer);
    return sendJson(res, 200, { ok: true });
  }

  // From the phone: switch permission mode by cycling Shift+Tab in the Claude input.
  if (route === 'POST /mode') {
    const { mode: target } = await readJson(req);
    const presses = pressesBetween(cfg.modeCycle, mode, target);
    await cycleMode(presses, cfg);
    setMode(target);
    console.log(`[mode] ${target} (${presses} × Shift+Tab)`);
    return sendJson(res, 200, { ok: true, mode: target });
  }

  if (route === 'GET /beep') return sendMedia(req, res, beepWav(), 'audio/wav');

  const audio = /^\/audio\/([\w-]+\.(\w+))$/.exec(url.pathname);
  if (req.method === 'GET' && audio && MIME[audio[2]]) {
    const file = path.join(AUDIO_DIR, audio[1]);
    if (!fs.existsSync(file)) return sendJson(res, 404, { error: 'Not found' });
    return sendMedia(req, res, fs.readFileSync(file), MIME[audio[2]]);
  }

  return sendJson(res, 404, { error: 'Not found' });
}

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY', // a framed page could trick taps into approving tools
  'Content-Security-Policy': "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; media-src 'self' blob: data:; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};

const server = http.createServer((req, res) => {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
  handle(req, res).catch((err) => {
    console.error(`[${req.method} ${req.url.split('?')[0]}]`, err.message);
    if (!res.headersSent) sendJson(res, 500, { error: err.message });
  });
});

server.listen(cfg.port, '127.0.0.1', () => {
  console.log(`voice-bridge listening on http://127.0.0.1:${cfg.port}`);
  console.log(`  This PC:  http://127.0.0.1:${cfg.port}/?t=${cfg.token}`);
  // The Windows installer does not always put tailscale on PATH.
  const winExe = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Tailscale', 'tailscale.exe');
  const tsExe = process.platform === 'win32' && fs.existsSync(winExe) ? winExe : 'tailscale';
  execFile(tsExe, ['status', '--json'], { windowsHide: true }, (err, out) => {
    let host = '<your-pc>.<tailnet>.ts.net';
    try { host = JSON.parse(out).Self.DNSName.replace(/\.$/, '') || host; } catch { /* tailscale missing or logged out */ }
    console.log(`  iPhone:   https://${host}/?t=${cfg.token}`);
    console.log(`            (needs "tailscale serve --bg ${cfg.port}" once; see README)`);
  });
});
