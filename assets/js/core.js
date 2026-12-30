"use strict";
/*
 * MovieRoulette core: pure data helpers with no DOM access.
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

  function safeUrl(value, hosts) {
    try {
      const url = new URL(text(value));
      return url.protocol === "https:" && hosts.includes(url.hostname) && !url.username && !url.password ? url.href : "";
    } catch {
      return "";
    }
  }

  const IMAGE_RE = /^\.\/(posters|backdrops)\/[A-Za-z0-9_-]+\.(?:jpe?g|png|webp)$/;
  function safeImage(value, folder) {
    const match = IMAGE_RE.exec(text(value));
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

  function sanitizeFilm(raw) {
    if (!raw || typeof raw !== "object") return null;
    const rank = toInt(raw.rank, 1, 100000);
    const title = text(raw.title);
    if (!rank || !title) return null;
    const url = safeUrl(raw.url, ["letterboxd.com"]);
    const imdbId = pattern(/^tt\d{6,10}$/, raw.imdbId);
    const rating = Number(raw.rating);
    const film = {
      key: slugFromUrl(url) || `rank-${rank}`,
      rank,
      title,
      year: toInt(raw.year, 1870, 2100),
      url,
      originalTitle: text(raw.originalTitle),
      poster: safeImage(raw.poster, "posters"),
      backdrop: safeImage(raw.backdrop, "backdrops"),
      overview: text(raw.overview),
      tagline: text(raw.tagline),
      releaseDate: pattern(/^\d{4}-\d{2}-\d{2}$/, raw.releaseDate),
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
      tmdbId: toInt(raw.tmdbId, 1, 1e10) || null,
      tmdbUrl: safeUrl(raw.tmdbUrl, ["www.themoviedb.org"]),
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
    return film;
  }

  function loadFilms(data) {
    const seen = new Set();
    return (Array.isArray(data?.films) ? data.films : [])
      .map(sanitizeFilm)
      .filter(Boolean)
      .sort((a, b) => a.rank - b.rank)
      .filter((film) => (seen.has(film.key) ? false : seen.add(film.key)));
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
    return score + (1 - film.rank / 100000);
  }

  // ---------- Filters ----------
  const STATUSES = ["all", "unseen", "watchlist", "watching", "watched", "tracked", "untracked"];
  const byRank = (a, b) => a.rank - b.rank;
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
    yearMin: 0, yearMax: 0, runtimeMin: 0, runtimeMax: 0, ratingMin: 0, rankMax: 0,
    countries: [], languages: [], keywords: [], person: "", list: "", sort: "",
  });
  const LIST_FILTERS = ["genres", "excludeGenres", "decades", "countries", "languages", "keywords"];
  const NUMBER_FILTERS = {
    yearMin: [1870, 2100], yearMax: [1870, 2100], runtimeMin: [1, 1500], runtimeMax: [1, 1500],
    ratingMin: [1, 10], rankMax: [1, 100000],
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
    for (const [key, [min, max]] of Object.entries(NUMBER_FILTERS)) f[key] = toInt(input[key], min, max);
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
    if (f.rankMax && film.rank > f.rankMax) return false;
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

  // ---------- Filters <-> URL query string (so searches can be bookmarked and shared) ----------
  const URL_KEYS = { q: "q", status: "status", genres: "g", genreMode: "gm", excludeGenres: "xg", decades: "d",
    yearMin: "y1", yearMax: "y2", runtimeMin: "r1", runtimeMax: "r2", ratingMin: "rt", rankMax: "top",
    countries: "c", languages: "lang", keywords: "k", person: "p", list: "list", sort: "sort" };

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
      .sort((a, b) => b[1] - a[1] || a[0].rank - b[0].rank)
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
    text, fold, safeUrl, safeImage, slugFromUrl, sanitizeFilm, loadFilms,
    ROLE_FIELDS, namesFor, buildPeople, tally, FACETS,
    tokens, searchScore,
    STATUSES, SORTS, SORT_LABELS, DEFAULT_FILTERS, normalizeFilters, effectiveSort, activeFilterCount,
    matches, query, facetCounts, filtersToParams, paramsToFilters,
    similarFilms, randomIndex, dailyIndex, formatRuntime, decadeLabel,
  };
});
