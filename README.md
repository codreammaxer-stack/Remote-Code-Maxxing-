# voice-bridge

Talk to [Claude Code](https://claude.com/claude-code) in VS Code from your iPhone, from anywhere.

- **You speak:** dictate into a small web page on your phone with the iPhone keyboard's microphone. The bridge types the message into the Claude Code panel in VS Code on your PC and submits it.
- **Claude answers:** you get the full reply in VS Code as usual, and Claude ends it with a spoken `🔊 Summary:` (detailed by default, see `summaryStyle`).
- **You hear it:** the summary is turned into speech by a **local** text-to-speech model running in [ComfyUI](https://www.comfy.org/) and plays on your phone.

```
iPhone page ──(Tailscale, HTTPS)──▶ bridge (Node, 127.0.0.1) ──▶ types into Claude Code (VS Code)
                                                                        │ reply ends
iPhone plays audio ◀──(SSE + audio)── bridge ◀── ComfyUI TTS ◀── Stop hook (🔊 Summary)
```

No npm dependencies. Node 18+.

> **Platform:** typing into VS Code (`src/inject.ps1`) is **Windows only**. The rest is cross-platform.

## How the phone reaches the PC

The bridge listens only on `127.0.0.1`. Your phone reaches it through [Tailscale](https://tailscale.com), a free private network between your own devices:

- `tailscale serve` publishes the bridge at `https://<your-pc>.<tailnet>.ts.net` **inside your tailnet only**. It is not on the public internet and not exposed to your LAN.
- It works on home Wi-Fi, other Wi-Fi and mobile data. You don't need port forwarding or firewall rules.
- The phone always opens the connections (send message, listen for replies, fetch audio), so it works behind carrier NAT.
- Every request also needs a random token from `config.json`.

## Setup

### 1. Tailscale
1. Install Tailscale on the PC (`winget install Tailscale.Tailscale`) and on the iPhone (App Store). Sign in to both with the **same** account.
2. In the [admin console](https://login.tailscale.com/admin/dns), turn on **MagicDNS** and **HTTPS Certificates**.
3. On the PC, run once:
   ```
   tailscale serve --bg 8765
   ```

### 2. ComfyUI text-to-speech
This repo includes its own small ComfyUI node, **Kokoro TTS (voice-bridge)** in [`comfyui-node/`](comfyui-node). It runs the 82M-parameter [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) model through [kokoro-onnx](https://github.com/thewh1teagle/kokoro-onnx). It runs on the CPU, about 7× faster than real time; it needs no spaCy, works on Python 3.13, and offers 54 voices.

1. Install [ComfyUI Desktop](https://www.comfy.org/download) (or any ComfyUI) and note its port under *Settings → Server*.
2. Install the node into your ComfyUI folder (the one containing `custom_nodes`):
   ```
   node setup.js --comfyui "C:\path\to\ComfyUI"
   ```
   This links `comfyui-node/` into `custom_nodes/voice-bridge-kokoro` and installs `kokoro-onnx` using ComfyUI's own Python (its `.venv` if it has one).
3. Restart ComfyUI. On first use the node downloads the model (~340 MB) into `models/kokoro/`.

The bundled workflow [`workflows/kokoro_tts_api.json`](workflows/kokoro_tts_api.json) (Kokoro TTS → Save Audio MP3) is used by default. To change the voice or speed, edit that file, for example `"voice": "am_michael"`.

**Using a different TTS model:** build any workflow ending in a Save Audio node, export it with **Workflow → Export (API)**, and point `workflow` in `config.json` at it. The bridge fills the first node with a string input named `text`, preferring TTS-looking node types; override this with `textNode` / `textField`.

### 3. The bridge
```
npm run setup
npm start
```
`npm run setup`:
- creates `config.json` with a random token;
- adds hooks to `~/.claude/settings.json`: `UserPromptSubmit` → `hooks/remind.js`, `Stop` → `hooks/speak.js`, and `PermissionRequest` / `PreToolUse` (AskUserQuestion) → `hooks/permission.js`;
- adds a VS Code keybinding `Ctrl+Shift+Alt+F9` → *Claude Code: Focus Input*.

Both files are backed up first. `npm run uninstall-hooks` removes the hooks and the keybinding.

`npm start` prints the phone URL. Open it on the iPhone (Tailscale on), then **Share → Add to Home Screen**.

### 4. Use it
1. On the PC, open VS Code with the Claude Code panel.
2. On the phone, tap **🔔 Test** first. It plays a beep and unlocks audio, because iOS only plays sound after a tap.
3. Tap the text box, tap the keyboard microphone, speak, then tap **Send to Claude**.
4. When Claude finishes, the summary plays on the phone. Every reply stays in the list with a ▶ button.

### Live activity on the phone

The phone page shows the whole session as it happens, not only the spoken summary: Claude's messages, every tool call (its description and the command or file it touches) and each result underneath it, plus prompts typed on the PC. The bridge follows the active Claude Code transcript, which the hooks report on every prompt, so it starts streaming from your next message after the bridge starts. Very long outputs are cut at 4,000 characters. The spoken summary appears as a compact **🔊 Spoken summary ▶ Play** row so its text is not shown twice.

### Modes, approvals and questions from the phone

- **Mode bar** (Manual · Accept edits · Plan · Auto): tap a mode to switch. The bridge focuses the Claude input and presses Shift+Tab the right number of times. It learns the current mode from Claude Code's hooks, so send one message first. The cycle order is `modeCycle` in `config.json`; remove `auto` if your account doesn't have Auto mode.
- **Approvals:** when Claude needs permission (run a command, edit a file…), a card appears on the phone and a short voice prompt plays. Choose **Allow**, **Always allow** (adds Claude Code's suggested rule) or **Deny** (with an optional reason).
- **Plan review:** in Plan mode the finished plan appears with **Approve · Auto / Accept edits / Manual** (approves and switches mode) or **Keep planning** with feedback.
- **Questions:** Claude's multiple-choice questions appear with their options. Tap your picks or type or dictate your own answer.
- **Answer on PC instead** hands the request back to the normal dialog in VS Code.

If no phone page is connected, requests go straight to VS Code as usual. If a request is open on the phone but unanswered for `askTimeoutSec` (default 540 s), it falls back to VS Code.

The hooks only act while the bridge is running. With the bridge stopped, Claude Code behaves normally.

## Configuration (`config.json`)

| Key | Default | Meaning |
| --- | --- | --- |
| `port` | `8765` | Local port (keep in sync with `tailscale serve`) |
| `token` | random | Required on every request |
| `comfyUrl` | `http://127.0.0.1:8000` | ComfyUI address |
| `workflow` | `workflows/kokoro_tts_api.json` | API-format workflow |
| `textNode` / `textField` | auto / `text` | Which node input receives the text |
| `windowTitle` | `Visual Studio Code` | Text the VS Code window title must contain. Use e.g. `my-project - Visual Studio Code` to target one window. |
| `focusKeys` | `^%+{F9}` | SendKeys chord for *Claude Code: Focus Input* (matches the keybinding setup adds) |
| `summaryStyle` | `detailed` | `detailed`: the spoken summary covers status, what happened, checks and next steps in several short paragraphs. `short`: one to three sentences |
| `maxSpeakChars` | `4000` | Longest text sent to TTS (about four minutes of speech) |
| `askTimeoutSec` | `540` | How long an approval or question waits on the phone before falling back to VS Code |
| `audioMaxAgeMin` | `60` | Spoken replies older than this many minutes are deleted (checked every 5 minutes). `0` keeps them (still capped at the newest 50) |
| `comfyOutputDir` | `""` | Optional: your ComfyUI `output` folder. If set, the copies ComfyUI saves in its `voice-bridge` subfolder are cleaned up on the same schedule |
| `modeCycle` | `["default","acceptEdits","plan","auto"]` | Shift+Tab order of permission modes in VS Code |

## Troubleshooting

- **Message not typed into VS Code:** the PC must be unlocked with VS Code open. Check that `Ctrl+Shift+Alt+F9` focuses the Claude input when pressed by hand.
- **No sound on the phone:** tap 🔔 Test once after opening the page. Keep the page in the foreground; iOS pauses background pages.
- **`Audio failed: ...` in the list:** check ComfyUI is running at `comfyUrl` (and was restarted after installing the node).
- **Phone can't open the page:** turn on Tailscale on the phone and check `tailscale serve status` on the PC.

## Security notes

- The bridge can type into your PC, so keep the URL and token private. If they leak, delete `token` from `config.json` and run `npm run setup` again to get a new one.
- Use `tailscale serve`, never `tailscale funnel`: Funnel would put the bridge on the public internet.

## Development

```
npm test
```

## License

[MIT](LICENSE)
