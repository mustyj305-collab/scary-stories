# Scary Stories

Makes one original scary-story **YouTube Short** a day and uploads it:

1. A scheduled Claude session writes a new story (`stories/YYYY-MM-DD.json`, see `DAILY.md`).
2. `pipeline/tts.py` narrates it with Google Cloud Text-to-Speech.
3. `pipeline/render.py` renders a vertical 1080×1920 video: drifting fog,
   big word-by-word captions, an ambient drone, under 3 minutes.
4. `pipeline/youtube.py` uploads it as **private**, scheduled to go public
   6 hours later, marked as containing AI-generated content.
   You can review or cancel it in YouTube Studio in the meantime.
   Set `PUBLISH_HOUR_UTC` (0–23) to have it go public at a fixed best hour instead.
5. `pipeline/report.py` runs first each morning and writes `reports/<date>.md`:
   what popped, what flopped, which subgenres work, and what to make next.

Needs only Python 3 and ffmpeg. No Python packages.

## One-time setup

### Google Cloud
1. Create a project at console.cloud.google.com.
2. Turn on **YouTube Data API v3** and **Cloud Text-to-Speech API**.
3. **API key** (Credentials → Create credentials → API key), restricted to the
   Text-to-Speech API. It is saved as a network secret for
   `texttospeech.googleapis.com` in the cloud environment, sent in the
   `X-Goog-Api-Key` header.
4. **OAuth consent screen**: user type External, add yourself, then set the
   publishing status to **In production**. In "Testing" the login expires after 7 days.
5. **OAuth client** (Credentials → Create credentials → OAuth client ID →
   Desktop app). Download its JSON.

### Authorize your channel (on your own computer)
```bash
python3 get_refresh_token.py ~/Downloads/client_secret_XXXX.json
```
Sign in with the account that owns the channel. Choose the channel if asked,
and continue past the "unverified app" warning. That warning is about your own app.
Save the three printed values as environment variables in the cloud environment's
settings: `YT_CLIENT_ID`, `YT_CLIENT_SECRET` and `YT_REFRESH_TOKEN`.
Don't paste them into a chat.

## Running by hand
```bash
python3 pipeline/make_video.py stories/2026-12-20.json --no-upload               # render only
python3 pipeline/make_video.py stories/2026-12-20.json --test-voice --no-upload  # offline robot voice
python3 pipeline/make_video.py stories/2026-12-20.json                           # render + upload
python3 pipeline/report.py                                                       # morning report
```
Voice settings can be overridden with `TTS_VOICE` (default `en-US-Neural2-D`),
`TTS_RATE` and `TTS_PITCH`.
