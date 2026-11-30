# Overlay spike results (IINA 1.4.1), 2026-11-30

Run by the user on a 60 s 1280×720 H.264 test clip. Evidence came from a
file log written by the spike.

| Question | Result | Decision for later tasks |
|---|---|---|
| `require("./lib/x.js")` in main.js | Works (`module.exports`) | Load libs with `require` |
| Drag tracking outside the handle | Works with `setPointerCapture`: 236 moves outside the handle were tracked | Handles use pointer capture |
| Thumbnail from a `file://` path in `@tmp` | **Fails** (the webview only reads inside the plugin root) | Send thumbnails as `data:image/jpeg;base64,…` (via `/usr/bin/base64 -i`) |
| Thumbnail as a data URI | Works | ↑ |
| Exact seek while dragging | About 45–59 seeks/s, and the video follows | Use `absolute+exact` while dragging |
| Bar position vs IINA's control bar | No overlap at `bottom: 80px`, windowed or fullscreen | Bar bottom offset 80 px |
| Esc | `iina.input.onKeyDown("ESC", cb)` returning true catches it | Use that, returning false when the bar is closed |
| ⌘T (`Meta+t`) | No conflict reported. Opens the bar on the first press after the lifecycle fix | Keep `Meta+t` |

## Overlay lifecycle rules (from IINA 1.4.1 source, `JavascriptAPIOverlay.swift`)

- `overlay.show()`, `hide()`, `postMessage()` and `onMessage()` are **silently
  ignored** until the overlay view has loaded. That flag is set asynchronously
  after `loadFile`.
- `overlay.loadFile()` **clears all `onMessage` listeners**, and throws if the
  window isn't loaded yet.
- Pattern that works: call `loadFile` once per window (at startup if
  `core.window.loaded`, else on `iina.window-loaded`). Register listeners and
  `hide()` on `iina.plugin-overlay-loaded`. After that, toggle only with
  `show`/`hide` and `setClickable`. On show, post `open` to the webview, which
  answers `ready`.
- main → webview messages are injected as ``window.iina._emit(`name`, String.raw`<json>`)``.
  Any string containing `` ` `` or `${` breaks the call. **Ruling:** user-derived
  strings (file names, error messages) are sent `encodeURIComponent`-encoded and
  decoded in the UI. Base64 is safe as is.
- Only one listener is kept per message name.
