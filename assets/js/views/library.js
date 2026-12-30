"use strict";
/* Library: Watchlist / Watching / Watched shelves and custom lists, with reordering, inline edits, stats and backup. */
(function (root) {
  const MR = root.MR;
  const { h, icon, ctx, poster, filmHref, personHref, toast, confirmDialog, formDialog, newListDialog, dialog, downloadText, starsText, debounce } = MR.ui;
  const { STATUS_LABELS, PRIORITY_LABELS, LIST_COLORS } = MR.library;
  const views = (MR.views = MR.views || {});

  const SHELVES = [["watchlist", "bookmark"], ["watching", "play"], ["watched", "eye"]];
  const SORTS = {
    manual: ["Your order", null],
    priority: ["Priority", (lib) => (a, b) => (lib.entry(b.key)?.priority || 0) - (lib.entry(a.key)?.priority || 0)],
    added: ["Recently added", (lib) => (a, b) => (lib.entry(b.key)?.addedAt || 0) - (lib.entry(a.key)?.addedAt || 0)],
    watched: ["Recently watched", (lib) => (a, b) => (lib.entry(b.key)?.watchedAt || 0) - (lib.entry(a.key)?.watchedAt || 0)],
    rating: ["Your rating", (lib) => (a, b) => (lib.entry(b.key)?.rating || 0) - (lib.entry(a.key)?.rating || 0)],
    rank: ["Letterboxd rank", () => (a, b) => a.order - b.order],
    runtime: ["Shortest first", () => (a, b) => (a.runtime || 9999) - (b.runtime || 9999)],
  };

  /**
   * Draggable, keyboard-reorderable row. `ops` supplies move(key, beforeKey), step(key, delta),
   * edge(key, top) and optionally remove(key). Reordering is offered only in manual sort.
   */
  function shelfRow(film, index, { reorder, ops, inList }) {
    const lib = ctx.library;
    const C = ctx.core;
    const entry = lib.entry(film.key) || {};
    const status = entry.status || "";
    const node = h("li.shelf-row", { dataset: { key: film.key }, draggable: reorder ? "true" : null });

    const statusSelect = h("select.input.input-sm", { aria: { label: `Status of ${film.title}` },
      onchange: (e) => { lib.setStatus(film.key, e.target.value); toast(`${film.title} → ${STATUS_LABELS[e.target.value] || "removed from library"}`); } },
      h("option", { value: "" }, "Not tracked"),
      SHELVES.map(([v]) => h("option", { value: v, selected: status === v }, STATUS_LABELS[v])));

    const prioritySelect = status === "watched" ? null : h("select.input.input-sm", {
      class: `prio-select prio-${entry.priority || 0}`, aria: { label: `Priority of ${film.title}` },
      onchange: (e) => lib.setPriority(film.key, Number(e.target.value)),
    }, PRIORITY_LABELS.map((label, v) => h("option", { value: String(v), selected: (entry.priority || 0) === v }, v ? `${label} priority` : "No priority")));

    const moveBtn = (ic, label, run) => h("button.icon-btn.icon-btn-sm", { type: "button", aria: { label: `${label}: ${film.title}` }, title: label, onclick: run }, icon(ic, 15));

    node.append(
      reorder ? h("span.drag-handle", { aria: { hidden: "true" }, title: "Drag to reorder" }, icon("grip", 16)) : null,
      h("span.shelf-index", String(index + 1)),
      h("a.shelf-poster", { href: filmHref(film), tabIndex: -1, aria: { hidden: "true" } }, poster(film, "sm")),
      h("div.shelf-main",
        h("a.shelf-title", { href: filmHref(film) }, film.title, film.year ? h("span.muted", ` ${film.year}`) : null),
        h("div.shelf-meta",
          film.directors[0] ? h("a.person-link", { href: personHref(film.directors[0]) }, film.directors[0]) : null,
          film.runtime ? h("span", C.formatRuntime(film.runtime)) : null,
          entry.rating ? h("span.my-stars", starsText(entry.rating)) : null,
          entry.liked ? h("span.liked", { title: "Liked" }, icon("heart", 13)) : null,
          entry.note ? h("span.has-note", { title: entry.note.slice(0, 200) }, icon("note", 13)) : null)),
      h("div.shelf-controls", inList ? null : prioritySelect, statusSelect),
      h("div.shelf-move",
        reorder ? [moveBtn("top", "Move to top", () => ops.edge(film.key, true)),
          moveBtn("up", "Move up", () => ops.step(film.key, -1)),
          moveBtn("down", "Move down", () => ops.step(film.key, 1))] : null,
        ops.remove ? moveBtn("x", "Remove from list", () => ops.remove(film.key)) : null));
    return node;
  }

  /** HTML5 drag-and-drop on a <ol>; calls ops.move(key, beforeKey) on drop. */
  function enableDrag(listEl, ops) {
    let dragged = null;
    listEl.addEventListener("dragstart", (e) => {
      dragged = e.target.closest(".shelf-row");
      if (!dragged) return;
      dragged.classList.add("dragging");
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", dragged.dataset.key);
    });
    listEl.addEventListener("dragover", (e) => {
      if (!dragged) return;
      e.preventDefault();
      const over = e.target.closest(".shelf-row");
      if (!over || over === dragged) return;
      const rect = over.getBoundingClientRect();
      const after = e.clientY > rect.top + rect.height / 2;
      listEl.insertBefore(dragged, after ? over.nextSibling : over);
    });
    listEl.addEventListener("drop", (e) => e.preventDefault());
    listEl.addEventListener("dragend", () => {
      if (!dragged) return;
      dragged.classList.remove("dragging");
      const next = dragged.nextElementSibling;
      ops.move(dragged.dataset.key, next ? next.dataset.key : null);
      dragged = null;
    });
  }

  function shelfFilters(onChange) {
    const state = { q: "", sort: "manual", genre: "" };
    const q = h("input.input.input-sm", { type: "search", placeholder: "Filter this shelf…", aria: { label: "Filter this shelf" },
      oninput: debounce(() => { state.q = q.value; onChange(state); }, 150) });
    const sort = h("select.input.input-sm", { aria: { label: "Sort shelf" }, onchange: () => { state.sort = sort.value; onChange(state); } },
      Object.entries(SORTS).map(([k, [label]]) => h("option", { value: k }, label)));
    return { state, node: h("div.shelf-tools", h("div.search-box.small", icon("search", 15), q), h("label.sort", h("span.field-label", "Sort"), sort)) };
  }

  /** Render an ordered list of films with filter/sort and (in manual order) drag + button reordering. */
  function shelf(getFilms, ops, { inList = false, empty }) {
    const lib = ctx.library;
    const body = h("div.shelf-body");
    const summary = h("p.muted.small");
    const { state, node: tools } = shelfFilters(() => render());

    function render() {
      let films = getFilms();
      const total = films.length;
      const runtime = films.reduce((sum, f) => sum + (f.runtime || 0), 0);
      if (state.q) films = films.filter((f) => ctx.core.searchScore(f, state.q) > 0);
      const sorter = SORTS[state.sort][1];
      if (sorter) films = films.map((f, i) => [f, i]).sort((a, b) => sorter(lib)(a[0], b[0]) || a[1] - b[1]).map(([f]) => f);
      const reorder = state.sort === "manual" && !state.q;
      const runtimeText = ctx.core.formatRuntime(runtime);
      summary.textContent = total ? `${total} film${total === 1 ? "" : "s"}${runtimeText ? ` · ${runtimeText} total` : ""}`
        + (reorder ? " · drag or use the arrows to reorder" : "") : "";
      if (!total) {
        body.replaceChildren(h("div.empty-state", empty));
        return;
      }
      const list = h("ol.shelf", films.map((film, i) => shelfRow(film, i, { reorder, ops, inList })));
      if (reorder) enableDrag(list, ops);
      body.replaceChildren(films.length ? list : h("p.muted", "No films on this shelf match that filter."));
    }

    render();
    return { node: h("div.shelf-wrap", h("div.shelf-head", summary, tools), body), render };
  }

  const filmsFor = (keys) => keys.map((k) => ctx.byKey.get(k)).filter(Boolean);

  function statusShelf(status) {
    const lib = ctx.library;
    const ops = {
      move: (k, before) => lib.moveBefore(k, before),
      step: (k, d) => lib.moveStep(k, d),
      edge: (k, top) => lib.moveToEdge(k, top),
    };
    const empties = {
      watchlist: [h("h2", "Your watchlist is empty"), h("p.muted", "Press the bookmark on any poster, or open a film and choose Watchlist."), h("a.btn.btn-primary", { href: "#/browse" }, "Browse films")],
      watching: [h("h2", "Nothing in progress"), h("p.muted", "Mark a film as Watching when you start it: handy for long films and box sets.")],
      watched: [h("h2", "No watched films yet"), h("p.muted", "Press the eye on any poster to log it, then rate it with stars.")],
    };
    return shelf(() => filmsFor(lib.keysWithStatus(status)), ops, { empty: empties[status] });
  }

  function listShelf(list) {
    const lib = ctx.library;
    const ops = {
      move: (k, before) => lib.moveInList(list.id, k, before),
      step: (k, d) => lib.moveInListStep(list.id, k, d),
      edge: (k, top) => lib.moveInList(list.id, k, top ? (lib.list(list.id)?.items.find((x) => x !== k) ?? null) : null),
      remove: (k) => { lib.toggleInList(list.id, k); toast(`Removed from “${list.name}”`, { undo: () => lib.toggleInList(list.id, k) }); },
    };
    return shelf(() => filmsFor(lib.list(list.id)?.items || []), ops, {
      inList: true,
      empty: [h("h2", "This list is empty"), h("p.muted", "Open any film and use “Add to a list”.")],
    });
  }

  function stats() {
    const lib = ctx.library;
    const c = lib.counts();
    const watched = filmsFor(lib.keysWithStatus("watched"));
    const minutes = watched.reduce((s, f) => s + (f.runtime || 0), 0);
    const ratings = Object.values(lib.state.films).filter((e) => e.rating).map((e) => e.rating / 2);
    const avg = ratings.length ? (ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1) : "–";
    // Progress is measured against the ranked Letterboxd films only, not the extra TMDB catalogue.
    const ranked = ctx.films.filter((f) => f.rank).length;
    const pct = ranked ? Math.round((watched.filter((f) => f.rank).length / ranked) * 100) : 0;
    const stat = (value, label, ic) => h("div.stat.spot", ic ? h("span.stat-icon", icon(ic, 16)) : null, h("span.stat-value", String(value)), h("span.stat-label", label));
    // Progress ring: an SVG circle whose dash offset is set through CSSOM.
    const NS = "http://www.w3.org/2000/svg";
    const ring = document.createElementNS(NS, "svg");
    ring.setAttribute("viewBox", "0 0 120 120");
    ring.setAttribute("class", "ring-svg");
    ring.setAttribute("aria-hidden", "true");
    for (const cls of ["ring-track", "ring-value"]) {
      const c = document.createElementNS(NS, "circle");
      c.setAttribute("cx", "60"); c.setAttribute("cy", "60"); c.setAttribute("r", "52");
      c.setAttribute("class", cls);
      ring.append(c);
    }
    ring.lastChild.style.setProperty("--pct", String(pct));
    return h("section.stats", { aria: { label: "Your stats" } },
      h("div.ring-card.spot", { role: "progressbar", aria: { valuenow: String(pct), valuemin: "0", valuemax: "100", label: "Top 500 progress" } },
        h("div.ring", ring, h("span.ring-pct", `${pct}%`)),
        h("div.ring-text", h("span.ring-title", "Letterboxd Top 500"), h("span.muted.small", `${watched.filter((f) => f.rank).length} of ${ranked} watched`))),
      h("div.stat-grid",
        stat(c.watchlist, "on watchlist", "bookmark"), stat(c.watching, "watching", "play"), stat(c.watched, "watched", "eye"),
        stat(Math.round(minutes / 60), "hours watched", "clock"), stat(avg, "average rating", "star"),
        stat(c.liked, "liked", "heart"), stat(c.lists, c.lists === 1 ? "list" : "lists", "lists")));
  }

  function backupTools() {
    const lib = ctx.library;
    const file = h("input", { type: "file", accept: "application/json,.json", hidden: true });
    let merge = true;
    file.addEventListener("change", async () => {
      const chosen = file.files?.[0];
      file.value = "";
      if (!chosen) return;
      if (chosen.size > 5_000_000) { toast("That file is too large.", { kind: "error" }); return; }
      try {
        const n = lib.importJson(await chosen.text(), { merge });
        toast(`Imported ${n} film${n === 1 ? "" : "s"}${merge ? " (merged)" : ""}.`);
      } catch (err) {
        toast(err.message, { kind: "error" });
      }
    });
    const pick = (m) => { merge = m; file.click(); };
    return h("section.backup",
      h("h2.section-title", "Backup"),
      h("p.muted.small", lib.persistent
        ? "Your library is saved in this browser only. Export a backup to move it to another device."
        : "Storage is blocked in this browser, so changes will be lost when you close the tab. Export a backup to keep them."),
      h("div.btn-row",
        h("button.btn", { type: "button", onclick: () => downloadText(`movieroulette-backup-${new Date().toISOString().slice(0, 10)}.json`, lib.exportJson()) },
          icon("download", 16), "Export"),
        h("button.btn", { type: "button", onclick: () => pick(true) }, icon("upload", 16), "Import & merge"),
        h("button.btn", { type: "button", onclick: () => confirmDialog("Replace your library?", "Importing will replace everything currently saved in this browser.", "Choose file", () => pick(false)) },
          icon("upload", 16), "Import & replace"),
        h("button.btn.btn-danger", { type: "button", onclick: () => confirmDialog("Delete your whole library?",
          "This removes every status, rating, note, list and spin from this browser. Export a backup first if you might want it back.",
          "Delete everything", () => { lib.clearAll(); toast("Library cleared."); }) }, icon("trash", 16), "Clear all")),
      file);
  }

  function listsIndex() {
    const lib = ctx.library;
    const lists = lib.lists();
    return h("div.lists-index",
      h("div.section-head", h("p.muted", "Group films your way. Lists are private to this browser."),
        h("button.btn.btn-primary", { type: "button", onclick: () => newListDialog((l) => ctx.go(`#/lists/${l.id}`)) }, icon("plus", 16), "New list")),
      lists.length ? h("div.list-cards", lists.map((list) => {
        const films = filmsFor(list.items);
        return h("a.list-card", { href: `#/lists/${list.id}`, style: `--accent:${list.color}` },
          h("div.list-stack", { aria: { hidden: "true" } }, films.slice(0, 4).map((f) => poster(f, "sm")),
            films.length ? null : h("div.list-stack-empty", icon("list", 28))),
          h("div.list-card-text", h("h3", list.name), h("p.muted.small", `${films.length} film${films.length === 1 ? "" : "s"}`),
            list.description ? h("p.list-desc", list.description) : null));
      })) : h("div.empty-state", h("h2", "No lists yet"), h("p.muted", "Try “Date night”, “Criterion to-do” or “Best of Kurosawa”.")));
  }

  /** Re-render a view's dynamic part on library changes, and stop listening once it's detached. */
  function live(host, render) {
    render();
    const off = ctx.library.onChange((change) => {
      if (!host.isConnected) { off(); return; }
      if (change.type === "spins") return;
      // Keep focus on the control the user just used where possible.
      const focusKey = document.activeElement?.closest?.(".shelf-row")?.dataset.key;
      const focusLabel = document.activeElement?.getAttribute?.("aria-label");
      render();
      if (focusKey && focusLabel) {
        [...host.querySelectorAll(`.shelf-row[data-key="${CSS.escape(focusKey)}"] [aria-label]`)]
          .find((el) => el.getAttribute("aria-label") === focusLabel)?.focus();
      }
    });
  }

  views.library = (route) => {
    const lib = ctx.library;
    const tab = ["watchlist", "watching", "watched", "lists"].includes(route.parts[1]) ? route.parts[1] : "watchlist";
    const host = h("div.library-body");
    const statsHost = h("div.stats-host");
    const tabsNav = h("nav.tabs", { aria: { label: "Library sections" } });
    const current = tab === "lists" ? null : statusShelf(tab);
    if (current) host.append(current.node);

    live(host, () => {
      const c = lib.counts();
      statsHost.replaceChildren(stats());
      tabsNav.replaceChildren(
        ...SHELVES.map(([status, ic]) => h(`a.tab${tab === status ? ".on" : ""}`, { href: `#/library/${status}`, aria: { current: tab === status ? "page" : null } },
          icon(ic, 16), STATUS_LABELS[status], h("span.tab-count", String(c[status])))),
        h(`a.tab${tab === "lists" ? ".on" : ""}`, { href: "#/library/lists", aria: { current: tab === "lists" ? "page" : null } },
          icon("list", 16), "Lists", h("span.tab-count", String(c.lists))));
      if (current) current.render();
      else host.replaceChildren(listsIndex());
    });

    const titles = { watchlist: ["Watchlist", "Films saved for later, in your order"], watching: ["Watching", "Films you've started"],
      watched: ["Diary", "Everything you've watched, with your ratings"], lists: ["Lists", "Collections you curate"] };
    return h("div.library",
      h("div.page-head",
        h("div", h("p.eyebrow", "Your library"), h("h1.page-title", titles[tab][0]), h("p.muted", titles[tab][1])),
        h("a.btn.magnetic", { href: `#/roulette?source=${tab === "watching" || tab === "watched" ? tab : "watchlist"}` }, icon("dice", 16), "Spin from here")),
      statsHost,
      tabsNav,
      host,
      backupTools());
  };

  views.list = (route) => {
    const lib = ctx.library;
    const id = route.parts[1] || "";
    if (!lib.list(id)) {
      return h("div.empty-state.page", h("h1", "List not found"), h("p.muted", "It may have been deleted, or it was created in a different browser."),
        h("a.btn", { href: "#/library/lists" }, "All lists"));
    }
    const host = h("div.list-page");
    const head = h("div.list-head-host");
    const listView = listShelf(lib.list(id));
    host.append(head, listView.node);
    live(host, () => {
      const list = lib.list(id);
      if (!list) { ctx.go("#/library/lists"); return; }
      const edit = () => formDialog("Edit list", [
        { name: "name", label: "Name", value: list.name },
        { name: "description", label: "Description", value: list.description, multiline: true },
      ], "Save", (v) => { if (!v.name.trim()) throw new Error("A list needs a name."); lib.updateList(id, v); });
      const colors = h("div.color-row", { role: "group", aria: { label: "List colour" } },
        LIST_COLORS.map((color) => h(`button.color-swatch${list.color === color ? ".on" : ""}`, {
          type: "button", style: `background:${color}`, aria: { label: `Colour ${color}`, pressed: String(list.color === color) },
          onclick: () => lib.updateList(id, { color }),
        })));
      head.replaceChildren(
        h("div.page-head.list-head", { style: `--accent:${list.color}` },
          h("div", h("p.eyebrow", h("a", { href: "#/library/lists" }, "Lists")), h("h1", list.name),
            list.description ? h("p.list-desc", list.description) : null, colors),
          h("div.btn-row",
            h("a.btn", { href: `#/roulette?source=list&list=${id}` }, icon("dice", 16), "Spin this list"),
            h("button.btn", { type: "button", onclick: edit }, icon("edit", 16), "Edit"),
            h("button.btn.btn-danger", { type: "button", onclick: () => confirmDialog(`Delete “${list.name}”?`,
              "The films stay in your library; only the list is removed.", "Delete list", () => { lib.deleteList(id); toast("List deleted."); }) },
              icon("trash", 16), "Delete"))));
      listView.render();
    });
    return host;
  };
})(globalThis);
