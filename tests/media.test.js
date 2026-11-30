const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const media = require("../lib/media.js");

const probe = (name) => fs.readFileSync(path.join(__dirname, "data", name), "utf8");

test("probeArgs asks ffprobe for JSON format and streams", () => {
  assert.deepEqual(media.probeArgs("/a b/c.mov"),
    ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", "/a b/c.mov"]);
});

test("parseProbe reads HDR10 colour info and 10-bit depth", () => {
  const info = media.parseProbe(probe("hdr10.probe.json"));
  const v = info.streams[0];
  assert.equal(v.type, "video");
  assert.equal(v.codec, "hevc");
  assert.equal(v.bitDepth, 10);
  assert.equal(v.colorTrc, "smpte2084");
  assert.equal(v.colorPrimaries, "bt2020");
  assert.equal(v.colorSpace, "bt2020nc");
  assert.ok(Math.abs(info.duration - 10) < 0.1);
});

test("parseProbe flags attached pictures and 8-bit depth", () => {
  const info = media.parseProbe(probe("cover.probe.json"));
  assert.deepEqual(info.streams.map((s) => [s.type, s.attachedPic]),
    [["video", false], ["audio", false], ["video", true]]);
  assert.equal(info.streams[0].bitDepth, 8);
});

test("parseProbe keeps data streams typed as data", () => {
  const info = media.parseProbe(probe("with-data.probe.json"));
  assert.equal(info.streams[2].type, "data");
});

const okInfo = { duration: 10, formatName: "mov", streams: [{ type: "video", attachedPic: false }] };

test("canTrim accepts a local file with video", () => {
  assert.deepEqual(media.canTrim(okInfo, "/Users/x/a.mov"), { ok: true });
  assert.deepEqual(media.canTrim(okInfo, "file:///Users/x/a.mov"), { ok: true });
});

test("canTrim rejects network URLs", () => {
  assert.deepEqual(media.canTrim(okInfo, "https://example.com/a.mp4"),
    { ok: false, reason: "Only local files can be trimmed" });
});

test("canTrim rejects media without a real video stream", () => {
  const info = { duration: 10, streams: [{ type: "audio" }, { type: "video", attachedPic: true }] };
  assert.deepEqual(media.canTrim(info, "/a.mp3"), { ok: false, reason: "No video to trim" });
});

test("canTrim rejects media shorter than 0.2s or of unknown length", () => {
  assert.deepEqual(media.canTrim({ ...okInfo, duration: 0.15 }, "/a.mov"),
    { ok: false, reason: "Video is too short to trim" });
  assert.deepEqual(media.canTrim({ ...okInfo, duration: 0 }, "/a.mov"),
    { ok: false, reason: "Video is too short to trim" });
});
