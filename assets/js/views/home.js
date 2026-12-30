"use strict";
/* Home: film of the day, up next from the watchlist, curated rows, and ways into browsing. */
(function (root) {
  const MR = root.MR;
  const { h, icon, ctx, poster, filmHref, browseHref, personHref, row } = MR.ui;
  const views = (MR.views = MR.views || {});

  function filmOfTheDay() {
    const C = ctx.core;
    const lib = ctx.library;
    // Prefer something the user hasn't watched and that has its details loaded; fall back to the whole list.
    const pool = ctx.films.filter((f) => !f.partial && lib.statusOf(f.key) !== "watched");
    const films = pool.length ? pool : ctx.films;
    const film = films[C.dailyIndex(films.length)];
    if (!film) return null;
    return h(`section.spotlight${film.backdrop ? ".has-backdrop" : ""}`,
      film.backdrop ? h("div.hero-backdrop", { aria: { hidden: "true" } },
        h("img", { src: film.backdrop, alt: "", decoding: "async", onerror: (e) => e.target.remove() })) : null,
      h("div.spotlight-inner",
        h("a.spotlight-poster", { href: filmHref(film), tabIndex: -1, aria: { hidden: "true" } }, poster(film, "lg")),
        h("div.spotlight-text",
          h("p.eyebrow", icon("sparkle", 14), "Film of the day"),
          h("h1.spotlight-title", h("a", { href: filmHref(film) }, film.title)),
          h("p.hero-meta", [film.year, film.directors[0], C.formatRuntime(film.runtime)].filter(Boolean).join(" · ")),
          film.overview ? h("p.spotlight-overview", film.overview) : null,
          h("div.spotlight-actions",
            h("a.btn.btn-primary", { href: filmHref(film) }, "View film"),
            h("a.btn", { href: "#/roulette" }, icon("dice", 16), "Spin the roulette")))));
  }

  function upNext() {
    const lib = ctx.library;
    const keys = [...lib.keysWithStatus("watching"), ...lib.keysWithStatus("watchlist")];
    // Highest priority first, keeping the user's manual order within each priority.
    const films = keys.map((k) => ctx.byKey.get(k)).filter(Boolean)
      .map((film, i) => [film, i])
      .sort((a, b) => (lib.statusOf(b[0].key) === "watching") - (lib.statusOf(a[0].key) === "watching")
        || (lib.entry(b[0].key)?.priority || 0) - (lib.entry(a[0].key)?.priority || 0) || a[1] - b[1])
      .map(([film]) => film);
    return row("Up next", films.slice(0, 20), {
      href: "#/library/watchlist",
      subtitle: films.length ? "From your watchlist, highest priority first" : null,
      empty: "Your watchlist is empty. Press + on any poster to save it for later.",
    });
  }

  function recentlyWatched() {
    const lib = ctx.library;
    const films = lib.keysWithStatus("watched").map((k) => ctx.byKey.get(k)).filter(Boolean)
      .sort((a, b) => (lib.entry(b.key)?.watchedAt || 0) - (lib.entry(a.key)?.watchedAt || 0));
    return films.length ? row("Recently watched", films.slice(0, 20), { href: "#/library/watched" }) : null;
  }

  function quickLinks(title, items) {
    return h("section.row",
      h("div.row-head", h("h2.row-title", title)),
      h("div.pill-grid", items.map(([label, href, count]) => h("a.pill", { href }, h("span", label), count != null ? h("span.pill-count", String(count)) : null))));
  }

  views.home = () => {
    const C = ctx.core;
    const films = ctx.films;
    const unseen = (list) => list.filter((f) => ctx.library.statusOf(f.key) !== "watched");
    const genres = C.tally(films, C.FACETS.genres);
    const decades = C.tally(films, C.FACETS.decades).sort((a, b) => a[0] - b[0]);
    const directors = [...C.buildPeople(films).values()]
      .filter((p) => p.roles.Director >= 3)
      .sort((a, b) => b.roles.Director - a.roles.Director || a.name.localeCompare(b.name))
      .slice(0, 18);

    const topGenre = genres.slice(0, 3).map(([g]) => g);
    return h("div.home",
      filmOfTheDay(),
      upNext(),
      recentlyWatched(),
      row("The Top 25", films.filter((f) => f.rank).slice(0, 25), { href: browseHref({ rankMax: 25 }), subtitle: "Letterboxd's highest-rated films" }),
      row("Under 100 minutes", unseen(C.query(films, { runtimeMax: 99, sort: "rating" })).slice(0, 20),
        { href: browseHref({ runtimeMax: 99, sort: "rating" }), subtitle: "Great films for a weeknight" }),
      topGenre.map((g) => row(g, unseen(C.query(films, { genres: [g] })).slice(0, 20), { href: browseHref({ genres: [g] }) })),
      row("Before 1960", unseen(C.query(films, { yearMax: 1959 })).slice(0, 20), { href: browseHref({ yearMax: 1959, sort: "oldest" }), subtitle: "Classics of early cinema" }),
      row("Epics: 3 hours and up", C.query(films, { runtimeMin: 180, sort: "longest" }).slice(0, 20), { href: browseHref({ runtimeMin: 180, sort: "longest" }) }),
      quickLinks("Browse by genre", genres.map(([g, n]) => [g, browseHref({ genres: [g] }), n])),
      quickLinks("Browse by decade", decades.map(([d, n]) => [C.decadeLabel(d), browseHref({ decades: [d] }), n])),
      quickLinks("Directors with 3+ films in the list", directors.map((p) => [p.name, personHref(p.name), p.roles.Director])));
  };
})(globalThis);
