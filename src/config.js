'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(ROOT, 'config.json');

const DEFAULTS = {
  port: 8765,
  token: '',
  comfyUrl: 'http://127.0.0.1:8000',
  workflow: 'workflows/kokoro_tts_api.json',
  textNode: '',
  textField: 'text',
  windowTitle: 'Visual Studio Code',
  focusKeys: '^%+{F9}',
  summaryStyle: 'detailed',
  maxSpeakChars: 4000,
  askTimeoutSec: 540,
  audioMaxAgeMin: 60,
  comfyOutputDir: '',
  modeCycle: ['default', 'acceptEdits', 'plan', 'auto'],
};

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    throw new Error('config.json not found. Run "npm run setup" first.');
  }
  const cfg = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')) };
  if (!cfg.token) throw new Error('config.json has no token. Run "npm run setup".');
  if (String(cfg.token).length < 24) throw new Error('config.json token is too short (24+ characters). Delete config.json and run "npm run setup".');
  return cfg;
}

module.exports = { ROOT, CONFIG_PATH, DEFAULTS, loadConfig };
