# Trim for IINA

Trim videos in [IINA](https://iina.io) the way you do on an iPhone. Press **⌘T** and a
filmstrip appears over the video. Drag the yellow handles to choose the start and the
end, watch the exact frame as you drag, then hit **Save**. You get a new file next to
the original, and the original is never touched.

```
┌──────────────────────────────────────────────────────────┐
│                                                          │
│                     (your video)                         │
│                                                          │
│              0:12.4 – 0:31.0 · 0:18.6                    │
│   ✕  ▶  ▐‹▓▓▓▓▓▓▓▓▓▓▓▓│▓▓▓▓▓▓▓▓▓▓▓▓▓›▌░░░░░░░░   Save     │
└──────────────────────────────────────────────────────────┘
```

## Features

- **iOS-style filmstrip** with draggable yellow start and end handles. Everything
  outside the selection is dimmed.
- **Frame-accurate preview.** While you drag a handle, the video jumps to the exact
  frame under it.
- **Scrub and play the selection.** Click or drag inside the strip to move the
  playhead. ▶ plays only the selected part and stops at the end handle.
- **Keeps everything.** The trimmed file keeps every video, audio and subtitle track,
  language tags, embedded fonts (MKV) and metadata. Only chapters are dropped.
- **HDR stays HDR.** 10-bit, HDR10 and HLG videos (including iPhone footage) are kept
  in 10-bit HEVC with their colour information.
- **Never overwrites anything.** Saves as `name (trimmed).ext`, then
  `name (trimmed) 2.ext`, and so on.
- **Two save modes:**
  - *Precise* (default): cuts exactly where the handles are. Only the video is
    re-encoded, using your Mac's hardware encoder. Audio and subtitles are copied
    untouched.
  - *Fast*: instant and lossless, but the start snaps to the nearest keyframe, so the
    clip may begin slightly earlier.

## Requirements

- macOS with **IINA 1.4.1** or later.
- **ffmpeg**, which the plugin uses to read frames and save clips. Install it with
  [Homebrew](https://brew.sh):

  ```bash
  brew install ffmpeg
  ```

  The plugin looks for ffmpeg in `/opt/homebrew/bin` and `/usr/local/bin`.

## Installation

### From GitHub (in IINA)

1. Open **IINA ▸ Settings ▸ Plugins**.
2. Click **Install from GitHub…** and enter `AkdM/iina-trim`.
3. Enable **Trim** in the plugin list.

### Manually

```bash
git clone https://github.com/AkdM/iina-trim.git
```

```bash
/Applications/IINA.app/Contents/MacOS/iina-plugin pack iina-trim
```

Double-click the resulting `.iinaplgz` file to install it.

## Usage

| Action | How |
|---|---|
| Open or close the trim bar | **⌘T**, or **Plugin ▸ Trim…** |
| Choose the start or end | Drag the yellow handles |
| Move the playhead | Click or drag inside the filmstrip |
| Play the selection | ▶ (stops at the end handle) |
| Save the clip | **Save** |
| Cancel | **✕** or **Esc** |

While saving, the Save button fills up to show progress. When the save is done, the
bar closes and IINA shows *Saved to …* at the top of the video. You can close the bar
during a long save and it carries on in the background.

**Where files go:** next to the original. If that folder can't be written to (for
example a read-only volume), the clip goes to `~/Movies` instead.

**Formats:** anything IINA can play from a local file (MP4, MOV, MKV, WebM, AVI, …).
In Precise mode, MP4, M4V, MOV and MKV keep their format. Other formats, such as WebM
and AVI, are saved as MKV so no track is lost. Fast mode always keeps the original
format.

### Settings

**IINA ▸ Settings ▸ Plugins ▸ Trim** lets you choose between **Precise** and **Fast**
saving.

## Limitations

- Only local files can be trimmed, not streams or URLs.
- Chapters aren't kept in the trimmed file.
- In Precise mode, for MKV and WebM files, a subtitle line that's already on screen at
  the start handle is dropped from the clip.
- No zoom yet. On very long videos, picking an exact frame takes a steady hand.
  Holding a handle still to zoom in, as on iOS, is planned.

## Development

The plugin is plain JavaScript with no build step.

| Path | What it does |
|---|---|
| `main.js` | Plugin entry: menu item, player control, thumbnails, saving |
| `ui/` | The trim bar overlay (HTML, CSS, JS) |
| `lib/` | Pure logic: time/position maths, ffprobe parsing, ffmpeg arguments, file naming |
| `prefs.html` | The settings page |
| `tests/` | Unit and integration tests (Node's built-in test runner) |

Link your checkout into IINA as a development plugin, then restart IINA:

```bash
/Applications/IINA.app/Contents/MacOS/iina-plugin link .
```

Run the tests. The integration tests run real ffmpeg on sample videos, which you
generate once:

```bash
./scripts/make-fixtures.sh
```

```bash
npm test
```

To work on the trim bar without IINA, serve the repo and open
`ui/trim.html?mock`. A fake player stands in for IINA:

```bash
python3 -m http.server 8765
```

Then open <http://localhost:8765/ui/trim.html?mock>. Add `&fail` to the URL to
simulate a failed save.

### IINA quirks worth knowing

- The overlay page must be loaded once per window. Message listeners only work after
  IINA fires `iina.plugin-overlay-loaded`, and `overlay.show()` is ignored before
  that.
- IINA sends a click to the overlay only when the element directly under the cursor
  has `data-clickable`. Decorative children need `pointer-events: none`.
- The overlay can't load local image files, so thumbnails are sent as `data:` URIs.
- Text sent to the overlay must not contain `` ` `` or `${`. File names are
  URI-encoded.
- Call IINA's API methods on their object (`utils.fileInPath(p)`). Passing them around
  unbound throws.
