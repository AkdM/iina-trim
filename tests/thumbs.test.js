const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const th = require("../lib/thumbs.js");
const { findBinary } = require("../lib/bin.js");

test("thumbnailTimes picks the middle of equal slices", () => {
  assert.deepEqual(th.thumbnailTimes(60, 6), [5, 15, 25, 35, 45, 55]);
});

test("thumbnailTimes uses fewer frames for very short clips", () => {
  assert.equal(th.thumbnailTimes(0.2, 10).length, 4);
  assert.equal(th.thumbnailTimes(0.01, 10).length, 1);
});

test("countForWidth is about one thumb per 90px, between 6 and 16", () => {
  assert.equal(th.countForWidth(1000), 11);
  assert.equal(th.countForWidth(100), 6);
  assert.equal(th.countForWidth(5000), 16);
});

test("thumbnailArgs keeps the path as a single argument", () => {
  const args = th.thumbnailArgs("/v/a 'b' é.mov", 12.5, "/tmp/t 0.jpg");
  assert.deepEqual(args, ["-hide_banner", "-nostdin", "-y", "-ss", "12.500", "-i", "/v/a 'b' é.mov",
    "-frames:v", "1", "-vf", "scale=-2:160", "-q:v", "5", "/tmp/t 0.jpg"]);
});

const inPath = (p) => { try { execFileSync("/usr/bin/which", [p], { stdio: "ignore" }); return true; } catch { return fs.existsSync(p); } };
const FFMPEG = findBinary("ffmpeg", inPath);
const FIX = path.join(__dirname, "fixtures", "h264.mp4");

test("generates 160px-tall JPEGs with real ffmpeg", { skip: !FFMPEG || !fs.existsSync(FIX) }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "thumbs-"));
  th.thumbnailTimes(10, 6).forEach((t, i) => execFileSync(FFMPEG, th.thumbnailArgs(FIX, t, path.join(dir, `${i}.jpg`)), { stdio: "ignore" }));
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".jpg"));
  assert.equal(files.length, 6);
  const h = execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=height", "-of", "csv=p=0", path.join(dir, files[0])], { encoding: "utf8" });
  assert.equal(h.trim(), "160");
});
