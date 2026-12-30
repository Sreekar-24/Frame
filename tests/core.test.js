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
