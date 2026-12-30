"use strict";

/*
 * Jackpot Spinner: number draw and Letterboxd Top 500 movie roulette.
 * Runs fully offline from the generated movie-data.js and local posters/.
 * It makes no network requests, and the Content-Security-Policy in index.html blocks them.
 */
(() => {
  const STORAGE_KEY = "jackpot-movie-watchlist-v3";
  const MAX_RANGE_SIZE = 1_000_000; // largest number range allowed in number mode
  const MAX_SEGMENTS = 360;         // most wheel slices drawn; larger ranges stay exact
  const MAX_LABELS = 180;           // slice numbers are drawn only up to this many slices
  const HISTORY_SIZE = 8;
  const TAU = Math.PI * 2;
  const COLORS = ["#6b1c46", "#a52b39", "#d17a25", "#8b284d", "#50275f", "#a94435", "#c28b26", "#63264c"];
  const REDUCED_MOTION = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

  const $ = (id) => document.getElementById(id);
  const canvas = $("wheel");
  const ctx = canvas.getContext("2d");

  // ---------- Data (validated even though our own build generates it) ----------
  const text = (value) => (typeof value === "string" ? value.trim() : value == null ? "" : String(value));
  const textList = (value) => (Array.isArray(value) ? value.map(text).filter(Boolean) : []);

  function safeUrl(value, hosts) {
    try {
      const url = new URL(text(value));
      return url.protocol === "https:" && hosts.includes(url.hostname) ? url.href : "";
    } catch {
      return "";
    }
  }

  const safePoster = (value) =>
    typeof value === "string" && /^\.\/posters\/[A-Za-z0-9_-]+\.(?:jpe?g|png|webp)$/.test(value) ? value : "";

  function sanitizeFilm(raw) {
    return {
      rank: Number.isSafeInteger(raw?.rank) ? raw.rank : Number.parseInt(raw?.rank, 10) || 0,
      title: text(raw?.title),
      year: text(raw?.year),
      url: safeUrl(raw?.url, ["letterboxd.com"]),
      poster: safePoster(raw?.poster),
      overview: text(raw?.overview),
      tagline: text(raw?.tagline),
      director: text(raw?.director),
      runtime: text(raw?.runtime),
      country: text(raw?.country),
      genres: textList(raw?.genres),
      cast: textList(raw?.cast),
      tmdbUrl: safeUrl(raw?.tmdbUrl, ["www.themoviedb.org"]),
    };
  }

  const DATA = window.JACKPOT_MOVIE_DATA ?? null;
  const FILMS = (Array.isArray(DATA?.films) ? DATA.films : [])
    .map(sanitizeFilm)
    .filter((film) => film.rank > 0 && film.title)
    .sort((a, b) => a.rank - b.rank);
  const HAS_DETAILS = DATA?.tmdb === true;
  const BUILT_ON = text(DATA?.generatedAt).slice(0, 10);

  const filmKey = (film) => film.url || `${film.title}|${film.year}`;
  const filmsByKey = new Map(FILMS.map((film) => [filmKey(film), film]));

  // ---------- State ----------
  const state = {
    mode: "number",
    rotation: 0,
    spinning: false,
    min: 1,
    max: 100,
    count: 100,
    size: 0,
    history: [],
    current: null,
    watchlist: loadWatchlist(),
  };

  // ---------- Small DOM helpers ----------
  function el(tag, className, content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content != null) node.textContent = content;
    return node;
  }
  const setStatus = (message) => { $("status").textContent = message; };

  // ---------- Watchlist (localStorage, this browser only) ----------
  function loadWatchlist() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      if (!Array.isArray(raw)) return [];
      return raw
        .filter((item) => item && typeof item.key === "string" && typeof item.title === "string")
        .map((item) => ({
          key: item.key,
          rank: Number(item.rank) || 0,
          title: item.title,
          year: text(item.year),
          watched: item.watched === true,
        }));
    } catch {
      return [];
    }
  }

  function saveWatchlist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.watchlist));
    } catch {
      // Storage can be full or disabled (private mode); the watchlist then lasts for this visit only.
    }
    renderWatchlist();
    syncWatchedButton();
  }

  const findSaved = (film) => state.watchlist.find((item) => item.key === filmKey(film));

  function addToWatchlist(film) {
    if (findSaved(film)) return false;
    state.watchlist.push({ key: filmKey(film), rank: film.rank, title: film.title, year: film.year, watched: false });
    saveWatchlist();
    return true;
  }

  function removeFromWatchlist(key) {
    state.watchlist = state.watchlist.filter((item) => item.key !== key);
    saveWatchlist();
  }
  function renderWatchlist() {
    const host = $("watchItems");
    host.replaceChildren();
    const total = state.watchlist.length;
    $("watchCount").textContent = `${total} movie${total === 1 ? "" : "s"} saved`;
    if (!total) {
      host.append(el("div", "empty", "No films saved yet. Spin Movie Roulette to discover one."));
      return;
    }
    [...state.watchlist].sort((a, b) => a.rank - b.rank).forEach((item) => {
      const film = filmsByKey.get(item.key);
      const row = el("div", "watch-item");

      const img = el("img", "watch-poster");
      img.alt = "";
      img.loading = "lazy";
      img.decoding = "async";
      img.addEventListener("error", () => img.classList.add("is-empty"), { once: true });
      if (film?.poster) img.src = film.poster;
      else img.classList.add("is-empty");

      const copy = el("div", "watch-copy");
      copy.append(
        el("strong", null, `#${film?.rank ?? item.rank} · ${item.title}`),
        el("small", null, item.year || "Year unavailable"),
      );
      if (item.watched) copy.append(el("small", "seen", "✓ Watched"));

      const remove = el("button", "remove", "REMOVE");
      remove.type = "button";
      remove.setAttribute("aria-label", `Remove ${item.title} from watchlist`);
      remove.addEventListener("click", () => removeFromWatchlist(item.key));

      row.append(img, copy, remove);
      host.append(row);
    });
  }

  function syncWatchedButton() {
    const button = $("watchedBtn");
    const saved = state.current ? findSaved(state.current) : null;
    const watched = saved?.watched === true;
    button.disabled = !saved;
    button.textContent = watched ? "✓ MARKED WATCHED" : "MARK AS WATCHED";
    button.classList.toggle("watched", watched);
    button.setAttribute("aria-pressed", String(watched));
    $("removeMovie").disabled = !saved;
  }

  // ---------- Number range ----------
  function readRange() {
    const a = Number($("min").value);
    const b = Number($("max").value);
    if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || a > b || b - a + 1 > MAX_RANGE_SIZE) return false;
    state.min = a;
    state.max = b;
    state.count = b - a + 1;
    return true;
  }

  // ---------- Wheel ----------
  function setupCanvas() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    state.size = rect.width;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.width * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawWheel();
  }

  function drawWheel() {
    const { size, count, rotation, mode, min } = state;
    if (!size) return;
    const center = size / 2;
    const radius = size * 0.465;
    const slices = Math.max(1, Math.min(count, MAX_SEGMENTS));
    const angle = TAU / slices;

    ctx.clearRect(0, 0, size, size);
    ctx.beginPath(); ctx.arc(center, center, radius + 5, 0, TAU); ctx.fillStyle = "#f2c65e"; ctx.fill();
    ctx.beginPath(); ctx.arc(center, center, radius, 0, TAU); ctx.fillStyle = "#21142e"; ctx.fill();

    ctx.save();
    ctx.translate(center, center);
    ctx.rotate(rotation);
    for (let i = 0; i < slices; i++) {
      const start = i * angle - Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, radius - 2, start, start + angle);
      ctx.closePath();
      ctx.fillStyle = COLORS[i % COLORS.length];
      ctx.fill();
      if (slices <= 150) {
        ctx.strokeStyle = "#f7d47c66";
        ctx.lineWidth = slices > 70 ? 0.4 : 1;
        ctx.stroke();
      }
    }

    if (count <= MAX_LABELS) {
      const every = Math.max(1, Math.ceil(count / 36));
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#fff2d1";
      ctx.font = `bold ${Math.max(8, Math.min(15, 180 / count))}px Arial`;
      for (let i = 0; i < count; i += every) {
        ctx.save();
        ctx.rotate(i * angle + angle / 2 - Math.PI / 2);
        ctx.translate(0, -radius * 0.76);
        ctx.fillText(mode === "movie" ? String(i + 1) : String(min + i), 0, 0);
        ctx.restore();
      }
    }

    ctx.beginPath(); ctx.arc(0, 0, radius * 0.28, 0, TAU); ctx.fillStyle = "#24132d"; ctx.fill();
    ctx.strokeStyle = "#f6ca64"; ctx.lineWidth = 2; ctx.stroke();
    ctx.restore();

    for (let i = 0; i < 24; i++) {
      const a = (i * TAU) / 24;
      ctx.beginPath();
      ctx.arc(center + Math.cos(a) * (radius + 2), center + Math.sin(a) * (radius + 2), 2.5, 0, TAU);
      ctx.fillStyle = "#fff1b0";
      ctx.fill();
    }
  }
  /** Unbiased random integer in [0, n) using the Web Crypto API (rejection sampling). */
  function randomIndex(n) {
    const limit = Math.floor(0x1_0000_0000 / n) * n;
    const buffer = new Uint32Array(1);
    do crypto.getRandomValues(buffer); while (buffer[0] >= limit);
    return buffer[0] % n;
  }

  function setSpinning(spinning) {
    state.spinning = spinning;
    $("spin").disabled = spinning;
    $("numberMode").disabled = spinning;
    $("movieMode").disabled = spinning;
  }

  function spin() {
    if (state.spinning) return;
    if (state.mode === "number" && !readRange()) {
      setStatus(`Please enter whole numbers with minimum ≤ maximum (up to ${MAX_RANGE_SIZE.toLocaleString()} numbers).`);
      return;
    }
    if (state.mode === "movie" && !FILMS.length) {
      setStatus("No movie list found. Run the build workflow (see README) to generate movie-data.js.");
      return;
    }

    const total = state.mode === "movie" ? FILMS.length : state.count;
    state.count = total;
    const index = randomIndex(total);
    const slices = Math.min(total, MAX_SEGMENTS);
    const slice = Math.floor((index * slices) / total); // the drawn slice that represents the result
    const segment = TAU / slices;
    const target = TAU - (slice + 0.5) * segment;
    const current = ((state.rotation % TAU) + TAU) % TAU;
    const delta = (((target - current) % TAU) + TAU) % TAU;
    const start = state.rotation;
    const turns = REDUCED_MOTION ? 1 : 6 + Math.floor(Math.random() * 4);
    const travel = TAU * turns + delta;
    const duration = REDUCED_MOTION ? 1200 : 6800 + Math.random() * 900;
    const t0 = performance.now();

    setSpinning(true);
    $("winner").textContent = "?";
    $("winner").classList.remove("pop");
    $("movieCard").classList.remove("show");
    setStatus(state.mode === "movie" ? "Finding your next movie…" : "The wheel is spinning… Good luck!");

    const frame = (now) => {
      const progress = Math.min((now - t0) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 5);
      state.rotation = start + travel * eased;
      drawWheel();
      if (progress < 1) requestAnimationFrame(frame);
      else finish(index);
    };
    requestAnimationFrame(frame);
  }

  function finish(index) {
    setSpinning(false);
    const winner = $("winner");
    const value = state.mode === "movie" ? FILMS[index].rank : state.min + index;
    winner.textContent = String(value);
    void winner.offsetWidth; // restart the pop animation
    winner.classList.add("pop");

    if (state.mode === "number") {
      setStatus("🎉 WE HAVE A WINNER! 🎉");
      state.history = [value, ...state.history].slice(0, HISTORY_SIZE);
      $("history").replaceChildren(...state.history.map((n) => el("span", null, String(n))));
      return;
    }

    const film = FILMS[index];
    const added = addToWatchlist(film);
    showMovie(film);
    setStatus(added ? "🎉 Added to your watchlist!" : "🎬 Already in your watchlist — picked again!");
  }

  // ---------- Movie card ----------
  function setLink(id, href) {
    const link = $(id);
    if (href) { link.href = href; link.hidden = false; }
    else { link.removeAttribute("href"); link.hidden = true; }
  }

  function showMovie(film) {
    state.current = film;
    const missing = HAS_DETAILS ? "Not available" : "Not in this build";

    $("movieRank").textContent = `LETTERBOXD TOP 500 · #${film.rank}`;
    $("movieYear").textContent = film.year;
    $("movieTitle").textContent = film.title;
    $("tagline").textContent = film.tagline;
    $("synopsis").textContent = film.overview
      || (HAS_DETAILS ? "No synopsis available for this film." : "Poster and details appear once the site is built with a TMDB token (see README).");
    $("director").textContent = film.director || missing;
    $("runtimeCountry").textContent = [film.runtime, film.country].filter(Boolean).join(" · ") || missing;
    $("cast").textContent = film.cast.join(" · ") || missing;
    $("genres").replaceChildren(
      ...(film.genres.length ? film.genres.map((g) => el("span", "genre", g)) : [el("span", "meta-value", missing)]),
    );

    const poster = $("poster");
    poster.onerror = () => { poster.hidden = true; poster.removeAttribute("src"); };
    if (film.poster) {
      poster.alt = `Poster for ${film.title}`;
      poster.src = film.poster;
      poster.hidden = false;
    } else {
      poster.hidden = true;
      poster.removeAttribute("src");
    }

    setLink("letterboxdLink", film.url);
    setLink("tmdbLink", film.tmdbUrl);
    $("metadataNote").textContent = HAS_DETAILS
      ? `Details and poster from TMDB${BUILT_ON ? `, built ${BUILT_ON}` : ""}. Stored with this site, so no live requests are made.`
      : "List-only build: no TMDB token was configured when this site was built.";

    syncWatchedButton();
    $("movieCard").classList.add("show");
  }
  // ---------- Modes ----------
  function setMode(next) {
    if (state.spinning || next === state.mode) return;
    state.mode = next;
    const movie = next === "movie";
    for (const [id, active] of [["numberMode", !movie], ["movieMode", movie]]) {
      $(id).classList.toggle("active", active);
      $(id).setAttribute("aria-pressed", String(active));
    }
    $("numberControls").classList.toggle("hidden", movie);
    $("numberHistoryBlock").classList.toggle("hidden", movie);
    $("movieNote").classList.toggle("hidden", !movie);
    $("watchlist").classList.toggle("hidden", !movie);
    $("movieCard").classList.remove("show");
    $("resultLabel").textContent = movie ? "WINNING MOVIE RANK" : "THE WINNING NUMBER";
    $("spin").textContent = movie ? "🎬 SPIN FOR A MOVIE" : "✦ SPIN THE WHEEL ✦";
    $("winner").textContent = "?";
    setStatus(movie ? "Which ranked film will fate choose?" : "Ready for the lucky draw?");
    state.rotation = 0;
    state.count = movie ? Math.max(FILMS.length, 1) : readRange() ? state.count : 100;
    drawWheel();
  }

  function onRangeChange() {
    if (state.spinning || state.mode !== "number") return;
    if (!readRange()) {
      setStatus("Invalid range. Check your minimum and maximum.");
      return;
    }
    state.rotation = 0;
    state.history = [];
    $("history").replaceChildren();
    $("winner").textContent = "?";
    setStatus("Ready for the lucky draw?");
    drawWheel();
  }

  // ---------- Wire up ----------
  $("spin").addEventListener("click", spin);
  $("numberMode").addEventListener("click", () => setMode("number"));
  $("movieMode").addEventListener("click", () => setMode("movie"));
  $("min").addEventListener("change", onRangeChange);
  $("max").addEventListener("change", onRangeChange);
  $("watchedBtn").addEventListener("click", () => {
    const saved = state.current && findSaved(state.current);
    if (!saved) return;
    saved.watched = !saved.watched;
    saveWatchlist();
  });
  $("removeMovie").addEventListener("click", () => {
    if (!state.current) return;
    removeFromWatchlist(filmKey(state.current));
    setStatus("Removed from your watchlist.");
  });

  let resizeQueued = false;
  window.addEventListener("resize", () => {
    if (resizeQueued) return;
    resizeQueued = true;
    requestAnimationFrame(() => { resizeQueued = false; setupCanvas(); });
  });

  const listStatus = $("listStatus");
  if (!FILMS.length) {
    listStatus.textContent = "Movie list not built yet · see README";
    $("movieNote").textContent = "The movie list has not been generated yet.";
  } else {
    listStatus.textContent = HAS_DETAILS
      ? `Offline database · ${FILMS.length} films with posters and details`
      : `List-only build · ${FILMS.length} films`;
    listStatus.classList.add("live");
    $("movieNote").textContent = HAS_DETAILS
      ? `${FILMS.length} ranked films · Posters and details stored with this site · No live requests.`
      : `${FILMS.length} ranked films · Posters and details are added when the site is built with a TMDB token.`;
  }

  renderWatchlist();
  setupCanvas();
})();
