"use strict";
// Run with: node --test "tests/*.test.js"
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../assets/js/core.js");

const raw = (over = {}) => ({
  rank: 1, title: "Harakiri", year: "1962", url: "https://letterboxd.com/film/harakiri/",
  genres: ["Drama", "History"], directors: ["Masaki Kobayashi"], countries: ["Japan"],
  originalLanguage: "Japanese", runtime: 133, rating: 8.6, votes: 1200,
  cast: [{ name: "Tatsuya Nakadai", character: "Hanshiro Tsugumo" }], keywords: ["samurai", "revenge"],
  ...over,
});

test("sanitizeFilm keeps valid fields and derives key, decade and folds", () => {
  const film = C.sanitizeFilm(raw({ originalTitle: "Seppuku" }));
  assert.equal(film.key, "harakiri");
  assert.equal(film.year, 1962);
  assert.equal(film.decade, 1960);
  assert.equal(film.originalTitle, "Seppuku");
  assert.equal(film.rating, 8.6);
  assert.deepEqual(film.directors, ["Masaki Kobayashi"]);
});

test("sanitizeFilm rejects unsafe URLs, images, trailers and ids", () => {
  const film = C.sanitizeFilm(raw({
    url: "javascript:alert(1)", poster: "https://evil.example/x.jpg", backdrop: "./posters/abc.jpg",
    trailer: "https://www.youtube.com/watch?v=short", imdbId: "nm123", tmdbUrl: "http://www.themoviedb.org/movie/1",
    certification: "<b>R</b>",
  }));
  assert.equal(film.url, "");
  assert.equal(film.key, "rank-1");
  assert.equal(film.poster, "");
  assert.equal(film.backdrop, "", "a posters/ path is not a valid backdrop");
  assert.equal(film.trailer, "");
  assert.equal(film.imdbUrl, "");
  assert.equal(film.tmdbUrl, "");
  assert.equal(film.certification, "");
});

test("sanitizeFilm accepts the image paths the build writes", () => {
  const film = C.sanitizeFilm(raw({ poster: "./posters/0123abcd.jpg", backdrop: "./backdrops/ff00.webp",
    imdbId: "tt0056058", trailer: "https://www.youtube.com/watch?v=abcdefghijk" }));
  assert.equal(film.poster, "./posters/0123abcd.jpg");
  assert.equal(film.backdrop, "./backdrops/ff00.webp");
  assert.equal(film.imdbUrl, "https://www.imdb.com/title/tt0056058/");
  assert.equal(film.trailer, "https://www.youtube.com/watch?v=abcdefghijk");
});

test("sanitizeFilm drops an original title that only differs by case or accents", () => {
  assert.equal(C.sanitizeFilm(raw({ title: "Amélie", originalTitle: "amelie" })).originalTitle, "");
});

test("sanitizeFilm returns null without rank or title, and clamps bad numbers", () => {
  assert.equal(C.sanitizeFilm(raw({ rank: 0 })), null);
  assert.equal(C.sanitizeFilm(raw({ title: "  " })), null);
  assert.equal(C.sanitizeFilm(null), null);
  const film = C.sanitizeFilm(raw({ rating: 11, runtime: -5, year: "abc" }));
  assert.equal(film.rating, 0);
  assert.equal(film.runtime, 0);
  assert.equal(film.year, 0);
  assert.equal(film.decade, 0);
});

test("loadFilms sorts by rank and removes duplicate keys", () => {
  const films = C.loadFilms({ films: [raw({ rank: 2 }), raw({ rank: 1, title: "Other", url: "https://letterboxd.com/film/other/" }), raw({ rank: 3 }), { bad: true }] });
  assert.deepEqual(films.map((f) => f.rank), [1, 2]);
  assert.deepEqual(C.loadFilms(undefined), []);
});

const tmdbRaw = (over = {}) => ({ source: "tmdb", tmdbId: 603, title: "The Matrix", releaseDate: "1999-03-30", ...over });

test("safeImage turns TMDB image paths into CDN URLs and rejects anything else", () => {
  assert.equal(C.safeImage("/abc_DEF-1.jpg", "posters"), "https://image.tmdb.org/t/p/w342/abc_DEF-1.jpg");
  assert.equal(C.safeImage("/abc.jpg", "backdrops"), "https://image.tmdb.org/t/p/w1280/abc.jpg");
  for (const bad of ["/../x.jpg", "//evil.example/x.jpg", "/x.svg", "/a/b.jpg", "/x.jpg?y=1"]) assert.equal(C.safeImage(bad, "posters"), "", bad);
  assert.equal(C.safeImage("/x.jpg", "other"), "", "unknown folder");
});

test("sanitizeFilm builds TMDB-source films without a rank", () => {
  const film = C.sanitizeFilm(tmdbRaw({ rank: 7 }));
  assert.equal(film.key, "tmdb-603");
  assert.equal(film.source, "tmdb");
  assert.equal(film.rank, 0, "only Letterboxd films carry a rank");
  assert.equal(film.order, C.UNRANKED_ORDER);
  assert.equal(film.year, 1999, "year falls back to the release date");
  assert.equal(film.url, "https://letterboxd.com/tmdb/603/");
  assert.equal(film.tmdbUrl, "https://www.themoviedb.org/movie/603");
  assert.equal(film.partial, false);
  assert.equal(C.sanitizeFilm(tmdbRaw({ tmdbId: 0 })), null, "a TMDB film needs an id");
  assert.equal(C.sanitizeFilm(tmdbRaw({ chunk: 3 })).partial, true);
  assert.equal(C.sanitizeFilm(tmdbRaw({ chunk: 3 })).chunk, 3);
  assert.equal(C.sanitizeFilm(tmdbRaw({ chunk: -2 })).chunk, -1);
  assert.equal(C.sanitizeFilm(tmdbRaw({ stub: true })).partial, true);
  assert.equal(C.sanitizeFilm(raw({ chunk: 3 })).partial, false, "Letterboxd films are never partial");
});

test("loadFilms puts ranked films first and drops TMDB duplicates by tmdbId", () => {
  const films = C.loadFilms({ films: [
    tmdbRaw({ tmdbId: 10, title: "Extra A" }),
    raw({ rank: 2, tmdbId: 603, title: "The Matrix", url: "https://letterboxd.com/film/the-matrix/" }),
    tmdbRaw(), // same tmdbId as the ranked film
    tmdbRaw({ tmdbId: 11, title: "Extra B" }),
    tmdbRaw({ tmdbId: 10, title: "Extra A again" }),
    raw(),
  ] });
  assert.deepEqual(films.map((f) => f.key), ["harakiri", "the-matrix", "tmdb-10", "tmdb-11"]);
  assert.equal(films[2].title, "Extra A", "the first copy wins");
  assert.deepEqual(C.query(films, { sort: "rank" }).map((f) => f.key), ["harakiri", "the-matrix", "tmdb-10", "tmdb-11"]);
});

test("rankMax excludes films without a Letterboxd rank", () => {
  const films = C.loadFilms({ films: [raw(), tmdbRaw()] });
  assert.deepEqual(C.query(films, { rankMax: 25 }).map((f) => f.key), ["harakiri"]);
  assert.equal(C.query(films, {}).length, 2);
});

test("mergeDetails fills a partial film in place and keeps its identity", () => {
  const [film] = C.loadFilms({ films: [tmdbRaw({ chunk: 0 })] });
  const order = film.order;
  assert.equal(film.partial, true);
  assert.equal(C.mergeDetails(film, { runtime: 136, directors: ["Lana Wachowski"], tmdbId: 999, source: "letterboxd", rank: 1 }), true);
  assert.equal(film.runtime, 136);
  assert.deepEqual(film.directors, ["Lana Wachowski"]);
  assert.equal(film.key, "tmdb-603", "source, rank and tmdbId can't be overridden");
  assert.equal(film.rank, 0);
  assert.equal(film.order, order, "catalogue order is kept");
  assert.equal(film.partial, false);
  assert.ok(film.searchFold.includes("wachowski"), "search folds are rebuilt");
  assert.equal(C.rawOf(film).runtime, 136);
  assert.equal(C.mergeDetails(film, null), false);
  assert.equal(C.mergeDetails({ key: "x" }, { runtime: 1 }), false, "unknown films are ignored");
});

test("fold strips accents and punctuation and normalises & and colour", () => {
  assert.equal(C.fold("  Amélie & the Colour-Red! "), "amelie and the color red");
});

const library = C.loadFilms({ films: [
  raw(),
  raw({ rank: 2, title: "Seven Samurai", url: "https://letterboxd.com/film/seven-samurai/", year: 1954,
    directors: ["Akira Kurosawa"], genres: ["Action", "Drama"], runtime: 207, rating: 8.5, votes: 4000,
    cast: [{ name: "Toshiro Mifune", character: "Kikuchiyo" }], keywords: ["samurai"] }),
  raw({ rank: 3, title: "Paris, Texas", url: "https://letterboxd.com/film/paris-texas/", year: 1984,
    directors: ["Wim Wenders"], genres: ["Drama"], countries: ["Germany", "France"], originalLanguage: "English",
    runtime: 145, rating: 8.0, votes: 900, cast: [], keywords: ["road trip"] }),
] });

test("searchScore matches word prefixes and ranks title matches first", () => {
  const [hara, seven, paris] = library;
  assert.equal(C.searchScore(paris, "zzz"), 0);
  assert.ok(C.searchScore(seven, "sev sam") > 0);
  assert.equal(C.searchScore(seven, "amurai"), 0, "must match the start of a word");
  assert.ok(C.searchScore(seven, "samurai") > C.searchScore(hara, "samurai"), "title beats keyword");
  assert.ok(C.searchScore(seven, "mifune") > 0, "cast is searchable");
});

test("query filters, searches and sorts", () => {
  assert.deepEqual(C.query(library, { genres: ["Drama"] }).map((f) => f.rank), [1, 2, 3]);
  assert.deepEqual(C.query(library, { genres: ["Drama", "History"], genreMode: "all" }).map((f) => f.rank), [1]);
  assert.deepEqual(C.query(library, { excludeGenres: ["Action"] }).map((f) => f.rank), [1, 3]);
  assert.deepEqual(C.query(library, { decades: [1980] }).map((f) => f.rank), [3]);
  assert.deepEqual(C.query(library, { runtimeMax: 150 }).map((f) => f.rank), [1, 3]);
  assert.deepEqual(C.query(library, { sort: "longest" }).map((f) => f.rank), [2, 3, 1]);
  assert.deepEqual(C.query(library, { person: "Wim Wenders" }).map((f) => f.rank), [3]);
  assert.deepEqual(C.query(library, { q: "samurai" }).map((f) => f.rank), [2, 1]);
});

test("query status filters use the library lookup", () => {
  const ctx = { statusOf: (k) => ({ harakiri: "watched", "paris-texas": "watchlist" })[k] || "" };
  assert.deepEqual(C.query(library, { status: "unseen" }, ctx).map((f) => f.rank), [2, 3]);
  assert.deepEqual(C.query(library, { status: "watchlist" }, ctx).map((f) => f.rank), [3]);
  assert.deepEqual(C.query(library, { status: "untracked" }, ctx).map((f) => f.rank), [2]);
});

test("facetCounts ignores its own facet so counts show what each option would give", () => {
  const counts = C.facetCounts(library, { genres: ["Action"] }, "genres");
  assert.equal(counts.get("Drama"), 3);
  assert.equal(counts.get("Action"), 1);
});

test("normalizeFilters rejects junk values", () => {
  const f = C.normalizeFilters({ status: "evil", sort: "__proto__", decades: ["1965", "1960", "x"], ratingMin: 99, q: "a".repeat(500) });
  assert.equal(f.status, "all");
  assert.equal(f.sort, "");
  assert.deepEqual(f.decades, [1960]);
  assert.equal(f.ratingMin, 0);
  assert.equal(f.q.length, 120);
});

test("filters round-trip through URL params", () => {
  const input = { q: "kurosawa", genres: ["Drama", "Action"], decades: [1950], ratingMin: 8, sort: "rating" };
  const params = C.filtersToParams(input);
  assert.equal(params.get("status"), null, "defaults are not written");
  assert.deepEqual(C.paramsToFilters(new URLSearchParams(params.toString())), C.normalizeFilters(input));
});

test("activeFilterCount and effectiveSort", () => {
  assert.equal(C.activeFilterCount({ q: "x", sort: "title" }), 0);
  assert.equal(C.activeFilterCount({ genres: ["A", "B"], status: "watched", yearMin: 1950 }), 4);
  assert.equal(C.effectiveSort(C.normalizeFilters({})), "rank");
  assert.equal(C.effectiveSort(C.normalizeFilters({ q: "x" })), "relevance");
  assert.equal(C.effectiveSort(C.normalizeFilters({ sort: "relevance" })), "rank");
});

test("ratingMin keeps one decimal (7.5 is not rounded to 8)", () => {
  assert.equal(C.normalizeFilters({ ratingMin: 7.5 }).ratingMin, 7.5);
  assert.equal(C.normalizeFilters({ ratingMin: "8.54" }).ratingMin, 8.5, "rounded to 0.1");
  assert.equal(C.normalizeFilters({ ratingMin: 12 }).ratingMin, 0, "out of range is dropped");
  assert.deepEqual(C.query(library, { ratingMin: 8.5 }).map((f) => f.rank), [1, 2]);
  assert.deepEqual(C.query(library, { ratingMin: 8.6 }).map((f) => f.rank), [1]);
  const params = C.filtersToParams({ ratingMin: 8.5 });
  assert.equal(params.get("rt"), "8.5");
  assert.equal(C.paramsToFilters(new URLSearchParams("rt=8.5")).ratingMin, 8.5);
});

test("votesMin filters on TMDB vote count, round-trips and counts as a filter", () => {
  assert.deepEqual(C.query(library, { votesMin: 1000 }).map((f) => f.rank), [1, 2]);
  assert.deepEqual(C.query(library, { votesMin: 2000 }).map((f) => f.rank), [2]);
  assert.equal(C.normalizeFilters({ votesMin: -5 }).votesMin, 0);
  assert.equal(C.filtersToParams({ votesMin: 1000 }).get("v"), "1000");
  assert.equal(C.paramsToFilters(new URLSearchParams("v=1000")).votesMin, 1000);
  assert.equal(C.activeFilterCount({ votesMin: 1000 }), 1);
  assert.equal(C.activeFilterCount({ votesMin: 1000, ratingMin: 7.5 }), 2);
});

test("rouletteFilters maps the roulette options onto catalogue filters", () => {
  const pick = (o) => library.filter((film) => C.matches(film, C.rouletteFilters(o))).map((f) => f.rank);
  assert.deepEqual(pick({}), [1, 2, 3]);
  assert.deepEqual(pick({ top: 2 }), [1, 2], "Top N keeps ranks 1..N");
  assert.deepEqual(pick({ decade: 1980 }), [3]);
  assert.deepEqual(pick({ country: "France" }), [3]);
  assert.deepEqual(pick({ language: "Japanese" }), [1, 2]);
  assert.deepEqual(pick({ ratingMin: 8.5, votesMin: 2000 }), [2]);
  assert.deepEqual(pick({ runtimeMax: 140 }), [1]);
  const unranked = C.loadFilms({ films: [raw({ rank: 0, title: "Unranked", url: "https://letterboxd.com/film/unranked/" })] });
  assert.equal(unranked.filter((film) => C.matches(film, C.rouletteFilters({ top: 100 }))).length, 0, "unranked films are outside any Top N");
});

test("buildPeople indexes every role", () => {
  const people = C.buildPeople(library);
  assert.equal(people.get("Akira Kurosawa").roles.Director, 1);
  assert.equal(people.get("Toshiro Mifune").credits[0].character, "Kikuchiyo");
});

test("similarFilms prefers shared keywords and genres, and never returns the film itself", () => {
  const similar = C.similarFilms(library[0], library);
  assert.equal(similar[0].key, "seven-samurai");
  assert.ok(!similar.some((f) => f.key === "harakiri"));
});

test("randomIndex is in range, uses rejection sampling and validates n", () => {
  for (let i = 0; i < 200; i++) {
    const n = C.randomIndex(7);
    assert.ok(Number.isInteger(n) && n >= 0 && n < 7);
  }
  // 2^32 - 1 is above the largest multiple of 3 below 2^32, so it must be rejected and redrawn.
  const values = [0xffffffff, 5];
  const rng = { getRandomValues: (buf) => { buf[0] = values.shift(); return buf; } };
  assert.equal(C.randomIndex(3, rng), 2);
  assert.throws(() => C.randomIndex(0), RangeError);
  assert.throws(() => C.randomIndex(1.5), RangeError);
});

test("dailyIndex is stable for a UTC day and within range", () => {
  const day = new Date("2026-12-30T08:00:00Z");
  assert.equal(C.dailyIndex(500, day), C.dailyIndex(500, new Date("2026-12-30T23:59:00Z")));
  assert.ok(C.dailyIndex(500, day) < 500);
  assert.equal(C.dailyIndex(0, day), 0);
});

test("formatRuntime", () => {
  assert.equal(C.formatRuntime(0), "");
  assert.equal(C.formatRuntime(45), "45m");
  assert.equal(C.formatRuntime(120), "2h");
  assert.equal(C.formatRuntime(133), "2h 13m");
});

const tmdbResponse = (over = {}) => ({
  id: 603, title: "The Matrix", original_title: "The Matrix", release_date: "1999-03-30", runtime: 136,
  overview: "A hacker learns the truth.", tagline: "Welcome to the Real World.", vote_average: 8.217, vote_count: 26000,
  genres: [{ name: "Action" }, { name: "Science Fiction" }], production_countries: [{ name: "United States of America" }],
  original_language: "en", spoken_languages: [{ iso_639_1: "en", english_name: "English" }],
  poster_path: "/p.jpg", backdrop_path: "/b.jpg", imdb_id: "tt0133093", belongs_to_collection: { name: "The Matrix Collection" },
  credits: {
    crew: [{ job: "Director", name: "Lana Wachowski" }, { job: "Director", name: "Lilly Wachowski" }, { job: "Screenplay", name: "Lana Wachowski" },
      { job: "Original Music Composer", name: "Don Davis" }, { job: "Director of Photography", name: "Bill Pope" }, { job: "Editor", name: "Zach Staenberg" }],
    cast: [{ name: "Keanu Reeves", character: "Neo" }],
  },
  keywords: { keywords: [{ name: "simulated reality" }] },
  release_dates: { results: [{ iso_3166_1: "US", release_dates: [{ certification: "" }, { certification: "R" }] }] },
  videos: { results: [
    { site: "Vimeo", type: "Trailer", key: "abcdefghijk", official: true },
    { site: "YouTube", type: "Trailer", key: "bad key!", official: true },
    { site: "YouTube", type: "Trailer", key: "unofficial1", official: false, iso_639_1: "en" },
    { site: "YouTube", type: "Trailer", key: "official123", official: true, iso_639_1: "en" },
  ] },
  ...over,
});

test("filmFromTmdb converts a full TMDB movie response", () => {
  const film = C.filmFromTmdb(tmdbResponse());
  assert.equal(film.key, "tmdb-603");
  assert.equal(film.year, 1999);
  assert.equal(film.rating, 8.2);
  assert.equal(film.votes, 26000);
  assert.deepEqual(film.directors, ["Lana Wachowski", "Lilly Wachowski"]);
  assert.deepEqual(film.writers, ["Lana Wachowski"]);
  assert.deepEqual(film.composers, ["Don Davis"]);
  assert.deepEqual(film.cinematographers, ["Bill Pope"]);
  assert.deepEqual(film.editors, ["Zach Staenberg"]);
  assert.equal(film.originalLanguage, "English");
  assert.equal(film.originalTitle, "", "same as the title");
  assert.equal(film.certification, "R");
  assert.equal(film.trailer, "https://www.youtube.com/watch?v=official123", "official YouTube trailer with a valid key wins");
  assert.equal(film.imdbUrl, "https://www.imdb.com/title/tt0133093/");
  assert.equal(film.poster, "https://image.tmdb.org/t/p/w342/p.jpg");
  assert.equal(film.backdrop, "https://image.tmdb.org/t/p/w1280/b.jpg");
  assert.equal(film.collection, "The Matrix Collection");
  assert.deepEqual(film.keywords, ["simulated reality"]);
  assert.deepEqual(film.cast, [{ name: "Keanu Reeves", character: "Neo" }]);
  assert.equal(film.partial, false);
});

test("filmFromTmdb rejects adult titles and missing ids, and drops bad values", () => {
  assert.equal(C.filmFromTmdb(tmdbResponse({ adult: true })), null);
  assert.equal(C.filmFromTmdb(tmdbResponse({ id: "x" })), null);
  assert.equal(C.filmFromTmdb(null), null);
  const film = C.filmFromTmdb(tmdbResponse({
    poster_path: "https://evil.example/x.jpg", backdrop_path: null, vote_average: undefined, vote_count: -3,
    videos: { results: [{ site: "YouTube", type: "Trailer", key: "x\"><script>" }] }, credits: null,
    original_language: "xx-evil", spoken_languages: "nope", release_dates: { results: [{ iso_3166_1: "US", release_dates: [{ certification: "<b>" }] }] },
  }));
  assert.equal(film.poster, "");
  assert.equal(film.backdrop, "");
  assert.equal(film.rating, 0, "a missing vote average must not become NaN");
  assert.equal(film.votes, 0);
  assert.equal(film.trailer, "");
  assert.equal(film.certification, "");
  assert.deepEqual(film.directors, []);
  assert.deepEqual(film.cast, []);
  assert.equal(film.originalLanguage, "");
});

test("filmFromSearchResult makes a stub film that mergeDetails can complete", () => {
  const stub = C.filmFromSearchResult({ id: 603, title: "The Matrix", release_date: "1999-03-30", original_language: "ja", vote_average: 8.2, poster_path: "/p.jpg" });
  assert.equal(stub.key, "tmdb-603");
  assert.equal(stub.year, 1999);
  assert.equal(stub.partial, true);
  assert.equal(stub.originalLanguage, "Japanese");
  assert.equal(C.filmFromSearchResult({ id: 1, title: "X", adult: true }), null);
  assert.equal(C.filmFromSearchResult({ title: "No id" }), null);
  assert.equal(C.mergeDetails(stub, C.rawOf(C.filmFromTmdb(tmdbResponse()))), true);
  assert.equal(stub.partial, false);
  assert.equal(stub.runtime, 136);
  assert.deepEqual(stub.directors, ["Lana Wachowski", "Lilly Wachowski"]);
});

test("filmFromSearchResult maps genre ids to names and drops unknown ids", () => {
  const names = { 28: "Action", 878: "Science Fiction" };
  const stub = C.filmFromSearchResult({ id: 603, title: "The Matrix", genre_ids: [28, 878, 99999, "toString"] }, names);
  assert.deepEqual(stub.genres, ["Action", "Science Fiction"]);
  assert.deepEqual(C.filmFromSearchResult({ id: 603, title: "The Matrix", genre_ids: [28] }).genres, []);
  assert.equal(stub.rank, 0);
  assert.equal(stub.order, C.UNRANKED_ORDER);
});
