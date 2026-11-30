const test = require("node:test");
const assert = require("node:assert/strict");
const { uniqueOutputPath } = require("../lib/naming.js");

const none = () => false;

test("appends (trimmed) next to the original, keeping awkward characters", () => {
  assert.equal(uniqueOutputPath("/v/My 'clip' \"é\" 🎬.mov", "mov", none),
    "/v/My 'clip' \"é\" 🎬 (trimmed).mov");
});

test("adds 2, 3… when the name is taken", () => {
  const taken = new Set(["/v/a (trimmed).mov", "/v/a (trimmed) 2.mov"]);
  assert.equal(uniqueOutputPath("/v/a.mov", "mov", (p) => taken.has(p)), "/v/a (trimmed) 3.mov");
});

test("uses the new extension when the container changes", () => {
  assert.equal(uniqueOutputPath("/v/a.webm", "mkv", none), "/v/a (trimmed).mkv");
});

test("trimming an already trimmed file nests the suffix", () => {
  assert.equal(uniqueOutputPath("/v/a (trimmed).mov", "mov", none), "/v/a (trimmed) (trimmed).mov");
});

test("keeps dots inside the name", () => {
  assert.equal(uniqueOutputPath("/v/my.holiday.2024.mp4", "mp4", none), "/v/my.holiday.2024 (trimmed).mp4");
});

test("writes into fallbackDir when given", () => {
  assert.equal(uniqueOutputPath("/ro/a.mov", "mov", none, "/Users/x/Movies"), "/Users/x/Movies/a (trimmed).mov");
});
