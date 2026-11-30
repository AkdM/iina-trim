// Trim bar UI. Talks to main.js only through iina.postMessage / iina.onMessage.
(function () {
  const { clampRange, timeToX, xToTime, formatTime } = Timeline;
  const $ = (id) => document.getElementById(id);
  const bar = $("bar"), track = $("track"), thumbs = $("thumbs"), frame = $("frame");
  const hStart = $("hStart"), hEnd = $("hEnd"), playhead = $("playhead");
  const playBtn = $("play"), saveBtn = $("save"), label = $("label"), errorBox = $("error");

  const s = { duration: 0, start: 0, end: 0, position: 0, paused: true, exporting: false };
  const view = () => ({ from: 0, to: s.duration || 1 }); // zoom will narrow this later
  const decode = (v) => { try { return decodeURIComponent(v); } catch { return v; } };

  // --- rendering ---------------------------------------------------------
  function render() {
    const w = track.clientWidth;
    const xs = timeToX(s.start, view(), w);
    const xe = timeToX(s.end, view(), w);
    const handle = hStart.offsetWidth;
    frame.style.left = `${xs}px`;
    frame.style.width = `${xe - xs + 2 * handle}px`;
    $("dimL").style.width = `${xs}px`;
    $("dimR").style.width = `${w - xe}px`;
    playhead.style.left = `${timeToX(s.position, view(), w)}px`;
    label.innerHTML = `${formatTime(s.start, true)} – ${formatTime(s.end, true)} · <b>${formatTime(s.end - s.start, true)}</b>`;
    playBtn.classList.toggle("playing", !s.paused);
    bar.classList.toggle("exporting", s.exporting);
    saveBtn.disabled = s.exporting;
    playBtn.disabled = s.exporting;
  }

  function placeholders(n) {
    thumbs.replaceChildren(...Array.from({ length: n }, () => document.createElement("div")));
  }

  // --- seeking (one message per animation frame at most) ------------------
  let pendingSeek = null;
  function seek(t) {
    s.position = t;
    if (pendingSeek === null) {
      requestAnimationFrame(() => {
        iina.postMessage("seek", { t: pendingSeek });
        pendingSeek = null;
      });
    }
    pendingSeek = t;
  }

  const timeAt = (clientX) => xToTime(clientX - track.getBoundingClientRect().left, view(), track.clientWidth);

  // --- handle dragging -----------------------------------------------------
  function dragHandle(el, which) {
    let grabOffset = 0;
    el.addEventListener("pointerdown", (e) => {
      if (s.exporting) return;
      e.preventDefault();
      e.stopPropagation();
      el.setPointerCapture(e.pointerId);
      el.classList.add("active");
      // Keep the grab point under the cursor instead of snapping the handle edge
      // to it. Kept in pixels so dragging past the strip still reaches 0 / the end.
      grabOffset = e.clientX - (track.getBoundingClientRect().left + timeToX(s[which], view(), track.clientWidth));
      if (!s.paused) iina.postMessage("pause", {});
      s.paused = true;
      s.position = s[which];
      iina.postMessage("seek", { t: s.position });
      render();
    });
    el.addEventListener("pointermove", (e) => {
      if (!el.hasPointerCapture(e.pointerId)) return;
      const next = { start: s.start, end: s.end };
      next[which] = timeAt(e.clientX - grabOffset);
      Object.assign(s, clampRange(next, s.duration, which));
      seek(s[which]);
      render();
    });
    const release = (e) => {
      if (!el.hasPointerCapture?.(e.pointerId) && !el.classList.contains("active")) return;
      el.classList.remove("active");
      iina.postMessage("range", { start: s.start, end: s.end });
    };
    el.addEventListener("pointerup", release);
    el.addEventListener("lostpointercapture", release);
  }
  dragHandle(hStart, "start");
  dragHandle(hEnd, "end");

  // --- scrubbing inside the strip -----------------------------------------
  const clampToRange = (t) => Math.min(s.end, Math.max(s.start, t));
  track.addEventListener("pointerdown", (e) => {
    if (s.exporting) return;
    track.setPointerCapture(e.pointerId);
    if (!s.paused) iina.postMessage("pause", {});
    s.paused = true;
    seek(clampToRange(timeAt(e.clientX)));
    render();
  });
  track.addEventListener("pointermove", (e) => {
    if (!track.hasPointerCapture(e.pointerId)) return;
    seek(clampToRange(timeAt(e.clientX)));
    render();
  });

  // --- buttons ---------------------------------------------------------------
  playBtn.addEventListener("click", () => {
    s.paused = !s.paused;
    iina.postMessage(s.paused ? "pause" : "play", {});
    render();
  });
  $("cancel").addEventListener("click", () => iina.postMessage("cancel", {}));
  saveBtn.addEventListener("click", () => {
    if (s.exporting) return;
    s.exporting = true;
    errorBox.textContent = "";
    $("progress").style.width = "0";
    $("saveText").textContent = "Saving…";
    iina.postMessage("save", { start: s.start, end: s.end });
    render();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") iina.postMessage("cancel", {});
    if (e.key === " ") { e.preventDefault(); playBtn.click(); }
  });

  // --- messages from main.js ---------------------------------------------
  iina.onMessage("open", () => {
    placeholders(Math.min(16, Math.max(6, Math.round(track.clientWidth / 90))));
    iina.postMessage("ready", { stripWidth: track.clientWidth });
  });
  iina.onMessage("init", (d) => {
    // `exporting` is true when a save from an earlier opening is still running.
    Object.assign(s, { duration: d.duration, start: d.start, end: d.end, position: d.position, paused: d.paused, exporting: !!d.exporting });
    errorBox.textContent = "";
    $("saveText").textContent = s.exporting ? "Saving…" : "Save";
    $("progress").style.width = "0";
    document.title = decode(d.fileName || "Trim");
    render();
  });
  iina.onMessage("thumbs", ({ items }) => {
    thumbs.replaceChildren(...items.map(({ src }) => {
      const img = document.createElement("img");
      img.src = src;
      img.alt = "";
      img.draggable = false;
      return img;
    }));
  });
  iina.onMessage("position", ({ t, paused }) => {
    s.position = t;
    s.paused = paused;
    render();
  });
  iina.onMessage("export-progress", ({ fraction }) => {
    $("progress").style.width = `${Math.round(fraction * 100)}%`;
  });
  iina.onMessage("export-done", ({ ok, message }) => {
    s.exporting = false;
    $("saveText").textContent = "Save";
    $("progress").style.width = "0";
    if (!ok) errorBox.textContent = decode(message || "Saving failed");
    render();
  });

  new ResizeObserver(render).observe(track);
  render();
})();
