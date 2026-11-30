# iOS-style Trim for IINA — Design

Date: 2026-11-30
Status: draft, awaiting approval (builder check done, user answers folded in)

## Intent

An IINA plugin that trims the video you're watching the way the iOS Photos app
does: a filmstrip of thumbnails with two yellow handles that you drag to choose
the start and end, the video showing the exact frame under your finger, and a
Save button.

**Why:** the user already has a trim plugin (Clip Export: mark start/end with
Option+S, then export) and finds it unfriendly. It has nothing to look at, and
you have to remember shortcuts. This plugin should be something you can use
without instructions.

## Goals

- Open a trim bar over the bottom of the current video from a menu item or a
  shortcut.
- The bar shows a filmstrip covering the whole video, with draggable start/end
  handles, a dimmed area outside the selection, and a playhead.
- Dragging a handle pauses playback and seeks the video to that exact frame, so
  you can see where you're cutting.
- Clicking or dragging inside the strip moves the playhead (scrubbing).
- A play/pause button plays only the selected range and stops at the end
  handle (same as iOS).
- Start time, end time, and the selected length are shown while you work.
- **Save** writes the trimmed clip as a new file. Progress shows in the bar,
  and when it finishes, an OSD message says where the file went.
- **Cancel** (✕ button or Esc) closes the bar with no changes.

## Non-goals (v1)

- Overwriting the original file (iOS "Trim Original"). Saving always creates a
  new file.
- Multiple segments, cropping, rotation, speed, filters.
- Network streams or URLs. Only local files are trimmed. Otherwise the menu
  item is disabled or shows a message.
- Audio-only files. Nice to have, not required.
- **Zoom while holding a handle still** (the iOS fine-adjust). The user wants
  it, but in a later phase. v1 must not make it hard to add: keep the
  time-to-pixel mapping in one place, and don't assume the strip always shows
  the whole video.
- Keeping chapters in the trimmed file (the user is fine dropping them).

## Anti-goals (a failure even if it works)

- Needing to memorize keyboard shortcuts to trim.
- Ever modifying or deleting the original file.
- Handles that lag, jump, or are hard to grab.
- Saving silently with no feedback about where the file went.

## Constraints

- IINA 1.4.1 (installed). The plugin is a JavaScript `.iinaplugin`.
- IINA plugins can't write video files on their own. Exporting needs ffmpeg,
  called through `utils.exec`. ffmpeg is at `/opt/homebrew/bin/ffmpeg` on this
  machine. Look it up in PATH, `/opt/homebrew/bin`, and `/usr/local/bin`. If
  it's missing, show a clear alert explaining how to install it
  (`brew install ffmpeg`).
- Permissions: `video-overlay`, `file-system`, `show-osd`, plus `show-alert`
  if alerts are used.
- IINA can't give plugins its own thumbnails, so the plugin generates the
  filmstrip frames with ffmpeg.

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Clickable HTML overlay over the bottom of the video | Closest to iOS, and you trim the video you're watching. Risk: it overlaps IINA's own controls (the OSC), and plugins can't hide or measure the OSC. |
| B | Tab in IINA's sidebar | Most robust, but only ~300px wide. A cramped strip with fiddly handles defeats the purpose. |
| C | Separate trim window | Plenty of room, but it plays a second copy of the video and feels like leaving IINA. |

The user picked **A**.

## How it works (decided)

- **UI:** `overlay.loadFile("ui/trim.html")` and `overlay.setClickable(true)`
  while the bar is open, with `data-clickable` on the interactive elements.
  `setClickable(false)` and `overlay.hide()` on close. The plugin script and
  the overlay talk through `overlay.postMessage` / `overlay.onMessage`
  (`iina.postMessage` / `iina.onMessage` inside the webview).
- **Look:** follows iOS. Rounded filmstrip with thick yellow (#FFCC00)
  start/end handles joined by yellow top and bottom borders, a white playhead
  line, and dimmed frames outside the selection. Cancel on the left, Save on
  the right, and play/pause beside the strip. The bar floats above the bottom
  edge so it clears IINA's control bar as far as possible.
- **Seeking:** while dragging, throttle seeks (about one per animation frame)
  and use precise seeking (`mpv.command("seek", [t, "absolute+exact"])`, with
  keyframe seeking as a fallback if exact is too slow). Pause on handle grab.
- **Range playback:** play from the playhead, or from the start handle if the
  playhead is outside the range. Watch `time-pos` and pause when it reaches the
  end handle.
- **Thumbnails:** on open, extract about 10–14 frames evenly spaced across the
  duration with ffmpeg into a temporary folder. Use fast seeks and small frames
  (about 160px tall JPEG). Show a placeholder strip until they arrive. Cache
  them per file for the session.
- **Inputs:** any local file IINA can play (MP4, MOV, MKV, WebM, AVI, …).
- **What the trimmed file keeps (user's decision):** everything the original
  has, except chapters. That means every video, audio and subtitle stream,
  attachments such as MKV fonts, and global and per-stream metadata (language
  tags, titles, default/forced flags, rotation). In ffmpeg terms that's roughly
  `-map 0 -map_metadata 0 -map_chapters -1`. Streams ffmpeg can't remux, such
  as some iPhone `.mov` timed-metadata tracks, may be dropped, but they must
  never make the export fail. The builder verifies this with a real iPhone
  clip. *Known loss (builder's call):* in precise mode, for MKV/WebM-style
  files, a subtitle line that is already on screen at the start handle is
  dropped. The alternative was audio out of sync by up to a few seconds.
- **Save mode:** frame-accurate by default, matching iOS. Only the video stream
  is re-encoded, with the hardware encoder (`h264_videotoolbox`, or
  `hevc_videotoolbox` when the source is HEVC), at a high quality setting.
  Audio and subtitle streams are copied untouched. *Builder's call:* 10-bit or
  HDR sources are encoded as HEVC Main10, keeping their colour information.
  Other codecs (VP9, AV1, MPEG-4…) are re-encoded as HEVC. The output keeps the
  original container. When that container can't hold the result (`.webm`,
  `.avi`, …), the output is `.mkv`, because it can carry every stream type, so
  nothing is lost. A plugin preference switches to **Fast (lossless)**: every
  stream is copied, which is instant, but the start snaps to the nearest
  keyframe.
- **Output:** saved next to the original as `<name> (trimmed).<ext>`, with
  ` 2`, ` 3`… added if the name is taken. If the folder isn't writable, fall
  back to `~/Movies`. The OSD says "Saved to <name>". The original is never
  touched.
- **Entry point:** menu item "Trim…" under the Plugin menu, with a shortcut
  (default `Meta+t`, unless that conflicts with an IINA binding, in which case
  the builder picks another). Running it again while open closes the bar.

## Risks to verify first (before building the full UI)

These are undocumented in IINA's API, so a small throwaway test settles each
one:

1. Whether pointer drags in a clickable overlay keep reporting moves when the
   cursor leaves the handle element (needed for smooth handle dragging).
2. Whether the overlay webview can load generated thumbnail images from disk.
   Fallback: send them as base64 data URIs over `postMessage`.
3. How the overlay stacks against IINA's control bar, and where the bar has to
   sit to stay clear of it.
4. Whether `absolute+exact` seeking is responsive enough while dragging.

*Builder's call:* if (1) or (3) fails, stop after the tests and ask the user
before building more. Don't switch to the sidebar or a separate window on our
own. The bar has to work with IINA's default control-bar layout, without asking
the user to change any IINA settings.

## Left to the builder

- Exact sizes, spacing, and animation details, following the iOS look above.
- The ffmpeg quality settings and thumbnail count.
- How the code is split into files, and whether to use a build step (prefer
  none: plain JS).
- Minimum selection length (something sensible, like 0.1s).
- Test approach for pure logic (time formatting, range clamping, output naming,
  ffmpeg argument building).
