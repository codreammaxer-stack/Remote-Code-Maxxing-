"""voice-bridge: a minimal local Kokoro text-to-speech node for ComfyUI.

Uses kokoro-onnx (no spaCy, works on Python 3.13). The model files are
downloaded into <ComfyUI models>/kokoro/ the first time the node runs.
"""
import hashlib
import os
import threading
import urllib.request

import numpy as np
import torch

import folder_paths

MODEL_URL = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/"
MODEL_FILE = "kokoro-v1.0.onnx"
VOICES_FILE = "voices-v1.0.bin"
SHA256 = {
    MODEL_FILE: "7d5df8ecf7d4b1878015a32686053fd0eebe2bc377234608764cc0ef3636a6c5",
    VOICES_FILE: "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d",
}
MODEL_DIR = os.path.join(folder_paths.models_dir, "kokoro")

# Shown before the voices file exists; replaced by the real list once downloaded.
DEFAULT_VOICES = [
    "af_heart", "af_bella", "af_nicole", "af_sarah", "af_sky",
    "am_adam", "am_michael", "am_puck",
    "bf_emma", "bf_isabella", "bm_george", "bm_lewis",
]
LANGUAGES = ["en-us", "en-gb", "es", "fr-fr", "it", "pt-br", "hi", "ja", "cmn"]

_model = None
_lock = threading.Lock()


def _download(name):
    path = os.path.join(MODEL_DIR, name)
    if not os.path.exists(path):
        os.makedirs(MODEL_DIR, exist_ok=True)
        print(f"[voice-bridge] downloading {name} ...")
        tmp = path + ".part"
        urllib.request.urlretrieve(MODEL_URL + name, tmp)
        digest = hashlib.sha256()
        with open(tmp, "rb") as f:
            for block in iter(lambda: f.read(1 << 20), b""):
                digest.update(block)
        if digest.hexdigest() != SHA256[name]:
            os.remove(tmp)
            raise RuntimeError(f"[voice-bridge] {name} failed its checksum; download refused")
        os.replace(tmp, path)
    return path


def _voices():
    path = os.path.join(MODEL_DIR, VOICES_FILE)
    if not os.path.exists(path):
        return DEFAULT_VOICES
    with np.load(path) as data:
        return sorted(data.files)


def _get_model():
    global _model
    with _lock:
        if _model is None:
            from kokoro_onnx import Kokoro

            _model = Kokoro(_download(MODEL_FILE), _download(VOICES_FILE))
        return _model


class VoiceBridgeKokoroTTS:
    CATEGORY = "audio/voice-bridge"
    FUNCTION = "speak"
    RETURN_TYPES = ("AUDIO",)
    DESCRIPTION = "Local text-to-speech with Kokoro (82M). Downloads the model on first run."

    @classmethod
    def INPUT_TYPES(cls):
        voices = _voices()
        return {
            "required": {
                "text": ("STRING", {"multiline": True, "default": "Hello! Voice bridge is working."}),
                "voice": (voices, {"default": "af_heart" if "af_heart" in voices else voices[0]}),
                "speed": ("FLOAT", {"default": 1.0, "min": 0.5, "max": 2.0, "step": 0.05}),
                "language": (LANGUAGES, {"default": "en-us"}),
            }
        }

    def speak(self, text, voice, speed, language):
        samples, sample_rate = _get_model().create(text.strip() or " ", voice=voice, speed=speed, lang=language)
        waveform = torch.from_numpy(np.asarray(samples, dtype=np.float32)).reshape(1, 1, -1)
        return ({"waveform": waveform, "sample_rate": sample_rate},)


NODE_CLASS_MAPPINGS = {"VoiceBridgeKokoroTTS": VoiceBridgeKokoroTTS}
NODE_DISPLAY_NAME_MAPPINGS = {"VoiceBridgeKokoroTTS": "Kokoro TTS (voice-bridge)"}
