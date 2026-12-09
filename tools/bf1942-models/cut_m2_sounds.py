#!/usr/bin/env python3
"""Cut the M2 flamethrower's sounds out of two CC0 recordings
(features/m2-flamethrower/README.md, "Sound").

    python3 cut_m2_sounds.py BURSTS.wav GAS.wav OUT_DIR

BURSTS.wav: freesound 395039 (two long flamethrower bursts, 48 kHz mono).
GAS.wav:    freesound 256511 (a gas hiss loop, 96 kHz stereo).

Writes, as mono 48 kHz mp3 (`m2-flame-sound.js` plays them):
  gas-hiss.mp3     the valve's hiss before the stream lights
  flame-start.mp3  the stream catching, ending in a fade the loop takes over
  flame-loop.mp3   the steady roar, seamless between `LOOP_PAD` and its end
                   less `LOOP_PAD` (padded so an mp3 decoder's offset never
                   reaches the seam)
  flame-end.mp3    the stream dying away, fading in over the loop's fade-out
"""
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

import numpy as np

RATE = 48000
LOOP_PAD = 0.1      # s of the loop's own wrap on each side of it
XFADE = 0.15        # s the start, loop and end overlap at runtime


def read(path: Path) -> np.ndarray:
    with wave.open(str(path)) as w:
        n, ch, sw, sr = w.getnframes(), w.getnchannels(), w.getsampwidth(), w.getframerate()
        raw = w.readframes(n)
    if sw == 3:
        b = np.frombuffer(raw, np.uint8).reshape(-1, 3).astype(np.int32)
        x = b[:, 0] | (b[:, 1] << 8) | (b[:, 2] << 16)
        x = np.where(x >= 1 << 23, x - (1 << 24), x) / float(1 << 23)
    else:
        dt = {2: np.int16, 4: np.int32}[sw]
        x = np.frombuffer(raw, dt).astype(np.float64) / np.iinfo(dt).max
    x = x.reshape(-1, ch).mean(axis=1)
    if sr != RATE:
        t = np.arange(int(len(x) * RATE / sr)) * sr / RATE
        x = np.interp(t, np.arange(len(x)), x)
    return x


def s(t: float) -> int:
    return int(round(t * RATE))


def fade(x: np.ndarray, fin: float = 0.0, fout: float = 0.0) -> np.ndarray:
    x = x.copy()
    if fin > 0:
        n = s(fin)
        x[:n] *= np.sin(np.linspace(0, np.pi / 2, n)) ** 2
    if fout > 0:
        n = s(fout)
        x[-n:] *= np.cos(np.linspace(0, np.pi / 2, n)) ** 2
    return x


def seamless(x: np.ndarray, a: float, b: float, over: float = 0.3) -> np.ndarray:
    """x[a:b] whose end runs on into its start: its first `over` s are
    crossfaded (equal power) with what follows b."""
    seg = x[s(a):s(b) + s(over)]
    n, o = s(b) - s(a), s(over)
    out = seg[:n].copy()
    w = np.linspace(0, np.pi / 2, o)
    out[:o] = seg[:o] * np.sin(w) + seg[n:n + o] * np.cos(w)
    return out


def write_mp3(x: np.ndarray, dest: Path, peak: float) -> None:
    x = x / max(1e-9, np.abs(x).max()) * peak
    with tempfile.TemporaryDirectory() as tmp:
        wav = Path(tmp) / 'a.wav'
        with wave.open(str(wav), 'wb') as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(RATE)
            w.writeframes((np.clip(x, -1, 1) * 32767).astype(np.int16).tobytes())
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(wav), '-codec:a', 'libmp3lame',
                        '-q:a', '3', str(dest)], check=True)


def main(argv: list[str]) -> int:
    if len(argv) != 4:
        print(__doc__)
        return 2
    bursts, gas, out = read(Path(argv[1])), read(Path(argv[2])), Path(argv[3])
    out.mkdir(parents=True, exist_ok=True)
    # The bursts by their loudness (0.1 s windows): the first lights at 1.8 s
    # and holds -22 to -27 dB to 13.0 s; the second runs 14.2 to 27.6 s,
    # dying away over its last second and a half.
    loop = seamless(bursts, 4.0, 10.0)
    p = s(LOOP_PAD)
    loop = np.concatenate([loop[-p:], loop, loop[:p]])
    # One level for the three stream clips, so the joins do not jump.
    level = 0.9 / np.abs(bursts[s(1.8):s(28.0)]).max()
    for name, clip in (('flame-start', fade(bursts[s(1.85):s(4.0) + s(XFADE)], 0.01, XFADE)),
                       ('flame-loop', loop),
                       ('flame-end', fade(bursts[s(25.9):s(28.0)], XFADE, 0.05))):
        write_mp3(clip * level, out / f'{name}.mp3', np.abs(clip * level).max())
    write_mp3(fade(gas[s(2.0):s(3.2)], 0.04, 0.2), out / 'gas-hiss.mp3', 0.6)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
