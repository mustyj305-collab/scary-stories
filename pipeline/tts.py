"""Narration: turns a story into one audio track plus caption timings.

Google Cloud Text-to-Speech is the real voice. The API key is never in this
code: the cloud environment's network proxy adds it to requests sent to
texttospeech.googleapis.com, so we send a placeholder key that it replaces.
`--test-voice` uses the offline espeak-ng voice instead, for local testing only.
"""
import base64
import json
import os
import re
import subprocess
import urllib.request
from pathlib import Path

TTS_URL = "https://texttospeech.googleapis.com/v1/text:synthesize"
DEFAULT_VOICE = os.environ.get("TTS_VOICE", "en-US-Neural2-D")  # deep male voice
SPEAKING_RATE = float(os.environ.get("TTS_RATE", "1.0"))
PITCH = float(os.environ.get("TTS_PITCH", "-3.0"))
SENTENCE_GAP = 0.25   # seconds of silence after each sentence
PARAGRAPH_GAP = 0.5   # extra silence after each paragraph


def split_sentences(paragraph: str) -> list[str]:
    parts = re.split(r'(?<=[.!?…])["”’)]*\s+', paragraph.strip())
    return [p.strip() for p in parts if p.strip()]


def _google_tts(text: str, out_wav: Path) -> None:
    body = {
        "input": {"text": text},
        "voice": {"languageCode": DEFAULT_VOICE[:5], "name": DEFAULT_VOICE},
        "audioConfig": {
            "audioEncoding": "LINEAR16",
            "sampleRateHertz": 24000,
            "speakingRate": SPEAKING_RATE,
            "pitch": PITCH,
        },
    }
    req = urllib.request.Request(
        TTS_URL,
        data=json.dumps(body).encode(),
        headers={
            "Content-Type": "application/json",
            # Placeholder: the environment's network secret replaces it.
            "X-Goog-Api-Key": os.environ.get("GOOGLE_TTS_KEY", "placeholder-key-replaced-by-proxy"),
        },
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        audio = base64.b64decode(json.load(resp)["audioContent"])
    out_wav.write_bytes(audio)  # LINEAR16 responses include a WAV header


def _espeak_tts(text: str, out_wav: Path) -> None:
    subprocess.run(["espeak-ng", "-v", "en-us", "-s", "150", "-p", "30",
                    "-w", str(out_wav), text], check=True)


def duration(path: Path) -> float:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration",
         "-of", "default=nw=1:nk=1", str(path)],
        capture_output=True, text=True, check=True)
    return float(out.stdout.strip())


def narrate(story: dict, workdir: Path, test_voice: bool = False) -> tuple[Path, list[dict]]:
    """Returns (narration.wav, captions) where captions are {start, end, text}."""
    workdir.mkdir(parents=True, exist_ok=True)
    synth = _espeak_tts if test_voice else _google_tts
    pieces, captions, t = [], [], 0.0
    # The title is read first, then the story.
    paragraphs = [story["title"] + "."] + story["story"]
    n = 0
    for p_index, paragraph in enumerate(paragraphs):
        sentences = split_sentences(paragraph)
        for s_index, sentence in enumerate(sentences):
            wav = workdir / f"s{n:04d}.wav"
            synth(sentence, wav)
            d = duration(wav)
            gap = SENTENCE_GAP + (PARAGRAPH_GAP if s_index == len(sentences) - 1 else 0)
            if p_index == 0:
                gap += 0.4  # short pause after the title
            captions.append({"start": t, "end": t + d, "text": sentence})
            pieces.append((wav, gap))
            t += d + gap
            n += 1

    # Join every sentence with its silence, resampled to one format.
    inputs, filters = [], []
    for i, (wav, gap) in enumerate(pieces):
        inputs += ["-i", str(wav)]
        filters.append(f"[{i}:a]aresample=24000,aformat=sample_fmts=s16:channel_layouts=mono,"
                       f"apad=pad_dur={gap}[a{i}]")
    concat = "".join(f"[a{i}]" for i in range(len(pieces)))
    filters.append(f"{concat}concat=n={len(pieces)}:v=0:a=1[out]")
    script = workdir / "concat_filter.txt"
    script.write_text(";\n".join(filters))
    narration = workdir / "narration.wav"
    subprocess.run(["ffmpeg", "-y", "-v", "error", *inputs,
                    "-filter_complex_script", str(script), "-map", "[out]",
                    str(narration)], check=True)
    return narration, captions
