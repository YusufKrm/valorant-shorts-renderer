# valorant-shorts-renderer

Renders 1080x1920 YouTube Shorts for a Turkish Valorant tutorial channel from raw gameplay and a JSON file, instead of editing each one by hand.

The video is described as data (which clip, which part, speed, freeze, zoom, caption, info cards) and the script builds it with ffmpeg and a canvas overlay.

## What it does

- Crops 16:9 gameplay to 9:16 with a focus point, optional zoom to hide the game HUD
- Punch-in zooms, slow motion ramps and freeze frames in ffmpeg
- Overlay drawn per frame with `@napi-rs/canvas` (title, gradients, captions, info cards) and composited with ffmpeg
- Word by word captions, max 3 words on screen, active word highlighted
- Info cards that pop in when their keyword appears in the caption
- Effects can be tied to a caption word (`at_word`) instead of a timestamp, so changing the text doesn't break the edit
- Writes an edit list (`edl.md`) with every cut/zoom/freeze/card time, which Gemini uses together with `review_prompt.md` to review the render

Example scene in `edit.json`:

```json
{
  "id": "S2",
  "clip": "peek1",
  "in": 12.4,
  "speed": 1.0,
  "caption": "Duvarı geniş açıyla peek'le",
  "punch": { "at_word": "geniş", "zoom": 1.06, "dur": 0.25 },
  "ramp": { "at_word": "peek'le", "speed": 0.5, "dur": 0.8 },
  "freeze": { "at": 1.6, "dur": 0.9, "zoom": 1.04 },
  "chips": [ { "at_word": "açıyla", "sub": "AÇI", "text": "Geniş" } ]
}
```

`render.mjs` is the first version with a Turkish voiceover. `tts.mjs` makes the voice with Edge TTS and gets word timings. Game terms are English, so it sends a phonetic spelling to TTS ("peek" -> "pik", "Vandal" -> "Vandıl") and maps it back so the captions keep the real word.

`fonts.mjs` converts Fontsource WOFF files to TTF for canvas. `fontsheet.mjs` and `layoutsheet.mjs` render comparison sheets I used to pick the font and layout.

## Usage

Needs Node.js and ffmpeg.

```bash
npm install
node fonts.mjs
node render_v2.mjs edit.json
node render_v2.mjs edit.json --still 3.5

node tts.mjs video.json
node render.mjs video.json
```

Gameplay, fonts and rendered videos are not in the repo.
