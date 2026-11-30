// Runs real ffmpeg on the fixtures from scripts/make-fixtures.sh.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const media = require("../lib/media.js");
const ex = require("../lib/export.js");
const { findBinary } = require("../lib/bin.js");

const inPath = (p) => { try { execFileSync("/usr/bin/which", [p], { stdio: "ignore" }); return true; } catch { return fs.existsSync(p); } };
const FFMPEG = findBinary("ffmpeg", inPath);
const FFPROBE = findBinary("ffprobe", inPath);
const FIX = path.join(__dirname, "fixtures");
const skip = !FFMPEG || !FFPROBE || !fs.existsSync(path.join(FIX, "multi.mkv"))
  ? "needs ffmpeg and scripts/make-fixtures.sh" : false;

const probeJson = (file) => JSON.parse(execFileSync(FFPROBE, ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", "-show_chapters", file], { encoding: "utf8" }));
const kept = (j) => j.streams.filter((s) => ["video", "audio", "subtitle", "attachment"].includes(s.codec_type));
const langs = (j) => j.streams.filter((s) => ["audio", "subtitle"].includes(s.codec_type)).map((s) => s.tags?.language ?? "");

function trim(name, mode, start = 2, end = 6.5) {
  const input = path.join(FIX, name);
  const info = media.parseProbe(execFileSync(FFPROBE, media.probeArgs(input), { encoding: "utf8" }));
  const ext = ex.chooseExtension(input, mode);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "trim-"));
  const output = path.join(dir, `out.${ext}`);
  execFileSync(FFMPEG, ex.buildExportArgs({ input, output, start, end, info, mode }), { stdio: "pipe" });
  return { before: probeJson(input), after: probeJson(output), output };
}

for (const name of ["h264.mp4", "multi.mkv", "vp9.webm", "hdr10.mov", "cover.mp4", "with-data.mov"]) {
  test(`precise trim of ${name} keeps every stream but chapters`, { skip }, () => {
    const { before, after } = trim(name, "precise");
    assert.ok(Math.abs(parseFloat(after.format.duration) - 4.5) < 0.1, `duration ${after.format.duration}`);
    assert.equal(kept(after).length, kept(before).length);
    assert.deepEqual(langs(after), langs(before));
    assert.equal(after.chapters.length, 0);
  });

  test(`precise trim of ${name} keeps audio and video in sync`, { skip }, () => {
    const { after } = trim(name, "precise");
    for (const s of after.streams.filter((x) => ["video", "audio"].includes(x.codec_type) && !x.disposition?.attached_pic)) {
      assert.ok(Math.abs(parseFloat(s.start_time)) < 0.1, `${s.codec_type} starts at ${s.start_time}`);
    }
  });
}

test("precise trim of HDR10 stays 10-bit PQ", { skip }, () => {
  const v = trim("hdr10.mov", "precise").after.streams.find((s) => s.codec_type === "video");
  assert.equal(v.color_transfer, "smpte2084");
  assert.match(v.pix_fmt, /10/);
});

test("precise trim of webm is written as mkv", { skip }, () => {
  assert.match(trim("vp9.webm", "precise").output, /\.mkv$/);
});

test("fast trim of multi.mkv copies every stream", { skip }, () => {
  const { before, after } = trim("multi.mkv", "fast");
  assert.equal(kept(after).length, kept(before).length);
  assert.ok(!after.streams.some((s) => s.codec_name === "hevc"));
});

test("a failed export reports the real error, not a warning", { skip }, () => {
  const input = path.join(FIX, "h264.mp4");
  const info = media.parseProbe(execFileSync(FFPROBE, media.probeArgs(input), { encoding: "utf8" }));
  let stderr = "";
  try {
    execFileSync(FFMPEG, ex.buildExportArgs({ input, output: "/nonexistent-dir/out.mp4", start: 1, end: 2, info, mode: "precise" }), { stdio: "pipe" });
  } catch (e) {
    stderr = e.stderr.toString();
  }
  assert.match(ex.errorSummary(stderr), /No such file or directory/);
});
