"use strict";
/*
 * Frame motion layer: scroll reveals, poster tilt and sheen, cursor spotlights, magnetic buttons,
 * hero parallax, the ambient colour wash, action bursts, confetti and count-ups.
 * Everything is driven by classes and CSS custom properties set through CSSOM (CSP-safe), and
 * everything turns itself off under prefers-reduced-motion.
 */
(function (root) {
  const MR = (root.MR = root.MR || {});
  const doc = root.document;
  const media = (q) => root.matchMedia?.(q).matches ?? false;
  const reduced = () => media("(prefers-reduced-motion: reduce)");
  const finePointer = () => media("(hover: hover) and (pointer: fine)");

  // ---------- Scroll reveal ----------
  const io = "IntersectionObserver" in root ? new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      e.target.classList.add("in");
      io.unobserve(e.target);
    }
  }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 }) : null;

  function scan(scope = doc) {
    const nodes = scope.querySelectorAll ? scope.querySelectorAll(".reveal:not(.in)") : [];
    for (const node of nodes) {
      if (!io || reduced()) node.classList.add("in");
      else io.observe(node);
    }
    if (scope.classList?.contains("reveal") && !scope.classList.contains("in")) {
      if (!io || reduced()) scope.classList.add("in"); else io.observe(scope);
    }
  }
  new MutationObserver((records) => {
    for (const r of records) for (const n of r.addedNodes) if (n.nodeType === 1) scan(n);
  }).observe(doc.documentElement, { childList: true, subtree: true });

  // ---------- Pointer effects: tilt, spotlight, magnetic ----------
  let tilted = null;
  let magnet = null;
  function resetTilt() {
    if (!tilted) return;
    tilted.style.removeProperty("--rx");
    tilted.style.removeProperty("--ry");
    tilted.classList.remove("tilting");
    tilted = null;
  }
  function resetMagnet() {
    if (!magnet) return;
    magnet.style.removeProperty("--tx");
    magnet.style.removeProperty("--ty");
    magnet = null;
  }

  doc.addEventListener("pointermove", (e) => {
    if (reduced() || !finePointer() || !(e.target instanceof Element)) return;
    const card = e.target.closest(".film-card-link, .tilt");
    if (card !== tilted) resetTilt();
    if (card) {
      const r = card.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      const y = (e.clientY - r.top) / r.height;
      card.style.setProperty("--rx", `${((0.5 - y) * 10).toFixed(2)}deg`);
      card.style.setProperty("--ry", `${((x - 0.5) * 12).toFixed(2)}deg`);
      card.style.setProperty("--mx", `${(x * 100).toFixed(1)}%`);
      card.style.setProperty("--my", `${(y * 100).toFixed(1)}%`);
      card.classList.add("tilting");
      tilted = card;
    }
    const spot = e.target.closest(".spot");
    if (spot) {
      const r = spot.getBoundingClientRect();
      spot.style.setProperty("--sx", `${e.clientX - r.left}px`);
      spot.style.setProperty("--sy", `${e.clientY - r.top}px`);
    }
    const mag = e.target.closest(".magnetic");
    if (mag !== magnet) resetMagnet();
    if (mag) {
      const r = mag.getBoundingClientRect();
      mag.style.setProperty("--tx", `${((e.clientX - r.left - r.width / 2) * 0.22).toFixed(1)}px`);
      mag.style.setProperty("--ty", `${((e.clientY - r.top - r.height / 2) * 0.3).toFixed(1)}px`);
      magnet = mag;
    }
  }, { passive: true });
  doc.addEventListener("pointerleave", () => { resetTilt(); resetMagnet(); });
  doc.addEventListener("pointerout", (e) => {
    if (!e.relatedTarget || !(e.relatedTarget instanceof Element)) { resetTilt(); resetMagnet(); return; }
    if (tilted && !tilted.contains(e.relatedTarget)) resetTilt();
    if (magnet && !magnet.contains(e.relatedTarget)) resetMagnet();
  });

  // ---------- Scroll: parallax and the condensed top bar ----------
  let ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      const y = root.scrollY;
      doc.body.classList.toggle("scrolled", y > 8);
      if (reduced()) return;
      for (const node of doc.querySelectorAll(".parallax")) {
        const speed = Number(node.dataset.speed || 0.25);
        node.style.setProperty("--py", `${(y * speed).toFixed(1)}px`);
      }
    });
  }
  root.addEventListener("scroll", onScroll, { passive: true });

  // ---------- Ambient colour wash (follows the poster you hover or the film you open) ----------
  let ambientTimer = 0;
  function ambient(src) {
    const host = doc.getElementById("ambient");
    if (!host) return;
    clearTimeout(ambientTimer);
    ambientTimer = setTimeout(() => {
      if (src) {
        host.style.setProperty("--amb", MR.ui ? MR.ui.cssUrl(src) : "none");
        host.classList.add("on");
      } else {
        host.classList.remove("on");
      }
    }, 140);
  }
  doc.addEventListener("pointerover", (e) => {
    if (!finePointer() || !(e.target instanceof Element)) return;
    const card = e.target.closest(".film-card");
    if (!card) return;
    const img = card.querySelector(".poster img");
    if (img?.src) ambient(img.src);
  });

  // Drifting colour orbs and a film-grain layer inside #ambient. They're created here, not in the
  // HTML, so the page still works without them; CSS animates them and hides them for reduced motion.
  function buildAmbientLayers() {
    const host = doc.getElementById("ambient");
    if (!host || host.querySelector(".ambient-orbs")) return;
    const orbs = doc.createElement("span");
    orbs.className = "ambient-orbs";
    for (let i = 1; i <= 3; i++) orbs.append(Object.assign(doc.createElement("i"), { className: `orb orb-${i}` }));
    const grain = Object.assign(doc.createElement("span"), { className: "ambient-grain" });
    host.append(orbs, grain);
  }
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", buildAmbientLayers, { once: true });
  else buildAmbientLayers();

  // The orbs lean gently towards the pointer (depth parallax). One rAF per frame at most.
  let ambientFrame = 0;
  doc.addEventListener("pointermove", (e) => {
    if (ambientFrame || reduced() || !finePointer()) return;
    ambientFrame = requestAnimationFrame(() => {
      ambientFrame = 0;
      const host = doc.getElementById("ambient");
      if (!host) return;
      host.style.setProperty("--ax", ((e.clientX / root.innerWidth) - 0.5).toFixed(3));
      host.style.setProperty("--ay", ((e.clientY / root.innerHeight) - 0.5).toFixed(3));
    });
  }, { passive: true });

  // ---------- Film tint: the page takes on the colours of the film you're looking at ----------
  const paletteCache = new Map();
  const SAMPLE = 32;

  const hex = (rgb) => `#${rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("")}`;

  /** Lift very dark colours and calm very bright ones so they work as a glow on the ink background. */
  function tame([r, g, b]) {
    const max = Math.max(r, g, b) || 1;
    const lift = max < 110 ? 110 / max : max > 235 ? 235 / max : 1;
    return [r * lift, g * lift, b * lift];
  }

  /**
   * Two colours from an image: the most vivid one (saturation x brightness weighted) and the average.
   * Reading pixels needs CORS, and image.tmdb.org sends no Access-Control-Allow-Origin header, so only
   * same-origin images (the bundled ./posters/) are sampled; anything else resolves to null and the
   * caller keeps its fallback colours. Any other failure (tainted canvas, 404) also resolves to null.
   */
  function sampleColors(src) {
    if (!src) return Promise.resolve(null);
    let url;
    try { url = new URL(src, doc.baseURI); } catch { return Promise.resolve(null); }
    if (url.origin !== root.location.origin) return Promise.resolve(null);
    if (paletteCache.has(url.href)) return paletteCache.get(url.href);
    const job = new Promise((resolve) => {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => {
        try {
          const canvas = doc.createElement("canvas");
          canvas.width = SAMPLE; canvas.height = SAMPLE;
          const g = canvas.getContext("2d", { willReadFrequently: true });
          g.drawImage(img, 0, 0, SAMPLE, SAMPLE);
          const data = g.getImageData(0, 0, SAMPLE, SAMPLE).data;
          const avg = [0, 0, 0]; const vivid = [0, 0, 0];
          let n = 0; let weight = 0;
          for (let i = 0; i < data.length; i += 4) {
            const r = data[i]; const gr = data[i + 1]; const b = data[i + 2];
            const max = Math.max(r, gr, b); const min = Math.min(r, gr, b);
            avg[0] += r; avg[1] += gr; avg[2] += b; n++;
            const w = ((max - min) / (max || 1)) * (max / 255) ** 2;   // saturation x brightness²
            vivid[0] += r * w; vivid[1] += gr * w; vivid[2] += b * w; weight += w;
          }
          const mean = avg.map((v) => v / n);
          const pop = weight > 0.5 ? vivid.map((v) => v / weight) : mean;
          resolve([hex(tame(pop)), hex(tame(mean))]);
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = url.href;
    });
    paletteCache.set(url.href, job);
    return job;
  }

  let tintToken = 0;
  /**
   * Tint the page with a film's colours: --film-c1 / --film-c2 on <body>, which the ambient wash, orbs
   * and buttons pick up. `fallback` (e.g. the genre hues) applies at once and is refined by the poster
   * sample. Pass null to clear (the router does this on every navigation).
   */
  function filmTint(src, fallback = null) {
    const token = ++tintToken;
    const body = doc.body;
    const apply = (pair) => {
      if (token !== tintToken) return;
      if (!pair) return;
      body.style.setProperty("--film-c1", pair[0]);
      body.style.setProperty("--film-c2", pair[1]);
      body.classList.add("film-tinted");
    };
    if (!src && !fallback) {
      body.classList.remove("film-tinted");
      body.style.removeProperty("--film-c1");
      body.style.removeProperty("--film-c2");
      return Promise.resolve(null);
    }
    apply(fallback);
    return sampleColors(src).then((pair) => { apply(pair); return pair; });
  }

  // ---------- Action bursts: particles that match what you did ----------
  const BURST = {
    watchlist: { color: "var(--lime)", shape: "dot", n: 10 },
    watched: { color: "var(--green)", shape: "dot", n: 10 },
    watching: { color: "var(--blue)", shape: "dot", n: 8 },
    like: { color: "var(--red)", shape: "heart", n: 8 },
    rate: { color: "var(--gold)", shape: "star", n: 8 },
    list: { color: "var(--blue)", shape: "dot", n: 8 },
  };
  function burst(anchor, kind = "watchlist") {
    if (!anchor || reduced() || !anchor.isConnected) return;
    const spec = BURST[kind] || BURST.watchlist;
    const r = anchor.getBoundingClientRect();
    const layer = doc.createElement("span");
    layer.className = "burst";
    layer.setAttribute("aria-hidden", "true");
    layer.style.left = `${r.left + r.width / 2}px`;
    layer.style.top = `${r.top + r.height / 2}px`;
    layer.style.setProperty("--c", spec.color);
    for (let i = 0; i < spec.n; i++) {
      const p = doc.createElement("i");
      p.className = `burst-p burst-${spec.shape}`;
      const angle = (Math.PI * 2 * i) / spec.n + Math.random() * 0.4;
      const dist = 22 + Math.random() * 20;
      p.style.setProperty("--dx", `${(Math.cos(angle) * dist).toFixed(1)}px`);
      p.style.setProperty("--dy", `${(Math.sin(angle) * dist).toFixed(1)}px`);
      p.style.setProperty("--d", `${(Math.random() * 80).toFixed(0)}ms`);
      layer.append(p);
    }
    layer.append(Object.assign(doc.createElement("b"), { className: "burst-ring" }));
    doc.body.append(layer);
    anchor.classList.remove("pop");
    void anchor.offsetWidth;
    anchor.classList.add("pop");
    setTimeout(() => { layer.remove(); anchor.classList.remove("pop"); }, 900);
  }

  // ---------- Confetti (roulette win) ----------
  function confetti(anchor) {
    if (reduced()) return;
    const r = anchor?.getBoundingClientRect?.() || { left: root.innerWidth / 2, top: root.innerHeight / 3, width: 0, height: 0 };
    const layer = doc.createElement("span");
    layer.className = "confetti";
    layer.setAttribute("aria-hidden", "true");
    layer.style.left = `${r.left + r.width / 2}px`;
    layer.style.top = `${r.top + r.height / 2}px`;
    const colors = ["var(--lime)", "var(--gold)", "var(--sand)", "var(--blue)", "#ffffff"];
    for (let i = 0; i < 60; i++) {
      const p = doc.createElement("i");
      const angle = Math.random() * Math.PI * 2;
      const dist = 80 + Math.random() * 220;
      p.style.setProperty("--dx", `${(Math.cos(angle) * dist).toFixed(0)}px`);
      p.style.setProperty("--dy", `${(Math.sin(angle) * dist - 60).toFixed(0)}px`);
      p.style.setProperty("--rot", `${Math.round(Math.random() * 720 - 360)}deg`);
      p.style.setProperty("--c", colors[i % colors.length]);
      p.style.setProperty("--d", `${Math.round(Math.random() * 120)}ms`);
      layer.append(p);
    }
    doc.body.append(layer);
    setTimeout(() => layer.remove(), 1800);
  }

  // ---------- Count-up numbers ----------
  function countUp(node, target, { duration = 1100, format = (n) => Math.round(n).toLocaleString() } = {}) {
    if (!node) return node;
    if (reduced() || !Number.isFinite(target)) { node.textContent = format(target || 0); return node; }
    node.textContent = format(0);
    const start = () => {
      const t0 = performance.now();
      const frame = (now) => {
        const t = Math.min(1, (now - t0) / duration);
        node.textContent = format(target * (1 - (1 - t) ** 3));
        if (t < 1) requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    };
    if (!io) { start(); return node; }
    const watcher = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { watcher.disconnect(); start(); }
    });
    watcher.observe(node);
    return node;
  }

  /** Called by the router after each page render. A page can ask for an ambient image with data-ambient. */
  let routeTimer = 0;
  function pageEnter(mainEl) {
    mainEl.classList.remove("page-enter");
    void mainEl.offsetWidth;
    mainEl.classList.add("page-enter");
    // Spin the logo's star on every navigation.
    doc.body.classList.remove("route-change");
    void doc.body.offsetWidth;
    doc.body.classList.add("route-change");
    clearTimeout(routeTimer);
    routeTimer = setTimeout(() => doc.body.classList.remove("route-change"), 950);
    ambient(mainEl.querySelector("[data-ambient]")?.dataset.ambient || null);
    onScroll();
  }

  MR.motion = { scan, burst, confetti, countUp, ambient, pageEnter, reduced, sampleColors, filmTint };
})(globalThis);
