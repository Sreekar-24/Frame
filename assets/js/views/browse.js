"use strict";
/* Browse: search, facet filters with live counts, removable chips, sorting, grid/list, URL sync. */
(function (root) {
  const MR = root.MR;
  const { h, icon, ctx, poster, filmHref, browseHref, personHref, filmCard, chip, optionChip, debounce, starsText, statusBadge, genreIcon, setGenreVars } = MR.ui;
  const views = (MR.views = MR.views || {});
  const PAGE = 60;
  const VIEW_KEY = "frame-browse-view";
  const PREVIOUS_VIEW_KEY = "movieroulette-browse-view"; // before the rename to Frame

  const STATUS_OPTIONS = [["all", "All films"], ["unseen", "Not watched"], ["watchlist", "On watchlist"],
    ["watching", "Watching"], ["watched", "Watched"], ["untracked", "Not in my library"]];
  const RUNTIME_PRESETS = [["Any length", 0, 0], ["Under 90 min", 0, 89], ["90–120 min", 90, 120], ["2–3 hours", 121, 180], ["Over 3 hours", 181, 0]];
  const RATING_PRESETS = [["Any", 0], ["7+", 7], ["7.5+", 7.5], ["8+", 8], ["8.5+", 8.5]];
  const RANK_PRESETS = [["Any", 0], ["Top 500", 500], ["Top 250", 250], ["Top 100", 100], ["Top 50", 50], ["Top 25", 25]];
  const VOTE_PRESETS = [["Any", 0], ["500+", 500], ["1,000+", 1000], ["5,000+", 5000], ["10,000+", 10000]];

  const libCtx = () => ({ statusOf: (k) => ctx.library.statusOf(k), inList: (id, k) => ctx.library.inList(id, k) });

  function readView() {
    try { return (localStorage.getItem(VIEW_KEY) || localStorage.getItem(PREVIOUS_VIEW_KEY)) === "list" ? "list" : "grid"; } catch { return "grid"; }
  }

  function listRow(film) {
    const C = ctx.core;
    const entry = ctx.library.entry(film.key);
    return h("article.film-row", { dataset: { key: film.key } },
      h("a.film-row-poster", { href: filmHref(film), tabIndex: -1, aria: { hidden: "true" } }, poster(film, "sm")),
      h("div.film-row-main",
        h("a.film-row-title", { href: filmHref(film) }, film.title, film.year ? h("span.muted", ` ${film.year}`) : null),
        h("div.film-row-meta",
          film.directors.length ? h("a.person-link", { href: personHref(film.directors[0]) }, film.directors[0]) : null,
          film.runtime ? h("span", C.formatRuntime(film.runtime)) : null,
          film.genres.slice(0, 3).length ? h("span", film.genres.slice(0, 3).join(", ")) : null)),
      h("div.film-row-side",
        film.rank ? h("span.rank-chip.static", `#${film.rank}`) : null,
        film.rating ? h("span.tmdb", icon("star", 13), film.rating.toFixed(1)) : null,
        entry?.rating ? h("span.my-stars", { title: "Your rating" }, starsText(entry.rating)) : null,
        statusBadge(film.key)));
  }

  /** Active filters as removable chips. */
  function activeChips(f, update) {
    const C = ctx.core;
    const chips = [];
    const without = (key, value) => update({ [key]: f[key].filter((v) => v !== value) });
    if (f.status !== "all") chips.push(chip(STATUS_OPTIONS.find(([v]) => v === f.status)?.[1] || f.status, () => update({ status: "all" })));
    f.genres.forEach((g) => chips.push(chip(g, () => without("genres", g))));
    f.excludeGenres.forEach((g) => chips.push(chip(`Not ${g}`, () => without("excludeGenres", g))));
    f.decades.forEach((d) => chips.push(chip(C.decadeLabel(d), () => without("decades", d))));
    f.countries.forEach((c) => chips.push(chip(c, () => without("countries", c))));
    f.languages.forEach((l) => chips.push(chip(l, () => without("languages", l))));
    f.keywords.forEach((k) => chips.push(chip(`“${k}”`, () => without("keywords", k))));
    if (f.yearMin || f.yearMax) chips.push(chip(`${f.yearMin || "…"}–${f.yearMax || "…"}`, () => update({ yearMin: 0, yearMax: 0 })));
    if (f.runtimeMin || f.runtimeMax) chips.push(chip(`${f.runtimeMin || 0}–${f.runtimeMax || "∞"} min`, () => update({ runtimeMin: 0, runtimeMax: 0 })));
    if (f.ratingMin) chips.push(chip(`TMDB ${f.ratingMin}+`, () => update({ ratingMin: 0 })));
    if (f.rankMax) chips.push(chip(`Top ${f.rankMax}`, () => update({ rankMax: 0 })));
    if (f.votesMin) chips.push(chip(`${f.votesMin.toLocaleString()}+ votes`, () => update({ votesMin: 0 })));
    if (f.person) chips.push(chip(f.person, () => update({ person: "" })));
    if (f.list) chips.push(chip(`List: ${ctx.library.list(f.list)?.name || "unknown"}`, () => update({ list: "" })));
    return chips;
  }

  function facetGroup(title, options, { collapsed = 10 } = {}) {
    const extra = options.length > collapsed;
    const body = h("div.facet-options", extra ? options.slice(0, collapsed) : options);
    const group = h("details.facet", { open: true }, h("summary", title), body);
    if (extra) {
      const more = h("button.link-btn", { type: "button", onclick: () => { body.replaceChildren(...options); more.remove(); } },
        `Show all ${options.length}`);
      group.append(more);
    }
    return group;
  }

  const presetSelect = (label, presets, current, onChange) => h("label.field",
    h("span.field-label", label),
    h("select.input", { onchange: (e) => onChange(presets[Number(e.target.value)]) },
      presets.map((p, i) => h("option", { value: String(i), selected: current(p) }, p[0]))));

  function renderFacets(facets, f, update, toggleIn) {
    const C = ctx.core;
    const lc = libCtx();
    const optionList = (facet, labels = (v) => v, order) => {
      const map = C.facetCounts(ctx.films, f, facet, lc);
      const all = C.tally(ctx.films, C.FACETS[facet]).map(([v]) => v);
      const values = order ? all.sort(order) : all;
      return values.map((v) => optionChip(labels(v), f[facet].includes(v), map.get(v) || 0, () => toggleIn(facet, v)));
    };
    const lists = ctx.library.lists();
    facets.replaceChildren(...[
      h("div.facet-head", h("h2", "Filters"),
        C.activeFilterCount(f) ? h("button.link-btn", { type: "button", onclick: () => update({ ...C.DEFAULT_FILTERS, q: f.q, sort: f.sort }) }, "Clear all") : null),
      h("label.field", h("span.field-label", "My library"),
        h("select.input", { onchange: (e) => update({ status: e.target.value }) },
          STATUS_OPTIONS.map(([v, label]) => h("option", { value: v, selected: f.status === v }, label)))),
      lists.length ? h("label.field", h("span.field-label", "In list"),
        h("select.input", { onchange: (e) => update({ list: e.target.value }) },
          h("option", { value: "" }, "Any"),
          lists.map((l) => h("option", { value: l.id, selected: f.list === l.id }, l.name)))) : null,
      facetGroup("Genres", [
        h("div.segmented.small", { role: "group", aria: { label: "Genre matching" } },
          ["any", "all"].map((m) => h(`button.seg${f.genreMode === m ? ".on" : ""}`, {
            type: "button", aria: { pressed: String(f.genreMode === m) }, onclick: () => update({ genreMode: m }),
          }, m === "any" ? "Match any" : "Match all"))),
        ...optionList("genres")], { collapsed: 30 }),
      facetGroup("Decade", optionList("decades", C.decadeLabel, (a, b) => a - b), { collapsed: 20 }),
      h("div.facet", h("div.field-grid",
        presetSelect("Runtime", RUNTIME_PRESETS, (p) => p[1] === f.runtimeMin && p[2] === f.runtimeMax,
          (p) => update({ runtimeMin: p[1], runtimeMax: p[2] })),
        presetSelect("TMDB rating", RATING_PRESETS, (p) => p[1] === f.ratingMin, (p) => update({ ratingMin: p[1] })),
        presetSelect("Letterboxd rank", RANK_PRESETS, (p) => p[1] === f.rankMax, (p) => update({ rankMax: p[1] })),
        presetSelect("TMDB votes", VOTE_PRESETS, (p) => p[1] === f.votesMin, (p) => update({ votesMin: p[1] })))),
      facetGroup("Country", optionList("countries"), { collapsed: 12 }),
      facetGroup("Original language", optionList("languages"), { collapsed: 12 })].filter(Boolean));
  }

  views.browse = (route) => {
    const C = ctx.core;
    const lib = ctx.library;
    let f = C.paramsToFilters(route.params);
    let view = readView();
    let shown = PAGE;

    const search = h("input.input.search-input", {
      type: "search", placeholder: "Search titles, people, themes…", maxLength: 120, aria: { label: "Search films" },
    });
    search.value = f.q;
    const sort = h("select.input", { aria: { label: "Sort by" } });
    const title = h("h1.page-title");
    const count = h("p.result-count", { aria: { live: "polite" } });
    const chipsBar = h("div.chips-bar");
    const facets = h("aside.facets", { aria: { label: "Filters" } });
    const results = h("div.results");
    const toggleLabel = h("span", "Filters");
    const toggleBtn = h("button.btn.facet-toggle", { type: "button", aria: { expanded: "false" } }, icon("filter", 16), toggleLabel);
    const viewBtns = ["grid", "list"].map((v) => h("button.icon-btn", {
      type: "button", aria: { label: `${v === "grid" ? "Grid" : "List"} view` },
      onclick: () => { view = v; try { localStorage.setItem(VIEW_KEY, v); } catch { /* storage blocked */ } renderResults(); },
    }, icon(v)));

    const update = (change) => {
      f = C.normalizeFilters({ ...f, ...change });
      shown = PAGE;
      history.replaceState(null, "", browseHref(f));
      render();
    };
    const toggleIn = (key, value) => update({ [key]: f[key].includes(value) ? f[key].filter((v) => v !== value) : [...f[key], value] });
    const strip = genreStrip(update);

    search.addEventListener("input", debounce(() => update({ q: search.value }), 180));
    sort.addEventListener("change", () => update({ sort: sort.value }));
    toggleBtn.addEventListener("click", () => {
      const open = facets.classList.toggle("open");
      toggleBtn.setAttribute("aria-expanded", String(open));
    });

    function renderResults() {
      const list = C.query(ctx.films, f, libCtx());
      const effective = C.effectiveSort(f);
      const active = C.activeFilterCount(f);
      sort.replaceChildren(...Object.entries(C.SORT_LABELS)
        .filter(([k]) => k !== "relevance" || f.q)
        .map(([k, label]) => h("option", { value: k, selected: k === effective }, label)));
      title.textContent = f.person || (f.list && lib.list(f.list)?.name) || (f.q ? `Results for “${f.q}”` : "Browse films");
      count.textContent = `${list.length.toLocaleString()} of ${ctx.films.length.toLocaleString()} films`;
      chipsBar.replaceChildren(...activeChips(f, update));
      viewBtns.forEach((b, i) => b.setAttribute("aria-pressed", String(view === ["grid", "list"][i])));
      toggleLabel.textContent = active ? `Filters (${active})` : "Filters";
      setGenreTheme(f);
      const liveBlock = liveSection(list);
      if (!list.length) {
        results.replaceChildren(...[h("div.empty-state", h("h2", liveBlock ? "No films in the catalogue match" : "No films match"),
          h("p.muted", liveBlock ? "Matches from TMDB are below." : "Try removing a filter or searching for something else."),
          h("a.btn", { href: "#/browse" }, "Reset everything")), liveBlock].filter(Boolean));
        return;
      }
      const items = list.slice(0, shown);
      results.replaceChildren(...[
        view === "grid" ? h("div.film-grid", items.map((film) => filmCard(film))) : h("div.film-list", items.map(listRow)),
        list.length > shown ? h("div.load-more", h("button.btn", { type: "button", onclick: () => { shown += PAGE; renderResults(); } },
          `Show more (${(list.length - shown).toLocaleString()} left)`)) : null,
        liveBlock].filter(Boolean));
    }

    // ---------- Live TMDB search: films outside the catalogue matching the text search ----------
    // Only for a plain text search (other filters can't be applied to TMDB results). Pages are kept
    // per query so re-rendering (a library change, grid/list toggle) doesn't search again.
    let liveState = null;

    function liveSection(catalogueHits) {
      const q = f.q.trim();
      if (!ctx.live.enabled || q.length < 2 || C.activeFilterCount({ ...f, q: "" }) > 0) return null;
      if (!liveState || liveState.q !== q) {
        liveState = { q, films: [], page: 0, totalPages: 1, loading: false, error: "" };
        loadLive(liveState);
      }
      const known = new Set(catalogueHits.map((film) => film.key));
      const extra = liveState.films.filter((film) => !known.has(film.key));
      const body = [];
      if (extra.length) body.push(view === "grid" ? h("div.film-grid", extra.map((film) => filmCard(film))) : h("div.film-list", extra.map(listRow)));
      if (liveState.loading) body.push(h("p.muted.live-status", "Searching TMDB…"));
      else if (liveState.error) body.push(h("p.muted.live-status", liveState.error, " ",
        h("button.link-btn", { type: "button", onclick: () => loadLive(liveState) }, "Try again")));
      else if (!extra.length) body.push(h("p.muted.live-status", "No other films on TMDB match this search."));
      if (!liveState.loading && !liveState.error && liveState.page < liveState.totalPages) {
        body.push(h("div.load-more", h("button.btn", { type: "button", onclick: () => loadLive(liveState) }, "More from TMDB")));
      }
      return h("section.live-results", { aria: { label: "More films from TMDB" } },
        h("h2.section-title", "More from TMDB"), body);
    }

    function loadLive(state) {
      if (state.loading) return;
      state.loading = true;
      state.error = "";
      ctx.live.search(state.q, state.page + 1).then((res) => {
        const seen = new Set(state.films.map((film) => film.key));
        state.films.push(...res.films.filter((film) => !seen.has(film.key)));
        state.page = res.page;
        state.totalPages = res.totalPages;
      }, (err) => {
        state.error = err?.status === 401 ? "Live TMDB search is not available right now." : "Couldn't search TMDB.";
      }).finally(() => {
        state.loading = false;
        if (liveState === state && results.isConnected) renderResults();
      });
    }

    function render() {
      strip.fill(f);
      renderFacets(facets, f, update, toggleIn);
      renderResults();
    }

    const off = lib.onChange((change) => {
      if (!results.isConnected) { off(); return; }
      if (change.type === "reload" || change.type === "lists" || (f.status !== "all" && change.type === "film")) render();
    });
    render();

    return h("div.browse",
      h("div.page-head", h("div", h("p.eyebrow", "The catalogue"), title), count),
      strip.node,
      h("div.toolbar",
        h("div.search-box", icon("search", 18), search),
        toggleBtn,
        h("label.sort", h("span.field-label", "Sort"), sort),
        h("div.view-toggle", viewBtns)),
      chipsBar,
      h("div.browse-layout", facets, results));
  };

  /** A scrollable strip of genre pills, each glowing in its own hue; one click filters to that genre. */
  function genreStrip(update) {
    const C = ctx.core;
    const node = h("div.genre-strip", { role: "group", aria: { label: "Quick genre filter" } });
    const genres = C.tally(ctx.films, C.FACETS.genres).map(([g]) => g);
    const fill = (f) => {
      const all = h(`button.genre-pill${f.genres.length ? "" : ".on"}`, { type: "button", aria: { pressed: String(!f.genres.length) },
        onclick: () => update({ genres: [] }) }, icon("sparkle", 14), "All");
      node.replaceChildren(all, ...genres.map((g) => {
        const on = f.genres.length === 1 && f.genres[0] === g;
        const pill = h(`button.genre-pill${on ? ".on" : ""}`, { type: "button", aria: { pressed: String(on) },
          onclick: () => update({ genres: on ? [] : [g] }) }, icon(genreIcon(g), 14), g);
        setGenreVars(pill, g);
        return pill;
      }));
    };
    return { node, fill };
  }

  /**
   * A single-genre browse is that genre's page: body[data-genre] switches on its themed backdrop,
   * motif and heading animation (see "Genre pages" in app.css). The router clears it on navigation.
   */
  function setGenreTheme(f) {
    const body = root.document.body;
    const genre = f.genres.length === 1 ? f.genres[0] : "";
    if (genre) {
      const [a, b] = MR.ui.genreHue(genre);
      body.dataset.genre = genre;
      body.style.setProperty("--theme-1", a);
      body.style.setProperty("--theme-2", b);
    } else {
      MR.ui.clearGenreTheme();
    }
  }

  views.browse.listRow = listRow;
})(globalThis);
