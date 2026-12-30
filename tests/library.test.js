"use strict";
// Run with: node --test "tests/*.test.js"
const test = require("node:test");
const assert = require("node:assert/strict");
const L = require("../assets/js/library.js");

class MemoryStorage {
  constructor(init = {}) { this.map = new Map(Object.entries(init)); }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) { this.map.set(k, String(v)); }
}

function make(init) {
  let clock = 1_700_000_000_000;
  const storage = new MemoryStorage(init);
  const lib = new L.Library(storage, () => (clock += 1000));
  return { lib, storage };
}

test("status changes persist and set timestamps", () => {
  const { lib, storage } = make();
  lib.setStatus("harakiri", "watchlist");
  assert.equal(lib.statusOf("harakiri"), "watchlist");
  assert.ok(lib.entry("harakiri").addedAt > 0);
  lib.setStatus("harakiri", "watched");
  assert.ok(lib.entry("harakiri").watchedAt > 0);
  const saved = JSON.parse(storage.getItem(L.STORAGE_KEY));
  assert.equal(saved.films.harakiri.status, "watched");
  assert.equal(new L.Library(storage).statusOf("harakiri"), "watched", "reloads from storage");
});

test("toggleStatus clears; an entry with nothing left is removed", () => {
  const { lib } = make();
  lib.toggleStatus("a", "watchlist");
  lib.toggleStatus("a", "watchlist");
  assert.equal(lib.entry("a"), null);
  assert.deepEqual(lib.state.order, []);
});

test("a rating keeps an untracked film in the library", () => {
  const { lib } = make();
  lib.setRating("a", 7);
  assert.equal(lib.entry("a").rating, 7);
  assert.equal(lib.statusOf("a"), "");
  lib.setRating("a", 11);
  assert.equal(lib.entry("a"), null, "an invalid rating clamps to 0 and the empty entry is dropped");
});

test("priority adds to the watchlist; marking watched clears priority", () => {
  const { lib } = make();
  lib.setPriority("a", 3);
  assert.equal(lib.statusOf("a"), "watchlist");
  lib.setStatus("a", "watched");
  assert.equal(lib.entry("a").priority, 0);
});

test("invalid keys are ignored", () => {
  const { lib } = make();
  assert.equal(lib.setStatus("../evil", "watched"), null);
  assert.equal(lib.setStatus("__proto__", "watched"), null);
  assert.deepEqual(lib.state.films, {});
});

test("manual order: moveStep, moveToEdge and moveBefore", () => {
  const { lib } = make();
  ["c", "b", "a"].forEach((k) => lib.setStatus(k, "watchlist")); // new entries go on top: a, b, c
  assert.deepEqual(lib.keysWithStatus("watchlist"), ["a", "b", "c"]);
  assert.equal(lib.moveStep("a", 1), true);
  assert.deepEqual(lib.keysWithStatus("watchlist"), ["b", "a", "c"]);
  assert.equal(lib.moveStep("b", -1), false, "already first");
  lib.moveToEdge("c", true);
  assert.deepEqual(lib.keysWithStatus("watchlist"), ["c", "b", "a"]);
  lib.moveToEdge("c", false);
  assert.deepEqual(lib.keysWithStatus("watchlist"), ["b", "a", "c"]);
  lib.moveBefore("c", "b");
  assert.deepEqual(lib.keysWithStatus("watchlist"), ["c", "b", "a"]);
});

test("lists: create, toggle, reorder, delete", () => {
  const { lib } = make();
  const list = lib.createList("  Date night  ", "cosy", "#40bcf4");
  assert.match(list.id, /^l[a-z0-9]{4,24}$/);
  assert.equal(list.name, "Date night");
  assert.equal(list.color, "#40bcf4");
  assert.equal(lib.toggleInList(list.id, "a"), true);
  lib.toggleInList(list.id, "b");
  lib.toggleInList(list.id, "c");
  lib.moveInListStep(list.id, "c", -1);
  assert.deepEqual(lib.list(list.id).items, ["a", "c", "b"]);
  assert.deepEqual(lib.listsFor("a").map((l) => l.id), [list.id]);
  assert.equal(lib.toggleInList(list.id, "a"), false);
  assert.throws(() => lib.createList("   "), /needs a name/);
  lib.updateList(list.id, { color: "red" });
  assert.equal(lib.list(list.id).color, "#40bcf4", "unknown colours are rejected");
  lib.deleteList(list.id);
  assert.equal(lib.lists().length, 0);
});

test("forget removes the film from the library and every list", () => {
  const { lib } = make();
  const list = lib.createList("L");
  lib.setStatus("a", "watched");
  lib.toggleInList(list.id, "a");
  lib.forget("a");
  assert.equal(lib.entry("a"), null);
  assert.deepEqual(lib.list(list.id).items, []);
});

test("spins are capped at 50, newest first", () => {
  const { lib } = make();
  for (let i = 0; i < 60; i++) lib.recordSpin(`f${i}`);
  assert.equal(lib.state.spins.length, 50);
  assert.equal(lib.state.spins[0].key, "f59");
});

test("onChange notifies listeners and returns an unsubscribe function", () => {
  const { lib } = make();
  const seen = [];
  const off = lib.onChange((c) => seen.push(c.type));
  lib.setStatus("a", "watchlist");
  off();
  lib.setStatus("b", "watchlist");
  assert.deepEqual(seen, ["film"]);
});

test("export then import restores the same library", () => {
  const { lib } = make();
  lib.setStatus("a", "watched");
  lib.setRating("a", 9);
  lib.setNote("a", "Great");
  lib.toggleInList(lib.createList("Faves").id, "a");
  const other = make().lib;
  assert.equal(other.importJson(lib.exportJson()), 1);
  assert.deepEqual(other.state.films, lib.state.films);
  assert.deepEqual(other.state.lists, lib.state.lists);
});

test("import merge keeps existing films and unions list items", () => {
  const { lib } = make();
  lib.setStatus("a", "watchlist");
  const id = lib.createList("L").id;
  lib.toggleInList(id, "a");
  const incoming = JSON.stringify({ films: { b: { status: "watched" } }, lists: [{ id, name: "L", items: ["b"] }] });
  lib.importJson(incoming, { merge: true });
  assert.equal(lib.statusOf("a"), "watchlist");
  assert.equal(lib.statusOf("b"), "watched");
  assert.deepEqual(lib.list(id).items, ["a", "b"]);
});

test("import rejects invalid, empty and oversized files", () => {
  const { lib } = make();
  assert.throws(() => lib.importJson("{not json"), /not valid JSON/);
  assert.throws(() => lib.importJson("{}"), /No Frame library data/);
  assert.throws(() => lib.importJson("x".repeat(5_000_001)), /too large/);
});

test("sanitizeState drops hostile and malformed data", () => {
  const state = L.sanitizeState({
    films: { good: { status: "watched", rating: 8 }, "Bad Key": { status: "watched" }, empty: {}, weird: { status: "owned" } },
    order: ["good", "good", "ghost"],
    lists: [{ id: "l12345", name: "<b>x</b>", items: ["good", "good", 5] }, { id: "bad", name: "No" }, { id: "l12345", name: "dupe" }],
    spins: [{ key: "good", at: 5 }, { key: "nope!" }],
  });
  assert.deepEqual(Object.keys(state.films), ["good"]);
  assert.deepEqual(state.order, ["good"]);
  assert.equal(state.lists.length, 1);
  assert.equal(state.lists[0].name, "<b>x</b>", "names are kept as text; the UI renders them with textContent");
  assert.deepEqual(state.lists[0].items, ["good"]);
  assert.deepEqual(state.spins, [{ key: "good", at: 5 }]);
});

test("migrates the old Jackpot Spinner watchlist", () => {
  const legacy = JSON.stringify([
    { key: "https://letterboxd.com/film/harakiri/", watched: true },
    { key: "https://letterboxd.com/film/seven-samurai/" },
    { key: "javascript:alert(1)" },
  ]);
  const { lib, storage } = make({ [L.LEGACY_KEY]: legacy });
  assert.equal(lib.statusOf("harakiri"), "watched");
  assert.equal(lib.statusOf("seven-samurai"), "watchlist");
  assert.equal(Object.keys(lib.state.films).length, 2);
  assert.ok(storage.getItem(L.STORAGE_KEY), "migrated data is saved under the new key");
});

test("moves a library saved under the pre-rename MovieRoulette key to the Frame key", () => {
  assert.equal(L.STORAGE_KEY, "frame-library-v1");
  const old = JSON.stringify({ films: { harakiri: { status: "watched", rating: 9 } }, order: ["harakiri"], lists: [] });
  const { lib, storage } = make({ [L.PREVIOUS_KEY]: old, [L.LEGACY_KEY]: JSON.stringify([{ key: "https://letterboxd.com/film/ran/" }]) });
  assert.equal(lib.statusOf("harakiri"), "watched");
  assert.equal(lib.statusOf("ran"), "", "the newer key wins over the Jackpot Spinner one");
  assert.equal(JSON.parse(storage.getItem(L.STORAGE_KEY)).films.harakiri.rating, 9);
  assert.ok(storage.getItem(L.PREVIOUS_KEY), "the old copy is kept");
  // Once the new key exists, it is the one that's read.
  lib.setStatus("ran", "watchlist");
  assert.equal(new L.Library(storage).statusOf("ran"), "watchlist");
});

test("corrupt storage starts empty, and failed writes keep working in memory", () => {
  const { lib } = make({ [L.STORAGE_KEY]: "{oops" });
  assert.deepEqual(lib.state, L.emptyState());
  const full = { getItem: () => null, setItem: () => { throw new Error("QuotaExceededError"); } };
  const mem = new L.Library(full);
  mem.setStatus("a", "watched");
  assert.equal(mem.persistent, false);
  assert.equal(mem.statusOf("a"), "watched");
});

test("counts", () => {
  const { lib } = make();
  lib.setStatus("a", "watched");
  lib.toggleLike("a");
  lib.setStatus("b", "watchlist");
  lib.setNote("b", "later");
  assert.deepEqual(lib.counts(), { watchlist: 1, watching: 0, watched: 1, rated: 0, liked: 1, notes: 1, lists: 0 });
});
