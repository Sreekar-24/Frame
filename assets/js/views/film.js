"use strict";
/*
 * Film detail view. The same renderer is used for the film page and for the roulette result,
 * so a film opened from the watchlist looks exactly like it did when the roulette picked it.
 */
(function (root) {
  const MR = root.MR;
  const { h, icon, ctx, poster, personHref, browseHref, row, starRating, toast, listPicker, debounce } = MR.ui;
  const { STATUS_LABELS, PRIORITY_LABELS, MAX_NOTE } = MR.library;

  const personLinks = (names) => names.map((name, i) => [i ? ", " : "", h("a.person-link", { href: personHref(name) }, name)]);
  const tagLinks = (values, filterKey) => values.map((v) => h("a.tag", { href: browseHref({ [filterKey]: [v] }) }, v));

  function factsList(film) {
    const C = ctx.core;
    const people = (list) => (list.length ? personLinks(list) : null);
    const facts = [
      ["Directed by", people(film.directors)],
      ["Written by", people(film.writers)],
      ["Music", people(film.composers)],
      ["Cinematography", people(film.cinematographers)],
      ["Editing", people(film.editors)],
      ["Released", film.releaseDate || (film.year ? String(film.year) : null)],
      ["Runtime", film.runtime ? `${C.formatRuntime(film.runtime)} (${film.runtime} min)` : null],
      ["Country", film.countries.length ? tagLinks(film.countries, "countries") : null],
      ["Language", film.originalLanguage ? tagLinks([film.originalLanguage], "languages") : null],
      ["Spoken", film.languages.length > 1 ? film.languages.join(", ") : null],
      ["Original title", film.originalTitle || null],
      ["Collection", film.collection || null],
      ["Certification", film.certification || null],
    ].filter(([, value]) => value != null);
    return h("dl.facts", facts.map(([term, value]) => h("div.fact", h("dt", term), h("dd", value))));
  }

  function castGrid(film) {
    if (!film.cast.length) return null;
    return h("section.detail-section.reveal",
      h("h2.section-title", "Cast & crew"),
      h("div.cast-grid", film.cast.map((p, i) => {
        const card = h("a.cast-card.spot", { href: personHref(p.name) },
          h("span.cast-avatar", { aria: { hidden: "true" } }, p.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("")),
          h("span.cast-text", h("span.cast-name", p.name), p.character ? h("span.cast-role", p.character) : null));
        card.style.setProperty("--i", String(Math.min(i, 16)));
        return card;
      })));
  }

  // ---------- "Your activity" panel: status, priority, rating, like, lists, notes ----------
  const STATUS_OPTIONS = [["watchlist", "clock", "Watchlist"], ["watching", "play", "Watching"], ["watched", "eye", "Watched"]];

  function activityPanel(film, { compact = false } = {}) {
    const lib = ctx.library;
    const key = film.key;
    const panel = h("aside.activity", { aria: { label: "Your activity" } });

    const render = () => {
      const entry = lib.entry(key);
      const status = entry?.status || "";
      const prio = entry?.priority || 0;

      const statusButtons = h("div.status-buttons", { role: "group", aria: { label: "Status" } },
        STATUS_OPTIONS.map(([value, ic, label]) => h(`button.status-btn.status-${value}${status === value ? ".on" : ""}`, {
          type: "button", aria: { pressed: String(status === value) },
          onclick: (e) => {
            const before = status;
            const btn = e.currentTarget;
            lib.toggleStatus(key, value);
            const after = lib.statusOf(key);
            if (after) MR.motion?.burst(btn, value);
            toast(after ? `${film.title} → ${STATUS_LABELS[after]}` : `Removed from ${STATUS_LABELS[before]}`,
              { undo: () => lib.setStatus(key, before), kind: after ? "success" : "info", icon: after ? MR.ui.STATUS_ICON[after] : "x" });
          },
        }, icon(status === value ? "check" : MR.ui.STATUS_ICON[value] || ic, 18), h("span", label))));

      const like = h(`button.like-btn${entry?.liked ? ".on" : ""}`, {
        type: "button", aria: { pressed: String(Boolean(entry?.liked)) },
        onclick: (e) => { const btn = e.currentTarget; if (!entry?.liked) MR.motion?.burst(btn, "like"); lib.toggleLike(key); },
      }, icon("heart", 22), h("span", entry?.liked ? "Liked" : "Like"));

      const priority = h("div.priority-row",
        h("span.field-label", "Priority"),
        h("div.segmented", { role: "group", aria: { label: "Priority" } },
          PRIORITY_LABELS.map((label, value) => h(`button.seg.prio-btn-${value}${prio === value ? ".on" : ""}`, {
            type: "button", aria: { pressed: String(prio === value) },
            disabled: status === "watched",
            title: status === "watched" ? "Priority applies to films you haven't watched yet" : `${label} priority`,
            onclick: () => lib.setPriority(key, value),
          }, label))));

      const lists = lib.listsFor(key);
      const listsRow = h("div.lists-row",
        h("span.field-label", "Lists"),
        h("div.list-tags",
          lists.map((l) => h("a.list-tag", { href: `#/lists/${l.id}` }, h("span.list-dot", { style: `background:${l.color}` }), l.name)),
          h("button.btn.btn-ghost.btn-sm", { type: "button", onclick: () => listPicker(film) },
            icon("list", 15), lists.length ? "Edit lists" : "Add to a list")));

      const note = h("textarea.input.note-input", {
        rows: compact ? 3 : 5, maxLength: MAX_NOTE,
        placeholder: "Private notes: why you want to see it, who recommended it, thoughts after watching…",
        aria: { label: `Notes for ${film.title}` },
      });
      note.value = entry?.note || "";
      const saved = h("span.note-saved", { aria: { live: "polite" } });
      const saveNote = debounce(() => {
        lib.setNote(key, note.value);
        saved.textContent = "Saved";
        setTimeout(() => { saved.textContent = ""; }, 1500);
      }, 450);
      note.addEventListener("input", () => { saved.textContent = "Saving…"; saveNote(); });

      const meta = [];
      if (entry?.addedAt) meta.push(`Added ${new Date(entry.addedAt).toLocaleDateString()}`);
      if (entry?.watchedAt) meta.push(`Watched ${new Date(entry.watchedAt).toLocaleDateString()}`);

      panel.replaceChildren(...[
        h("div.activity-head", h("h2.activity-title", "Quick actions"), h("span.activity-mark", { aria: { hidden: "true" } }, icon("frame", 16))),
        statusButtons,
        h("div.rate-row", starRating(key), like),
        priority,
        listsRow,
        h("label.field", h("span.field-label", "Notes ", saved), note),
        meta.length ? h("p.muted.small", meta.join(" · ")) : null].filter(Boolean));
    };

    render();
    // Re-render on changes made elsewhere (another tab, card quick actions), but never while the user is typing a note.
    const off = lib.onChange((change) => {
      if (!panel.isConnected) { off(); return; }
      if (change.type === "film" && change.key !== key) return;
      if (change.type === "order" || change.type === "spins") return;
      if (panel.contains(document.activeElement) && document.activeElement.classList.contains("note-input")) return;
      render();
    });
    return panel;
  }

  // ---------- Film detail view ----------
  function externalLinks(film) {
    const link = (href, label) => (href ? h("a.btn.btn-ghost.btn-sm", { href, target: "_blank", rel: "noopener noreferrer" }, icon("external", 14), label) : null);
    return h("div.ext-links",
      link(film.url, "Letterboxd"), link(film.imdbUrl, "IMDb"), link(film.tmdbUrl, "TMDB"), link(film.trailer, "Trailer"));
  }

  function heroMeta(film) {
    const C = ctx.core;
    const bits = [
      film.year ? h("a.meta-link", { href: browseHref({ decades: [film.decade] }) }, String(film.year)) : null,
      film.runtime ? C.formatRuntime(film.runtime) : null,
      film.certification ? h("span.cert", film.certification) : null,
      film.countries[0] || null,
    ].filter(Boolean);
    return h("div.hero-meta", bits.map((bit, i) => [i ? h("span.dot", { aria: { hidden: "true" } }, "·") : null, bit]));
  }

  function scoreBlock(film) {
    return h("div.scores",
      film.rating ? h("div.score.score-tmdb", h("span.score-value", icon("star", 20), h("b", film.rating.toFixed(1)), h("small", "/10")),
        h("span.score-label", `TMDB · ${film.votes.toLocaleString()} ratings`)) : null,
      film.rank ? h("div.score.score-rank", h("span.score-value", icon("trophy", 18), h("b", `#${film.rank}`)), h("span.score-label", "Letterboxd Top 500")) : null);
  }

  /** The hero's main actions: watchlist and watched (in sync with the activity panel), lists, trailer and share. */
  function heroActions(film) {
    const lib = ctx.library;
    const wrap = h("div.hero-actions-row");
    const render = () => {
      const status = lib.statusOf(film.key);
      const inList = status === "watchlist";
      const seen = status === "watched";
      const watchBtn = h(`button.btn.btn-primary.magnetic.hero-watchlist${inList ? ".is-on" : ""}`, {
        type: "button", aria: { pressed: String(inList) },
        onclick: () => { MR.motion?.burst(watchBtn, "watchlist"); MR.ui.toggleStatusToast(film, "watchlist"); },
      }, icon(inList ? "bookmarkCheck" : "bookmark", 17), inList ? "On watchlist" : "Add to watchlist");
      const seenBtn = h(`button.btn.btn-outline.hero-watched${seen ? ".is-on" : ""}`, {
        type: "button", aria: { pressed: String(seen) },
        onclick: () => { MR.motion?.burst(seenBtn, "watched"); MR.ui.toggleStatusToast(film, "watched"); },
      }, icon(seen ? "check" : "eye", 17), seen ? "Watched" : "Mark as watched");
      const share = h("button.icon-btn.icon-btn-lg", {
        type: "button", aria: { label: "Copy link to this film" }, title: "Copy link",
        onclick: () => {
          const url = `${location.origin}${location.pathname}${MR.ui.filmHref(film)}`;
          const copy = navigator.clipboard?.writeText ? navigator.clipboard.writeText(url) : Promise.reject(new Error("no clipboard"));
          copy.then(() => toast("Link copied", { kind: "success", icon: "check" }), () => toast(url));
        },
      }, icon("share", 18));
      wrap.replaceChildren(...[watchBtn, seenBtn,
        film.trailer ? h("a.icon-btn.icon-btn-lg", { href: film.trailer, target: "_blank", rel: "noopener noreferrer", aria: { label: "Watch trailer" }, title: "Watch trailer" }, icon("playCircle", 19)) : null,
        h("button.icon-btn.icon-btn-lg", { type: "button", aria: { label: "Add to a list" }, title: "Add to a list", onclick: () => listPicker(film) }, icon("lists", 18)),
        share].filter(Boolean));
    };
    render();
    const off = lib.onChange((change) => {
      if (!wrap.isConnected) { off(); return; }
      if (change.type === "film" && change.key !== film.key) return;
      if (change.type === "order" || change.type === "spins") return;
      render();
    });
    return wrap;
  }

  /** Right-hand credits column in the hero: director, writer, genres, runtime. */
  function creditColumn(film) {
    const C = ctx.core;
    const item = (label, value) => (value && (!Array.isArray(value) || value.length) ? h("div.credit", h("dt", label), h("dd", value)) : null);
    return h("dl.credit-col",
      item("Director", film.directors.length ? personLinks(film.directors.slice(0, 2)) : null),
      item("Writer", film.writers.length ? personLinks(film.writers.slice(0, 2)) : null),
      item("Genres", film.genres.slice(0, 3).join(", ")),
      item("Runtime", C.formatRuntime(film.runtime)));
  }

  /** Sticky in-page tabs that scroll to each section and follow the scroll position. */
  function sectionTabs(sections) {
    const live = sections.filter(([, node]) => node);
    if (live.length < 2) return null;
    const nav = h("nav.film-tabs", { aria: { label: "Film sections" } });
    const links = live.map(([label, node], i) => {
      const id = `sec-${label.toLowerCase().replace(/[^a-z]+/g, "-")}`;
      node.id = id;
      return h(`button.film-tab${i === 0 ? ".on" : ""}`, {
        type: "button",
        onclick: () => node.scrollIntoView({ behavior: MR.motion?.reduced() ? "auto" : "smooth", block: "start" }),
      }, label);
    });
    nav.append(...links);
    if ("IntersectionObserver" in root) {
      const watcher = new IntersectionObserver((entries) => {
        if (!nav.isConnected) { watcher.disconnect(); return; }
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const i = live.findIndex(([, node]) => node === e.target);
          links.forEach((l, j) => l.classList.toggle("on", j === i));
        }
      }, { rootMargin: "-30% 0px -60% 0px" });
      requestAnimationFrame(() => live.forEach(([, node]) => watcher.observe(node)));
    }
    return nav;
  }

  /**
   * Render a film. mode "page" = full film page; mode "result" = roulette result (same layout,
   * plus the actions passed in `actions`, e.g. "Spin again").
   */
  function renderFilm(film, { mode = "page", actions = null } = {}) {
    const art = film.backdrop || film.poster;
    const hero = h(`section.film-hero${film.backdrop ? ".has-backdrop" : ""}`,
      art ? MR.ui.setImageVar(h("div.film-hero-bg.parallax", { aria: { hidden: "true" }, dataset: { speed: "0.2" } }), art, "--bg") : null,
      h("div.film-hero-shade", { aria: { hidden: "true" } }),
      h("div.hero-inner",
        h("div.hero-poster", MR.ui.setImageVar(h("span.hero-poster-glow", { aria: { hidden: "true" } }), film.poster), poster(film, "lg")),
        h("div.hero-text",
          mode === "result" ? h("p.eyebrow", icon("dice", 14), "The roulette picked")
            : h("p.eyebrow", film.rank ? `Letterboxd Top 500 · #${film.rank}` : "From the TMDB catalogue"),
          h(mode === "page" ? "h1.film-title" : "h2.film-title", film.title),
          film.originalTitle ? h("p.original-title", film.originalTitle) : null,
          heroMeta(film),
          scoreBlock(film),
          heroActions(film),
          film.tagline ? h("p.hero-tagline", film.tagline) : null,
          actions ? h("div.result-actions", actions) : null),
        creditColumn(film)));

    const about = h("section.detail-section.about.reveal",
      h("h2.section-title", "Synopsis"),
      film.overview ? h("p.overview", film.overview)
        : h("p.overview.muted", film.partial ? "Loading details…" : film.tmdbId ? "No synopsis available." : "Details from TMDB aren't available for this film yet. The Letterboxd link below still works."),
      film.genres.length ? h("div.tags", tagLinks(film.genres, "genres")) : null,
      externalLinks(film));
    const details = h("section.detail-section.reveal", h("h2.section-title", "Details"), factsList(film));
    const cast = castGrid(film);
    const themes = film.keywords.length ? h("section.detail-section.reveal", h("h2.section-title", "Themes & keywords"),
      h("div.tags", tagLinks(film.keywords, "keywords"))) : null;

    const similar = ctx.core.similarFilms(film, ctx.films, 14);
    const more = similar.length ? row("Similar films", similar, { eyebrow: "If you like this", subtitle: "Shared director, genres, themes and cast" }) : null;
    const directorRows = film.directors.slice(0, 2).map((name) => {
      const others = ctx.films.filter((f) => f.key !== film.key && f.directors.includes(name));
      return others.length ? row(`More from ${name}`, others, { href: personHref(name), eyebrow: "Filmography" }) : null;
    });

    const tabs = mode === "page"
      ? sectionTabs([["About", about], ["Cast & Crew", cast], ["Details", details], ["Similar Films", more]])
      : null;
    const main = h("div.film-main", tabs, about, cast, details, themes);
    const body = h("div.film-body", main, activityPanel(film, { compact: mode === "result" }));

    const view = h(`article.film-view.film-view-${mode}${film.partial ? ".loading-details" : ""}`,
      { dataset: { key: film.key, ambient: mode === "page" ? film.poster || film.backdrop || "" : "" } }, hero, body, more, directorRows);
    if (film.genres[0]) MR.ui.setGenreVars(view, film.genres[0]);
    // Tint the whole page with this film: genre hues straight away, refined by the poster's own colours.
    MR.motion?.filmTint(film.poster || film.backdrop || "", film.genres[0] ? MR.ui.genreHue(film.genres[0]) : null);
    // Films from the TMDB catalogue or live search load their cast, synopsis etc. on first open.
    if (film.partial) {
      ctx.ensureDetails(film).then(() => {
        if (view.isConnected && !film.partial) view.replaceWith(renderFilm(film, { mode, actions }));
      }, () => {
        if (!view.isConnected) return;
        view.classList.remove("loading-details");
        view.querySelector(".overview.muted")?.replaceChildren("The full details couldn't be loaded. Check your connection and reload the page.");
      });
    }
    return view;
  }

  MR.filmView = { renderFilm, activityPanel, personLinks };
})(globalThis);
