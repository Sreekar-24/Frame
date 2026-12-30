"use strict";
/*
 * Frame UI toolkit: element builder, icons, film cards, star ratings, toasts and dialogs.
 * Text always goes in through textContent; nothing here uses innerHTML.
 */
(function (root) {
  const MR = (root.MR = root.MR || {});
  const SVG_NS = "http://www.w3.org/2000/svg";

  /** h("a.card", {href, onclick, dataset:{k:v}, aria:{label}}, child, "text", [more]) */
  function h(spec, attrs, ...children) {
    const [tag, ...classes] = spec.split(".");
    const node = document.createElement(tag || "div");
    if (classes.length) node.className = classes.join(" ");
    if (attrs && (typeof attrs !== "object" || attrs instanceof Node || Array.isArray(attrs))) {
      children.unshift(attrs);
      attrs = null;
    }
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value == null || value === false) continue;
      if (key === "class") node.className += (node.className ? " " : "") + value;
      else if (key === "dataset") Object.assign(node.dataset, value);
      else if (key === "aria") for (const [k, v] of Object.entries(value)) { if (v != null) node.setAttribute(`aria-${k}`, String(v)); }
      else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2), value);
      else if (key === "text") node.textContent = value;
      else if (key === "style") node.style.cssText = value; // CSSOM, allowed by the CSP (unlike a style attribute)
      else if (key in node && key !== "list" && key !== "type" && key !== "form") node[key] = value;
      else node.setAttribute(key, value === true ? "" : String(value));
    }
    append(node, children);
    return node;
  }

  function append(node, children) {
    for (const child of children.flat(Infinity)) {
      if (child == null || child === false || child === "") continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  // ---------- Frame icon set ----------
  // 24x24 grid, 1.75 strokes, round joins. Each part is its own <path class="ip ip-N"> so CSS can
  // animate parts separately (the eye's pupil, dice pips, the frame's star). "f:" parts are filled.
  const ICONS = {
    search: ["M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z", "M15.5 15.5 20 20"],
    plus: ["M12 5v14", "M5 12h14"],
    check: ["M5 12.5l4.5 4.5L19 7"],
    eye: ["M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z", "M12 9.25a2.75 2.75 0 1 0 0 5.5 2.75 2.75 0 0 0 0-5.5z"],
    play: ["M8 5.5v13l10.5-6.5z"],
    playCircle: ["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", "f:M10 8.5v7l5.5-3.5z"],
    clock: ["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", "M12 7.5V12l3 2"],
    heart: ["M12 20s-7-4.4-9-9.2C1.7 7.4 4 4 7.3 4c2 0 3.6 1.2 4.7 2.8C13.1 5.2 14.7 4 16.7 4 20 4 22.3 7.4 21 10.8 19 15.6 12 20 12 20z"],
    star: ["M12 3l2.8 5.8 6.2.9-4.5 4.4 1.1 6.2L12 17.4l-5.6 2.9 1.1-6.2L3 9.7l6.2-.9z"],
    list: ["M9 6.5h11M9 12h11M9 17.5h11", "M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01"],
    lists: ["M4 4.5h7v7H4zM13 4.5h7v7h-7zM4 13.5h7v7H4z", "M16.5 14v6M13.5 17h6"],
    grid: ["M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4zM13.5 13.5H20V20h-6.5z"],
    filter: ["M4 6h16", "M7 12h10", "M10 18h4"],
    x: ["M6.5 6.5l11 11M17.5 6.5l-11 11"],
    up: ["M12 19V5", "M5.5 11.5 12 5l6.5 6.5"],
    down: ["M12 5v14", "M18.5 12.5 12 19l-6.5-6.5"],
    top: ["M5 4.5h14", "M12 20V9", "M6.5 14.5 12 9l5.5 5.5"],
    grip: ["M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01"],
    note: ["M5 4h10l4 4v12H5z", "M14 4v5h5", "M8.5 13h7M8.5 16.5h4.5"],
    trash: ["M4 7h16", "M10 11v6M14 11v6", "M6 7l1 13h10l1-13", "M9 7V4h6v3"],
    edit: ["M4 20h4L19 9l-4-4L4 16z", "M14 6l4 4"],
    external: ["M14 4h6v6", "M20 4l-9 9", "M18 14v6H4V6h6"],
    home: ["M3.5 11 12 4l8.5 7", "M5.5 9.5V20h13V9.5", "M10 20v-5.5h4V20"],
    compass: ["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", "f:M15.5 8.5l-2 5-5 2 2-5z"],
    film: ["M5 3.5h14v17H5z", "M8.5 3.5v17M15.5 3.5v17", "M5 8h3.5M5 12h3.5M5 16h3.5M15.5 8H19M15.5 12H19M15.5 16H19"],
    clapper: ["M4 10h16v9.5H4z", "M4 10 5.2 5.4 19 2.8 20 6.6 4 10", "M8.6 4.8l2 4M13.4 3.9l2 4"],
    reel: ["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", "M12 6.5a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2zM12 14.3a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2zM6.5 12a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 0 0-3.2 0zM14.3 12a1.6 1.6 0 1 0 3.2 0 1.6 1.6 0 0 0-3.2 0z"],
    ticket: ["M4 6.5h16v3.2a2.3 2.3 0 0 0 0 4.6v3.2H4v-3.2a2.3 2.3 0 0 0 0-4.6z", "M14 6.5v11"],
    diary: ["M5 4.5h14v16H5z", "M5 9h14", "M9 2.5v4M15 2.5v4", "M9 13.5h.01M12 13.5h.01M15 13.5h.01M9 16.5h.01M12 16.5h.01"],
    user: ["M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M4.5 20.5c0-4 3.4-6.5 7.5-6.5s7.5 2.5 7.5 6.5"],
    users: ["M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z", "M2.5 20c0-3.5 2.9-5.8 6.5-5.8s6.5 2.3 6.5 5.8", "M16 4.4a3.5 3.5 0 0 1 0 6.3M18 14.5c2 .8 3.5 2.6 3.5 5.2"],
    bookmark: ["M6.5 3.5h11v17l-5.5-4-5.5 4z"],
    bookmarkCheck: ["M6.5 3.5h11v17l-5.5-4-5.5 4z", "M9.3 10l2 2 3.6-3.8"],
    download: ["M12 4v11", "M7 10l5 5 5-5", "M5 20h14"],
    upload: ["M12 20V9", "M7 14l5-5 5 5", "M5 4h14"],
    flag: ["M5 21V4", "M5 4h11l-2 4 2 4H5"],
    sparkle: ["M12 3c.9 4.6 3.4 7.1 8 8-4.6.9-7.1 3.4-8 8-.9-4.6-3.4-7.1-8-8 4.6-.9 7.1-3.4 8-8z"],
    frame: ["M4 8.5V4h4.5M15.5 4H20v4.5M20 15.5V20h-4.5M8.5 20H4v-4.5", "f:M12 7.2c.5 2.6 1.9 4 4.5 4.5-2.6.5-4 1.9-4.5 4.5-.5-2.6-1.9-4-4.5-4.5 2.6-.5 4-1.9 4.5-4.5z"],
    chevron: ["M9.5 6l6 6-6 6"],
    chevronLeft: ["M14.5 6l-6 6 6 6"],
    arrow: ["M5 12h14", "M13 6l6 6-6 6"],
    arrowLeft: ["M19 12H5", "M11 6l-6 6 6 6"],
    more: ["M5 12h.01M12 12h.01M19 12h.01"],
    share: ["M12 15V3.5", "M7.5 8 12 3.5 16.5 8", "M5 12.5V20h14v-7.5"],
    dice: ["M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z", "M8.5 8.5h.01M15.5 15.5h.01M15.5 8.5h.01M8.5 15.5h.01M12 12h.01"],
    globe: ["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", "M3 12h18", "M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3z"],
    bolt: ["M13 2.5 5 13.5h6l-1 8 8-11h-6z"],
    hourglass: ["M6.5 3.5h11M6.5 20.5h11", "M7.5 3.5c0 4.5 4.5 5 4.5 8.5s-4.5 4-4.5 8.5M16.5 3.5c0 4.5-4.5 5-4.5 8.5s4.5 4 4.5 8.5"],
    trophy: ["M8 4h8v5a4 4 0 0 1-8 0z", "M8 6H4.5v1.5A3.5 3.5 0 0 0 8 11M16 6h3.5v1.5A3.5 3.5 0 0 1 16 11", "M12 13v4M9.5 20.5h5"],
    masks: ["M3.5 5.5c3-1.4 6.8-1.4 9.5 0v5a4.75 4.75 0 0 1-9.5 0z", "M6.3 9h.01M10.2 9h.01M6.5 12a2.6 2.6 0 0 0 3.5 0", "M14.5 9.6c2.2-.6 4.3-.4 6 .4v4.6a4.6 4.6 0 0 1-7.9 3.2"],
  };

  function icon(name, size = 18) {
    const svg = document.createElementNS(SVG_NS, "svg");
    const key = ICONS[name] ? name : "film";
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", String(size));
    svg.setAttribute("height", String(size));
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    svg.setAttribute("class", `icon icon-${key}`);
    ICONS[key].forEach((part, i) => {
      const path = document.createElementNS(SVG_NS, "path");
      const filled = part.startsWith("f:");
      path.setAttribute("d", filled ? part.slice(2) : part);
      path.setAttribute("class", `ip ip-${i + 1}${filled ? " ip-fill" : ""}`);
      svg.append(path);
    });
    return svg;
  }

  // ---------- Colour helpers ----------
  /**
   * A CSS url() value for an image path, set through CSSOM so the CSP's style-src can stay 'self'.
   * The path is made absolute first: a relative url() inside a custom property resolves against the
   * stylesheet that uses it (assets/css/), not against the page.
   */
  const cssUrl = (src) => {
    let href = String(src);
    try { href = new URL(href, document.baseURI).href; } catch { /* keep as given */ }
    return `url("${href.replace(/["\\\n\r]/g, (c) => encodeURIComponent(c))}")`;
  };

  /** Put an image on a custom property (default --img) for the poster-glow gradients. */
  function setImageVar(node, src, name = "--img") {
    if (src) node.style.setProperty(name, cssUrl(src));
    return node;
  }

  // Each genre has its own hue pair, used for tile gradients, chip glows and the ambient wash.
  const GENRE_HUES = {
    Action: ["#ff6a2b", "#ffb347"], Adventure: ["#3ddc97", "#d4f54a"], Animation: ["#ff7ac6", "#ffd36e"],
    Comedy: ["#ffd23f", "#ff9f1c"], Crime: ["#e0a458", "#7a4419"], Documentary: ["#c9b28f", "#6f8f72"],
    Drama: ["#e2445c", "#7b2cbf"], Family: ["#7bdff2", "#b2f7ef"], Fantasy: ["#a78bfa", "#f472b6"],
    History: ["#c08a4b", "#e9d8a6"], Horror: ["#ff2a2a", "#4a0d16"], Music: ["#f72585", "#7209b7"],
    Mystery: ["#5b7cfa", "#3a0ca3"], Romance: ["#ff8fab", "#fb6f92"], "Science Fiction": ["#4cc9f0", "#4361ee"],
    "TV Movie": ["#94a3b8", "#475569"], Thriller: ["#2ec4b6", "#0b3954"], War: ["#a3b56b", "#4a5528"], Western: ["#e8913a", "#7c2d12"],
  };
  function genreHue(genre) {
    if (GENRE_HUES[genre]) return GENRE_HUES[genre];
    let hash = 0;
    for (const ch of String(genre)) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    return [`hsl(${hash % 360} 80% 62%)`, `hsl(${(hash + 40) % 360} 70% 40%)`];
  }
  const GENRE_ICONS = {
    Action: "bolt", Adventure: "compass", Animation: "sparkle", Comedy: "masks", Crime: "flag", Documentary: "globe",
    Drama: "masks", Family: "users", Fantasy: "sparkle", History: "hourglass", Horror: "eye", Music: "reel",
    Mystery: "search", Romance: "heart", "Science Fiction": "globe", "TV Movie": "film", Thriller: "eye", War: "flag", Western: "ticket",
  };
  const genreIcon = (genre) => GENRE_ICONS[genre] || "film";

  /** Set a genre's hue pair as --g1 / --g2 on a node. */
  function setGenreVars(node, genre) {
    const [a, b] = genreHue(genre);
    node.style.setProperty("--g1", a);
    node.style.setProperty("--g2", b);
    return node;
  }

  /** Remove a genre page theme from <body> (set by Browse when exactly one genre is selected). */
  function clearGenreTheme() {
    const body = document.body;
    delete body.dataset.genre;
    body.style.removeProperty("--theme-1");
    body.style.removeProperty("--theme-2");
  }

  // ---------- Shared app context (set by app.js) ----------
  const ctx = { films: [], byKey: new Map(), library: null, core: null, go: null };

  const filmHref = (film) => `#/film/${encodeURIComponent(film.key)}`;
  const personHref = (name) => `#/person/${encodeURIComponent(name)}`;
  const browseHref = (filters) => {
    const params = ctx.core.filtersToParams(filters).toString();
    return `#/browse${params ? `?${params}` : ""}`;
  };

  /** Initials from a title, for the placeholder when a poster is missing. */
  const initials = (title) => title.replace(/^(the|a|an)\s+/i, "").split(/\s+/).slice(0, 2).map((w) => w[0] || "").join("").toUpperCase();

  function poster(film, size = "md") {
    const frame = h(`div.poster.poster-${size}`);
    const fallback = h("div.poster-fallback", { aria: { hidden: "true" } }, h("span", initials(film.title)), h("small", film.title));
    frame.append(fallback);
    if (film.genres?.[0]) setGenreVars(frame, film.genres[0]);
    if (film.poster) {
      const img = h("img", { src: film.poster, alt: `${film.title} poster`, loading: "lazy", decoding: "async" });
      img.addEventListener("error", () => img.remove(), { once: true });
      img.addEventListener("load", () => frame.classList.add("loaded"), { once: true });
      if (img.complete && img.naturalWidth) frame.classList.add("loaded");
      frame.append(img);
    }
    return frame;
  }

  const STATUS_ICON = { watchlist: "bookmark", watching: "play", watched: "eye" };

  function statusBadge(key) {
    const entry = ctx.library.entry(key);
    const wrap = h("div.card-badges");
    if (entry?.status) {
      wrap.append(h(`span.badge.badge-${entry.status}`, { title: MR.library.STATUS_LABELS[entry.status] },
        icon(STATUS_ICON[entry.status], 13)));
    }
    if (entry?.priority && entry.status !== "watched") {
      wrap.append(h(`span.badge.badge-prio.prio-${entry.priority}`, { title: `${MR.library.PRIORITY_LABELS[entry.priority]} priority` },
        "!".repeat(entry.priority)));
    }
    if (entry?.liked) wrap.append(h("span.badge.badge-like", { title: "Liked" }, icon("heart", 13)));
    return wrap;
  }

  /** Poster card used in grids and rows. Quick actions toggle watchlist and watched without opening the film. */
  function filmCard(film, { showRank = true, meta } = {}) {
    const key = film.key;
    const card = h("article.film-card", { dataset: { key } });
    if (film.genres?.[0]) setGenreVars(card, film.genres[0]);
    const glow = setImageVar(h("span.card-glow", { aria: { hidden: "true" } }), film.poster);
    const shade = h("span.card-shade", { aria: { hidden: "true" } },
      h("span.card-shade-title", film.title),
      h("span.card-shade-meta", [film.year, film.genres?.[0]].filter(Boolean).join(" · ")),
      film.rating ? h("span.card-shade-rating", icon("star", 12), film.rating.toFixed(1)) : null);
    const link = h("a.film-card-link", { href: filmHref(film), aria: { label: `${film.title} (${film.year || "year unknown"})` } },
      poster(film), h("span.card-sheen", { aria: { hidden: "true" } }), shade,
      showRank && film.rank ? h("span.rank-chip", h("span.rank-hash", "#"), String(film.rank)) : null);
    const quick = h("div.quick-actions");
    const watchBtn = h("button.quick.quick-watchlist", { type: "button" });
    const seenBtn = h("button.quick.quick-watched", { type: "button" });
    const sync = () => {
      const status = ctx.library.statusOf(key);
      watchBtn.replaceChildren(icon(status === "watchlist" ? "bookmarkCheck" : "bookmark", 16));
      watchBtn.title = status === "watchlist" ? "On your watchlist (click to remove)" : "Add to watchlist";
      watchBtn.setAttribute("aria-pressed", String(status === "watchlist"));
      watchBtn.setAttribute("aria-label", `${watchBtn.title}: ${film.title}`);
      seenBtn.replaceChildren(icon(status === "watched" ? "check" : "eye", 16));
      seenBtn.title = status === "watched" ? "Watched (click to undo)" : "Mark as watched";
      seenBtn.setAttribute("aria-pressed", String(status === "watched"));
      seenBtn.setAttribute("aria-label", `${seenBtn.title}: ${film.title}`);
      card.dataset.status = status;
      card.querySelector(".card-badges")?.replaceWith(statusBadge(key));
    };
    const act = (btn, status) => {
      toggleStatusToast(film, status);
      sync();
      MR.motion?.burst(btn, status);
    };
    watchBtn.addEventListener("click", () => act(watchBtn, "watchlist"));
    seenBtn.addEventListener("click", () => act(seenBtn, "watched"));
    quick.append(watchBtn, seenBtn);
    const info = h("div.film-card-info",
      h("a.film-card-title", { href: filmHref(film) }, film.title),
      h("div.film-card-meta", meta ?? [film.year || "—", film.genres?.[0] ? ` · ${film.genres[0]}` : ""].join("")));
    card.append(glow, link, statusBadge(key), quick, info);
    sync();
    return card;
  }

  function toggleStatusToast(film, status) {
    const before = ctx.library.statusOf(film.key);
    ctx.library.toggleStatus(film.key, status);
    const after = ctx.library.statusOf(film.key);
    const labels = MR.library.STATUS_LABELS;
    const message = after ? `${film.title} → ${labels[after]}` : `${film.title} removed from ${labels[before]}`;
    toast(message, { undo: () => ctx.library.setStatus(film.key, before), kind: after ? "success" : "info", icon: after ? STATUS_ICON[after] : "x" });
  }

  /** Horizontal scrolling row with a title, optional "see all" link, and prev/next buttons. */
  function row(title, films, { href, subtitle, empty, card, eyebrow, size } = {}) {
    const track = h(`div.row-track${size ? `.row-track-${size}` : ""}`, { role: "list" });
    films.forEach((film, i) => {
      const item = h("div.row-item", { role: "listitem" }, card ? card(film) : filmCard(film));
      item.style.setProperty("--i", String(Math.min(i, 12)));
      track.append(item);
    });
    const scroll = (dir) => track.scrollBy({ left: dir * track.clientWidth * 0.85, behavior: "smooth" });
    const prev = h("button.icon-btn.row-nav", { type: "button", aria: { label: `Scroll ${title} left` }, onclick: () => scroll(-1) }, icon("chevronLeft"));
    const next = h("button.icon-btn.row-nav", { type: "button", aria: { label: `Scroll ${title} right` }, onclick: () => scroll(1) }, icon("chevron"));
    const edges = () => {
      prev.disabled = track.scrollLeft < 4;
      next.disabled = track.scrollLeft + track.clientWidth >= track.scrollWidth - 4;
    };
    track.addEventListener("scroll", debounce(edges, 60), { passive: true });
    requestAnimationFrame(edges);
    return h("section.row.reveal",
      h("div.row-head",
        h("div", eyebrow ? h("p.eyebrow", eyebrow) : null, h("h2.row-title", title), subtitle ? h("p.row-sub", subtitle) : null),
        h("div.row-tools",
          href ? h("a.link-more", { href }, h("span", "See all"), icon("arrow", 15)) : null,
          films.length > 4 ? [prev, next] : null)),
      films.length ? track : h("p.empty-inline", empty || "Nothing here yet."));
  }

  // ---------- Star rating (half stars, 0-10 internally) ----------
  function starRating(key, { size = 26 } = {}) {
    const wrap = h("div.stars", { role: "group", aria: { label: "Your rating" } });
    const label = h("span.stars-label");
    const sync = (preview) => {
      const value = preview ?? (ctx.library.entry(key)?.rating || 0);
      wrap.querySelectorAll(".star").forEach((star, i) => { star.dataset.fill = String(Math.max(0, Math.min(2, value - i * 2))); });
      const stars = value / 2;
      label.textContent = value ? `${stars} / 5` : "Not rated";
    };
    for (let i = 0; i < 5; i++) {
      const star = h("span.star", icon("star", size));
      for (const half of [1, 2]) {
        const value = i * 2 + half;
        star.append(h(`button.star-hit.star-hit-${half}`, {
          type: "button",
          aria: { label: `Rate ${value / 2} star${value === 2 ? "" : "s"}` },
          onclick: (e) => {
            const current = ctx.library.entry(key)?.rating || 0;
            const next = current === value ? 0 : value;
            ctx.library.setRating(key, next);
            sync();
            if (next) MR.motion?.burst(e.currentTarget.closest(".star"), "rate");
          },
          onmouseenter: () => sync(value), onfocus: () => sync(value),
          onmouseleave: () => sync(), onblur: () => sync(),
        }));
      }
      wrap.append(star);
    }
    sync();
    return h("div.stars-wrap", wrap, label);
  }

  /** Read-only star text for list rows. */
  const starsText = (rating) => (rating ? "★".repeat(Math.floor(rating / 2)) + (rating % 2 ? "½" : "") : "");

  // ---------- Toasts ----------
  let toastHost = null;
  const TOAST_ICONS = { success: "check", error: "x", info: "sparkle" };
  function toast(message, { undo, kind = "info", timeout = 4500, icon: ic } = {}) {
    toastHost ??= document.getElementById("toasts");
    if (!toastHost) return;
    const node = h(`div.toast.toast-${kind}`, { role: kind === "error" ? "alert" : "status" },
      h("span.toast-icon", icon(ic || TOAST_ICONS[kind] || "sparkle", 15)), h("span.toast-text", message),
      h("span.toast-timer", { aria: { hidden: "true" } }));
    node.style.setProperty("--t", `${timeout}ms`);
    const close = () => { node.classList.add("leaving"); setTimeout(() => node.remove(), 260); };
    if (undo) node.append(h("button.toast-undo", { type: "button", onclick: () => { undo(); close(); } }, "Undo"));
    node.append(h("button.toast-close", { type: "button", aria: { label: "Dismiss" }, onclick: close }, icon("x", 14)));
    toastHost.append(node);
    while (toastHost.children.length > 3) toastHost.firstElementChild.remove();
    setTimeout(close, timeout);
  }

  // ---------- Dialogs (native <dialog>) ----------
  function dialog(title, body, actions = []) {
    const node = h("dialog.modal", { aria: { label: title } });
    const close = () => node.close();
    node.append(
      h("div.modal-head", h("h2", title), h("button.icon-btn", { type: "button", aria: { label: "Close" }, onclick: close }, icon("x"))),
      h("div.modal-body", body),
      actions.length ? h("div.modal-actions", actions.map((a) => h(`button.btn${a.primary ? ".btn-primary" : ""}${a.danger ? ".btn-danger" : ""}`,
        { type: "button", onclick: () => { if (a.run?.() !== false) close(); } }, a.label))) : null);
    node.addEventListener("close", () => node.remove());
    node.addEventListener("click", (event) => { if (event.target === node) close(); });
    document.body.append(node);
    node.showModal();
    return node;
  }

  function confirmDialog(title, message, label, run) {
    dialog(title, h("p", message), [{ label: "Cancel" }, { label, run, danger: true }]);
  }

  /** Dialog with text fields; calls run(values). If run throws, the message is shown and the dialog stays open. */
  function formDialog(title, fields, label, run) {
    const inputs = {};
    const error = h("p.form-error", { role: "alert" });
    let node;
    const submit = () => {
      try {
        run(Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, v.value])));
        node.close();
      } catch (err) {
        error.textContent = err.message;
      }
    };
    const form = h("form.form-stack", { onsubmit: (e) => { e.preventDefault(); submit(); } },
      fields.map((f) => {
        const input = f.multiline
          ? h("textarea.input", { rows: 3, maxLength: f.max || 500, placeholder: f.placeholder || "" })
          : h("input.input", { type: "text", maxLength: f.max || 60, placeholder: f.placeholder || "" });
        input.value = f.value || "";
        inputs[f.name] = input;
        return h("label.field", h("span.field-label", f.label), input);
      }),
      h("button", { type: "submit", hidden: true }));
    node = dialog(title, [form, error], [{ label: "Cancel" }, { label, primary: true, run: () => { submit(); return false; } }]);
    Object.values(inputs)[0]?.focus();
  }

  function newListDialog(onCreated) {
    formDialog("New list", [
      { name: "name", label: "Name", placeholder: "e.g. Weekend marathon" },
      { name: "description", label: "Description (optional)", multiline: true, placeholder: "What is this list for?" },
    ], "Create list", ({ name, description }) => {
      const list = ctx.library.createList(name, description);
      onCreated?.(list);
      toast(`Created list “${list.name}”`);
    });
  }

  /** Checklist of the user's lists for one film, plus a "new list" button. */
  function listPicker(film) {
    const body = h("div.list-picker");
    const render = () => {
      const lists = ctx.library.lists();
      body.replaceChildren(...(lists.length ? lists.map((list) => h("label.check-row",
        h("input", { type: "checkbox", checked: ctx.library.inList(list.id, film.key), onchange: () => {
          const added = ctx.library.toggleInList(list.id, film.key);
          toast(`${film.title} ${added ? "added to" : "removed from"} “${list.name}”`);
          render();
        } }),
        h("span.list-dot", { style: `background:${list.color}` }),
        h("span.check-label", list.name),
        h("span.muted", String(list.items.length))))
        : [h("p.muted", "No lists yet. Create one to group films your way: “Date night”, “Criterion to-do”, “Best of Kurosawa”…")]));
    };
    render();
    dialog(`Add “${film.title}” to lists`, body, [
      { label: "+ New list", run: () => { newListDialog((list) => { ctx.library.toggleInList(list.id, film.key); render(); }); return false; } },
      { label: "Done", primary: true },
    ]);
  }

  /** Removable filter chip. */
  const chip = (label, onRemove) => h("button.chip.chip-active", { type: "button", onclick: onRemove, aria: { label: `Remove filter: ${label}` } },
    h("span", label), icon("x", 12));

  /** Toggleable option chip with a count. */
  const optionChip = (label, active, count, onToggle) => h(`button.chip${active ? ".chip-on" : ""}`,
    { type: "button", aria: { pressed: String(active) }, onclick: onToggle, disabled: !active && count === 0 },
    h("span", label), count != null ? h("span.chip-count", String(count)) : null);

  /** Debounce for search inputs. */
  function debounce(fn, ms) {
    let timer = 0;
    return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), ms); };
  }

  /** Save a text file without a network request (a Blob URL is same-origin and allowed by the CSP). */
  function downloadText(filename, content, type = "application/json") {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const link = h("a", { href: url, download: filename });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  MR.ui = {
    h, append, icon, ctx, filmHref, personHref, browseHref, poster, filmCard, statusBadge, row,
    starRating, starsText, toast, dialog, confirmDialog, formDialog, newListDialog, listPicker,
    chip, optionChip, debounce, downloadText, toggleStatusToast, STATUS_ICON,
    cssUrl, setImageVar, genreHue, genreIcon, setGenreVars, clearGenreTheme, initials,
  };
})(globalThis);
