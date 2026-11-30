const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ex = require("../lib/export.js");
const media = require("../lib/media.js");

const probe = (name) => media.parseProbe(fs.readFileSync(path.join(__dirname, "data", name), "utf8"));
const pairs = (args) => args.reduce((m, a, i) => (a.startsWith("-") ? m.set(a, args[i + 1]) : m), new Map());

test("chooseExtension keeps mp4/m4v/mov/mkv in precise mode, case preserved", () => {
  assert.equal(ex.chooseExtension("/a.MOV", "precise"), "MOV");
  assert.equal(ex.chooseExtension("/a.m4v", "precise"), "m4v");
  assert.equal(ex.chooseExtension("/a.mkv", "precise"), "mkv");
});

test("chooseExtension switches other containers to mkv in precise mode", () => {
  assert.equal(ex.chooseExtension("/a.webm", "precise"), "mkv");
  assert.equal(ex.chooseExtension("/a.avi", "precise"), "mkv");
  assert.equal(ex.chooseExtension("/noext", "precise"), "mkv");
});

test("chooseExtension keeps any container in fast mode", () => {
  assert.equal(ex.chooseExtension("/a.webm", "fast"), "webm");
});

test("8-bit H.264 uses the H.264 hardware encoder", () => {
  const a = ex.videoCodecArgs({ codec: "h264", bitDepth: 8 }, 0, "mp4");
  const m = pairs(a);
  assert.equal(m.get("-c:v:0"), "h264_videotoolbox");
  assert.equal(m.get("-q:v:0"), "65");
  assert.ok(!a.includes("hvc1"));
});

test("HDR HEVC keeps Main10, 10-bit and colour tags, tagged hvc1 in mov", () => {
  const v = probe("hdr10.probe.json").streams[0];
  const m = pairs(ex.videoCodecArgs(v, 0, "mov"));
  assert.equal(m.get("-c:v:0"), "hevc_videotoolbox");
  assert.equal(m.get("-profile:v:0"), "main10");
  assert.equal(m.get("-pix_fmt:v:0"), "p010le");
  assert.equal(m.get("-color_trc:v:0"), "smpte2084");
  assert.equal(m.get("-color_primaries:v:0"), "bt2020");
  assert.equal(m.get("-colorspace:v:0"), "bt2020nc");
  assert.equal(m.get("-tag:v:0"), "hvc1");
});

test("VP9 into mkv becomes HEVC without hvc1 tag", () => {
  const a = ex.videoCodecArgs({ codec: "vp9", bitDepth: 8 }, 0, "mkv");
  assert.equal(pairs(a).get("-c:v:0"), "hevc_videotoolbox");
  assert.ok(!a.includes("hvc1"));
});

test("precise export re-encodes only the real video and copies the cover picture", () => {
  const info = probe("cover.probe.json");
  const args = ex.buildExportArgs({ input: "/v/a b.mp4", output: "/v/a b (trimmed).mp4", start: 2, end: 6.5, info, mode: "precise" });
  const m = pairs(args);
  assert.equal(m.get("-c:v:0"), "h264_videotoolbox");
  assert.equal(m.get("-c:v:1"), "copy");
  assert.deepEqual(args.slice(3, 9), ["-ss", "2.000", "-i", "/v/a b.mp4", "-t", "4.500"],
    "mp4 family: one exact input seek, which keeps the single-packet cover picture");
  assert.equal(m.get("-map_chapters"), "-1");
  assert.equal(m.get("-map_metadata"), "0");
  assert.equal(m.get("-c"), "copy");
  assert.ok(args.join(" ").includes("-map 0 -map -0:d?"));
  assert.equal(m.get("-movflags"), "+faststart");
  assert.equal(m.get("-progress"), "pipe:1");
  assert.ok(args.includes("-n"), "never overwrite");
  assert.equal(args.at(-1), "/v/a b (trimmed).mp4");
});

test("precise export of mkv/webm seeks coarsely 5s before, then exactly on output", () => {
  const info = probe("hdr10.probe.json");
  const args = ex.buildExportArgs({ input: "/v/a.webm", output: "/v/o.mkv", start: 62.25, end: 70, info, mode: "precise" });
  assert.deepEqual(args.slice(3, 11), ["-ss", "57.250", "-i", "/v/a.webm", "-ss", "5.000", "-t", "7.750"]);
});

test("precise export of mkv near the start never seeks before 0", () => {
  const info = probe("hdr10.probe.json");
  const args = ex.buildExportArgs({ input: "/v/a.mkv", output: "/v/o.mkv", start: 2, end: 3, info, mode: "precise" });
  assert.deepEqual(args.slice(3, 11), ["-ss", "0.000", "-i", "/v/a.mkv", "-ss", "2.000", "-t", "1.000"]);
});

test("fast export seeks on input only, snapping to a keyframe", () => {
  const info = probe("hdr10.probe.json");
  const args = ex.buildExportArgs({ input: "/v/a.mov", output: "/v/o.mov", start: 62.25, end: 70, info, mode: "fast" });
  assert.deepEqual(args.slice(3, 9), ["-ss", "62.250", "-i", "/v/a.mov", "-t", "7.750"]);
});

test("fast export copies everything and avoids negative timestamps", () => {
  const info = probe("hdr10.probe.json");
  const args = ex.buildExportArgs({ input: "/v/a.mov", output: "/v/o.mov", start: 1, end: 3, info, mode: "fast" });
  assert.ok(!args.some((a) => a.includes("videotoolbox")));
  assert.equal(pairs(args).get("-avoid_negative_ts"), "make_zero");
});

test("mkv output gets no movflags", () => {
  const info = probe("hdr10.probe.json");
  const args = ex.buildExportArgs({ input: "/v/a.webm", output: "/v/o.mkv", start: 1, end: 3, info, mode: "precise" });
  assert.ok(!args.includes("-movflags"));
});

test("parseProgress reads the last out_time_us as a fraction", () => {
  assert.equal(ex.parseProgress("out_time_us=1000000\nprogress=continue\nout_time_us=5000000\n", 10), 0.5);
});

test("parseProgress clamps and ignores chunks without time", () => {
  assert.equal(ex.parseProgress("out_time_us=99000000\n", 10), 1);
  assert.equal(ex.parseProgress("out_time_us=N/A\nprogress=continue\n", 10), null);
  assert.equal(ex.parseProgress("frame=10\n", 10), null);
});

test("errorSummary returns the last meaningful stderr line", () => {
  assert.equal(ex.errorSummary("[x] something\n/nope/out.mp4: No such file or directory\n\n"), "/nope/out.mp4: No such file or directory");
  assert.equal(ex.errorSummary(""), "ffmpeg failed");
});

test("errorSummary finds the real cause when ffmpeg ends with generic follow-up lines", () => {
  const stderr = [
    "[matroska @ 0x7c3306a000] Error writing EBML header: No space left on device",
    "[out#0/matroska @ 0x7c33064780] Could not write header (incorrect codec parameters ?): No space left on device",
    "[vf#0:0 @ 0x7c33058000] Task finished with error code: -28 (No space left on device)",
    "[vf#0:0 @ 0x7c33058000] Terminating thread with return code -28 (No space left on device)",
    "[out#0/matroska @ 0x7c33064780] Nothing was written into output file, because at least one of its streams received no packets.",
    "Conversion failed!",
    "",
  ].join("\n");
  assert.equal(ex.errorSummary(stderr), "Could not write header (incorrect codec parameters ?): No space left on device");
});

test("errorSummary strips ffmpeg's [component @ address] prefix", () => {
  assert.equal(ex.errorSummary("[out#0/mp4 @ 0x1234abcd] Error opening output /x/y.mp4: Permission denied\n"),
    "Error opening output /x/y.mp4: Permission denied");
});
