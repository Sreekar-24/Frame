"use strict";
// Run with: node --test "tests/*.test.js"
const test = require("node:test");
const assert = require("node:assert/strict");
const T = require("../assets/js/tmdb.js");

const TOKEN = "eyJhbGciOiJIUzI1NiJ9.test-token-value_123";

class MemoryStorage {
  constructor(init = {}) { this.map = new Map(Object.entries(init)); }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) { this.map.set(k, String(v)); }
}

/** A fake fetch that records calls and answers from `respond(url)` -> { status, body, badJson }. */
function fakeFetch(respond) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    const { status = 200, body = {}, badJson = false } = await respond(url);
    return { status, ok: status >= 200 && status < 300, json: async () => { if (badJson) throw new SyntaxError("x"); return body; } };
  };
  fn.calls = calls;
  return fn;
}

test("client is disabled without a valid token or fetch", async () => {
  assert.equal(T.createClient({}).enabled, false);
  assert.equal(T.createClient({ token: "short", fetchImpl: fakeFetch(() => ({})) }).enabled, false);
  assert.equal(T.createClient({ token: "bad token with spaces!!!", fetchImpl: fakeFetch(() => ({})) }).enabled, false);
  assert.equal(T.createClient({ token: TOKEN }).enabled, false);
  assert.equal(T.createClient({ token: TOKEN, fetchImpl: fakeFetch(() => ({})) }).enabled, true);
  await assert.rejects(T.createClient({}).search("matrix"), T.TmdbError);
});

test("search sends the token, omits credentials and normalizes the response", async () => {
  const fetchImpl = fakeFetch(() => ({ body: { results: [{ id: 603 }], total_pages: 900, total_results: 17 } }));
  const client = T.createClient({ token: TOKEN, fetchImpl });
  const res = await client.search("  The Matrix  ", 2);
  assert.deepEqual(res, { results: [{ id: 603 }], page: 2, totalPages: 500, totalResults: 17 });
  const { url, init } = fetchImpl.calls[0];
  const parsed = new URL(url);
  assert.equal(parsed.origin + parsed.pathname, `${T.API}/search/movie`);
  assert.equal(parsed.searchParams.get("query"), "The Matrix");
  assert.equal(parsed.searchParams.get("page"), "2");
  assert.equal(parsed.searchParams.get("include_adult"), "false");
  assert.equal(init.headers.Authorization, `Bearer ${TOKEN}`);
  assert.equal(init.credentials, "omit");
});

test("search skips short queries, clamps bad pages and tolerates junk bodies", async () => {
  const fetchImpl = fakeFetch(() => ({ body: { results: "nope", total_pages: -3 } }));
  const client = T.createClient({ token: TOKEN, fetchImpl });
  assert.deepEqual(await client.search("a"), { results: [], page: 1, totalPages: 0, totalResults: 0 });
  assert.deepEqual(await client.search(42), { results: [], page: 1, totalPages: 0, totalResults: 0 });
  assert.equal(fetchImpl.calls.length, 0);
  assert.deepEqual(await client.search("alien", 9999), { results: [], page: 1, totalPages: 0, totalResults: 0 });
  assert.equal(new URL(fetchImpl.calls[0].url).searchParams.get("page"), "1");
});

test("identical requests share one fetch; failures are not cached", async () => {
  let fail = true;
  const fetchImpl = fakeFetch(() => (fail ? { status: 500 } : { body: { id: 603 } }));
  const client = T.createClient({ token: TOKEN, fetchImpl });
  await assert.rejects(client.details(603), (err) => err.status === 500);
  fail = false;
  const [a, b] = await Promise.all([client.details(603), client.details(603)]);
  assert.equal(a, b);
  assert.equal(fetchImpl.calls.length, 2);
  await client.details(603);
  assert.equal(fetchImpl.calls.length, 2);
  assert.match(fetchImpl.calls[1].url, /\/movie\/603\?.*append_to_response=credits%2Ckeywords/);
});

test("details validates the id", async () => {
  const fetchImpl = fakeFetch(() => ({ body: {} }));
  const client = T.createClient({ token: TOKEN, fetchImpl });
  for (const id of [0, -1, 1.5, "603", null, 1e11]) await assert.rejects(client.details(id), T.TmdbError);
  assert.equal(fetchImpl.calls.length, 0);
});

test("a 401 turns the client off", async () => {
  const fetchImpl = fakeFetch(() => ({ status: 401 }));
  const client = T.createClient({ token: TOKEN, fetchImpl });
  await assert.rejects(client.search("heat"), (err) => err.status === 401);
  assert.equal(client.enabled, false);
  await assert.rejects(client.search("ran"), T.TmdbError);
  assert.equal(fetchImpl.calls.length, 1);
});

test("network errors, timeouts and bad JSON become TmdbErrors", async () => {
  const offline = T.createClient({ token: TOKEN, fetchImpl: async () => { throw new TypeError("Failed to fetch"); } });
  await assert.rejects(offline.search("heat"), (err) => err instanceof T.TmdbError && /reach/.test(err.message));
  const slow = T.createClient({
    token: TOKEN, timeoutMs: 20,
    fetchImpl: (url, init) => new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(new Error("aborted")))),
  });
  await assert.rejects(slow.search("heat"), (err) => err instanceof T.TmdbError && /in time/.test(err.message));
  const junk = T.createClient({ token: TOKEN, fetchImpl: fakeFetch(() => ({ badJson: true })) });
  await assert.rejects(junk.search("heat"), (err) => err instanceof T.TmdbError && /JSON/.test(err.message));
});

test("the request cache is bounded", async () => {
  const fetchImpl = fakeFetch(() => ({ body: {} }));
  const client = T.createClient({ token: TOKEN, fetchImpl });
  for (let id = 1; id <= 101; id += 1) await client.details(id);
  await client.details(101); // still cached
  assert.equal(fetchImpl.calls.length, 101);
  await client.details(1); // evicted as the oldest entry
  assert.equal(fetchImpl.calls.length, 102);
});

test("store round-trips films, drops junk and survives bad storage", () => {
  const storage = new MemoryStorage();
  assert.deepEqual(T.readStore(storage), []);
  assert.equal(T.writeStore(storage, [{ source: "tmdb", tmdbId: 603, title: "The Matrix" }]), true);
  assert.deepEqual(T.readStore(storage), [{ source: "tmdb", tmdbId: 603, title: "The Matrix" }]);
  storage.setItem(T.STORE_KEY, JSON.stringify({ films: [null, 3, [], { tmdbId: 1 }] }));
  assert.deepEqual(T.readStore(storage), [{ tmdbId: 1 }]);
  storage.setItem(T.STORE_KEY, "{oops");
  assert.deepEqual(T.readStore(storage), []);
  assert.deepEqual(T.readStore(null), []);
  assert.equal(T.writeStore(null, []), false);
  assert.equal(T.writeStore({ setItem() { throw new Error("QuotaExceededError"); } }, []), false);
  T.writeStore(storage, Array.from({ length: T.STORE_LIMIT + 5 }, (_, i) => ({ tmdbId: i + 1 })));
  assert.equal(T.readStore(storage).length, T.STORE_LIMIT);
  // Films saved before the rename to Frame are still read, until the new key is written.
  const old = new MemoryStorage();
  old.setItem(T.PREVIOUS_STORE_KEY, JSON.stringify({ films: [{ tmdbId: 603 }] }));
  assert.deepEqual(T.readStore(old), [{ tmdbId: 603 }]);
  T.writeStore(old, [{ tmdbId: 7 }]);
  assert.deepEqual(T.readStore(old), [{ tmdbId: 7 }]);
  assert.equal(T.STORE_KEY, "frame-tmdb-films-v1");
});

test("idFromKey only accepts tmdb-<digits>", () => {
  assert.equal(T.idFromKey("tmdb-603"), 603);
  for (const key of ["603", "tmdb-", "tmdb-60a", "harakiri", "tmdb-12345678901", null]) assert.equal(T.idFromKey(key), 0);
});

