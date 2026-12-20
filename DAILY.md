# Daily run instructions (read by the scheduled session)

Each day, make one new original scary story Short and upload it.

1. Read `history.json` (if it exists) and the files in `stories/` so the new story
   does not repeat a premise, setting, twist or title used before.
2. Write `stories/<today's date YYYY-MM-DD>.json` with:
   - `title`: 2–6 words, intriguing, no clickbait lies (max 100 characters).
   - `story`: a list of short paragraphs, **200–330 words in total**, so the Short
     stays under 3 minutes. The first sentence is the hook and must grab attention
     on its own. Simple spoken language, short sentences, first person works well.
     End on a sharp final line or twist.
   - `description`: one or two sentences teasing the story, then the line
     "This story and narration were made with AI tools.", then 3–5 hashtags.
   - `tags`: 6–10 tags.
   - `tint`: `"cold"` (blue-grey) or `"blood"` (red), to suit the story.
   Rules: entirely original (no retelling of existing creepypastas, films or books,
   no real people or real crimes), no gore beyond what YouTube allows for
   general audiences, nothing sexual, nothing aimed at children.
   Vary the subgenre across days: haunting, folk horror, cosmic, technology,
   wilderness, small-town, psychological, creature, "rules" stories, and so on.
3. Run `python3 pipeline/make_video.py stories/<date>.json`.
   It narrates with Google Text-to-Speech, renders the vertical video and uploads it
   as private, scheduled to go public 6 hours later.
   If the video is too long, shorten the story and run it again.
4. Commit the story and `history.json` and push to the main branch.
5. If anything fails (missing credentials, an expired YouTube login, an API error),
   do not invent a workaround: stop and report the exact error in your final message.
