"""Morning report: what popped, what flopped, and what to make next.

    python3 pipeline/report.py            # writes reports/<today>.md and prints it

Reads the video ids in history.json and fetches their public stats with the
YouTube Data API (needs the youtube.readonly scope; see get_refresh_token.py).
Standard library only. Read-only: it never changes anything on the channel.
"""
import json
import sys
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import date, datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from youtube import access_token  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
HISTORY = ROOT / "history.json"
REPORTS = ROOT / "reports"
VIDEOS_URL = "https://www.googleapis.com/youtube/v3/videos"


def fetch_stats(ids: list[str]) -> dict[str, dict]:
    token = access_token()
    out = {}
    for i in range(0, len(ids), 50):
        q = urllib.parse.urlencode({"part": "statistics,snippet,status",
                                    "id": ",".join(ids[i:i + 50])})
        req = urllib.request.Request(f"{VIDEOS_URL}?{q}",
                                     headers={"Authorization": f"Bearer {token}"})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                items = json.load(r).get("items", [])
        except urllib.error.HTTPError as e:
            detail = e.read().decode(errors="replace")
            if e.code == 403 and "insufficient" in detail.lower():
                raise SystemExit("Stats need the youtube.readonly scope. Run get_refresh_token.py "
                                 "again and update YT_REFRESH_TOKEN.")
            raise SystemExit(f"Stats request failed: {e.code} {detail}")
        for it in items:
            out[it["id"]] = it
    return out


def build_report(history: list[dict], stats: dict[str, dict]) -> str:
    now = datetime.now(timezone.utc)
    rows = []
    for h in history:
        it = stats.get(h.get("video_id", ""))
        if not it:
            continue
        if it["status"].get("privacyStatus") != "public":
            continue  # not live yet (still in its review window)
        s = it.get("statistics", {})
        published = datetime.fromisoformat(it["snippet"]["publishedAt"].replace("Z", "+00:00"))
        days = max((now - published).total_seconds() / 86400, 0.5)
        views = int(s.get("viewCount", 0))
        rows.append({
            "title": h["title"], "subgenre": h.get("subgenre", "?"),
            "hook": h.get("hook", ""), "days": days, "views": views,
            "likes": int(s.get("likeCount", 0)), "comments": int(s.get("commentCount", 0)),
            "per_day": views / days, "url": f"https://youtu.be/{h['video_id']}",
        })

    lines = [f"# Channel report, {date.today()}", ""]
    if not rows:
        lines += ["No public videos yet, so nothing to compare. Write today's story as usual."]
        return "\n".join(lines) + "\n"

    rows.sort(key=lambda r: r["per_day"], reverse=True)
    lines += ["Ranked by views per day since going public.", "",
              "| # | Title | Subgenre | Views/day | Views | Likes | Comments |",
              "|---|---|---|---|---|---|---|"]
    for i, r in enumerate(rows, 1):
        lines.append(f"| {i} | [{r['title']}]({r['url']}) | {r['subgenre']} | "
                     f"{r['per_day']:.0f} | {r['views']} | {r['likes']} | {r['comments']} |")

    if len(rows) >= 2:
        top, bottom = rows[: max(1, len(rows) // 3)], rows[-max(1, len(rows) // 3):]
        lines += ["", "## What popped"]
        lines += [f"- {r['title']} ({r['subgenre']}). Hook: \"{r['hook']}\"" for r in top]
        lines += ["", "## What flopped"]
        lines += [f"- {r['title']} ({r['subgenre']}). Hook: \"{r['hook']}\"" for r in bottom]

    by_sub = defaultdict(list)
    for r in rows:
        by_sub[r["subgenre"]].append(r["per_day"])
    ranked = sorted(by_sub.items(), key=lambda kv: sum(kv[1]) / len(kv[1]), reverse=True)
    lines += ["", "## Subgenres (average views per day)"]
    lines += [f"- {k}: {sum(v) / len(v):.0f} over {len(v)} video(s)" for k, v in ranked]

    lines += ["", "## What to make next"]
    best = ranked[0][0]
    tried = set(by_sub)
    lines.append(f"- Lean toward **{best}**, the best performer so far, but don't repeat its "
                 "premise. Reuse the style of the top hooks above.")
    lines.append("- Every few days, try a subgenre not yet on the list, to keep finding new winners"
                 + (f" (tried so far: {', '.join(sorted(tried))})." if tried else "."))
    if len(rows) < 5:
        lines.append("- Fewer than 5 public videos: treat these numbers as weak signals.")
    return "\n".join(lines) + "\n"


def main() -> None:
    history = json.loads(HISTORY.read_text()) if HISTORY.exists() else []
    ids = [h["video_id"] for h in history if h.get("video_id")]
    stats = fetch_stats(ids) if ids else {}
    text = build_report(history, stats)
    REPORTS.mkdir(exist_ok=True)
    path = REPORTS / f"{date.today()}.md"
    path.write_text(text)
    print(text)
    print(f"Saved {path.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
