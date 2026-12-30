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
    return h("section.detail-section",
      h("h2.section-title", "Cast"),
      h("div.cast-grid", film.cast.map((p) => h("a.cast-card", { href: personHref(p.name) },
        h("span.cast-avatar", { aria: { hidden: "true" } }, p.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("")),
        h("span.cast-text", h("span.cast-name", p.name), p.character ? h("span.cast-role", p.character) : null)))));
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
          onclick: () => {
            const before = status;
            lib.toggleStatus(key, value);
            const after = lib.statusOf(key);
            toast(after ? `${film.title} → ${STATUS_LABELS[after]}` : `Removed from ${STATUS_LABELS[before]}`,
              { undo: () => lib.setStatus(key, before) });
          },
        }, icon(status === value ? "check" : ic, 18), h("span", label))));

      const like = h(`button.like-btn${entry?.liked ? ".on" : ""}`, {
        type: "button", aria: { pressed: String(Boolean(entry?.liked)) },
        onclick: () => lib.toggleLike(key),
      }, icon("heart", 20), h("span", entry?.liked ? "Liked" : "Like"));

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
        h("h2.activity-title", "Your activity"),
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
      film.rank ? h("div.score", h("span.score-value", `#${film.rank}`), h("span.score-label", "Letterboxd Top 500")) : null,
      film.rating ? h("div.score", h("span.score-value", icon("star", 18), film.rating.toFixed(1)),
        h("span.score-label", `TMDB · ${film.votes.toLocaleString()} votes`)) : null);
  }

  /**
   * Render a film. mode "page" = full film page; mode "result" = roulette result (same layout,
   * plus the actions passed in `actions`, e.g. "Spin again").
   */
  function renderFilm(film, { mode = "page", actions = null } = {}) {
    const director = film.directors.length ? h("p.hero-director", "Directed by ", personLinks(film.directors)) : null;
    const hero = h(`section.film-hero${film.backdrop ? ".has-backdrop" : ""}`,
      film.backdrop ? h("div.hero-backdrop", { aria: { hidden: "true" } },
        h("img", { src: film.backdrop, alt: "", decoding: "async", onerror: (e) => e.target.remove() })) : null,
      h("div.hero-inner",
        poster(film, "lg"),
        h("div.hero-text",
          mode === "result" ? h("p.eyebrow", icon("dice", 14), "The roulette picked") : null,
          h(mode === "page" ? "h1.film-title" : "h2.film-title", film.title),
          film.originalTitle ? h("p.original-title", film.originalTitle) : null,
          heroMeta(film),
          director,
          film.genres.length ? h("div.tags", tagLinks(film.genres, "genres")) : null,
          scoreBlock(film),
          actions ? h("div.result-actions", actions) : null)));

    const main = h("div.film-main",
      film.tagline ? h("p.tagline", film.tagline) : null,
      film.overview ? h("p.overview", film.overview)
        : h("p.overview.muted", film.partial ? "Loading details…" : film.tmdbId ? "No synopsis available." : "Details from TMDB aren't available for this film yet. The Letterboxd link below still works."),
      externalLinks(film),
      h("section.detail-section", h("h2.section-title", "Details"), factsList(film)),
      castGrid(film),
      film.keywords.length ? h("section.detail-section", h("h2.section-title", "Themes & keywords"),
        h("div.tags", tagLinks(film.keywords, "keywords"))) : null);

    const body = h("div.film-body", main, activityPanel(film, { compact: mode === "result" }));
    const similar = ctx.core.similarFilms(film, ctx.films, 14);
    const more = similar.length ? row("More like this", similar, { subtitle: "Shared director, genres, themes and cast" }) : null;
    const directorRows = film.directors.slice(0, 2).map((name) => {
      const others = ctx.films.filter((f) => f.key !== film.key && f.directors.includes(name));
      return others.length ? row(`More from ${name}`, others, { href: personHref(name) }) : null;
    });

    const view = h(`article.film-view.film-view-${mode}${film.partial ? ".loading-details" : ""}`, { dataset: { key: film.key } }, hero, body, more, directorRows);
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
