"use strict";
/*
 * MovieRoulette app shell: loads the film data, owns the hash router, header search and footer.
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
  const films = C.loadFilms(root.MOVIE_DATA);
  const library = new MR.library.Library(safeStorage());
  Object.assign(ctx, { films, byKey: new Map(films.map((f) => [f.key, f])), library, core: C, go });

  function safeStorage() {
    try { return root.localStorage; } catch { return null; }
  }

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
      const film = ctx.byKey.get(r.parts[1] || "");
      return film ? [MR.filmView.renderFilm(film, { mode: "page" }), `${film.title}${film.year ? ` (${film.year})` : ""}`] : notFound("That film isn't in the Top 500 data.");
    },
  };

  function notFound(message = "There's no page at this address.") {
    return [h("div.empty-state.page", h("h1", "Page not found"), h("p.muted", message),
      h("div.btn-row", h("a.btn.btn-primary", { href: "#/" }, "Go home"), h("a.btn", { href: "#/browse" }, "Browse films"))), "Not found"];
  }

  const scrollPositions = new Map();
  let currentHash = null;

  function render({ keepScroll = false } = {}) {
    const route = parseRoute();
    if (currentHash && !keepScroll) scrollPositions.set(currentHash, root.scrollY);
    const y = keepScroll ? root.scrollY : scrollPositions.get(route.hash) ?? 0;
    let node; let title;
    try {
      [node, title] = (ROUTES[route.name] || (() => notFound()))(route);
    } catch (err) {
      console.error(err);
      [node, title] = [h("div.empty-state.page", h("h1", "Something went wrong"), h("p.muted", "This page couldn't be shown. Try reloading."),
        h("a.btn", { href: "#/" }, "Go home")), "Error"];
    }
    main.replaceChildren(node);
    document.title = title ? `${title} · MovieRoulette` : "MovieRoulette: discover, track and spin the Letterboxd Top 500";
    markNav(route.name === "lists" ? "library" : route.name);
    const changedPage = currentHash !== route.hash;
    currentHash = route.hash;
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

  // ---------- Header: nav + search with suggestions ----------
  const NAV = [["home", "#/", "home", "Home"], ["browse", "#/browse", "film", "Browse"], ["library", "#/library/watchlist", "bookmark", "Library"], ["roulette", "#/roulette", "dice", "Roulette"]];
  const navLinks = new Map();
  let people = null;

  const searchInput = h("input.input.header-search-input", {
    type: "search", placeholder: "Search films, people, genres…", autocomplete: "off", spellcheck: false, maxLength: 100,
    role: "combobox", aria: { label: "Search", autocomplete: "list", expanded: "false", controls: "search-suggestions" },
  });
  const suggestions = h("ul.suggestions", { id: "search-suggestions", role: "listbox", hidden: true, aria: { label: "Suggestions" } });
  let active = -1;

  function closeSuggestions() {
    suggestions.hidden = true;
    suggestions.replaceChildren();
    searchInput.setAttribute("aria-expanded", "false");
    searchInput.removeAttribute("aria-activedescendant");
    active = -1;
  }

  function suggest() {
    const q = searchInput.value.trim();
    if (q.length < 2) { closeSuggestions(); return; }
    people ??= [...C.buildPeople(films).values()];
    const filmHits = films.map((f) => [f, C.searchScore(f, q)]).filter(([, s]) => s > 0)
      .sort((a, b) => b[1] - a[1] || a[0].rank - b[0].rank).slice(0, 6).map(([f]) => f);
    const words = C.tokens(q);
    const personHits = people.filter((p) => words.every((w) => p.fold.includes(w)))
      .sort((a, b) => b.credits.length - a.credits.length).slice(0, 4);
    const items = [
      ...filmHits.map((f) => ({ href: filmHref(f), node: [poster(f, "xs"), h("span.sug-text", h("span.sug-title", f.title), h("span.sug-meta", [f.year, f.directors[0]].filter(Boolean).join(" · ")))] })),
      ...personHits.map((p) => ({ href: personHref(p.name), node: [h("span.sug-icon", icon("user", 16)), h("span.sug-text", h("span.sug-title", p.name),
        h("span.sug-meta", `${Object.keys(p.roles).join(", ")} · ${new Set(p.credits.map((c) => c.film.key)).size} films`))] })),
      { href: `#/browse?q=${encodeURIComponent(q)}`, node: [h("span.sug-icon", icon("search", 16)), h("span.sug-text", h("span.sug-title", `See all results for “${q}”`))] },
    ];
    suggestions.replaceChildren(...items.map((item, i) => h("li", { role: "option", id: `sug-${i}`, aria: { selected: "false" } },
      h("a.suggestion", { href: item.href, tabIndex: -1, onclick: () => { searchInput.value = ""; closeSuggestions(); } }, item.node))));
    suggestions.hidden = false;
    searchInput.setAttribute("aria-expanded", "true");
    active = -1;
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

  const searchBox = h("form.header-search", { role: "search", onsubmit: (e) => e.preventDefault() },
    h("span.header-search-icon", icon("search", 16)), searchInput, suggestions);

  // "/" focuses search, like many film sites.
  document.addEventListener("keydown", (e) => {
    if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable) return;
    if (document.querySelector("dialog[open]")) return;
    e.preventDefault();
    searchInput.focus();
  });

  const menuBtn = h("button.icon-btn.menu-btn", { type: "button", aria: { label: "Menu", expanded: "false", controls: "site-nav" } }, icon("menu"));
  const nav = h("nav.site-nav", { id: "site-nav", aria: { label: "Main" } },
    NAV.map(([name, href, ic, label]) => {
      const link = h("a.nav-link", { href }, icon(ic, 17), h("span", label));
      navLinks.set(name, link);
      return link;
    }));
  menuBtn.addEventListener("click", () => {
    const open = !header.classList.contains("menu-open");
    header.classList.toggle("menu-open", open);
    menuBtn.setAttribute("aria-expanded", String(open));
  });

  function markNav(name) {
    for (const [key, link] of navLinks) {
      const on = key === name;
      link.classList.toggle("on", on);
      if (on) link.setAttribute("aria-current", "page"); else link.removeAttribute("aria-current");
    }
    header.classList.remove("menu-open");
    menuBtn.setAttribute("aria-expanded", "false");
  }

  header.replaceChildren(h("div.header-inner",
    h("a.brand", { href: "#/", aria: { label: "MovieRoulette home" } }, h("span.brand-mark", icon("dice", 20)), h("span.brand-name", "Movie", h("b", "Roulette"))),
    nav, searchBox, menuBtn));

  // ---------- Footer ----------
  const footer = document.getElementById("site-footer");
  const generated = root.MOVIE_DATA?.generatedAt ? new Date(root.MOVIE_DATA.generatedAt) : null;
  const ext = (href, label) => h("a", { href, target: "_blank", rel: "noopener noreferrer" }, label);
  footer.replaceChildren(h("div.footer-inner",
    h("p", "Rankings from ", ext("https://letterboxd.com/official/list/letterboxds-top-500-films/", "Letterboxd's Top 500"),
      ". Film details and images from ", ext("https://www.themoviedb.org", "TMDB"), "."),
    h("p.muted.small", "This product uses the TMDB API but is not endorsed or certified by TMDB. ",
      "Your library is stored only in this browser; nothing is sent anywhere."),
    h("p.muted.small", `${films.length} films`, generated && !Number.isNaN(generated.getTime()) ? ` · data updated ${generated.toLocaleDateString()}` : "")));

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
