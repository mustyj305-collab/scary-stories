"""YouTube upload with the Data API v3, standard library only.

Reads YT_CLIENT_ID, YT_CLIENT_SECRET and YT_REFRESH_TOKEN from the environment
(saved by you in the cloud environment's settings; see README).
"""
import json
import os
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

TOKEN_URL = "https://oauth2.googleapis.com/token"
UPLOAD_URL = ("https://www.googleapis.com/upload/youtube/v3/videos"
              "?uploadType=resumable&part=snippet,status")


def access_token() -> str:
    missing = [k for k in ("YT_CLIENT_ID", "YT_CLIENT_SECRET", "YT_REFRESH_TOKEN")
               if not os.environ.get(k)]
    if missing:
        raise SystemExit(f"Missing environment variables: {', '.join(missing)}")
    data = urllib.parse.urlencode({
        "client_id": os.environ["YT_CLIENT_ID"],
        "client_secret": os.environ["YT_CLIENT_SECRET"],
        "refresh_token": os.environ["YT_REFRESH_TOKEN"],
        "grant_type": "refresh_token",
    }).encode()
    try:
        with urllib.request.urlopen(urllib.request.Request(TOKEN_URL, data=data), timeout=30) as r:
            return json.load(r)["access_token"]
    except urllib.error.HTTPError as e:
        detail = e.read().decode(errors="replace")
        if "invalid_grant" in detail:
            raise SystemExit("YouTube login expired or was revoked (invalid_grant). "
                             "Run get_refresh_token.py again and update YT_REFRESH_TOKEN.")
        raise SystemExit(f"Token refresh failed: {e.code} {detail}")


def publish_time(delay_hours: float, hour_utc: int | None = None) -> datetime:
    """When the video goes public: delay_hours from now, or, with hour_utc,
    the first hh:00 UTC that is at least delay_hours away (so the review window stays)."""
    earliest = datetime.now(timezone.utc) + timedelta(hours=delay_hours)
    if hour_utc is None:
        return earliest
    t = earliest.replace(hour=hour_utc, minute=0, second=0, microsecond=0)
    return t if t >= earliest else t + timedelta(days=1)


def upload(video: Path, story: dict, publish_delay_hours: float,
           publish_hour_utc: int | None = None) -> str:
    token = access_token()
    publish_at = publish_time(publish_delay_hours, publish_hour_utc) \
        .replace(microsecond=0).isoformat().replace("+00:00", "Z")
    description = story["description"]
    if "#shorts" not in description.lower():
        description += "\n\n#Shorts"
    metadata = {
        "snippet": {
            "title": story["title"][:100],
            "description": description[:4900],
            "tags": story.get("tags", [])[:15],
            "categoryId": "24",  # Entertainment
            "defaultLanguage": "en",
            "defaultAudioLanguage": "en",
        },
        "status": {
            "privacyStatus": "private",
            "publishAt": publish_at,          # goes public automatically at this time
            "selfDeclaredMadeForKids": False,
            "containsSyntheticMedia": True,   # AI-generated narration and story
        },
    }
    size = video.stat().st_size
    start = urllib.request.Request(UPLOAD_URL, data=json.dumps(metadata).encode(), headers={
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": "video/mp4",
        "X-Upload-Content-Length": str(size),
    })
    try:
        with urllib.request.urlopen(start, timeout=60) as r:
            session_url = r.headers["Location"]
        with video.open("rb") as f:
            put = urllib.request.Request(session_url, data=f, method="PUT", headers={
                "Authorization": f"Bearer {token}",
                "Content-Type": "video/mp4",
                "Content-Length": str(size),
            })
            with urllib.request.urlopen(put, timeout=1800) as r:
                video_id = json.load(r)["id"]
    except urllib.error.HTTPError as e:
        raise SystemExit(f"Upload failed: {e.code} {e.read().decode(errors='replace')}")
    print(f"Uploaded https://youtu.be/{video_id} (private, goes public at {publish_at})")

    return video_id
