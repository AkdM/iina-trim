// Builds "<name> (trimmed).<ext>", then "<name> (trimmed) 2.<ext>", … — never an existing path.
function splitPath(p) {
  const slash = p.lastIndexOf("/");
  const dir = p.slice(0, slash);
  const file = p.slice(slash + 1);
  const dot = file.lastIndexOf(".");
  return { dir, base: dot > 0 ? file.slice(0, dot) : file };
}

function uniqueOutputPath(inputPath, ext, exists, fallbackDir) {
  const { dir, base } = splitPath(inputPath);
  const folder = fallbackDir || dir;
  let candidate = `${folder}/${base} (trimmed).${ext}`;
  for (let n = 2; exists(candidate); n++) {
    candidate = `${folder}/${base} (trimmed) ${n}.${ext}`;
  }
  return candidate;
}

module.exports = { uniqueOutputPath };
