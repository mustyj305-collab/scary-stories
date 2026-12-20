"""Vertical Shorts video: drifting fog, big word-group captions, ambient drone, narration."""
import subprocess
from pathlib import Path

W, H, FPS = 1080, 1920, 30
FONT = "DejaVu Serif"
LEAD_IN = 0.3   # Shorts need to start talking almost immediately
TAIL = 1.5
MAX_SECONDS = 179  # YouTube treats vertical videos up to 3 minutes as Shorts
WORDS_PER_CAPTION = 4


def _run(args: list[str]) -> None:
    subprocess.run(["ffmpeg", "-y", "-v", "error", *args], check=True)


def make_fog_texture(path: Path, seed: int) -> None:
    """A wide image of soft blobs (coarse noise scaled up); the video pans across it like drifting fog."""
    fw = W * 2
    _run(["-f", "lavfi", "-i", f"color=c=gray:s={fw // 50}x{H // 50}:d=1",
          "-f", "lavfi", "-i", f"color=c=gray:s={fw // 14}x{H // 14}:d=1",
          "-filter_complex",
          f"[0:v]noise=alls=100:allf=u:all_seed={seed},scale={fw}:{H}:flags=bicubic,gblur=sigma=30[a];"
          f"[1:v]noise=alls=100:allf=u:all_seed={seed + 99},scale={fw}:{H}:flags=bicubic,gblur=sigma=12[b];"
          f"[a][b]blend=all_mode=average:all_opacity=0.3,eq=contrast=1.8,format=rgb24",
          "-frames:v", "1", str(path)])


def _ass_time(t: float) -> str:
    h, rem = divmod(max(t, 0), 3600)
    m, s = divmod(rem, 60)
    return f"{int(h)}:{int(m):02d}:{s:05.2f}"


def _ass_escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace("{", "(").replace("}", ")").replace("\n", " ")


def word_groups(caption: dict) -> list[dict]:
    """Split a sentence into short chunks, timed by their share of its letters."""
    words = caption["text"].split()
    groups = [" ".join(words[i:i + WORDS_PER_CAPTION])
              for i in range(0, len(words), WORDS_PER_CAPTION)]
    if len(groups) > 1 and " " not in groups[-1]:
        last = groups.pop()
        groups[-1] = groups[-1] + " " + last  # no single-word leftovers
    total = sum(len(g) for g in groups) or 1
    t, span, out = caption["start"], caption["end"] - caption["start"], []
    for g in groups:
        d = span * len(g) / total
        out.append({"start": t, "end": t + d, "text": g})
        t += d
    return out


def write_subtitles(captions: list[dict], title: str, path: Path) -> None:
    header = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {W}
PlayResY: {H}
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Caption,{FONT},92,&H00F0F0F0,&H00FFFFFF,&H00000000,&H96000000,1,0,0,0,100,100,1,0,1,6,5,5,80,80,0,1
Style: Title,{FONT},104,&H002A2AD8,&H00FFFFFF,&H00000000,&H96000000,1,0,0,0,100,100,3,0,1,6,8,8,70,70,300,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    first, rest = captions[0], captions[1:]
    # The title stays at the top while it is read and fades after the first lines.
    lines = [f"Dialogue: 0,{_ass_time(0)},{_ass_time(LEAD_IN + first['end'] + 4.0)},"
             f"Title,,0,0,0,,{{\\fad(300,800)}}{_ass_escape(title)}"]
    for c in rest:
        for g in word_groups(c):
            # Small pop-in scale on each chunk.
            lines.append(f"Dialogue: 0,{_ass_time(LEAD_IN + g['start'])},"
                         f"{_ass_time(LEAD_IN + g['end'])},Caption,,0,0,0,,"
                         f"{{\\fscx88\\fscy88\\t(0,90,\\fscx100\\fscy100)}}{_ass_escape(g['text'])}")
    path.write_text(header + "\n".join(lines) + "\n", encoding="utf-8")


def render_video(narration: Path, captions: list[dict], story: dict, workdir: Path,
                 out_path: Path, seed: int = 7) -> Path:
    from tts import duration
    total = LEAD_IN + duration(narration) + TAIL
    if total > MAX_SECONDS:
        raise SystemExit(f"Narration makes the video {total:.0f}s long; Shorts must be under "
                         f"{MAX_SECONDS}s. Shorten the story.")
    fog_a, fog_b = workdir / "fog_a.png", workdir / "fog_b.png"
    make_fog_texture(fog_a, seed)
    make_fog_texture(fog_b, seed + 1)
    subs = workdir / "captions.ass"
    write_subtitles(captions, story["title"], subs)
    tint = story.get("tint", "cold")  # cold (blue-grey) or blood (red)
    color = ("colorchannelmixer=rr=0.55:gg=0.6:bb=0.75" if tint == "cold"
             else "colorchannelmixer=rr=0.75:gg=0.35:bb=0.35")

    video = (
        # Two fog layers drifting at different speeds and directions.
        f"[0:v]loop=-1:1:0,fps={FPS},crop={W}:{H}:x='(iw-ow)/2*(1+sin(2*PI*t/60))':y=0,"
        f"format=gbrp[fa];"
        f"[1:v]loop=-1:1:0,fps={FPS},crop={W}:{H}:x='(iw-ow)/2*(1-cos(2*PI*t/40))':y=0,"
        f"format=gbrp[fb];"
        f"[fa][fb]blend=all_mode=average,"
        f"eq=brightness=-0.1:contrast=1.5:saturation=0,{color},"
        # Slow 'breathing' of the light, plus film grain and a dark vignette.
        f"eq=brightness='-0.04+0.03*sin(2*PI*t/7)':eval=frame,"
        f"noise=alls=5:allf=t,vignette=angle=PI/3.2,"
        f"subtitles={subs}:fontsdir=/usr/share/fonts/truetype/dejavu,"
        f"fade=t=out:st={total - 1.2:.2f}:d=1.2,format=yuv420p[v]"
    )
    audio = (
        # Low wind/rumble bed and a quiet detuned drone under the voice.
        f"anoisesrc=color=brown:amplitude=0.5:seed={seed}:d={total:.2f},lowpass=f=260,"
        f"volume=0.22,tremolo=f=0.15:d=0.6[wind];"
        f"sine=f=55:d={total:.2f},volume=0.05[d1];"
        f"sine=f=55.7:d={total:.2f},volume=0.05[d2];"
        f"[2:a]aresample=48000,adelay={int(LEAD_IN * 1000)}:all=1,apad,volume=1.6[voice];"
        f"[wind][d1][d2][voice]amix=inputs=4:duration=first:normalize=0,"
        f"afade=t=out:st={total - 1.5:.2f}:d=1.5,"
        f"loudnorm=I=-14:TP=-1.5:LRA=11[a]"
    )
    script = workdir / "render_filter.txt"
    script.write_text(video + ";\n" + audio)
    _run(["-loop", "1", "-i", str(fog_a), "-loop", "1", "-i", str(fog_b), "-i", str(narration),
          "-filter_complex_script", str(script), "-map", "[v]", "-map", "[a]",
          "-t", f"{total:.2f}", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-maxrate", "8M", "-bufsize", "16M",
          "-r", str(FPS), "-c:a", "aac", "-b:a", "192k",
          "-movflags", "+faststart", str(out_path)])
    return out_path
