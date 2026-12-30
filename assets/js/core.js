"use strict";
/*
 * Frame core: pure data helpers with no DOM access.
 * Loaded in the browser as MR.core and in Node tests through require().
 * Everything that comes from movie-data.js is validated here, even though our own build creates it.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else (root.MR = root.MR || {}).core = api;
})(typeof globalThis !== "undefined" ? globalThis : this, () => {
  // ---------- Validation ----------
  const text = (v) => (typeof v === "string" ? v.trim() : typeof v === "number" && Number.isFinite(v) ? String(v) : "");
  const textList = (v, limit = 60) => (Array.isArray(v) ? [...new Set(v.map(text).filter(Boolean))].slice(0, limit) : []);
  const splitList = (v) => (Array.isArray(v) ? textList(v) : textList(text(v).split(/\s*,\s*/)));

  function toInt(v, min, max) {
    const n = typeof v === "number" ? v : Number.parseInt(text(v), 10);
    return Number.isFinite(n) && n >= min && n <= max ? Math.round(n) : 0;
  }

  /** Like toInt, but keeps one decimal place (for ratings such as 7.5). */
  function toDecimal(v, min, max) {
    const n = typeof v === "number" ? v : Number.parseFloat(text(v));
    return Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 10) / 10 : 0;
  }

  function safeUrl(value, hosts) {
    try {
      const url = new URL(text(value));
      return url.protocol === "https:" && hosts.includes(url.hostname) && !url.username && !url.password ? url.href : "";
    } catch {
      return "";
    }
  }

  // Images are either local build output (./posters/x.jpg) or a TMDB image path (/x.jpg) served by the TMDB CDN.
  const IMAGE_RE = /^\.\/(posters|backdrops)\/[A-Za-z0-9_-]+\.(?:jpe?g|png|webp)$/;
  const TMDB_IMAGE_RE = /^\/[A-Za-z0-9_-]+\.(?:jpe?g|png|webp)$/;
  const TMDB_IMAGE_BASE = "https://image.tmdb.org/t/p/";
  const TMDB_IMAGE_SIZES = { posters: "w342", backdrops: "w1280" };
  function safeImage(value, folder) {
    const v = text(value);
    if (TMDB_IMAGE_RE.test(v) && TMDB_IMAGE_SIZES[folder]) return `${TMDB_IMAGE_BASE}${TMDB_IMAGE_SIZES[folder]}${v}`;
    const match = IMAGE_RE.exec(v);
    return match && match[1] === folder ? match[0] : "";
  }

  function slugFromUrl(url) {
    try {
      const match = /^\/film\/([a-z0-9-]+)\/?$/.exec(new URL(url).pathname);
      return match ? match[1] : "";
    } catch {
      return "";
    }
  }

  /** Fold text for matching: lower case, no accents, '&' -> 'and', 'colour' -> 'color', punctuation -> spaces. */
  function fold(value) {
    return text(value).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
      .replace(/&/g, " and ").replace(/colour/g, "color").replace(/[^a-z0-9]+/g, " ").trim();
  }

  function sanitizeCast(value) {
    return (Array.isArray(value) ? value : []).slice(0, 30)
      .map((p) => (typeof p === "string" ? { name: text(p), character: "" } : { name: text(p?.name), character: text(p?.character).slice(0, 80) }))
      .filter((p) => p.name);
  }

  const TRAILER_RE = /^https:\/\/www\.youtube\.com\/watch\?v=[A-Za-z0-9_-]{11}$/;
  const pattern = (re, value) => (re.test(text(value)) ? text(value) : "");

  // The raw record each film was built from, so details loaded later can be merged and re-validated.
  const RAW = new WeakMap();
  /** Sort position for films without a Letterboxd rank (TMDB catalogue and live search), after every ranked film. */
  const UNRANKED_ORDER = 1_000_000;

  /**
   * Validate one film record. Two sources:
   * - "letterboxd" (default): needs a rank; key = Letterboxd slug (or rank-N).
   * - "tmdb": catalogue extras and live search results; needs a tmdbId; key = tmdb-<id>; no rank.
   * `partial` is true while a TMDB film still lacks its details (chunk file or proxy fetch pending).
   */
  function sanitizeFilm(raw) {
    if (!raw || typeof raw !== "object") return null;
    const source = raw.source === "tmdb" ? "tmdb" : "letterboxd";
    const rank = source === "letterboxd" ? toInt(raw.rank, 1, 100000) : 0;
    const tmdbId = toInt(raw.tmdbId, 1, 1e10) || null;
    const title = text(raw.title);
    if (!title || (source === "letterboxd" ? !rank : !tmdbId)) return null;
    const url = safeUrl(raw.url, ["letterboxd.com"]) || (source === "tmdb" ? `https://letterboxd.com/tmdb/${tmdbId}/` : "");
    const imdbId = pattern(/^tt\d{6,10}$/, raw.imdbId);
    const rating = Number(raw.rating);
    const releaseDate = pattern(/^\d{4}-\d{2}-\d{2}$/, raw.releaseDate);
    const chunk = Number.isInteger(raw.chunk) && raw.chunk >= 0 && raw.chunk <= 100000 ? raw.chunk : -1;
    const film = {
      key: source === "tmdb" ? `tmdb-${tmdbId}` : slugFromUrl(url) || `rank-${rank}`,
      source,
      rank,
      order: rank || UNRANKED_ORDER,
      chunk,
      partial: source === "tmdb" && (chunk >= 0 || raw.stub === true),
      title,
      year: toInt(raw.year, 1870, 2100) || toInt(releaseDate.slice(0, 4), 1870, 2100),
      url,
      originalTitle: text(raw.originalTitle),
      poster: safeImage(raw.poster, "posters"),
      backdrop: safeImage(raw.backdrop, "backdrops"),
      overview: text(raw.overview),
      tagline: text(raw.tagline),
      releaseDate,
      runtime: toInt(raw.runtime, 1, 1500),
      certification: pattern(/^[A-Za-z0-9+-]{1,8}$/, raw.certification),
      genres: textList(raw.genres),
      keywords: textList(raw.keywords),
      countries: splitList(raw.countries ?? raw.country),
      languages: textList(raw.languages),
      originalLanguage: text(raw.originalLanguage),
      directors: splitList(raw.directors ?? raw.director),
      writers: textList(raw.writers),
      composers: textList(raw.composers),
      cinematographers: textList(raw.cinematographers),
      editors: textList(raw.editors),
      cast: sanitizeCast(raw.cast),
      rating: Number.isFinite(rating) && rating > 0 && rating <= 10 ? Math.round(rating * 10) / 10 : 0,
      votes: toInt(raw.votes, 0, 1e9),
      collection: text(raw.collection),
      trailer: pattern(TRAILER_RE, raw.trailer),
      tmdbId,
      tmdbUrl: safeUrl(raw.tmdbUrl, ["www.themoviedb.org"]) || (source === "tmdb" ? `https://www.themoviedb.org/movie/${tmdbId}` : ""),
      imdbUrl: imdbId ? `https://www.imdb.com/title/${imdbId}/` : "",
    };
    if (fold(film.originalTitle) === fold(title)) film.originalTitle = "";
    film.decade = film.year ? Math.floor(film.year / 10) * 10 : 0;
    film.titleFold = fold(title);
    film.originalFold = fold(film.originalTitle);
    film.peopleFold = fold([...film.directors, ...film.writers, ...film.cast.map((c) => c.name),
      ...film.composers, ...film.cinematographers, ...film.editors].join(" "));
    film.searchFold = ` ${[film.titleFold, film.originalFold, film.peopleFold, fold(film.keywords.join(" ")),
      fold(film.genres.join(" ")), fold(film.countries.join(" ")), film.year || ""].join(" ")}`;
    RAW.set(film, raw);
    return film;
  }

  /** The raw record behind a sanitized film (for storing it or merging details later). */
  const rawOf = (film) => RAW.get(film) || null;

  /**
   * Load the catalogue: Letterboxd films by rank, then TMDB films in file order (TMDB's top-rated order).
   * Duplicate keys are dropped, and so is a TMDB film whose tmdbId is already in the catalogue.
   */
  function loadFilms(data) {
    const all = (Array.isArray(data?.films) ? data.films : []).map(sanitizeFilm).filter(Boolean);
    const ranked = all.filter((f) => f.source === "letterboxd").sort((a, b) => a.rank - b.rank);
    const extra = all.filter((f) => f.source === "tmdb");
    extra.forEach((f, i) => { f.order = 100_000 + i; });
    const keys = new Set();
    const ids = new Set();
    return [...ranked, ...extra].filter((film) => {
      if (keys.has(film.key) || (film.source === "tmdb" && ids.has(film.tmdbId))) return false;
      keys.add(film.key);
      if (film.tmdbId) ids.add(film.tmdbId);
      return true;
    });
  }

  /**
   * Merge details (a chunk entry or a converted TMDB response) into a partial film, in place, so every
   * reference to the film (byKey, rows, the library) sees them. Returns true when the film changed.
   */
  function mergeDetails(film, details) {
    const base = RAW.get(film);
    if (!base || !details || typeof details !== "object" || Array.isArray(details)) return false;
    const next = sanitizeFilm({ ...base, ...details, source: base.source, rank: base.rank, tmdbId: base.tmdbId ?? details.tmdbId,
      title: text(details.title) || base.title, chunk: -1, stub: false });
    if (!next || next.key !== film.key) return false;
    next.order = film.order;
    Object.assign(film, next);
    RAW.set(film, RAW.get(next));
    return true;
  }

  // ---------- TMDB API responses (from the search proxy) -> site records ----------
  const WRITER_JOBS = ["Screenplay", "Writer", "Story", "Novel", "Author", "Original Story"];
  const COMPOSER_JOBS = ["Original Music Composer", "Music", "Composer"];
  const YOUTUBE_KEY_RE = /^[A-Za-z0-9_-]{11}$/;
  const list = (v) => (Array.isArray(v) ? v : []);

  function languageName(code) {
    const c = text(code);
    if (!/^[a-z]{2,3}$/i.test(c)) return "";
    try { return new Intl.DisplayNames(["en"], { type: "language" }).of(c) || c.toUpperCase(); } catch { return c.toUpperCase(); }
  }

  function crewNames(crew, jobs, limit = 4) {
    const names = [];
    for (const person of crew) {
      const name = text(person?.name);
      if (jobs.includes(person?.job) && name && !names.includes(name)) names.push(name);
    }
    return names.slice(0, limit);
  }

  /** Convert a TMDB /movie/{id} response (credits, keywords, release_dates, videos appended) into a sanitized film. */
  function filmFromTmdb(d) {
    if (!d || typeof d !== "object" || d.adult === true) return null;
    const id = toInt(d.id, 1, 1e10);
    if (!id) return null;
    const credits = d.credits && typeof d.credits === "object" ? d.credits : {};
    const crew = list(credits.crew);
    const spoken = new Map(list(d.spoken_languages).map((l) => [text(l?.iso_639_1), text(l?.english_name) || text(l?.name)]));
    const us = list(d.release_dates?.results).find((r) => r?.iso_3166_1 === "US");
    const certification = list(us?.release_dates).map((r) => text(r?.certification)).find((c) => /^[A-Za-z0-9+-]{1,8}$/.test(c)) || "";
    const trailers = list(d.videos?.results)
      .filter((v) => v?.site === "YouTube" && v?.type === "Trailer" && YOUTUBE_KEY_RE.test(text(v?.key)))
      .sort((a, b) => (!a.official - !b.official) || ((a.iso_639_1 !== "en") - (b.iso_639_1 !== "en")));
    return sanitizeFilm({
      source: "tmdb",
      tmdbId: id,
      title: text(d.title) || text(d.original_title),
      originalTitle: text(d.original_title),
      overview: text(d.overview),
      tagline: text(d.tagline),
      releaseDate: text(d.release_date),
      runtime: d.runtime,
      certification,
      genres: list(d.genres).map((g) => text(g?.name)),
      keywords: list(d.keywords?.keywords).slice(0, 25).map((k) => text(k?.name)),
      countries: list(d.production_countries).map((c) => text(c?.name)),
      languages: [...spoken.values()].filter(Boolean),
      originalLanguage: spoken.get(text(d.original_language)) || languageName(d.original_language),
      directors: crewNames(crew, ["Director"]),
      writers: crewNames(crew, WRITER_JOBS),
      composers: crewNames(crew, COMPOSER_JOBS),
      cinematographers: crewNames(crew, ["Director of Photography"]),
      editors: crewNames(crew, ["Editor"]),
      cast: list(credits.cast).slice(0, 15).map((p) => ({ name: text(p?.name), character: text(p?.character) })),
      rating: Math.round(Number(d.vote_average) * 10) / 10,
      votes: d.vote_count,
      collection: text(d.belongs_to_collection?.name),
      trailer: trailers.length ? `https://www.youtube.com/watch?v=${trailers[0].key}` : "",
      imdbId: text(d.imdb_id) || text(d.external_ids?.imdb_id),
      poster: d.poster_path,
      backdrop: d.backdrop_path,
    });
  }

  /**
   * Convert one TMDB search result into a partial ("stub") film; its details are fetched when it is opened.
   * `genreNames` maps TMDB genre ids to names (movie-data.js `tmdbGenres`), since search results only carry ids.
   */
  function filmFromSearchResult(item, genreNames = null) {
    if (!item || typeof item !== "object" || item.adult === true) return null;
    const genreName = (id) => (genreNames && typeof genreNames === "object" && Object.prototype.hasOwnProperty.call(genreNames, id) ? text(genreNames[id]) : "");
    return sanitizeFilm({
      source: "tmdb", stub: true,
      tmdbId: item.id,
      title: text(item.title) || text(item.original_title),
      originalTitle: text(item.original_title),
      releaseDate: text(item.release_date),
      overview: text(item.overview),
      genres: list(item.genre_ids).map(genreName),
      originalLanguage: languageName(item.original_language),
      rating: Math.round(Number(item.vote_average) * 10) / 10,
      votes: item.vote_count,
      poster: item.poster_path,
      backdrop: item.backdrop_path,
    });
  }

  // ---------- Lookups and facets ----------
  const ROLE_FIELDS = [
    ["directors", "Director"], ["writers", "Writer"], ["cast", "Cast"],
    ["composers", "Composer"], ["cinematographers", "Cinematographer"], ["editors", "Editor"],
  ];

  const namesFor = (film, field) => (field === "cast" ? film.cast.map((c) => c.name) : film[field]);

  /** People index: name -> { name, roles: {Director: n, ...}, credits: [{film, role, character}] }. */
  function buildPeople(films) {
    const people = new Map();
    for (const film of films) {
      for (const [field, role] of ROLE_FIELDS) {
        for (const entry of film[field]) {
          const name = typeof entry === "string" ? entry : entry.name;
          if (!people.has(name)) people.set(name, { name, fold: fold(name), roles: {}, credits: [] });
          const person = people.get(name);
          person.roles[role] = (person.roles[role] || 0) + 1;
          person.credits.push({ film, role, character: typeof entry === "string" ? "" : entry.character });
        }
      }
    }
    return people;
  }

  /** Count each value of a list field (genres, countries...) across films; most common first. */
  function tally(films, pick) {
    const counts = new Map();
    for (const film of films) for (const value of new Set(pick(film))) counts.set(value, (counts.get(value) || 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
  }

  const FACETS = {
    genres: (f) => f.genres,
    decades: (f) => (f.decade ? [f.decade] : []),
    countries: (f) => f.countries,
    languages: (f) => (f.originalLanguage ? [f.originalLanguage] : []),
    keywords: (f) => f.keywords,
  };

  // ---------- Search ----------
  const tokens = (q) => fold(q).split(" ").filter(Boolean);

  /** Relevance of a film for a query (0 = no match). Every token must match the start of some word. */
  function searchScore(film, q) {
    const words = tokens(q);
    if (!words.length) return 1;
    const phrase = words.join(" ");
    let score = 0;
    for (const word of words) {
      if (!film.searchFold.includes(` ${word}`)) return 0;
      if (` ${film.titleFold}`.includes(` ${word}`) || ` ${film.originalFold}`.includes(` ${word}`)) score += 10;
      else if (` ${film.peopleFold}`.includes(` ${word}`)) score += 6;
      else score += 2;
    }
    if (film.titleFold === phrase || film.originalFold === phrase) score += 100;
    else if (film.titleFold.startsWith(phrase)) score += 50;
    else if (film.titleFold.includes(phrase)) score += 25;
    if (` ${film.peopleFold} `.includes(` ${phrase} `)) score += 30;
    return score + (1 - film.order / 10_000_000);
  }

  // ---------- Filters ----------
  const STATUSES = ["all", "unseen", "watchlist", "watching", "watched", "tracked", "untracked"];
  // Letterboxd rank first, then the TMDB catalogue in its own order, then live-search films.
  const byRank = (a, b) => a.order - b.order;
  const SORTS = {
    relevance: null,
    rank: byRank,
    rating: (a, b) => b.rating - a.rating || byRank(a, b),
    popular: (a, b) => b.votes - a.votes || byRank(a, b),
    newest: (a, b) => b.year - a.year || byRank(a, b),
    oldest: (a, b) => (a.year || 9999) - (b.year || 9999) || byRank(a, b),
    title: (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" }),
    shortest: (a, b) => (a.runtime || 9999) - (b.runtime || 9999) || byRank(a, b),
    longest: (a, b) => b.runtime - a.runtime || byRank(a, b),
  };
  const SORT_LABELS = {
    relevance: "Best match", rank: "Letterboxd rank", rating: "TMDB rating", popular: "Most voted",
    newest: "Newest", oldest: "Oldest", title: "Title A–Z", shortest: "Shortest", longest: "Longest",
  };

  const DEFAULT_FILTERS = Object.freeze({
    q: "", status: "all", genres: [], genreMode: "any", excludeGenres: [], decades: [],
    yearMin: 0, yearMax: 0, runtimeMin: 0, runtimeMax: 0, ratingMin: 0, rankMax: 0, votesMin: 0,
    countries: [], languages: [], keywords: [], person: "", list: "", sort: "",
  });
  const LIST_FILTERS = ["genres", "excludeGenres", "decades", "countries", "languages", "keywords"];
  // [min, max, parser]. Ratings keep one decimal so presets like 7.5+ survive normalisation and the URL.
  const NUMBER_FILTERS = {
    yearMin: [1870, 2100, toInt], yearMax: [1870, 2100, toInt], runtimeMin: [1, 1500, toInt],
    runtimeMax: [1, 1500, toInt], ratingMin: [1, 10, toDecimal], rankMax: [1, 100000, toInt],
    votesMin: [1, 1e9, toInt],
  };

  function normalizeFilters(input = {}) {
    const f = { ...DEFAULT_FILTERS };
    f.q = text(input.q).slice(0, 120);
    f.status = STATUSES.includes(input.status) ? input.status : "all";
    f.genreMode = input.genreMode === "all" ? "all" : "any";
    for (const key of LIST_FILTERS) {
      f[key] = key === "decades"
        ? textList(input[key], 20).map(Number).filter((d) => Number.isInteger(d) && d % 10 === 0 && d >= 1870 && d <= 2100)
        : textList(input[key], 40);
    }
    for (const [key, [min, max, parse]] of Object.entries(NUMBER_FILTERS)) f[key] = parse(input[key], min, max);
    f.person = text(input.person).slice(0, 120);
    f.list = text(input.list).slice(0, 60);
    f.sort = Object.hasOwn(SORTS, input.sort) && input.sort ? input.sort : "";
    return f;
  }

  /** The sort actually used: an explicit choice, else best match while searching, else rank. */
  const effectiveSort = (f) => (f.sort === "relevance" && !f.q ? "rank" : f.sort || (f.q ? "relevance" : "rank"));

  /** Number of active filters (search text and sort don't count). */
  function activeFilterCount(input) {
    const f = normalizeFilters(input);
    let n = f.status !== "all" ? 1 : 0;
    for (const key of LIST_FILTERS) n += f[key].length;
    for (const key of Object.keys(NUMBER_FILTERS)) n += f[key] ? 1 : 0;
    return n + (f.person ? 1 : 0) + (f.list ? 1 : 0);
  }

  const STATUS_TEST = {
    all: () => true,
    unseen: (s) => s !== "watched",
    watchlist: (s) => s === "watchlist",
    watching: (s) => s === "watching",
    watched: (s) => s === "watched",
    tracked: (s) => Boolean(s),
    untracked: (s) => !s,
  };

  /** True when the film passes every filter except the facet named in `skip`. ctx supplies library lookups. */
  function matches(film, f, ctx = {}, skip = "") {
    const has = (list, value) => list.includes(value);
    if (f.status !== "all" && !STATUS_TEST[f.status](ctx.statusOf?.(film.key) || "")) return false;
    if (skip !== "genres" && f.genres.length) {
      const test = (g) => has(film.genres, g);
      if (!(f.genreMode === "all" ? f.genres.every(test) : f.genres.some(test))) return false;
    }
    if (f.excludeGenres.some((g) => has(film.genres, g))) return false;
    if (skip !== "decades" && f.decades.length && !has(f.decades, film.decade)) return false;
    if (f.yearMin && (!film.year || film.year < f.yearMin)) return false;
    if (f.yearMax && (!film.year || film.year > f.yearMax)) return false;
    if (f.runtimeMin && (!film.runtime || film.runtime < f.runtimeMin)) return false;
    if (f.runtimeMax && (!film.runtime || film.runtime > f.runtimeMax)) return false;
    if (f.ratingMin && film.rating < f.ratingMin) return false;
    if (f.rankMax && (!film.rank || film.rank > f.rankMax)) return false;
    if (f.votesMin && (film.votes || 0) < f.votesMin) return false;
    if (skip !== "countries" && f.countries.length && !f.countries.some((c) => has(film.countries, c))) return false;
    if (skip !== "languages" && f.languages.length && !has(f.languages, film.originalLanguage)) return false;
    if (skip !== "keywords" && f.keywords.length && !f.keywords.every((k) => has(film.keywords, k))) return false;
    if (f.person && !ROLE_FIELDS.some(([field]) => namesFor(film, field).includes(f.person))) return false;
    if (f.list && !ctx.inList?.(f.list, film.key)) return false;
    return true;
  }

  /** Filter, search and sort. Returns films in display order. */
  function query(films, input, ctx = {}) {
    const f = normalizeFilters(input);
    const sort = effectiveSort(f);
    let results = films.filter((film) => matches(film, f, ctx));
    if (f.q) {
      const scored = results.map((film) => [film, searchScore(film, f.q)]).filter(([, s]) => s > 0);
      if (sort === "relevance") scored.sort((a, b) => b[1] - a[1]);
      results = scored.map(([film]) => film);
    }
    return SORTS[sort] ? [...results].sort(SORTS[sort]) : results;
  }

  /** Option counts for one facet under all the other active filters, so each count is what you'd get. */
  function facetCounts(films, input, facet, ctx = {}) {
    const f = normalizeFilters(input);
    const pool = films.filter((film) => matches(film, f, ctx, facet) && (!f.q || searchScore(film, f.q) > 0));
    return new Map(tally(pool, FACETS[facet]));
  }

  /**
   * Roulette options -> normalised filters, so the wheel narrows its pool with the same rules as Browse.
   * `top` is a Letterboxd Top-N cut-off (unranked films drop out); country and language are single values.
   */
  function rouletteFilters(o = {}) {
    return normalizeFilters({
      rankMax: o.top, ratingMin: o.ratingMin, votesMin: o.votesMin, runtimeMax: o.runtimeMax,
      decades: o.decade ? [o.decade] : [], countries: o.country ? [o.country] : [], languages: o.language ? [o.language] : [],
    });
  }

  // ---------- Filters <-> URL query string (so searches can be bookmarked and shared) ----------
  const URL_KEYS = { q: "q", status: "status", genres: "g", genreMode: "gm", excludeGenres: "xg", decades: "d",
    yearMin: "y1", yearMax: "y2", runtimeMin: "r1", runtimeMax: "r2", ratingMin: "rt", rankMax: "top",
    votesMin: "v", countries: "c", languages: "lang", keywords: "k", person: "p", list: "list", sort: "sort" };

  function filtersToParams(input) {
    const f = normalizeFilters(input);
    const params = new URLSearchParams();
    for (const [key, short] of Object.entries(URL_KEYS)) {
      const value = f[key];
      if (Array.isArray(value)) value.forEach((v) => params.append(short, String(v)));
      else if (value && value !== DEFAULT_FILTERS[key] && !(key === "genreMode" && value === "any")) params.set(short, String(value));
    }
    return params;
  }

  function paramsToFilters(params) {
    const raw = {};
    for (const [key, short] of Object.entries(URL_KEYS)) {
      raw[key] = Array.isArray(DEFAULT_FILTERS[key]) ? params.getAll(short) : params.get(short) ?? "";
    }
    return normalizeFilters(raw);
  }

  // ---------- Recommendations ----------
  /** Films most like `film`: shared director, genres, keywords, cast, decade and country. */
  function similarFilms(film, films, limit = 12) {
    const overlap = (a, b) => a.filter((x) => b.includes(x)).length;
    const castNames = film.cast.slice(0, 8).map((c) => c.name);
    return films
      .filter((other) => other.key !== film.key)
      .map((other) => {
        let score = overlap(film.directors, other.directors) * 6
          + overlap(film.genres, other.genres) * 2.5
          + overlap(film.keywords, other.keywords) * 1.5
          + overlap(castNames, other.cast.slice(0, 8).map((c) => c.name)) * 2
          + overlap(film.countries, other.countries) * 0.8;
        if (film.collection && film.collection === other.collection) score += 6;
        if (film.decade && film.decade === other.decade) score += 0.7;
        return [other, score];
      })
      .filter(([, score]) => score >= 3)
      .sort((a, b) => b[1] - a[1] || a[0].order - b[0].order)
      .slice(0, limit)
      .map(([other]) => other);
  }

  // ---------- Randomness ----------
  /** Unbiased random integer in [0, n) using Web Crypto and rejection sampling. */
  function randomIndex(n, rng = globalThis.crypto) {
    if (!Number.isSafeInteger(n) || n < 1 || n > 0x1_0000_0000) throw new RangeError("n must be 1..2^32");
    const limit = Math.floor(0x1_0000_0000 / n) * n;
    const buffer = new Uint32Array(1);
    do rng.getRandomValues(buffer); while (buffer[0] >= limit);
    return buffer[0] % n;
  }

  /** Same film for everyone on a given UTC day (FNV-1a hash of the date). */
  function dailyIndex(n, date = new Date()) {
    let hash = 0x811c9dc5;
    for (const ch of date.toISOString().slice(0, 10)) hash = Math.imul(hash ^ ch.charCodeAt(0), 0x01000193) >>> 0;
    return n ? hash % n : 0;
  }

  // ---------- Formatting ----------
  function formatRuntime(minutes) {
    if (!minutes) return "";
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return h ? `${h}h${m ? ` ${m}m` : ""}` : `${m}m`;
  }

  const decadeLabel = (d) => `${d}s`;

  return {
    text, fold, safeUrl, safeImage, slugFromUrl, sanitizeFilm, loadFilms, rawOf, mergeDetails,
    filmFromTmdb, filmFromSearchResult, UNRANKED_ORDER,
    ROLE_FIELDS, namesFor, buildPeople, tally, FACETS,
    tokens, searchScore,
    STATUSES, SORTS, SORT_LABELS, DEFAULT_FILTERS, normalizeFilters, effectiveSort, activeFilterCount,
    matches, query, facetCounts, filtersToParams, paramsToFilters, rouletteFilters,
    similarFilms, randomIndex, dailyIndex, formatRuntime, decadeLabel,
  };
});
