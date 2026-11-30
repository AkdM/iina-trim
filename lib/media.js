// ffprobe invocation and parsing into the small MediaInfo shape the plugin uses.
function probeArgs(path) {
  return ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", path];
}

function bitDepthOf(s) {
  const raw = parseInt(s.bits_per_raw_sample, 10);
  if (raw > 0) return raw;
  const m = /p(1[0-6])/.exec(s.pix_fmt || "");
  if (m) return parseInt(m[1], 10);
  return s.codec_type === "video" ? 8 : 0;
}

const known = (v) => (v && v !== "unknown" ? v : undefined);

function parseProbe(json) {
  const data = JSON.parse(json);
  const streams = (data.streams || []).map((s) => ({
    index: s.index,
    type: s.codec_type,
    codec: s.codec_name,
    attachedPic: s.disposition?.attached_pic === 1,
    bitDepth: bitDepthOf(s),
    pixFmt: s.pix_fmt,
    colorPrimaries: known(s.color_primaries),
    colorTrc: known(s.color_transfer),
    colorSpace: known(s.color_space),
  }));
  return {
    duration: parseFloat(data.format?.duration) || 0,
    formatName: data.format?.format_name || "",
    streams,
  };
}

const isLocal = (url) => url.startsWith("/") || url.startsWith("file://");

function canTrim(info, url) {
  if (!isLocal(url)) return { ok: false, reason: "Only local files can be trimmed" };
  if (!info.streams.some((s) => s.type === "video" && !s.attachedPic)) return { ok: false, reason: "No video to trim" };
  if (!(info.duration >= 0.2)) return { ok: false, reason: "Video is too short to trim" };
  return { ok: true };
}

module.exports = { probeArgs, parseProbe, canTrim };
