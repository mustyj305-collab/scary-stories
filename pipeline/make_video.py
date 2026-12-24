"""Daily run: story JSON -> narration -> vertical Short -> YouTube (scheduled).

    python3 pipeline/make_video.py stories/2026-12-20.json            # render + upload
    python3 pipeline/make_video.py stories/X.json --no-upload         # render only
    python3 pipeline/make_video.py stories/X.json --test-voice --no-upload
"""
import argparse
import hashlib
import json
import os
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from render import render_video  # noqa: E402
from tts import narrate  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
HISTORY = ROOT / "history.json"
REQUIRED = ("title", "description", "tags", "story")


def validate(story: dict) -> None:
    missing = [k for k in REQUIRED if not story.get(k)]
    if missing:
        raise SystemExit(f"Story is missing: {', '.join(missing)}")
    words = sum(len(p.split()) for p in story["story"])
    if not 120 <= words <= 400:
        raise SystemExit(f"Story has {words} words; aim for 200-360 (a 1.5-2.5 minute Short).")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("story", type=Path)
    ap.add_argument("--no-upload", action="store_true")
    ap.add_argument("--test-voice", action="store_true", help="offline espeak voice, for testing")
    ap.add_argument("--publish-delay-hours", type=float, default=6.0)
    ap.add_argument("--publish-hour-utc", type=int,
                    default=int(os.environ["PUBLISH_HOUR_UTC"]) if os.environ.get("PUBLISH_HOUR_UTC") else None,
                    help="go public at this hour (UTC, 0-23), at least the delay from now; "
                         "default: env PUBLISH_HOUR_UTC, else just the delay")
    args = ap.parse_args()

    story = json.loads(args.story.read_text())
    validate(story)
    slug = args.story.stem
    work = ROOT / "output" / slug
    work.mkdir(parents=True, exist_ok=True)
    seed = int(hashlib.sha1(slug.encode()).hexdigest(), 16) % 10000

    print("Narrating...")
    narration, captions = narrate(story, work / "audio", test_voice=args.test_voice)
    print("Rendering video...")
    video = render_video(narration, captions, story, work, work / f"{slug}.mp4", seed=seed)
    print(f"Video: {video}")

    if args.no_upload:
        return
    from youtube import upload
    video_id = upload(video, story, args.publish_delay_hours, args.publish_hour_utc)
    history = json.loads(HISTORY.read_text()) if HISTORY.exists() else []
    history.append({"date": str(date.today()), "file": args.story.name,
                    "title": story["title"], "subgenre": story.get("subgenre", ""),
                    "hook": story["story"][0], "video_id": video_id})
    HISTORY.write_text(json.dumps(history, indent=2) + "\n")


if __name__ == "__main__":
    main()
