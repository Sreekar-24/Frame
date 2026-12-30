"use strict";
/*
 * Roulette: pick a random film from a chosen pool. The winner is drawn uniformly from the whole pool
 * (Web Crypto, rejection sampling); the wheel shows up to 24 segments including the winner and the
 * animation lands on it. The result uses the same layout as the film page.
 */
(function (root) {
  const MR = root.MR;
  const { h, icon, ctx, filmHref, toast } = MR.ui;
  const views = (MR.views = MR.views || {});
  const MAX_SEGMENTS = 24;
  const COLORS = ["#141417", "#1b1b20", "#17171b", "#202026"];
  const ACCENTS = ["#d4f54a", "#c9a96e", "#7aa7ff", "#f2f0ea"];

  const SOURCES = [
    ["all", "All films"], ["watchlist", "My watchlist"], ["watching", "Currently watching"], ["watched", "Films I've watched (rewatch)"],
    ["list", "One of my lists"], ["genre", "A genre"], ["person", "A director or actor"],
  ];
  // Sources whose films are not filtered by "skip watched" (it would empty them or contradict them).
  const IGNORE_SKIP = new Set(["watching", "watched"]);
  const RUNTIME = [["Any length", 0], ["Under 90 min", 89], ["Under 2 hours", 120], ["Under 2½ hours", 150]];
  // Same cut-offs as Browse, so a shared link means the same thing on both pages.
  const TOP = [["Any rank", 0], ["Top 500", 500], ["Top 250", 250], ["Top 100", 100], ["Top 50", 50], ["Top 25", 25]];
  const RATING = [["Any rating", 0], ["7+", 7], ["7.5+", 7.5], ["8+", 8], ["8.5+", 8.5]];
  const VOTES = [["Any number", 0], ["500+", 500], ["1,000+", 1000], ["5,000+", 5000], ["10,000+", 10000]];
  const FACET_LIMIT = 25;   // country / language selects list the most common values only

  const reducedMotion = () => root.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const fromPresets = (presets, value) => (presets.some(([, v]) => v === value) ? value : 0);
  let moreOpen = false;   // "More filters" stays open across re-renders once the user opens it

  function readOptions(params) {
    const source = SOURCES.some(([v]) => v === params.get("source")) ? params.get("source") : "all";
    return {
      source,
      list: params.get("list") || "",
      genre: params.get("genre") || "",
      person: (params.get("person") || "").slice(0, 120),
      decade: Number(params.get("decade")) || 0,
      runtimeMax: Number(params.get("runtime")) || 0,
      top: fromPresets(TOP, Number(params.get("top"))),
      ratingMin: fromPresets(RATING, Number(params.get("rt"))),
      votesMin: fromPresets(VOTES, Number(params.get("v"))),
      country: (params.get("c") || "").slice(0, 80),
      language: (params.get("lang") || "").slice(0, 80),
      skipWatched: params.get("watched") !== "1",
    };
  }

  function writeOptions(o) {
    const p = new URLSearchParams();
    if (o.source !== "all") p.set("source", o.source);
    if (o.source === "list" && o.list) p.set("list", o.list);
    if (o.source === "genre" && o.genre) p.set("genre", o.genre);
    if (o.source === "person" && o.person) p.set("person", o.person);
    if (o.decade) p.set("decade", String(o.decade));
    if (o.runtimeMax) p.set("runtime", String(o.runtimeMax));
    if (o.top) p.set("top", String(o.top));
    if (o.ratingMin) p.set("rt", String(o.ratingMin));
    if (o.votesMin) p.set("v", String(o.votesMin));
    if (o.country) p.set("c", o.country);
    if (o.language) p.set("lang", o.language);
    if (!o.skipWatched) p.set("watched", "1");
    const qs = p.toString();
    history.replaceState(null, "", `#/roulette${qs ? `?${qs}` : ""}`);
  }

  /** Films the roulette can pick from under the current options. */
  function pool(o) {
    const lib = ctx.library;
    const C = ctx.core;
    let films;
    if (o.source === "watchlist" || o.source === "watching" || o.source === "watched") films = lib.keysWithStatus(o.source).map((k) => ctx.byKey.get(k)).filter(Boolean);
    else if (o.source === "list") films = (lib.list(o.list)?.items || []).map((k) => ctx.byKey.get(k)).filter(Boolean);
    else films = ctx.films;
    if (o.source === "genre" && o.genre) films = films.filter((f) => f.genres.includes(o.genre));
    if (o.source === "person" && o.person) films = films.filter((f) => C.ROLE_FIELDS.some(([field]) => C.namesFor(f, field).includes(o.person)));
    const filters = C.rouletteFilters(o);
    films = films.filter((f) => C.matches(f, filters));
    if (o.skipWatched && !IGNORE_SKIP.has(o.source)) films = films.filter((f) => lib.statusOf(f.key) !== "watched");
    return films;
  }

  /** Pick the winner, then up to MAX_SEGMENTS-1 distinct decoys; winner placed at a random slot. */
  function buildWheel(films) {
    const C = ctx.core;
    const winner = films[C.randomIndex(films.length)];
    const others = films.filter((f) => f !== winner);
    const decoys = [];
    const take = Math.min(MAX_SEGMENTS - 1, others.length);
    for (let i = 0; i < take; i++) {
      const j = i + C.randomIndex(others.length - i);   // partial Fisher–Yates
      [others[i], others[j]] = [others[j], others[i]];
      decoys.push(others[i]);
    }
    const slot = C.randomIndex(decoys.length + 1);
    const segments = [...decoys.slice(0, slot), winner, ...decoys.slice(slot)];
    return { winner, segments, slot };
  }

  // ---------- Canvas wheel ----------
  function createWheel() {
    const canvas = h("canvas.wheel-canvas", { aria: { hidden: "true" } });
    const g = canvas.getContext("2d");
    let segments = [];
    let rotation = 0;
    let size = 0;

    const shorten = (title, max) => (title.length > max ? `${title.slice(0, max - 1).trimEnd()}…` : title);

    function resize() {
      const css = Math.min(canvas.parentElement?.clientWidth || 420, 520);
      const dpr = Math.min(root.devicePixelRatio || 1, 2);
      size = css;
      canvas.width = Math.round(css * dpr);
      canvas.height = Math.round(css * dpr);
      canvas.style.width = `${css}px`;
      canvas.style.height = `${css}px`;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw();
    }

    function draw() {
      if (!size) return;
      const r = size / 2;
      g.clearRect(0, 0, size, size);
      const n = Math.max(segments.length, 1);
      const seg = (Math.PI * 2) / n;
      for (let i = 0; i < n; i++) {
        const start = rotation + i * seg;
        g.beginPath();
        g.moveTo(r, r);
        g.arc(r, r, r - 4, start, start + seg);
        g.closePath();
        g.fillStyle = COLORS[i % COLORS.length];
        g.fill();
        g.strokeStyle = "rgba(255,255,255,0.08)";
        g.lineWidth = 1;
        g.stroke();
        // accent rim
        g.beginPath();
        g.arc(r, r, r - 6, start + 0.01, start + seg - 0.01);
        g.strokeStyle = ACCENTS[i % ACCENTS.length];
        g.lineWidth = 4;
        g.stroke();
        const film = segments[i];
        if (!film) continue;
        g.save();
        g.translate(r, r);
        g.rotate(start + seg / 2);
        g.textAlign = "right";
        g.textBaseline = "middle";
        g.fillStyle = "#f2f0ea";
        const fontSize = Math.max(10, Math.min(14, (seg * r) / 2.4));
        g.font = `600 ${fontSize}px Inter, system-ui, -apple-system, "Segoe UI", sans-serif`;
        g.fillText(shorten(film.title, n > 16 ? 20 : 26), r - 18, 0);
        g.restore();
      }
      // hub
      g.beginPath();
      g.arc(r, r, r * 0.14, 0, Math.PI * 2);
      g.fillStyle = "#09090b";
      g.fill();
      g.lineWidth = 3;
      g.strokeStyle = "#d4f54a";
      g.stroke();
    }

    /** Animate so segment `slot` stops under the pointer at the top. Resolves when done. */
    function spinTo(slot) {
      const n = segments.length;
      const seg = (Math.PI * 2) / n;
      const pointer = -Math.PI / 2;
      const jitter = (ctx.core.randomIndex(1000) / 1000 - 0.5) * seg * 0.6;
      const targetMod = pointer - (slot + 0.5) * seg + jitter;
      const tau = Math.PI * 2;
      const current = ((rotation % tau) + tau) % tau;
      let delta = (((targetMod - current) % tau) + tau) % tau;
      const turns = reducedMotion() ? 0 : 5 + ctx.core.randomIndex(3);
      delta += turns * tau;
      const from = rotation;
      const duration = reducedMotion() ? 1 : 4200 + ctx.core.randomIndex(800);
      const ease = (t) => 1 - (1 - t) ** 4;
      return new Promise((resolve) => {
        const t0 = performance.now();
        const frame = (now) => {
          const t = Math.min(1, (now - t0) / duration);
          rotation = from + delta * ease(t);
          draw();
          if (t < 1) requestAnimationFrame(frame);
          else resolve();
        };
        requestAnimationFrame(frame);
      });
    }

    function setSegments(list) {
      segments = list;
      draw();
    }

    return { canvas, resize, setSegments, spinTo };
  }

  function optionsForm(o, onChange) {
    const C = ctx.core;
    const lib = ctx.library;
    const set = (change) => onChange({ ...o, ...change });
    const select = (label, value, options, onSel) => h("label.field", h("span.field-label", label),
      h("select.input", { onchange: (e) => onSel(e.target.value) },
        options.map(([v, text]) => h("option", { value: String(v), selected: String(v) === String(value) }, text))));

    const extra = [];
    if (o.source === "list") {
      const lists = lib.lists();
      extra.push(lists.length
        ? select("List", o.list, [["", "Choose a list…"], ...lists.map((l) => [l.id, `${l.name} (${l.items.length})`])], (v) => set({ list: v }))
        : h("p.muted.small", "You have no lists yet. Create one from any film page."));
    }
    if (o.source === "genre") {
      extra.push(select("Genre", o.genre, [["", "Choose a genre…"], ...C.tally(ctx.films, C.FACETS.genres).map(([g, n]) => [g, `${g} (${n})`])], (v) => set({ genre: v })));
    }
    if (o.source === "person") {
      const people = [...C.buildPeople(ctx.films).values()]
        .map((p) => ({ name: p.name, n: new Set(p.credits.map((c) => c.film.key)).size }))
        .filter((p) => p.n >= 3)
        .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
      extra.push(select("Person (3+ films)", o.person, [["", "Choose a person…"], ...people.map((p) => [p.name, `${p.name} (${p.n})`])],
        (v) => set({ person: v })));
    }
    const decades = C.tally(ctx.films, C.FACETS.decades).map(([d]) => d).sort((a, b) => a - b);
    // The most common countries / languages, plus the current choice if it came from a shared link.
    const topValues = (facet, current) => {
      const values = C.tally(ctx.films, C.FACETS[facet]).slice(0, FACET_LIMIT).map(([v, n]) => [v, `${v} (${n})`]);
      return current && !values.some(([v]) => v === current) ? [...values, [current, current]] : values;
    };
    const refined = [o.top, o.ratingMin, o.votesMin, o.country, o.language].filter(Boolean).length;
    return h("div.roulette-options",
      select("Spin from", o.source, SOURCES, (v) => set({ source: v })),
      extra,
      select("Letterboxd rank", o.top, TOP.map(([label, v]) => [v, label]), (v) => set({ top: Number(v) })),
      h("div.field-grid",
        select("Decade", o.decade, [[0, "Any decade"], ...decades.map((d) => [d, C.decadeLabel(d)])], (v) => set({ decade: Number(v) })),
        select("Runtime", o.runtimeMax, RUNTIME.map(([label, v]) => [v, label]), (v) => set({ runtimeMax: Number(v) }))),
      h("details.roulette-more", { open: moreOpen || refined > 0, ontoggle: (e) => { moreOpen = e.target.open; } },
        h("summary", "More filters", refined ? h("span.count-pill", String(refined)) : null),
        h("div.field-grid",
          select("TMDB rating", o.ratingMin, RATING.map(([label, v]) => [v, label]), (v) => set({ ratingMin: Number(v) })),
          select("TMDB votes", o.votesMin, VOTES.map(([label, v]) => [v, label]), (v) => set({ votesMin: Number(v) })),
          select("Country", o.country, [["", "Any country"], ...topValues("countries", o.country)], (v) => set({ country: v })),
          select("Language", o.language, [["", "Any language"], ...topValues("languages", o.language)], (v) => set({ language: v })))),
      IGNORE_SKIP.has(o.source) ? null : h("label.check-row",
        h("input", { type: "checkbox", checked: o.skipWatched, onchange: (e) => set({ skipWatched: e.target.checked }) }),
        h("span.check-label", "Skip films I've watched")));
  }

  function historyPanel() {
    const spins = ctx.library.state.spins.slice(0, 10);
    if (!spins.length) return null;
    return h("section.spin-history",
      h("div.row-head", h("h2.row-title", "Recent spins"),
        h("button.link-btn", { type: "button", onclick: () => ctx.library.clearSpins() }, "Clear")),
      h("ol.history-list", spins.map((s) => {
        const film = ctx.byKey.get(s.key);
        if (!film) return null;
        return h("li", h("a", { href: filmHref(film) }, film.title), h("span.muted.small", ` ${film.year || ""} · ${new Date(s.at).toLocaleString()}`));
      })));
  }

  views.roulette = (route) => {
    const lib = ctx.library;
    let o = readOptions(route.params);
    let spinning = false;
    const wheel = createWheel();
    const stage = h("div.wheel-stage", h("div.wheel-halo", { aria: { hidden: "true" } }), h("div.wheel-pointer", { aria: { hidden: "true" } }), wheel.canvas);
    const optsHost = h("div.options-host");
    const poolInfo = h("p.pool-info", { aria: { live: "polite" } });
    const spinBtn = h("button.btn.btn-primary.btn-lg.spin-btn.magnetic", { type: "button" }, icon("dice", 20), "Spin");
    const result = h("div.roulette-result", { tabIndex: -1 });
    const historyHost = h("div.history-host");
    const announcer = h("p.sr-only", { aria: { live: "assertive" } });

    let poolSignature = "";

    /** Re-render options and pool info; redraw the wheel only when the pool itself changed. */
    function refresh() {
      const films = pool(o);
      optsHost.replaceChildren(optionsForm(o, (next) => { o = next; writeOptions(o); refresh(); }));
      poolInfo.textContent = films.length ? `${films.length} film${films.length === 1 ? "" : "s"} in the pool` : "No films match these options.";
      spinBtn.disabled = spinning || !films.length;
      const signature = films.map((f) => f.key).join(",");
      if (!spinning && signature !== poolSignature) {
        poolSignature = signature;
        wheel.setSegments(films.length ? buildWheel(films).segments : []);
      }
      historyHost.replaceChildren(historyPanel() || "");
    }

    async function spin() {
      const films = pool(o);
      if (spinning || !films.length) return;
      spinning = true;
      spinBtn.disabled = true;
      stage.classList.add("spinning");
      const { winner, segments, slot } = buildWheel(films);
      wheel.setSegments(segments);
      await wheel.spinTo(slot);
      spinning = false;
      poolSignature = films.map((f) => f.key).join(",");   // keep the landed wheel on screen
      stage.classList.remove("spinning");
      stage.classList.add("landed");
      setTimeout(() => stage.classList.remove("landed"), 1200);
      MR.motion?.confetti(stage);
      lib.recordSpin(winner.key);
      announcer.textContent = `The roulette picked ${winner.title}${winner.year ? ` (${winner.year})` : ""}.`;
      showResult(winner);
      refresh();
    }

    function showResult(film) {
      const actions = [
        h("button.btn.btn-primary", { type: "button", onclick: () => { stage.scrollIntoView({ behavior: "smooth", block: "center" }); spin(); } }, icon("dice", 16), "Spin again"),
        h("a.btn", { href: filmHref(film) }, "Open film page"),
      ];
      result.replaceChildren(MR.filmView.renderFilm(film, { mode: "result", actions }));
      MR.motion?.ambient(film.poster || film.backdrop || null);   // the backdrop wash follows the winner
      result.focus({ preventScroll: true });
      result.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
    }

    spinBtn.addEventListener("click", spin);
    const off = lib.onChange((change) => {
      if (!result.isConnected) { off(); return; }
      if (change.type === "spins") historyHost.replaceChildren(historyPanel() || "");
      else if (!spinning) refresh();
    });

    const onResize = MR.ui.debounce(() => {
      if (!wheel.canvas.isConnected) { root.removeEventListener("resize", onResize); return; }
      wheel.resize();
    }, 100);
    root.addEventListener("resize", onResize);
    requestAnimationFrame(() => wheel.resize());
    refresh();

    return h("div.roulette",
      h("div.page-head", h("div", h("p.eyebrow", "Can't decide?"), h("h1.page-title", "Let the wheel ", h("em", "choose"), "."),
        h("p.muted", "Narrow the pool, then spin. Every film in the pool has exactly the same chance."))),
      h("div.roulette-layout",
        h("div.roulette-controls.spot", optsHost, poolInfo, spinBtn),
        stage),
      announcer,
      result,
      historyHost);
  };
})(globalThis);
