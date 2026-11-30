const test = require("node:test");
const assert = require("node:assert/strict");
const T = require("../lib/timeline.js");

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);
const nearRange = (r, start, end) => { near(r.start, start); near(r.end, end); };

test("MIN_LENGTH is 0.1s", () => assert.equal(T.MIN_LENGTH, 0.1));

test("moving end handle stops MIN_LENGTH after start", () => {
  nearRange(T.clampRange({ start: 5, end: 5.05 }, 60, "end"), 5, 5.1);
});

test("moving start handle stops MIN_LENGTH before end", () => {
  nearRange(T.clampRange({ start: 5.05, end: 5 }, 60, "start"), 4.9, 5);
});

test("start handle clamps at 0", () => {
  nearRange(T.clampRange({ start: -3, end: 10 }, 60, "start"), 0, 10);
});

test("end handle clamps at duration", () => {
  nearRange(T.clampRange({ start: 10, end: 75 }, 60, "end"), 10, 60);
});

test("start handle pushed against end near 0 keeps MIN_LENGTH", () => {
  nearRange(T.clampRange({ start: 0.5, end: 0.05 }, 60, "end"), 0.5, 0.6);
});

test("moving both keeps length and slides inside bounds", () => {
  nearRange(T.clampRange({ start: 50, end: 70 }, 60, "both"), 40, 60);
  nearRange(T.clampRange({ start: -5, end: 5 }, 60, "both"), 0, 10);
});

test("timeToX maps time across the view", () => {
  assert.equal(T.timeToX(30, { from: 0, to: 60 }, 600), 300);
});

test("xToTime clamps to view start", () => {
  assert.equal(T.xToTime(-20, { from: 0, to: 60 }, 600), 0);
});

test("xToTime clamps to view end", () => {
  assert.equal(T.xToTime(900, { from: 0, to: 60 }, 600), 60);
});

test("xToTime respects a zoomed view", () => {
  assert.equal(T.xToTime(300, { from: 10, to: 20 }, 600), 15);
});

test("timeToX and xToTime round-trip", () => {
  const view = { from: 3, to: 97 };
  for (let i = 0; i < 100; i++) {
    const t = view.from + Math.random() * (view.to - view.from);
    near(T.xToTime(T.timeToX(t, view, 733), view, 733), t, 1e-9);
  }
});

test("formatTime with hours and tenths", () => assert.equal(T.formatTime(3725.04, true), "1:02:05.0"));
test("formatTime minutes with tenths", () => assert.equal(T.formatTime(5.34, true), "0:05.3"));
test("formatTime without tenths floors", () => assert.equal(T.formatTime(59.99, false), "0:59"));
test("formatTime tenths never shows .10", () => assert.equal(T.formatTime(59.99, true), "0:59.9"));
test("formatTime of negative is clamped to 0", () => assert.equal(T.formatTime(-1, true), "0:00.0"));
