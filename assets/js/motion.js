"use strict";
/*
 * Frame+ motion layer: scroll reveals, poster tilt and sheen, cursor spotlights, magnetic buttons,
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

  MR.motion = { scan, burst, confetti, countUp, ambient, pageEnter, reduced };
})(globalThis);
