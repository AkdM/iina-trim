const test = require("node:test");
const assert = require("node:assert/strict");
const { findBinary } = require("../lib/bin.js");

test("prefers PATH, then Homebrew arm64, then Homebrew intel", () => {
  const seen = [];
  const result = findBinary("ffmpeg", (p) => { seen.push(p); return p === "/usr/local/bin/ffmpeg"; });
  assert.equal(result, "/usr/local/bin/ffmpeg");
  assert.deepEqual(seen, ["ffmpeg", "/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg"]);
});

test("returns null when ffmpeg is nowhere", () => {
  assert.equal(findBinary("ffprobe", () => false), null);
});
