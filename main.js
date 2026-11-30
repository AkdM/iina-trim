// Trim — iOS-style trimming for IINA.
// Owns the player and ffmpeg; the trim bar (ui/trim.html) is a clickable
// overlay that talks to this file only through messages.
//
// Overlay lifecycle (IINA 1.4.1, from its JavascriptAPIOverlay.swift):
// load the page once per window, register listeners once IINA reports it loaded,
// then only show/hide. show() and onMessage() are ignored before that.
const { core, mpv, overlay, utils, menu, input, event, file, preferences, console } = iina;
const { MIN_LENGTH, clampRange } = require("./lib/timeline.js");
const media = require("./lib/media.js");
const thumbs = require("./lib/thumbs.js");
const { findBinary } = require("./lib/bin.js");
const { chooseExtension, buildExportArgs, parseProgress, errorSummary } = require("./lib/export.js");
const { uniqueOutputPath } = require("./lib/naming.js");

const state = {
  overlayLoaded: false,
  open: false,
  opening: false,
  path: null, // local file path of the video being trimmed
  info: null, // MediaInfo
  start: 0,
  end: 0,
  playingRange: false,
  exporting: false,
  // Bumped whenever the bar opens or the video/window goes away, so async work
  // (probing, an export) can tell whether the bar it started for still exists.
  session: 0,
  keepOpenBefore: null,
  thumbCache: { key: null, items: null },
};

// Strings derived from the user's files go through encodeURIComponent: IINA
// injects messages into the page inside a template literal, which ` or ${ break.
const enc = (s) => encodeURIComponent(String(s));
const post = (name, data) => overlay.postMessage(name, data);
const basename = (p) => p.slice(p.lastIndexOf("/") + 1);
const dirname = (p) => p.slice(0, p.lastIndexOf("/"));

// IINA's API methods are native: always call them on their object, never pass
// them around unbound ("self type check failed for Objective-C instance method").
const inPath = (p) => utils.fileInPath(p);

function binaries() {
  return { ffmpeg: findBinary("ffmpeg", inPath), ffprobe: findBinary("ffprobe", inPath) };
}

async function run(bin, args, onStdout, onStderr) {
  try {
    return await utils.exec(bin, args, null, onStdout, onStderr);
  } catch (e) {
    return { status: -1, stdout: "", stderr: String(e) };
  }
}

function localPath() {
  const p = mpv.getString("path") || "";
  if (p.startsWith("file://")) return decodeURIComponent(p.slice("file://".length));
  return p;
}

// --- overlay lifecycle -------------------------------------------------------

function loadOverlay() {
  state.overlayLoaded = false;
  overlay.loadFile("ui/trim.html");
}

event.on("iina.plugin-overlay-loaded", () => {
  state.overlayLoaded = true;
  overlay.onMessage("ready", onReady);
  overlay.onMessage("seek", ({ t }) => seekExact(t));
  overlay.onMessage("range", ({ start, end }) => setRange(start, end));
  overlay.onMessage("play", playRange);
  overlay.onMessage("pause", pause);
  overlay.onMessage("cancel", closeTrim);
  overlay.onMessage("save", (range) => save(range));
  overlay.setClickable(false);
  overlay.hide();
});
if (core.window.loaded) loadOverlay();
event.on("iina.window-loaded", loadOverlay);

// --- open / close --------------------------------------------------------------

async function openTrim() {
  if (state.open || state.opening) return;
  if (!state.overlayLoaded) return core.osd("Trim is still loading, try again in a moment");
  const { ffmpeg, ffprobe } = binaries();
  if (!ffmpeg || !ffprobe) {
    utils.ask("Trim needs ffmpeg to work.\n\nInstall it with Homebrew by running:\nbrew install ffmpeg");
    return;
  }
  const url = mpv.getString("path") || "";
  if (!url) return core.osd("Open a video to trim it");

  state.opening = true;
  const session = state.session;
  try {
    const path = localPath();
    let info = { duration: 0, streams: [] };
    if (url.startsWith("/") || url.startsWith("file://")) {
      const probe = await run(ffprobe, media.probeArgs(path));
      // The video may have changed while ffprobe ran (playlist advance, another file opened).
      if (session !== state.session || (mpv.getString("path") || "") !== url) return;
      if (probe.status !== 0) return core.osd("Trim can't read this file");
      info = media.parseProbe(probe.stdout);
    }
    const verdict = media.canTrim(info, url);
    if (!verdict.ok) return core.osd(verdict.reason);

    Object.assign(state, { path, info, start: 0, end: info.duration, playingRange: false, open: true });
    state.session++;
    // Stop at the last frame instead of moving on to the next playlist item when
    // the selection runs to the end of the file (restored on close).
    state.keepOpenBefore = mpv.getString("keep-open");
    mpv.set("keep-open", "always");
    core.pause();
    overlay.setClickable(true);
    overlay.show();
    post("open", {});
  } finally {
    state.opening = false;
  }
}

function closeTrim() {
  if (!state.open) return;
  state.open = false;
  state.playingRange = false;
  if (state.keepOpenBefore !== null) mpv.set("keep-open", state.keepOpenBefore);
  state.keepOpenBefore = null;
  overlay.setClickable(false);
  overlay.hide();
}

function onReady({ stripWidth }) {
  if (!state.open) return;
  post("init", {
    duration: state.info.duration,
    position: currentTime(),
    paused: true,
    start: state.start,
    end: state.end,
    exporting: state.exporting,
    fileName: enc(basename(state.path)),
  });
  sendThumbnails(stripWidth);
}

menu.addItem(menu.item("Trim…", () => {
  if (state.open) return closeTrim();
  openTrim().catch((e) => {
    state.opening = false;
    console.error(`Trim: ${e}`);
    core.osd("Trim couldn't open this video");
  });
}, { keyBinding: "Meta+t" }));
input.onKeyDown("ESC", () => {
  if (!state.open) return false;
  closeTrim();
  return true;
});

event.on("iina.file-loaded", () => {
  state.session++;
  closeTrim();
  state.thumbCache = { key: null, items: null };
});
event.on("iina.window-will-close", () => {
  state.session++;
  closeTrim();
});

// --- thumbnails ------------------------------------------------------------------

async function sendThumbnails(stripWidth) {
  const { ffmpeg } = binaries();
  const count = thumbs.countForWidth(stripWidth || 900);
  const key = `${state.path}|${state.info.duration}|${count}`;
  if (state.thumbCache.key === key) return post("thumbs", { items: state.thumbCache.items });

  const dir = `${utils.resolvePath("@tmp/")}/thumbs-${hash(key)}`;
  await run("/bin/mkdir", ["-p", dir]);
  const times = thumbs.thumbnailTimes(state.info.duration, count);
  const items = await Promise.all(times.map(async (t, i) => {
    const out = `${dir}/${i}.jpg`;
    if (!file.exists(out)) await run(ffmpeg, thumbs.thumbnailArgs(state.path, t, out));
    // The overlay can't read files outside the plugin folder, so frames travel as data URIs.
    const b64 = await run("/usr/bin/base64", ["-i", out]);
    return { t, src: b64.status === 0 ? `data:image/jpeg;base64,${b64.stdout.replace(/\s/g, "")}` : "" };
  }));
  if (`${state.path}|${state.info?.duration}|${count}` !== key) return; // file changed meanwhile
  state.thumbCache = { key, items };
  if (state.open) post("thumbs", { items });
}

function hash(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(16);
}

// --- playback ------------------------------------------------------------------------

const currentTime = () => mpv.getNumber("time-pos") || 0;

function seekExact(t) {
  mpv.command("seek", [String(t), "absolute+exact"]);
}

function setRange(start, end) {
  Object.assign(state, clampRange({ start, end }, state.info.duration, "both"));
}

function pause() {
  state.playingRange = false;
  core.pause();
}

// Plays only the selection, like iOS: from the playhead (or the start handle
// when the playhead is outside it) up to the end handle.
function playRange() {
  const t = currentTime();
  if (t < state.start || t >= state.end - MIN_LENGTH / 2) seekExact(state.start);
  state.playingRange = true;
  core.resume();
}
let lastPositionPost = 0;
event.on("mpv.time-pos.changed", () => {
  if (!state.open) return;
  const t = currentTime();
  if (state.playingRange && t >= state.end) {
    pause();
    seekExact(state.end);
    post("position", { t: state.end, paused: true });
    return;
  }
  const now = Date.now();
  if (now - lastPositionPost >= 100) {
    lastPositionPost = now;
    post("position", { t, paused: core.status.paused });
  }
});
event.on("mpv.pause.changed", () => {
  if (!state.open) return;
  if (core.status.paused) state.playingRange = false;
  post("position", { t: currentTime(), paused: core.status.paused });
});
// --- saving --------------------------------------------------------------------------------

async function outputFolder(path) {
  const dir = dirname(path);
  const writable = await run("/bin/test", ["-w", dir]);
  return writable.status === 0 ? undefined : utils.resolvePath("~/Movies");
}

async function save({ start, end }) {
  if (!state.info) return;
  if (state.exporting) {
    post("export-done", { ok: false, message: enc("Another clip is still being saved") });
    return;
  }
  // Progress and the result belong to the bar that started the save; if it was
  // closed (and maybe reopened) meanwhile, report through the OSD instead.
  const session = state.session;
  const sameBar = () => state.open && state.session === session;
  const { ffmpeg } = binaries();
  const { path, info } = state;
  const mode = preferences.get("saveMode") === "fast" ? "fast" : "precise";
  const range = clampRange({ start, end }, info.duration, "both");
  const output = uniqueOutputPath(path, chooseExtension(path, mode), (p) => file.exists(p), await outputFolder(path));
  const length = range.end - range.start;

  state.exporting = true;
  let stderr = "";
  const result = await run(ffmpeg, buildExportArgs({ input: path, output, start: range.start, end: range.end, info, mode }),
    (chunk) => {
      const fraction = parseProgress(chunk, length);
      if (fraction !== null && sameBar()) post("export-progress", { fraction });
    },
    (chunk) => { stderr = (stderr + chunk).slice(-4000); });
  state.exporting = false;

  if (result.status === 0) {
    if (sameBar()) {
      post("export-done", { ok: true });
      closeTrim();
    } else if (state.open) {
      post("export-done", { ok: true }); // a reopened bar may save again now
    }
    core.osd(`Saved to ${basename(output)}`);
    return;
  }
  // ffmpeg runs with -n and the name was free, so anything there is our partial output.
  if (file.exists(output)) await run("/bin/rm", ["-f", output]);
  const message = errorSummary(stderr || result.stderr);
  if (sameBar()) {
    post("export-done", { ok: false, message: enc(message) });
    return;
  }
  if (state.open) post("export-done", { ok: true }); // re-enable Save on a reopened bar
  core.osd(`Trim failed: ${message}`);
}
