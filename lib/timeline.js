// Pure time/position maths for the trim bar. Loaded by Node (tests), IINA's
// require (main.js) and a <script> tag in the overlay webview.
(function () {
  const MIN_LENGTH = 0.1;

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  // `moving` is the edge the user is dragging; it gives way, the other stays.
  function clampRange(range, duration, moving) {
    let { start, end } = range;
    if (moving === "both") {
      const length = Math.min(end - start, duration);
      start = clamp(start, 0, duration - length);
      return { start, end: start + length };
    }
    if (moving === "start") {
      end = clamp(end, MIN_LENGTH, duration);
      start = clamp(start, 0, end - MIN_LENGTH);
    } else {
      start = clamp(start, 0, duration - MIN_LENGTH);
      end = clamp(end, start + MIN_LENGTH, duration);
    }
    return { start, end };
  }

  // `view` is the visible time window ({from, to}); the whole video in v1,
  // a zoomed slice later.
  function timeToX(t, view, width) {
    return ((t - view.from) / (view.to - view.from)) * width;
  }

  function xToTime(x, view, width) {
    const t = view.from + (x / width) * (view.to - view.from);
    return clamp(t, view.from, view.to);
  }

  const pad2 = (n) => String(n).padStart(2, "0");

  function formatTime(seconds, withTenths) {
    const s = Math.max(0, seconds);
    const tenthsTotal = Math.floor(s * 10 + 1e-6);
    const whole = Math.floor(tenthsTotal / 10);
    const h = Math.floor(whole / 3600);
    const m = Math.floor((whole % 3600) / 60);
    const sec = whole % 60;
    let out = h > 0 ? `${h}:${pad2(m)}:${pad2(sec)}` : `${m}:${pad2(sec)}`;
    if (withTenths) out += `.${tenthsTotal % 10}`;
    return out;
  }

  const Timeline = { MIN_LENGTH, clampRange, timeToX, xToTime, formatTime };

  if (typeof module !== "undefined" && module.exports) module.exports = Timeline;
  else globalThis.Timeline = Timeline;
})();
