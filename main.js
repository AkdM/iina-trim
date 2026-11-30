// Trim — iOS-style trimming for IINA.
// Owns the player and ffmpeg; the trim bar (ui/trim.html) is a clickable
// overlay that talks to this file only through messages.
//
// Overlay lifecycle (IINA 1.4.1, see docs/superpowers/specs/2026-11-30-spike-notes.md):
// load the page once per window, register listeners once IINA reports it loaded,
// then only show/hide. show() and onMessage() are ignored before that.
const { core, mpv, overlay, utils, menu, input, event, file, preferences, console } = iina;
const { MIN_LENGTH, clampRange } = require("./lib/timeline.js");
const media = require("./lib/media.js");
const thumbs = require("./lib/thumbs.js");
const { findBinary } = require("./lib/bin.js");

const state = {
  overlayLoaded: false,
  open: false,
  opening: false,
  path: null, // local file path of the video being trimmed
  info: null, // MediaInfo
  start: 0,
  end: 0,
  playingRange: false,
  thumbCache: { key: null, items: null },
};

// Strings derived from the user's files go through encodeURIComponent: IINA
// injects messages into the page inside a template literal, which ` or ${ break.
const enc = (s) => encodeURIComponent(String(s));
const post = (name, data) => overlay.postMessage(name, data);
const basename = (p) => p.slice(p.lastIndexOf("/") + 1);
const dirname = (p) => p.slice(0, p.lastIndexOf("/"));

function binaries() {
  return { ffmpeg: findBinary("ffmpeg", utils.fileInPath), ffprobe: findBinary("ffprobe", utils.fileInPath) };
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
  try {
    const path = localPath();
    let info = { duration: 0, streams: [] };
    if (url.startsWith("/") || url.startsWith("file://")) {
      const probe = await run(ffprobe, media.probeArgs(path));
      if (probe.status !== 0) return core.osd("Trim can't read this file");
      info = media.parseProbe(probe.stdout);
    }
    const verdict = media.canTrim(info, url);
    if (!verdict.ok) return core.osd(verdict.reason);

    Object.assign(state, { path, info, start: 0, end: info.duration, playingRange: false, open: true });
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
    fileName: enc(basename(state.path)),
  });
  sendThumbnails(stripWidth);
}

menu.addItem(menu.item("Trim…", () => (state.open ? closeTrim() : openTrim()), { keyBinding: "Meta+t" }));

input.onKeyDown("ESC", () => {
  if (!state.open) return false;
  closeTrim();
  return true;
});

event.on("iina.file-loaded", () => {
  closeTrim();
  state.thumbCache = { key: null, items: null };
});
event.on("iina.window-will-close", closeTrim);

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
// (added in Task 7)
async function save() {}
