// Filmstrip frame timing and the ffmpeg command that extracts one frame.
const MIN_SPACING = 0.05;

function thumbnailTimes(duration, count) {
  const n = duration < count * MIN_SPACING ? Math.max(1, Math.floor(duration / MIN_SPACING)) : count;
  const slice = duration / n;
  return Array.from({ length: n }, (_, i) => slice * (i + 0.5));
}

function countForWidth(width) {
  return Math.min(16, Math.max(6, Math.round(width / 90)));
}

function thumbnailArgs(input, t, outPath, height = 160) {
  return ["-hide_banner", "-nostdin", "-y", "-ss", t.toFixed(3), "-i", input,
    "-frames:v", "1", "-vf", `scale=-2:${height}`, "-q:v", "5", outPath];
}

module.exports = { thumbnailTimes, countForWidth, thumbnailArgs };
