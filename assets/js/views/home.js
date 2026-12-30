"use strict";
/* Home: cinematic hero (rotating backdrops), up next, curated rows, genre tiles, a decade timeline and directors. */
(function (root) {
  const MR = root.MR;
  const { h, icon, ctx, poster, filmHref, browseHref, personHref, row, setImageVar, setGenreVars, genreIcon } = MR.ui;
  const views = (MR.views = MR.views || {});
  const SLIDE_MS = 7000;

  /** Up to 5 films for the hero: today's pick first, then other unseen films with backdrops. */
  function heroFilms() {
    const C = ctx.core;
    const lib = ctx.library;
    const withArt = ctx.films.filter((f) => f.backdrop && !f.partial && lib.statusOf(f.key) !== "watched");
    const pool = withArt.length ? withArt : ctx.films.filter((f) => f.backdrop);
    if (!pool.length) return ctx.films.slice(0, 1);
    const start = C.dailyIndex(pool.length);
    const step = Math.max(1, Math.floor(pool.length / 5));
    const picks = [];
    for (let i = 0; i < Math.min(5, pool.length); i++) picks.push(pool[(start + i * step) % pool.length]);
    return [...new Set(picks)];
  }

  function hero() {
    const C = ctx.core;
    const films = heroFilms();
    if (!films[0]) return null;
    const stage = h("div.hero-stage.parallax", { aria: { hidden: "true" }, dataset: { speed: "0.18" } });
    const slides = films.map((film, i) => {
      const slide = setImageVar(h(`div.hero-slide${i === 0 ? ".on" : ""}`), film.backdrop || film.poster, "--bg");
      stage.append(slide);
      return slide;
    });
    const card = h("a.hero-pick.spot");
    const dots = h("div.hero-dots", { role: "group", aria: { label: "Featured films" } });
    let index = 0;
    let timer = 0;

    const restart = () => {
      clearInterval(timer);
      if (films.length < 2 || MR.motion?.reduced()) return;
      dots.style.setProperty("--slide", `${SLIDE_MS}ms`);
      timer = setInterval(() => {
        if (!stage.isConnected) { clearInterval(timer); return; }
        if (!document.hidden) show(index + 1);
      }, SLIDE_MS);
    };
    function show(i, { user = false } = {}) {
      index = (i + films.length) % films.length;
      const film = films[index];
      slides.forEach((s, j) => s.classList.toggle("on", j === index));
      [...dots.children].forEach((d, j) => { d.classList.toggle("on", j === index); d.setAttribute("aria-pressed", String(j === index)); });
      card.href = filmHref(film);
      card.setAttribute("aria-label", `${index === 0 ? "Film of the day" : "Featured"}: ${film.title}`);
      card.replaceChildren(
        poster(film, "sm"),
        h("span.hero-pick-text",
          h("span.hero-pick-eyebrow", icon("sparkle", 12), index === 0 ? "Film of the day" : "Featured"),
          h("span.hero-pick-title", film.title),
          h("span.hero-pick-meta", [film.year, film.genres[0], C.formatRuntime(film.runtime)].filter(Boolean).join(" · ")),
          film.rating ? h("span.hero-pick-rating", icon("star", 13), film.rating.toFixed(1), h("small", "/10")) : null),
        h("span.hero-pick-go", icon("arrow", 16)));
      card.classList.remove("swap");
      void card.offsetWidth;
      card.classList.add("swap");
      if (user) restart();
    }
    films.forEach((film, i) => dots.append(h("button.hero-dot", {
      type: "button", aria: { label: `Show ${film.title}` }, onclick: () => show(i, { user: true }),
    }, h("span.hero-dot-fill"))));
    show(0);
    restart();

    const counts = [
      [ctx.films.length, "films"],
      [C.tally(ctx.films, C.FACETS.genres).length, "genres"],
      [C.tally(ctx.films, C.FACETS.countries).length, "countries"],
    ];
    const stats = h("div.hero-stats", counts.map(([n, label]) => h("div.hero-stat",
      MR.motion ? MR.motion.countUp(h("span.hero-stat-n"), n) : h("span.hero-stat-n", n.toLocaleString()),
      h("span.hero-stat-l", label))));

    return h("section.hero", { dataset: { ambient: films[0].backdrop || films[0].poster || "" } },
      stage,
      h("div.hero-grain", { aria: { hidden: "true" } }),
      h("div.hero-content",
        h("p.kicker", h("span", "Explore"), h("i", "•"), h("span", "Discover"), h("i", "•"), h("span", "Enjoy")),
        h("h1.hero-title", h("span.line", "Cinema,"), h("span.line", "for the ", h("em", "curious"), ".")),
        h("p.hero-lede", "A personal space to discover, track and appreciate films: the Letterboxd Top 500 and thousands more."),
        h("div.hero-actions",
          h("a.btn.btn-primary.btn-lg.magnetic", { href: "#/browse" }, "Start exploring", icon("arrow", 18)),
          h("a.btn-play", { href: "#/roulette" }, h("span.btn-play-ring", icon("dice", 18)), h("span", "Spin the roulette"))),
        stats),
      h("div.hero-side", card, dots));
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
      empty: "Your watchlist is empty. Press the bookmark on any poster to save it for later.",
    });
  }

  function recentlyWatched() {
    const lib = ctx.library;
    const films = lib.keysWithStatus("watched").map((k) => ctx.byKey.get(k)).filter(Boolean)
      .sort((a, b) => (lib.entry(b.key)?.watchedAt || 0) - (lib.entry(a.key)?.watchedAt || 0));
    return films.length ? row("Recently watched", films.slice(0, 20), { href: "#/library/watched" }) : null;
  }

  /** Genre tiles: the best-rated poster in each genre, washed in that genre's own gradient. */
  function genreTiles(genres) {
    const C = ctx.core;
    const used = new Set();
    const tiles = genres.slice(0, 12).map(([g, n], i) => {
      const cover = C.query(ctx.films, { genres: [g], sort: "rating" }).find((f) => f.poster && !used.has(f.key))
        || ctx.films.find((f) => f.genres.includes(g) && f.poster);
      if (cover) used.add(cover.key);
      const tile = h("a.genre-tile.tilt", { href: browseHref({ genres: [g] }), aria: { label: `${g}: ${n.toLocaleString()} films` } },
        h("span.genre-art", { aria: { hidden: "true" } }),
        h("span.genre-wash", { aria: { hidden: "true" } }),
        h("span.genre-icon", { aria: { hidden: "true" } }, icon(genreIcon(g), 18)),
        h("span.genre-text", h("span.genre-name", g), h("span.genre-count", `${n.toLocaleString()} films`)));
      setGenreVars(tile, g);
      if (cover) setImageVar(tile.querySelector(".genre-art"), cover.poster);
      tile.style.setProperty("--i", String(i));
      return tile;
    });
    return h("section.row.reveal",
      h("div.row-head", h("div", h("p.eyebrow", "Moods & modes"), h("h2.row-title", "Explore by genre")),
        h("div.row-tools", h("a.link-more", { href: "#/browse" }, h("span", "See all"), icon("arrow", 15)))),
      h("div.genre-grid", tiles));
  }

  /** Decades as a timeline of bars: height = how many films, click to filter. */
  function decadeTimeline(decades) {
    const C = ctx.core;
    const max = Math.max(1, ...decades.map(([, n]) => n));
    return h("section.row.reveal",
      h("div.row-head", h("div", h("p.eyebrow", "A century of film"), h("h2.row-title", "Travel through the decades"))),
      h("div.timeline", decades.map(([d, n], i) => {
        const bar = h("a.timeline-bar", { href: browseHref({ decades: [d] }), aria: { label: `${C.decadeLabel(d)}: ${n} films` } },
          h("span.timeline-count", n.toLocaleString()),
          h("span.timeline-fill", { aria: { hidden: "true" } }),
          h("span.timeline-label", `’${String(d).slice(2)}`));
        bar.style.setProperty("--h", `${Math.max(6, Math.round((n / max) * 100))}%`);
        bar.style.setProperty("--i", String(i));
        return bar;
      })));
  }

  function directorChips(directors) {
    if (!directors.length) return null;
    return h("section.row.reveal",
      h("div.row-head", h("div", h("p.eyebrow", "Auteurs"), h("h2.row-title", "Directors with 3+ films"))),
      h("div.people-strip", directors.map((p, i) => {
        const chip = h("a.person-chip.spot", { href: personHref(p.name) },
          h("span.person-chip-avatar", { aria: { hidden: "true" } }, p.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()),
          h("span.person-chip-text", h("span.person-chip-name", p.name), h("span.person-chip-count", `${p.roles.Director} films`)));
        chip.style.setProperty("--i", String(Math.min(i, 12)));
        return chip;
      })));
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
      hero(),
      upNext(),
      recentlyWatched(),
      row("The Top 25", films.filter((f) => f.rank).slice(0, 25), { href: browseHref({ rankMax: 25 }), eyebrow: "Letterboxd", subtitle: "The highest-rated films of all time", size: "lg" }),
      genreTiles(genres),
      row("Under 100 minutes", unseen(C.query(films, { runtimeMax: 99, sort: "rating" })).slice(0, 20),
        { href: browseHref({ runtimeMax: 99, sort: "rating" }), eyebrow: "Weeknight", subtitle: "Great films that fit before bed" }),
      topGenre.map((g) => row(g, unseen(C.query(films, { genres: [g] })).slice(0, 20), { href: browseHref({ genres: [g] }), eyebrow: "Genre" })),
      decadeTimeline(decades),
      row("Before 1960", unseen(C.query(films, { yearMax: 1959 })).slice(0, 20), { href: browseHref({ yearMax: 1959, sort: "oldest" }), eyebrow: "Classics", subtitle: "Early cinema, still electric" }),
      row("Epics: 3 hours and up", C.query(films, { runtimeMin: 180, sort: "longest" }).slice(0, 20), { href: browseHref({ runtimeMin: 180, sort: "longest" }), eyebrow: "Clear your evening" }),
      directorChips(directors));
  };
})(globalThis);
