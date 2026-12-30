"use strict";
/*
 * Frame TMDB client for the browser: live search and film details, plus a small store that keeps
 * TMDB films which are in the user's library but not in the built catalogue, so they survive a reload.
 * No DOM access. Loaded as MR.tmdb in the browser and through require() in Node tests.
 *
 * The read access token comes from config.js (build output). It is public by design: anyone who opens the
 * site can read it. TMDB read access tokens are read-only; regenerate it on TMDB if it is ever abused.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else (root.MR = root.MR || {}).tmdb = api;
})(typeof globalThis !== "undefined" ? globalThis : this, () => {
  const API = "https://api.themoviedb.org/3";
  const TOKEN_RE = /^[A-Za-z0-9._-]{20,1000}$/;
  const DETAIL_APPEND = "credits,keywords,release_dates,videos,external_ids";
  const MAX_QUERY = 100;
  const MAX_PAGE = 500; // TMDB never serves pages beyond 500
  const CACHE_LIMIT = 100;

  class TmdbError extends Error {
    constructor(message, status = 0) {
      super(message);
      this.name = "TmdbError";
      this.status = status;
    }
  }

  /**
   * Create a client. `fetchImpl` is window.fetch in the browser and a fake in tests.
   * The client turns itself off when the token is missing or malformed, or when TMDB rejects it (401).
   */
  function createClient({ token, fetchImpl, timeoutMs = 10000 } = {}) {
    let enabled = typeof token === "string" && TOKEN_RE.test(token) && typeof fetchImpl === "function";
    const cache = new Map(); // url -> Promise of the parsed JSON (in-flight requests are shared)

    async function request(url) {
      const controller = typeof AbortController === "function" ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
      try {
        let response;
        try {
          response = await fetchImpl(url, {
            headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
            credentials: "omit", referrerPolicy: "no-referrer", signal: controller?.signal,
          });
        } catch {
          throw new TmdbError(controller?.signal.aborted ? "TMDB did not answer in time" : "Couldn't reach TMDB");
        }
        if (response.status === 401) {
          enabled = false;
          throw new TmdbError("TMDB rejected the access token", 401);
        }
        if (!response.ok) throw new TmdbError(`TMDB returned HTTP ${response.status}`, response.status);
        try { return await response.json(); } catch { throw new TmdbError("TMDB sent a response that isn't JSON"); }
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    function get(path, params) {
      if (!enabled) return Promise.reject(new TmdbError("Live TMDB search is not available"));
      const url = `${API}${path}?${new URLSearchParams(params)}`;
      if (cache.has(url)) return cache.get(url);
      const promise = request(url);
      cache.set(url, promise);
      if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
      promise.catch(() => cache.delete(url)); // a failed call is retried next time
      return promise;
    }

    return {
      get enabled() { return enabled; },

      /** Search TMDB films. Resolves to { results, page, totalPages, totalResults }. */
      async search(query, page = 1) {
        const q = typeof query === "string" ? query.trim().slice(0, MAX_QUERY) : "";
        const p = Number.isInteger(page) && page >= 1 && page <= MAX_PAGE ? page : 1;
        if (q.length < 2) return { results: [], page: 1, totalPages: 0, totalResults: 0 };
        const data = await get("/search/movie", { query: q, include_adult: "false", language: "en-US", page: String(p) });
        const int = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);
        return {
          results: Array.isArray(data?.results) ? data.results : [],
          page: p,
          totalPages: Math.min(int(data?.total_pages), MAX_PAGE),
          totalResults: int(data?.total_results),
        };
      },

      /** Full TMDB /movie/{id} response with credits, keywords, release dates, videos and external ids. */
      details(id) {
        if (!Number.isInteger(id) || id < 1 || id > 1e10) return Promise.reject(new TmdbError("Invalid TMDB id"));
        return get(`/movie/${id}`, { language: "en-US", append_to_response: DETAIL_APPEND });
      },
    };
  }

  // ---------- Store for library films that are not in the built catalogue ----------
  const STORE_KEY = "frame-tmdb-films-v1";
  const PREVIOUS_STORE_KEY = "movieroulette-tmdb-films-v1"; // before the rename to Frame; still read
  const STORE_LIMIT = 2000;

  /** Raw film records saved by writeStore. Returned records are still untrusted: sanitize them before use. */
  function readStore(storage) {
    try {
      const data = JSON.parse(storage?.getItem(STORE_KEY) || storage?.getItem(PREVIOUS_STORE_KEY) || "null");
      return Array.isArray(data?.films)
        ? data.films.filter((f) => f && typeof f === "object" && !Array.isArray(f)).slice(0, STORE_LIMIT)
        : [];
    } catch {
      return [];
    }
  }

  /** Save raw film records. Returns false when storage is unavailable or full. */
  function writeStore(storage, films) {
    try {
      storage?.setItem(STORE_KEY, JSON.stringify({ version: 1, films: films.slice(0, STORE_LIMIT) }));
      return Boolean(storage);
    } catch {
      return false;
    }
  }

  /** The TMDB id in a film key such as "tmdb-603", or 0. */
  function idFromKey(key) {
    const match = /^tmdb-(\d{1,10})$/.exec(typeof key === "string" ? key : "");
    return match ? Number(match[1]) : 0;
  }

  return { API, TOKEN_RE, TmdbError, createClient, STORE_KEY, PREVIOUS_STORE_KEY, STORE_LIMIT, readStore, writeStore, idFromKey };
});
