"""Bake synchronized spectral controls for mine.m4a with NumPy and ffmpeg."""

from pathlib import Path
import subprocess

import numpy as np

root = Path(__file__).resolve().parents[1]
audio = subprocess.run(
    ["ffmpeg", "-v", "error", "-i", str(root / "public/media/mine.m4a"),
     "-ac", "1", "-ar", "24000", "-f", "f32le", "-"],
    capture_output=True, check=True, timeout=60,
)
samples = np.frombuffer(audio.stdout, dtype="<f4")
# Center a 2048-sample Hann window on each 20 ms cue, including time zero.
windows = np.lib.stride_tricks.sliding_window_view(np.pad(samples, 1024), 2048)[::480]
spectrum = np.abs(np.fft.rfft(windows * np.hanning(2048)))
hz = np.fft.rfftfreq(2048, d=1 / 24000)


def band(low: int, high: int) -> np.ndarray:
    return np.linalg.norm(spectrum[:, (hz >= low) & (hz < high)], axis=1)


def normalize(values: np.ndarray) -> np.ndarray:
    return np.clip(values / max(1e-6, np.quantile(values, 0.995)), 0, 1)


def attacks(values: np.ndarray) -> np.ndarray:
    return np.maximum(0, np.diff(values, axis=0, prepend=values[:1]))


low = normalize(band(32, 145))
voice = normalize(band(280, 2700))
air = normalize(band(5100, 11000))
flux = attacks(np.log1p(spectrum)).mean(axis=1)
hits = normalize(np.maximum(0, flux - np.convolve(flux, np.ones(13) / 13, mode="same")))
kick = normalize(attacks(low))
weight = np.convolve(low, np.ones(51) / 51, mode="same")
controls = np.stack([low, voice, air, hits, kick, weight], axis=1)
np.rint(controls * 255).astype(np.uint8).tofile(root / "src/score.bin")
