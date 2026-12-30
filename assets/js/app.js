"use strict";
/*
 * Frame app shell: loads the film data, owns the hash router, header search and footer.
 * Routes: #/  #/browse  #/film/:key  #/person/:name  #/library/:shelf  #/lists/:id  #/roulette
 */
(function (root) {
  const MR = root.MR;
  const C = MR.core;
  const { h, icon, ctx, filmHref, personHref, poster } = MR.ui;
  const views = MR.views;
  const main = document.getElementById("main");
  const header = document.getElementById("site-header");

  // ---------- Data ----------
  const storage = safeStorage();
  const config = root.MR_CONFIG && typeof root.MR_CONFIG === "object" ? root.MR_CONFIG : {};
  const rawGenres = root.MOVIE_DATA?.tmdbGenres;
  const genreNames = rawGenres && typeof rawGenres === "object" && !Array.isArray(rawGenres) ? rawGenres : {};
  const films = C.loadFilms(root.MOVIE_DATA);
  const catalogueKeys = new Set(films.map((f) => f.key));
  const byKey = new Map(films.map((f) => [f.key, f]));
  const byTmdbId = new Map(films.filter((f) => f.tmdbId).map((f) => [f.tmdbId, f]));
  const library = new MR.library.Library(storage);
  const tmdb = MR.tmdb.createClient({ token: config.tmdbToken, fetchImpl: typeof root.fetch === "function" ? root.fetch.bind(root) : null });
  const live = new Map(); // key -> film found by live search or opened by link, not (yet) in ctx.films

  function safeStorage() {
    try { return root.localStorage; } catch { return null; }
  }

  /** Add a TMDB film to the catalogue the views see (it is in the user's library or was stored). */
  function addFilm(film) {
    if (byKey.has(film.key)) return byKey.get(film.key);
    film.order = C.UNRANKED_ORDER;
    films.push(film);
    byKey.set(film.key, film);
    if (film.tmdbId && !byTmdbId.has(film.tmdbId)) byTmdbId.set(film.tmdbId, film);
    live.delete(film.key);
    return film;
  }

  // TMDB films the user saved earlier that aren't in the built catalogue.
  for (const raw of MR.tmdb.readStore(storage)) {
    const film = C.sanitizeFilm(raw);
    if (film && film.source === "tmdb" && film.chunk < 0) addFilm(film);
  }

  /** Save the added TMDB films that are still in the library or a list, so they survive a reload. */
  function persistLive() {
    const keep = films.filter((f) => !catalogueKeys.has(f.key) && (library.entry(f.key) || library.listsFor(f.key).length));
    MR.tmdb.writeStore(storage, keep.map(C.rawOf).filter(Boolean));
  }

  // A library action on a live film (from search or a direct link) adds it to the catalogue first,
  // so the library pages can show it. This listener is registered before any view's listener.
  library.onChange((change) => {
    if (change.key && !byKey.has(change.key) && live.has(change.key)) addFilm(live.get(change.key));
    if (change.type === "film" || change.type === "lists" || change.type === "reload") persistLive();
  });

  /** The catalogue film for a TMDB search result, or a stub film for one that isn't in the catalogue. */
  function fromSearch(item) {
    const known = byTmdbId.get(Number(item?.id));
    if (known) return known;
    const existing = live.get(`tmdb-${Number(item?.id)}`);
    if (existing) return existing;
    const film = C.filmFromSearchResult(item, genreNames);
    if (film) live.set(film.key, film);
    return film;
  }

  // ---------- Film details: prebuilt chunks, else live from TMDB ----------
  const chunkLoads = new Map();

  function loadChunk(n) {
    if (!chunkLoads.has(n)) {
      const promise = root.fetch(`./data/details-${n}.json`, { credentials: "same-origin" })
        .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
        .then((data) => {
          const details = data?.films && typeof data.films === "object" ? data.films : {};
          for (const film of films) {
            if (film.partial && film.chunk === n && Object.hasOwn(details, String(film.tmdbId))) C.mergeDetails(film, details[String(film.tmdbId)]);
          }
        });
      promise.catch(() => chunkLoads.delete(n));
      chunkLoads.set(n, promise);
    }
    return chunkLoads.get(n);
  }

  /** Fill in a partial film's details (cast, synopsis...). Resolves to the film, rejects if they can't be loaded. */
  async function ensureDetails(film) {
    if (!film.partial) return film;
    if (film.chunk >= 0) await loadChunk(film.chunk).catch(() => null);
    if (film.partial && tmdb.enabled) {
      const full = C.filmFromTmdb(await tmdb.details(film.tmdbId));
      if (full) C.mergeDetails(film, C.rawOf(full));
    }
    if (film.partial) throw new Error("Film details are not available");
    if (!catalogueKeys.has(film.key) && byKey.has(film.key)) persistLive();
    return film;
  }

  const liveApi = {
    get enabled() { return tmdb.enabled; },
    /** Live TMDB search. Resolves to { films, page, totalPages }. */
    async search(q, page = 1) {
      const res = await tmdb.search(q, page);
      return { films: res.results.map(fromSearch).filter(Boolean), page: res.page, totalPages: res.totalPages };
    },
  };

  Object.assign(ctx, { films, byKey, library, core: C, go, live: liveApi, ensureDetails });

  function go(hash) {
    if (location.hash === hash) render();
    else location.hash = hash;
  }

  // ---------- Router ----------
  function parseRoute() {
    const raw = location.hash.replace(/^#\/?/, "");
    const [path, query = ""] = raw.split("?");
    const parts = path.split("/").filter(Boolean).map((p) => { try { return decodeURIComponent(p); } catch { return p; } });
    return { name: parts[0] || "home", parts, params: new URLSearchParams(query), hash: location.hash || "#/" };
  }

  const ROUTES = {
    home: () => [views.home(), ""],
    browse: (r) => [views.browse(r), "Browse"],
    roulette: (r) => [views.roulette(r), "Roulette"],
    library: (r) => [views.library(r), "Your library"],
    lists: (r) => (r.parts[1] ? [views.list(r), library.list(r.parts[1])?.name || "List"] : [views.library({ ...r, parts: ["library", "lists"] }), "Lists"]),
    person: (r) => [views.person(r), r.parts.slice(1).join("/")],
    film: (r) => {
      const key = r.parts[1] || "";
      const film = ctx.byKey.get(key) || live.get(key);
      if (film) return [MR.filmView.renderFilm(film, { mode: "page" }), `${film.title}${film.year ? ` (${film.year})` : ""}`];
      const id = MR.tmdb.idFromKey(key);
      if (!id) return notFound("There's no film at this address. The link may be wrong or out of date.", "Film not found");
      if (!tmdb.enabled) return notFound("That film isn't in the catalogue, and live TMDB lookups are off.", "Film not found");
      return [loadFilmPage(id, r.hash), "Loading…"];
    },
  };

  /** A film opened by a direct link that isn't in the catalogue: fetch it from TMDB, then show it. */
  function loadFilmPage(id, hash) {
    const page = h("div.empty-state.page", h("h1", "Loading film…"), h("p.muted", "Getting the details from TMDB."));
    tmdb.details(id).then((data) => {
      const film = C.filmFromTmdb(data);
      if (!film) throw new MR.tmdb.TmdbError("not a film", 404);
      if (!byKey.has(film.key)) live.set(film.key, film);
      if (location.hash === hash) render({ keepScroll: true });
    }).catch((err) => {
      if (location.hash !== hash) return;
      // 404: TMDB has no such film (or it's an adult title we don't show). Anything else is a network problem.
      const missing = err?.status === 404;
      const [node, title] = missing
        ? notFound(`TMDB has no film with the id ${id}. It may have been removed, or the link is wrong.`, "Film not found")
        : notFound("This film couldn't be loaded from TMDB. Check your connection and try again.", "Couldn't load film", true);
      main.replaceChildren(node);
      document.title = `${title} · Frame`;
    });
    return page;
  }

  function notFound(message = "There's no page at this address.", heading = "Page not found", retry = false) {
    return [h("div.empty-state.page.empty-cinematic",
      h("span.empty-icon", icon("reel", 44)),
      h("h1", heading), h("p.muted", message),
      h("div.btn-row",
        retry ? h("button.btn.btn-primary", { type: "button", onclick: () => render({ keepScroll: true }) }, "Try again") : null,
        h(`a.btn${retry ? "" : ".btn-primary.magnetic"}`, { href: "#/" }, "Go back home", icon("arrow", 16)),
        h("a.btn", { href: "#/browse" }, "Browse films"))), heading];
  }

  const scrollPositions = new Map();
  let currentHash = null;

  function render({ keepScroll = false } = {}) {
    const route = parseRoute();
    if (currentHash && !keepScroll) scrollPositions.set(currentHash, root.scrollY);
    const y = keepScroll ? root.scrollY : scrollPositions.get(route.hash) ?? 0;
    let node; let title;
    // Page-level themes are set by the view being rendered; reset them so they never leak across pages.
    MR.ui.clearGenreTheme();
    MR.motion?.filmTint(null);
    try {
      [node, title] = (ROUTES[route.name] || (() => notFound()))(route);
    } catch (err) {
      console.error(err);
      [node, title] = [h("div.empty-state.page", h("h1", "Something went wrong"), h("p.muted", "This page couldn't be shown. Try reloading."),
        h("a.btn", { href: "#/" }, "Go home")), "Error"];
    }
    main.replaceChildren(node);
    document.title = title ? `${title} · Frame` : "Frame · Cinema, for the curious";
    markNav(navFor(route));
    const changedPage = currentHash !== route.hash;
    currentHash = route.hash;
    document.body.dataset.route = route.name;
    if (changedPage && !keepScroll) MR.motion?.pageEnter(main);
    requestAnimationFrame(() => root.scrollTo(0, y));
    if (changedPage && !keepScroll) {
      // Move focus to the new page for keyboard and screen-reader users, without scrolling.
      const heading = main.querySelector("h1");
      if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
    }
  }

  root.addEventListener("hashchange", () => { closeSuggestions(); render(); });
  root.addEventListener("scroll", () => { if (currentHash) scrollPositions.set(currentHash, root.scrollY); }, { passive: true });

  // Another tab changed the library: reload it and redraw the current page in place.
  root.addEventListener("storage", (e) => {
    if (e.key !== MR.library.STORAGE_KEY && e.key !== null) return;
    library.reload();
    const active = document.activeElement;
    if (active && main.contains(active) && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return;
    render({ keepScroll: true });
  });

  // ---------- Shell: sidebar rail (bottom tab bar on phones) + top bar with search ----------
  // [key, href, icon, label]. The rail never collapses into a hamburger: it becomes an icon rail on
  // tablets and a bottom tab bar on phones.
  const NAV = [
    ["home", "#/", "compass", "Discover"], ["browse", "#/browse", "film", "Films"],
    ["watchlist", "#/library/watchlist", "bookmark", "Watchlist"], ["diary", "#/library/watched", "diary", "Diary"],
    ["lists", "#/library/lists", "lists", "Lists"], ["roulette", "#/roulette", "dice", "Roulette"],
  ];
  const navLinks = new Map();
  let people = null;

  /** The Frame wordmark: letters that rise in one by one, and a star mark that spins. */
  function brand(extra = "") {
    return h(`a.brand${extra}`, { href: "#/", aria: { label: "Frame home" } },
      h("span.brand-word", { aria: { hidden: "true" } }, [..."FRAME"].map((ch, i) => {
        const letter = h("span.brand-letter", ch);
        letter.style.setProperty("--i", String(i));
        return letter;
      })),
      h("span.brand-plus", { aria: { hidden: "true" } }, icon("sparkle", 18)));
  }

  const searchInput = h("input.input.header-search-input", {
    type: "search", placeholder: "Search movies, directors, genres…", autocomplete: "off", spellcheck: false, maxLength: 100,
    role: "combobox", aria: { label: "Search", autocomplete: "list", expanded: "false", controls: "search-suggestions" },
  });
  const suggestions = h("ul.suggestions", { id: "search-suggestions", role: "listbox", hidden: true, aria: { label: "Suggestions" } });
  let active = -1;

  let suggestRun = 0;

  function closeSuggestions() {
    suggestRun++;
    suggestions.hidden = true;
    suggestions.replaceChildren();
    searchInput.setAttribute("aria-expanded", "false");
    searchInput.removeAttribute("aria-activedescendant");
    active = -1;
  }

  const filmItem = (f) => ({ href: filmHref(f), node: [poster(f, "xs"), h("span.sug-text", h("span.sug-title", f.title),
    h("span.sug-meta", [f.year, f.directors[0] || (f.rank ? "" : "TMDB")].filter(Boolean).join(" · ")))] });

  function showSuggestions(items) {
    suggestions.replaceChildren(...items.map((item, i) => h("li", { role: "option", id: `sug-${i}`, aria: { selected: "false" } },
      h("a.suggestion", { href: item.href, tabIndex: -1, onclick: () => { searchInput.value = ""; closeSuggestions(); } }, item.node))));
    suggestions.hidden = false;
    searchInput.setAttribute("aria-expanded", "true");
    searchInput.removeAttribute("aria-activedescendant");
    active = -1;
  }

  function suggest() {
    const q = searchInput.value.trim();
    if (q.length < 2) { closeSuggestions(); return; }
    const run = ++suggestRun;
    people ??= [...C.buildPeople(films).values()];
    const filmHits = films.map((f) => [f, C.searchScore(f, q)]).filter(([, s]) => s > 0)
      .sort((a, b) => b[1] - a[1] || a[0].order - b[0].order).slice(0, 6).map(([f]) => f);
    const words = C.tokens(q);
    const personHits = people.filter((p) => words.every((w) => p.fold.includes(w)))
      .sort((a, b) => b.credits.length - a.credits.length).slice(0, 4);
    const personItems = personHits.map((p) => ({ href: personHref(p.name), node: [h("span.sug-icon", icon("user", 16)), h("span.sug-text", h("span.sug-title", p.name),
      h("span.sug-meta", `${Object.keys(p.roles).join(", ")} · ${new Set(p.credits.map((c) => c.film.key)).size} films`))] }));
    const seeAll = { href: `#/browse?q=${encodeURIComponent(q)}`, node: [h("span.sug-icon", icon("search", 16)), h("span.sug-text", h("span.sug-title", `See all results for “${q}”`))] };
    showSuggestions([...filmHits.map(filmItem), ...personItems, seeAll]);

    // Then add live TMDB matches the catalogue doesn't have, unless the user has started moving through the list.
    if (!tmdb.enabled || filmHits.length >= 6) return;
    liveApi.search(q).then(({ films: hits }) => {
      if (run !== suggestRun || active >= 0 || suggestions.hidden) return;
      const shown = new Set(filmHits.map((f) => f.key));
      const extra = hits.filter((f) => !shown.has(f.key)).slice(0, 6 - filmHits.length);
      if (extra.length) showSuggestions([...filmHits.map(filmItem), ...extra.map(filmItem), ...personItems, seeAll]);
    }, () => { /* offline or TMDB unavailable: the catalogue results are enough */ });
  }

  function highlight(index) {
    const options = [...suggestions.children];
    if (!options.length) return;
    active = (index + options.length) % options.length;
    options.forEach((o, i) => o.setAttribute("aria-selected", String(i === active)));
    searchInput.setAttribute("aria-activedescendant", options[active].id);
    options[active].scrollIntoView({ block: "nearest" });
  }

  searchInput.addEventListener("input", MR.ui.debounce(suggest, 120));
  searchInput.addEventListener("focus", () => { if (searchInput.value.trim().length >= 2) suggest(); });
  searchInput.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); if (suggestions.hidden) suggest(); highlight(active + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); highlight(active - 1); }
    else if (e.key === "Escape") { if (!suggestions.hidden) { e.preventDefault(); closeSuggestions(); } }
    else if (e.key === "Enter") {
      e.preventDefault();
      const q = searchInput.value.trim();
      const target = active >= 0 ? suggestions.children[active]?.querySelector("a")?.getAttribute("href") : q ? `#/browse?q=${encodeURIComponent(q)}` : null;
      if (target) { searchInput.value = ""; closeSuggestions(); searchInput.blur(); go(target); }
    }
  });
  document.addEventListener("click", (e) => { if (!searchBox.contains(e.target)) closeSuggestions(); });

  const isMac = /Mac|iPhone|iPad/.test(root.navigator?.platform || root.navigator?.userAgent || "");
  const searchBox = h("form.header-search", { role: "search", onsubmit: (e) => e.preventDefault() },
    h("span.header-search-icon", icon("search", 17)), searchInput,
    h("kbd.search-kbd", { aria: { hidden: "true" } }, isMac ? "⌘K" : "Ctrl K"), suggestions);

  // "/" or Ctrl/Cmd+K focuses search.
  document.addEventListener("keydown", (e) => {
    const isK = (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k";
    if (!isK && (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey)) return;
    if (!isK && (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable)) return;
    if (document.querySelector("dialog[open]")) return;
    e.preventDefault();
    searchInput.focus();
    searchInput.select();
  });

  const indicator = h("span.rail-indicator", { aria: { hidden: "true" } });
  const nav = h("nav.rail-nav", { id: "site-nav", aria: { label: "Main" } },
    indicator,
    NAV.map(([name, href, ic, label]) => {
      const link = h(`a.rail-link.rail-${name}`, { href, title: label }, h("span.rail-icon", icon(ic, 19)), h("span.rail-label", label));
      navLinks.set(name, link);
      return link;
    }));

  const watchCount = h("span.rail-count", { aria: { hidden: "true" } });
  navLinks.get("watchlist").append(watchCount);

  // The rail's quote card, with a small hand-drawn wave (SVG built with the DOM, no innerHTML).
  const wave = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  wave.setAttribute("viewBox", "0 0 120 24");
  wave.setAttribute("class", "rail-wave");
  wave.setAttribute("aria-hidden", "true");
  const wavePath = document.createElementNS("http://www.w3.org/2000/svg", "path");
  wavePath.setAttribute("d", "M2 18c14 0 18-10 30-10s14 8 26 8 16-12 28-12 18 6 32 4");
  wave.append(wavePath);
  const quote = h("div.rail-card.spot",
    h("span.rail-card-icon", icon("reel", 22)),
    h("p.rail-card-text", "Cinema", h("br"), h("em", "is a feeling.")),
    wave);

  const rail = document.getElementById("site-rail");
  rail.setAttribute("aria-label", "Site");
  rail.replaceChildren(brand(".rail-brand"), nav, quote);

  function moveIndicator() {
    const on = nav.querySelector(".rail-link.on");
    if (!on) { indicator.classList.remove("show"); return; }
    const vertical = getComputedStyle(nav).flexDirection === "column";
    indicator.classList.add("show");
    indicator.style.setProperty("--ix", `${on.offsetLeft}px`);
    indicator.style.setProperty("--iy", `${on.offsetTop}px`);
    indicator.style.setProperty("--iw", `${on.offsetWidth}px`);
    indicator.style.setProperty("--ih", `${on.offsetHeight}px`);
    indicator.classList.toggle("vertical", vertical);
  }
  root.addEventListener("resize", MR.ui.debounce(moveIndicator, 80));

  function syncCounts() {
    const n = library.counts().watchlist;
    watchCount.textContent = n ? String(n) : "";
    watchCount.hidden = !n;
  }
  library.onChange(syncCounts);
  syncCounts();

  function markNav(name) {
    for (const [key, link] of navLinks) {
      const on = key === name;
      link.classList.toggle("on", on);
      if (on) link.setAttribute("aria-current", "page"); else link.removeAttribute("aria-current");
    }
    requestAnimationFrame(moveIndicator);
  }

  /** Which nav item a route belongs to. */
  function navFor(route) {
    if (route.name === "lists") return "lists";
    if (route.name === "library") return { watched: "diary", lists: "lists", watching: "watchlist" }[route.parts[1]] || "watchlist";
    if (route.name === "person" || route.name === "film") return "browse";
    return route.name;
  }

  const surprise = h("a.icon-btn.top-action.magnetic", { href: "#/roulette", title: "Spin the roulette", aria: { label: "Spin the roulette" } }, icon("dice", 18));
  const back = h("button.icon-btn.top-back", { type: "button", aria: { label: "Go back" }, title: "Back", onclick: () => history.back() }, icon("arrowLeft", 18));

  header.replaceChildren(h("div.topbar-inner",
    brand(".top-brand"), back, searchBox, h("div.top-actions", surprise)));

  // ---------- Footer ----------
  const footer = document.getElementById("site-footer");
  const generated = root.MOVIE_DATA?.generatedAt ? new Date(root.MOVIE_DATA.generatedAt) : null;
  const ext = (href, label) => h("a", { href, target: "_blank", rel: "noopener noreferrer" }, label);
  const swatches = h("div.footer-swatches", { aria: { hidden: "true" } }, ["ink", "graphite", "lime", "sand", "blue"].map((c) => h(`span.swatch.swatch-${c}`)));
  footer.replaceChildren(h("div.footer-inner",
    h("div.footer-top", brand(".footer-brand"), h("span.footer-line", { aria: { hidden: "true" } }),
      h("p.footer-motto", "Discover · Track · Reflect"), h("span.footer-line", { aria: { hidden: "true" } }), swatches),
    h("div.footer-grid",
      h("p", "Rankings from ", ext("https://letterboxd.com/official/list/letterboxds-top-500-films/", "Letterboxd's Top 500"),
        ". Film details, images and the wider catalogue from ", ext("https://www.themoviedb.org", "TMDB"), "."),
      h("p.muted.small", "This product uses the TMDB API but is not endorsed or certified by TMDB. ",
        "Your library is stored only in this browser. ",
        tmdb.enabled ? "Searches are sent to TMDB to find films outside the catalogue." : ""),
      h("p.muted.small.mono", `${catalogueKeys.size.toLocaleString()} films`, generated && !Number.isNaN(generated.getTime()) ? ` · updated ${generated.toLocaleDateString()}` : "")),
    h("p.footer-tag", "Cinematic. Minimal. Yours.")));

  // ---------- Start ----------
  if (!films.length) {
    main.replaceChildren(h("div.empty-state.page", h("h1", "Film data is missing"),
      h("p.muted", "movie-data.js wasn't loaded. Build the site with "), h("code", "python scripts/build_movie_data.py"),
      h("p.muted", " and open the generated _site/index.html.")));
    markNav("");
  } else {
    if (!location.hash) history.replaceState(null, "", "#/");
    if ("scrollRestoration" in history) history.scrollRestoration = "manual";
    render();
  }
})(globalThis);
