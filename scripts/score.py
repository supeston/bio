"""Bake synchronized spectral controls for cold-air.mp3 with NumPy and ffmpeg."""

from pathlib import Path
import subprocess

import numpy as np

root = Path(__file__).resolve().parents[1]


def decode(filename: str) -> np.ndarray:
    audio = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(root / "public/media" / filename),
         "-vn", "-ac", "1", "-ar", "24000", "-f", "f32le", "-"],
        capture_output=True, check=True, timeout=60,
    )
    return np.frombuffer(audio.stdout, dtype="<f4")


samples = decode("cold-air.mp3")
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
# A causal impulse response. The vertex shader samples earlier values for
# grains further from the light, so scrubbing also restores the wavefront.
impulse = np.maximum(kick * np.sqrt(low), hits * 0.68)
t = np.arange(25) / 50
spring = np.exp(-t * 10) * np.sin(t * 44)
wave = np.convolve(impulse, spring)[:len(low)]
controls = np.stack([low, voice, air, hits, kick, np.clip(wave * .4 + .5, 0, 1)], axis=1)
np.rint(controls * 255).astype(np.uint8).tofile(root / "src/score.bin")

# Only audio is decoded here. Video frames stay in the browser's GPU pipeline.
for reel in ("0831", "0829", "0811", "antigravity"):
    pcm = decode(f"{reel}.mp4")
    blocks = np.pad(pcm, (0, -len(pcm) % 480)).reshape(-1, 480)
    rms = np.sqrt(np.mean(blocks ** 2, axis=1))
    envelope = normalize(rms + 1.5 * attacks(rms))
    np.rint(envelope * 255).astype(np.uint8).tofile(root / f"src/{reel}.bin")

levels = np.array([np.sqrt(np.mean(chunk ** 2)) for chunk in np.array_split(samples, 52)])
print("Waveform:", (4 + 26 * (levels - levels.min()) / np.ptp(levels)).astype(int).tolist())
