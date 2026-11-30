// Finds ffmpeg/ffprobe. IINA's PATH is minimal, so Homebrew locations are tried too.
function findBinary(name, fileInPath) {
  for (const candidate of [name, `/opt/homebrew/bin/${name}`, `/usr/local/bin/${name}`]) {
    if (fileInPath(candidate)) return candidate;
  }
  return null;
}

module.exports = { findBinary };
