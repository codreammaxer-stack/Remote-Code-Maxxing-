# Workflows

ComfyUI workflows in **API format** that the bridge runs to turn text into speech.

- `kokoro_tts_api.json` (default): the bundled **Kokoro TTS (voice-bridge)** node → **Save Audio (MP3)**. Edit `voice`, `speed` or `language` here.
- Your own export: in ComfyUI use **Workflow → Export (API)**, save it here (e.g. `my_tts_api.json`) and set `"workflow"` in `config.json`. `tts_api.json` is gitignored for personal exports.

A workflow needs one node with a string input named `text` (or set `textNode` / `textField` in `config.json`) and an audio output node such as **Save Audio**. MP3 plays on every iPhone.
