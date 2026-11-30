// Fake `iina` bridge + 60 s player, for testing the trim bar in a browser
// (open ui/trim.html?mock). Never loaded inside IINA.
(function () {
  const listeners = {};
  const player = { duration: 60, position: 12, paused: true, start: 0, end: 60, timer: null };
  const emit = (name, data) => setTimeout(() => listeners[name] && listeners[name](data), 0);
  const log = (...a) => console.log("[mock]", ...a);

  function thumb(i, n) {
    const c = document.createElement("canvas");
    c.width = 160; c.height = 90;
    const g = c.getContext("2d");
    g.fillStyle = `hsl(${(i / n) * 300}, 55%, 45%)`;
    g.fillRect(0, 0, 160, 90);
    g.fillStyle = "#fff";
    g.font = "bold 28px -apple-system, sans-serif";
    g.fillText(String(i + 1), 66, 56);
    return c.toDataURL("image/jpeg");
  }

  function stopPlayback() {
    clearInterval(player.timer);
    player.timer = null;
    player.paused = true;
    emit("position", { t: player.position, paused: true });
  }

  const handlers = {
    ready({ stripWidth }) {
      emit("init", { duration: player.duration, position: player.position, paused: player.paused,
        start: player.start, end: player.end, fileName: encodeURIComponent("My `odd` ${name} clip.mov") });
      const n = Math.min(16, Math.max(6, Math.round(stripWidth / 90)));
      setTimeout(() => emit("thumbs", { items: Array.from({ length: n }, (_, i) => ({ t: 0, src: thumb(i, n) })) }), 400);
    },
    seek({ t }) { player.position = t; },
    range({ start, end }) { player.start = start; player.end = end; },
    pause() { stopPlayback(); },
    play() {
      if (player.position < player.start || player.position >= player.end) player.position = player.start;
      player.paused = false;
      clearInterval(player.timer);
      player.timer = setInterval(() => {
        player.position += 0.1;
        if (player.position >= player.end) { player.position = player.end; stopPlayback(); return; }
        emit("position", { t: player.position, paused: false });
      }, 100);
    },
    cancel() { stopPlayback(); },
    save({ start, end }) {
      let f = 0;
      const timer = setInterval(() => {
        f += 0.1;
        emit("export-progress", { fraction: Math.min(1, f) });
        if (f >= 1) {
          clearInterval(timer);
          const fail = /fail/.test(location.search);
          emit("export-done", fail ? { ok: false, message: encodeURIComponent("No space left on device") } : { ok: true });
        }
      }, 150);
      log("saving", start.toFixed(2), end.toFixed(2));
    },
  };

  window.iina = {
    postMessage(name, data) {
      if (name !== "seek") log("→", name, JSON.stringify(data));
      window.__mockSeeks = (window.__mockSeeks || 0) + (name === "seek" ? 1 : 0);
      handlers[name] && handlers[name](data || {});
    },
    onMessage(name, cb) { listeners[name] = cb; },
  };
  window.__mockPlayer = player;
  // Mirrors IINA's overlay hit test: % of each control's area (plus `pad` px
  // around it) where IINA would deliver the click to the overlay.
  window.__hitAudit = (pad = 0) => {
    const res = {};
    for (const id of ["hStart", "hEnd", "track", "play", "cancel", "save"]) {
      const b = document.getElementById(id).getBoundingClientRect();
      let total = 0, ok = 0;
      for (let x = b.left - pad + 0.5; x < b.right + pad; x += 1)
        for (let y = b.top + 0.5; y < b.bottom; y += 2) {
          total++;
          const el = document.elementFromPoint(x, y);
          if (el && el.dataset.hasOwnProperty("clickable")) ok++;
        }
      res[id] = Math.round((100 * ok) / total) + "%";
    }
    return res;
  };
  window.addEventListener("load", () => {
    // Stand-in for the video behind the overlay.
    document.documentElement.style.background = "linear-gradient(135deg, #2b4a6f, #6f3b5a 60%, #1d1d1f)";
    emit("open", {});
  });
})();
