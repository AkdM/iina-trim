// Builds the ffmpeg command for saving the trimmed clip. See the spec's
// "What the trimmed file keeps" and "Save mode" sections.
const PRECISE_KEEP = ["mp4", "m4v", "mov", "mkv"];
const MP4_FAMILY = ["mp4", "m4v", "mov"];
const HDR_TRC = ["smpte2084", "arib-std-b67"];

function extensionOf(p) {
  const file = p.slice(p.lastIndexOf("/") + 1);
  const dot = file.lastIndexOf(".");
  return dot > 0 ? file.slice(dot + 1) : "";
}

function chooseExtension(inputPath, mode) {
  const ext = extensionOf(inputPath);
  if (mode === "fast") return ext || "mkv";
  return PRECISE_KEEP.includes(ext.toLowerCase()) ? ext : "mkv";
}

function videoCodecArgs(stream, outIndex, ext) {
  const k = `:v:${outIndex}`;
  const deep = stream.bitDepth > 8 || HDR_TRC.includes(stream.colorTrc);
  const encoder = !deep && stream.codec === "h264" ? "h264_videotoolbox" : "hevc_videotoolbox";
  const args = [`-c${k}`, encoder, `-q${k}`, "65"];
  if (deep) args.push(`-profile${k}`, "main10", `-pix_fmt${k}`, "p010le");
  if (stream.colorPrimaries) args.push(`-color_primaries${k}`, stream.colorPrimaries);
  if (stream.colorTrc) args.push(`-color_trc${k}`, stream.colorTrc);
  if (stream.colorSpace) args.push(`-colorspace${k}`, stream.colorSpace);
  if (encoder === "hevc_videotoolbox" && MP4_FAMILY.includes(ext.toLowerCase())) args.push(`-tag${k}`, "hvc1");
  return args;
}

const secs = (n) => n.toFixed(3);

// Seeking. MP4/MOV: one input seek is exact for every stream and keeps
// single-packet cover pictures. Other containers (MKV, WebM…): their demuxers
// seek back further, so copied audio/subtitles would start earlier than the
// re-encoded video (out of sync). There precise mode seeks in two stages: a
// fast input seek PRE_ROLL seconds early, then an exact output seek.
const PRE_ROLL = 5;

function seekArgs(input, start, end, mode) {
  const single = mode === "fast" || MP4_FAMILY.includes(extensionOf(input).toLowerCase());
  if (single) return ["-ss", secs(start), "-i", input, "-t", secs(end - start)];
  const coarse = Math.max(0, start - PRE_ROLL);
  return ["-ss", secs(coarse), "-i", input, "-ss", secs(start - coarse), "-t", secs(end - start)];
}

function buildExportArgs({ input, output, start, end, info, mode }) {
  const ext = extensionOf(output);
  const args = ["-hide_banner", "-nostdin", "-n", ...seekArgs(input, start, end, mode),
    "-map", "0", "-map", "-0:d?", "-map_metadata", "0", "-map_chapters", "-1", "-c", "copy"];
  if (mode === "precise") {
    info.streams.filter((s) => s.type === "video").forEach((s, i) => {
      args.push(...(s.attachedPic ? [`-c:v:${i}`, "copy"] : videoCodecArgs(s, i, ext)));
    });
  } else {
    args.push("-avoid_negative_ts", "make_zero");
  }
  if (MP4_FAMILY.includes(ext.toLowerCase())) args.push("-movflags", "+faststart");
  // Errors only on stderr, so its last line is the reason a save failed.
  args.push("-loglevel", "error", "-progress", "pipe:1", "-nostats", output);
  return args;
}

// ffmpeg's -progress output; out_time_ms is (despite its name) microseconds too.
function parseProgress(chunk, duration) {
  if (!(duration > 0)) return null;
  const matches = [...chunk.matchAll(/out_time_(?:us|ms)=(\d+)/g)];
  if (matches.length === 0) return null;
  const seconds = parseInt(matches[matches.length - 1][1], 10) / 1e6;
  return Math.min(1, Math.max(0, seconds / duration));
}

// ffmpeg often ends a failure with generic follow-up lines; skip those and
// report the last line that carries the actual reason.
const GENERIC = /^(Conversion failed!|Nothing was written into output file|Task finished with error code|Terminating thread|Exiting normally)/i;
const COMPONENT_PREFIX = /^\[[^\]]+ @ 0x[0-9a-f]+\]\s*/i;

function errorSummary(stderr) {
  const lines = (stderr || "").split("\n").map((l) => l.trim().replace(COMPONENT_PREFIX, "")).filter(Boolean);
  const meaningful = lines.filter((l) => !GENERIC.test(l));
  return meaningful.pop() || lines.pop() || "ffmpeg failed";
}

module.exports = { chooseExtension, videoCodecArgs, buildExportArgs, parseProgress, errorSummary };
