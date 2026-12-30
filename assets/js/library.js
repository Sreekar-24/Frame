"use strict";
/*
 * Frame library: the user's watchlist, statuses, priorities, ratings, notes, custom lists
 * and spin history. Stored in localStorage (this browser only), validated on every load and import.
 * Loaded in the browser as MR.library and in Node tests through require().
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else (root.MR = root.MR || {}).library = api;
})(typeof globalThis !== "undefined" ? globalThis : this, () => {
  const STORAGE_KEY = "frame-library-v1";
  const PREVIOUS_KEY = "movieroulette-library-v1"; // before the rename to Frame; migrated on first load
  const LEGACY_KEY = "jackpot-movie-watchlist-v3";
  const STATUSES = ["watchlist", "watching", "watched"];
  const STATUS_LABELS = { watchlist: "Watchlist", watching: "Watching", watched: "Watched" };
  const PRIORITY_LABELS = ["None", "Low", "Medium", "High"];
  const LIST_COLORS = ["#f5c518", "#ff8000", "#00e054", "#40bcf4", "#e05fa8", "#9b7bff", "#ff5a5f", "#34d1bf"];
  const MAX_NOTE = 5000;
  const MAX_LISTS = 100;
  const MAX_LIST_NAME = 60;
  const MAX_SPINS = 50;
  const KEY_RE = /^[a-z0-9-]{1,120}$/;
  const LIST_ID_RE = /^l[a-z0-9]{4,24}$/;

  const isKey = (v) => typeof v === "string" && KEY_RE.test(v);
  const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const time = (v) => (Number.isFinite(v) && v > 0 && v < 4102444800000 ? Math.round(v) : 0);
  const clampInt = (v, min, max) => (Number.isInteger(v) && v >= min && v <= max ? v : 0);

  function emptyState() {
    return { version: 1, films: {}, order: [], lists: [], spins: [] };
  }

  function cleanEntry(raw) {
    if (!raw || typeof raw !== "object") return null;
    const entry = {
      status: STATUSES.includes(raw.status) ? raw.status : "",
      priority: clampInt(raw.priority, 0, 3),
      rating: clampInt(raw.rating, 0, 10),      // half stars: 1 = 0.5 stars, 10 = 5 stars
      liked: raw.liked === true,
      note: str(raw.note, MAX_NOTE),
      addedAt: time(raw.addedAt),
      updatedAt: time(raw.updatedAt),
      watchedAt: time(raw.watchedAt),
    };
    return entry.status || entry.rating || entry.liked || entry.note || entry.priority ? entry : null;
  }

  /** Validate untrusted data (localStorage or an imported backup) into a well-formed state. */
  function sanitizeState(raw) {
    const state = emptyState();
    if (!raw || typeof raw !== "object") return state;
    const films = raw.films && typeof raw.films === "object" ? raw.films : {};
    for (const [key, value] of Object.entries(films)) {
      const entry = isKey(key) ? cleanEntry(value) : null;
      if (entry) state.films[key] = entry;
    }
    const seen = new Set();
    state.order = (Array.isArray(raw.order) ? raw.order : []).filter((k) => isKey(k) && state.films[k] && !seen.has(k) && seen.add(k));
    for (const key of Object.keys(state.films)) if (!seen.has(key)) state.order.push(key);
    const ids = new Set();
    for (const list of (Array.isArray(raw.lists) ? raw.lists : []).slice(0, MAX_LISTS)) {
      const name = str(list?.name, MAX_LIST_NAME);
      if (!name || !LIST_ID_RE.test(list?.id) || ids.has(list.id)) continue;
      ids.add(list.id);
      const items = [...new Set((Array.isArray(list.items) ? list.items : []).filter(isKey))].slice(0, 2000);
      state.lists.push({
        id: list.id, name, description: str(list.description, 500),
        color: LIST_COLORS.includes(list.color) ? list.color : LIST_COLORS[0],
        items, createdAt: time(list.createdAt), updatedAt: time(list.updatedAt),
      });
    }
    state.spins = (Array.isArray(raw.spins) ? raw.spins : [])
      .filter((s) => isKey(s?.key) && time(s?.at)).slice(0, MAX_SPINS).map((s) => ({ key: s.key, at: time(s.at) }));
    return state;
  }

  /** Convert the old Jackpot Spinner watchlist ([{key: letterboxd url, watched}]) to the new format. */
  function migrateLegacy(raw, now) {
    const state = emptyState();
    for (const item of Array.isArray(raw) ? raw : []) {
      const match = /^https:\/\/letterboxd\.com\/film\/([a-z0-9-]+)\/?$/.exec(typeof item?.key === "string" ? item.key : "");
      if (!match || state.films[match[1]]) continue;
      state.films[match[1]] = { status: item.watched === true ? "watched" : "watchlist", priority: 0, rating: 0,
        liked: false, note: "", addedAt: now, updatedAt: now, watchedAt: item.watched === true ? now : 0 };
      state.order.push(match[1]);
    }
    return state;
  }

  /**
   * The user's library. `storage` is any object with getItem/setItem (localStorage in the browser,
   * a Map-backed fake in tests). Writes that fail (quota, private mode) keep working in memory.
   */
  class Library {
    constructor(storage, now = () => Date.now()) {
      this.storage = storage;
      this.now = now;
      this.listeners = new Set();
      this.persistent = true;
      this.state = this._load();
    }

    _load() {
      try {
        const raw = this.storage?.getItem(STORAGE_KEY);
        if (raw) return sanitizeState(JSON.parse(raw));
        const previous = this.storage?.getItem(PREVIOUS_KEY);
        if (previous) {
          // Copy (don't move) the library to the new key, so nothing is lost if the write fails.
          this.state = sanitizeState(JSON.parse(previous));
          this._save();
          return this.state;
        }
        const legacy = this.storage?.getItem(LEGACY_KEY);
        if (legacy) {
          const migrated = migrateLegacy(JSON.parse(legacy), this.now());
          this.state = migrated;
          this._save();
          return migrated;
        }
      } catch {
        // Corrupt JSON or blocked storage: start empty rather than break the site.
      }
      return emptyState();
    }

    _save() {
      try {
        this.storage?.setItem(STORAGE_KEY, JSON.stringify(this.state));
        this.persistent = true;
      } catch {
        this.persistent = false;
      }
    }

    _commit(detail) {
      this._save();
      for (const listener of this.listeners) listener(detail);
    }

    onChange(listener) {
      this.listeners.add(listener);
      return () => this.listeners.delete(listener);
    }

    /** Reload from storage (another tab changed it). */
    reload() {
      this.state = this._load();
      for (const listener of this.listeners) listener({ type: "reload" });
    }

    // ----- film entries -----
    entry(key) {
      return this.state.films[key] || null;
    }

    statusOf(key) {
      return this.state.films[key]?.status || "";
    }

    _update(key, change) {
      if (!isKey(key)) return null;
      const now = this.now();
      const before = this.state.films[key];
      const next = cleanEntry({ ...(before || { addedAt: now }), ...change, updatedAt: now });
      if (next && !next.addedAt) next.addedAt = now;
      if (next) {
        this.state.films[key] = next;
        if (!before) this.state.order.unshift(key);
      } else if (before) {
        delete this.state.films[key];
        this.state.order = this.state.order.filter((k) => k !== key);
      }
      this._commit({ type: "film", key });
      return next;
    }

    setStatus(key, status) {
      const value = STATUSES.includes(status) ? status : "";
      const change = { status: value };
      const before = this.entry(key);
      if (value === "watched" && before?.status !== "watched") change.watchedAt = this.now();
      if (value !== "watched") change.watchedAt = 0;
      if (value === "watched") change.priority = 0;
      return this._update(key, change);
    }

    /** Toggle a status: setting the same status again clears it. */
    toggleStatus(key, status) {
      return this.setStatus(key, this.statusOf(key) === status ? "" : status);
    }

    setPriority(key, priority) {
      const change = { priority: clampInt(priority, 0, 3) };
      if (change.priority && !this.statusOf(key)) change.status = "watchlist";
      return this._update(key, change);
    }

    setRating(key, rating) {
      return this._update(key, { rating: clampInt(rating, 0, 10) });
    }

    toggleLike(key) {
      return this._update(key, { liked: !this.entry(key)?.liked });
    }

    setNote(key, note) {
      return this._update(key, { note: str(note, MAX_NOTE) });
    }

    /** Remove everything stored about a film (status, rating, note) and take it out of every list. */
    forget(key) {
      delete this.state.films[key];
      this.state.order = this.state.order.filter((k) => k !== key);
      this.state.lists.forEach((list) => { list.items = list.items.filter((k) => k !== key); });
      this._commit({ type: "film", key });
    }

    /** Keys with the given status, in the user's manual order. */
    keysWithStatus(status) {
      return this.state.order.filter((k) => this.state.films[k]?.status === status);
    }

    /** Move `key` to just before `beforeKey` (or to the end when beforeKey is null) in the manual order. */
    moveBefore(key, beforeKey) {
      if (!this.state.films[key] || key === beforeKey) return;
      const order = this.state.order.filter((k) => k !== key);
      const index = beforeKey ? order.indexOf(beforeKey) : -1;
      order.splice(index < 0 ? order.length : index, 0, key);
      this.state.order = order;
      this._commit({ type: "order" });
    }

    /** Move `key` one step up/down among the films with the same status. */
    moveStep(key, delta) {
      const peers = this.keysWithStatus(this.statusOf(key));
      const index = peers.indexOf(key);
      const target = index + delta;
      if (index < 0 || target < 0 || target >= peers.length) return false;
      this.moveBefore(key, delta < 0 ? peers[target] : peers[target + 1] ?? null);
      return true;
    }

    moveToEdge(key, top) {
      const peers = this.keysWithStatus(this.statusOf(key)).filter((k) => k !== key);
      if (!peers.length) return;
      this.moveBefore(key, top ? peers[0] : null);
    }

    // ----- custom lists -----
    lists() {
      return this.state.lists;
    }

    list(id) {
      return this.state.lists.find((l) => l.id === id) || null;
    }

    _newId() {
      const bytes = new Uint8Array(8);
      globalThis.crypto.getRandomValues(bytes);
      return `l${[...bytes].map((b) => b.toString(36).padStart(2, "0")).join("").slice(0, 12)}`;
    }

    createList(name, description = "", color = "") {
      const clean = str(name, MAX_LIST_NAME);
      if (!clean) throw new Error("A list needs a name.");
      if (this.state.lists.length >= MAX_LISTS) throw new Error(`You can have up to ${MAX_LISTS} lists.`);
      const now = this.now();
      const list = {
        id: this._newId(), name: clean, description: str(description, 500),
        color: LIST_COLORS.includes(color) ? color : LIST_COLORS[this.state.lists.length % LIST_COLORS.length],
        items: [], createdAt: now, updatedAt: now,
      };
      this.state.lists.push(list);
      this._commit({ type: "lists" });
      return list;
    }

    updateList(id, { name, description, color } = {}) {
      const list = this.list(id);
      if (!list) return null;
      if (name !== undefined) list.name = str(name, MAX_LIST_NAME) || list.name;
      if (description !== undefined) list.description = str(description, 500);
      if (color !== undefined && LIST_COLORS.includes(color)) list.color = color;
      list.updatedAt = this.now();
      this._commit({ type: "lists" });
      return list;
    }

    deleteList(id) {
      this.state.lists = this.state.lists.filter((l) => l.id !== id);
      this._commit({ type: "lists" });
    }

    inList(id, key) {
      return Boolean(this.list(id)?.items.includes(key));
    }

    listsFor(key) {
      return this.state.lists.filter((l) => l.items.includes(key));
    }

    toggleInList(id, key) {
      const list = this.list(id);
      if (!list || !isKey(key)) return false;
      const present = list.items.includes(key);
      list.items = present ? list.items.filter((k) => k !== key) : [...list.items, key];
      list.updatedAt = this.now();
      this._commit({ type: "lists", key });
      return !present;
    }

    /** Reorder inside a list: move `key` before `beforeKey` (null = to the end). */
    moveInList(id, key, beforeKey) {
      const list = this.list(id);
      if (!list || !list.items.includes(key) || key === beforeKey) return;
      const items = list.items.filter((k) => k !== key);
      const index = beforeKey ? items.indexOf(beforeKey) : -1;
      items.splice(index < 0 ? items.length : index, 0, key);
      list.items = items;
      list.updatedAt = this.now();
      this._commit({ type: "lists" });
    }

    moveInListStep(id, key, delta) {
      const items = this.list(id)?.items || [];
      const index = items.indexOf(key);
      const target = index + delta;
      if (index < 0 || target < 0 || target >= items.length) return false;
      this.moveInList(id, key, delta < 0 ? items[target] : items[target + 1] ?? null);
      return true;
    }

    // ----- roulette history -----
    recordSpin(key) {
      if (!isKey(key)) return;
      this.state.spins = [{ key, at: this.now() }, ...this.state.spins].slice(0, MAX_SPINS);
      this._commit({ type: "spins" });
    }

    clearSpins() {
      this.state.spins = [];
      this._commit({ type: "spins" });
    }

    // ----- stats, backup -----
    counts() {
      const counts = { watchlist: 0, watching: 0, watched: 0, rated: 0, liked: 0, notes: 0, lists: this.state.lists.length };
      for (const entry of Object.values(this.state.films)) {
        if (entry.status) counts[entry.status] += 1;
        if (entry.rating) counts.rated += 1;
        if (entry.liked) counts.liked += 1;
        if (entry.note) counts.notes += 1;
      }
      return counts;
    }

    exportJson() {
      return JSON.stringify({ app: "Frame", exportedAt: new Date(this.now()).toISOString(), ...this.state }, null, 2);
    }

    /** Replace (or merge into) the library from a backup. Returns the number of films imported. */
    importJson(textValue, { merge = false } = {}) {
      if (typeof textValue !== "string" || textValue.length > 5_000_000) throw new Error("That file is too large.");
      let parsed;
      try {
        parsed = JSON.parse(textValue);
      } catch {
        throw new Error("That file is not valid JSON.");
      }
      const incoming = sanitizeState(parsed);
      if (!Object.keys(incoming.films).length && !incoming.lists.length) throw new Error("No Frame library data found in that file.");
      if (merge) {
        for (const [key, entry] of Object.entries(incoming.films)) {
          if (!this.state.films[key]) this.state.order.push(key);
          this.state.films[key] = entry;
        }
        for (const list of incoming.lists) {
          const existing = this.list(list.id);
          if (existing) existing.items = [...new Set([...existing.items, ...list.items])];
          else if (this.state.lists.length < MAX_LISTS) this.state.lists.push(list);
        }
      } else {
        this.state = incoming;
      }
      this.state = sanitizeState(this.state);
      this._commit({ type: "reload" });
      return Object.keys(incoming.films).length;
    }

    clearAll() {
      this.state = emptyState();
      this._commit({ type: "reload" });
    }
  }

  return {
    Library, sanitizeState, migrateLegacy, emptyState,
    STORAGE_KEY, PREVIOUS_KEY, LEGACY_KEY, STATUSES, STATUS_LABELS, PRIORITY_LABELS, LIST_COLORS, MAX_NOTE,
  };
});
