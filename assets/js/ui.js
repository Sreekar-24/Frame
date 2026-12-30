"use strict";
/*
 * MovieRoulette UI toolkit: element builder, icons, film cards, star ratings, toasts and dialogs.
 * Text always goes in through textContent; nothing here uses innerHTML.
 */
(function (root) {
  const MR = (root.MR = root.MR || {});
  const SVG_NS = "http://www.w3.org/2000/svg";

  /** h("a.card", {href, onclick, dataset:{k:v}, aria:{label}}, child, "text", [more]) */
  function h(spec, attrs, ...children) {
    const [tag, ...classes] = spec.split(".");
    const node = document.createElement(tag || "div");
    if (classes.length) node.className = classes.join(" ");
    if (attrs && (typeof attrs !== "object" || attrs instanceof Node || Array.isArray(attrs))) {
      children.unshift(attrs);
      attrs = null;
    }
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value == null || value === false) continue;
      if (key === "class") node.className += (node.className ? " " : "") + value;
      else if (key === "dataset") Object.assign(node.dataset, value);
      else if (key === "aria") for (const [k, v] of Object.entries(value)) { if (v != null) node.setAttribute(`aria-${k}`, String(v)); }
      else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2), value);
      else if (key === "text") node.textContent = value;
      else if (key === "style") node.style.cssText = value; // CSSOM, allowed by the CSP (unlike a style attribute)
      else if (key in node && key !== "list" && key !== "type" && key !== "form") node[key] = value;
      else node.setAttribute(key, value === true ? "" : String(value));
    }
    append(node, children);
    return node;
  }

  function append(node, children) {
    for (const child of children.flat(Infinity)) {
      if (child == null || child === false || child === "") continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  // ---------- Icons (paths drawn on a 24x24 grid, stroke style) ----------
  const ICONS = {
    search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-5-5",
    plus: "M12 5v14M5 12h14",
    check: "M5 12.5l4.5 4.5L19 7",
    eye: "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
    play: "M8 5v14l11-7z",
    clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2",
    heart: "M12 20s-7-4.4-9-9.2C1.7 7.4 4 4 7.3 4c2 0 3.6 1.2 4.7 2.8C13.1 5.2 14.7 4 16.7 4 20 4 22.3 7.4 21 10.8 19 15.6 12 20 12 20z",
    star: "M12 3l2.8 5.8 6.2.9-4.5 4.4 1.1 6.2L12 17.4l-5.6 2.9 1.1-6.2L3 9.7l6.2-.9z",
    list: "M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01",
    grid: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
    shuffle: "M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5",
    filter: "M3 5h18l-7 8.5V19l-4 2v-7.5z",
    x: "M6 6l12 12M18 6 6 18",
    up: "M12 19V5M5 12l7-7 7 7",
    down: "M12 5v14M19 12l-7 7-7-7",
    top: "M5 4h14M12 20V8M6 14l6-6 6 6",
    grip: "M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01",
    note: "M5 4h10l4 4v12H5zM14 4v5h5M8 13h8M8 17h5",
    trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
    edit: "M4 20h4L19 9l-4-4L4 16zM14 6l4 4",
    external: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6",
    home: "M3 11l9-7 9 7M5 10v10h5v-6h4v6h5V10",
    film: "M4 4h16v16H4zM8 4v16M16 4v16M4 8h4M4 12h4M4 16h4M16 8h4M16 12h4M16 16h4",
    user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.6-7 8-7s8 3 8 7",
    bookmark: "M6 3h12v18l-6-4-6 4z",
    download: "M12 4v11M7 10l5 5 5-5M5 20h14",
    upload: "M12 20V9M7 14l5-5 5 5M5 4h14",
    flag: "M5 21V4M5 4h11l-2 4 2 4H5",
    sparkle: "M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6",
    chevron: "M9 6l6 6-6 6",
    menu: "M4 7h16M4 12h16M4 17h16",
    dice: "M5 5h14v14H5zM9 9h.01M15 15h.01M15 9h.01M9 15h.01M12 12h.01",
  };

  function icon(name, size = 18) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", String(size));
    svg.setAttribute("height", String(size));
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    svg.classList.add("icon");
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", ICONS[name] || ICONS.film);
    svg.append(path);
    return svg;
  }

  // ---------- Shared app context (set by app.js) ----------
  const ctx = { films: [], byKey: new Map(), library: null, core: null, go: null };

  const filmHref = (film) => `#/film/${encodeURIComponent(film.key)}`;
  const personHref = (name) => `#/person/${encodeURIComponent(name)}`;
  const browseHref = (filters) => {
    const params = ctx.core.filtersToParams(filters).toString();
    return `#/browse${params ? `?${params}` : ""}`;
  };

  /** Initials from a title, for the placeholder when a poster is missing. */
  const initials = (title) => title.replace(/^(the|a|an)\s+/i, "").split(/\s+/).slice(0, 2).map((w) => w[0] || "").join("").toUpperCase();

  function poster(film, size = "md") {
    const frame = h(`div.poster.poster-${size}`);
    const fallback = h("div.poster-fallback", { aria: { hidden: "true" } }, h("span", initials(film.title)), h("small", film.title));
    frame.append(fallback);
    if (film.poster) {
      const img = h("img", { src: film.poster, alt: `${film.title} poster`, loading: "lazy", decoding: "async" });
      img.addEventListener("error", () => img.remove(), { once: true });
      img.addEventListener("load", () => frame.classList.add("loaded"), { once: true });
      frame.append(img);
    }
    return frame;
  }

  const STATUS_ICON = { watchlist: "clock", watching: "play", watched: "eye" };

  function statusBadge(key) {
    const entry = ctx.library.entry(key);
    const wrap = h("div.card-badges");
    if (entry?.status) {
      wrap.append(h(`span.badge.badge-${entry.status}`, { title: MR.library.STATUS_LABELS[entry.status] },
        icon(STATUS_ICON[entry.status], 13)));
    }
    if (entry?.priority && entry.status !== "watched") {
      wrap.append(h(`span.badge.badge-prio.prio-${entry.priority}`, { title: `${MR.library.PRIORITY_LABELS[entry.priority]} priority` },
        "!".repeat(entry.priority)));
    }
    if (entry?.liked) wrap.append(h("span.badge.badge-like", { title: "Liked" }, icon("heart", 13)));
    return wrap;
  }

  /** Poster card used in grids and rows. Quick actions toggle watchlist and watched without opening the film. */
  function filmCard(film, { showRank = true, meta } = {}) {
    const key = film.key;
    const card = h("article.film-card", { dataset: { key } });
    const link = h("a.film-card-link", { href: filmHref(film), aria: { label: `${film.title} (${film.year || "year unknown"})` } },
      poster(film), showRank && film.rank ? h("span.rank-chip", `#${film.rank}`) : null);
    const quick = h("div.quick-actions");
    const watchBtn = h("button.quick", { type: "button" });
    const seenBtn = h("button.quick", { type: "button" });
    const sync = () => {
      const status = ctx.library.statusOf(key);
      watchBtn.replaceChildren(icon(status === "watchlist" ? "check" : "plus", 16));
      watchBtn.title = status === "watchlist" ? "On your watchlist (click to remove)" : "Add to watchlist";
      watchBtn.setAttribute("aria-pressed", String(status === "watchlist"));
      watchBtn.setAttribute("aria-label", `${watchBtn.title}: ${film.title}`);
      seenBtn.replaceChildren(icon("eye", 16));
      seenBtn.title = status === "watched" ? "Watched (click to undo)" : "Mark as watched";
      seenBtn.setAttribute("aria-pressed", String(status === "watched"));
      seenBtn.setAttribute("aria-label", `${seenBtn.title}: ${film.title}`);
      card.dataset.status = status;
      card.querySelector(".card-badges")?.replaceWith(statusBadge(key));
    };
    watchBtn.addEventListener("click", () => { toggleStatusToast(film, "watchlist"); sync(); });
    seenBtn.addEventListener("click", () => { toggleStatusToast(film, "watched"); sync(); });
    quick.append(watchBtn, seenBtn);
    const info = h("div.film-card-info",
      h("a.film-card-title", { href: filmHref(film) }, film.title),
      h("div.film-card-meta", meta ?? [film.year || "—", film.rating ? ` · ★ ${film.rating.toFixed(1)}` : ""].join("")));
    card.append(link, statusBadge(key), quick, info);
    sync();
    return card;
  }

  function toggleStatusToast(film, status) {
    const before = ctx.library.statusOf(film.key);
    ctx.library.toggleStatus(film.key, status);
    const after = ctx.library.statusOf(film.key);
    const labels = MR.library.STATUS_LABELS;
    const message = after ? `${film.title} → ${labels[after]}` : `${film.title} removed from ${labels[before]}`;
    toast(message, { undo: () => ctx.library.setStatus(film.key, before) });
  }

  /** Horizontal scrolling row with a title, optional "see all" link, and prev/next buttons. */
  function row(title, films, { href, subtitle, empty, card } = {}) {
    const track = h("div.row-track", { role: "list" });
    films.forEach((film) => track.append(h("div.row-item", { role: "listitem" }, card ? card(film) : filmCard(film))));
    const scroll = (dir) => track.scrollBy({ left: dir * track.clientWidth * 0.85, behavior: "smooth" });
    return h("section.row",
      h("div.row-head",
        h("div", h("h2.row-title", title), subtitle ? h("p.row-sub", subtitle) : null),
        h("div.row-tools",
          href ? h("a.link-more", { href }, "See all", icon("chevron", 14)) : null,
          films.length > 4 ? h("button.icon-btn", { type: "button", aria: { label: `Scroll ${title} left` }, onclick: () => scroll(-1) }, h("span.flip", icon("chevron"))) : null,
          films.length > 4 ? h("button.icon-btn", { type: "button", aria: { label: `Scroll ${title} right` }, onclick: () => scroll(1) }, icon("chevron")) : null)),
      films.length ? track : h("p.empty-inline", empty || "Nothing here yet."));
  }

  // ---------- Star rating (half stars, 0-10 internally) ----------
  function starRating(key, { size = 26 } = {}) {
    const wrap = h("div.stars", { role: "group", aria: { label: "Your rating" } });
    const label = h("span.stars-label");
    const sync = (preview) => {
      const value = preview ?? (ctx.library.entry(key)?.rating || 0);
      wrap.querySelectorAll(".star").forEach((star, i) => { star.dataset.fill = String(Math.max(0, Math.min(2, value - i * 2))); });
      const stars = value / 2;
      label.textContent = value ? `${stars} / 5` : "Not rated";
    };
    for (let i = 0; i < 5; i++) {
      const star = h("span.star", icon("star", size));
      for (const half of [1, 2]) {
        const value = i * 2 + half;
        star.append(h(`button.star-hit.star-hit-${half}`, {
          type: "button",
          aria: { label: `Rate ${value / 2} star${value === 2 ? "" : "s"}` },
          onclick: () => {
            const current = ctx.library.entry(key)?.rating || 0;
            ctx.library.setRating(key, current === value ? 0 : value);
            sync();
          },
          onmouseenter: () => sync(value), onfocus: () => sync(value),
          onmouseleave: () => sync(), onblur: () => sync(),
        }));
      }
      wrap.append(star);
    }
    sync();
    return h("div.stars-wrap", wrap, label);
  }

  /** Read-only star text for list rows. */
  const starsText = (rating) => (rating ? "★".repeat(Math.floor(rating / 2)) + (rating % 2 ? "½" : "") : "");

  // ---------- Toasts ----------
  let toastHost = null;
  function toast(message, { undo, kind = "info", timeout = 4500 } = {}) {
    toastHost ??= document.getElementById("toasts");
    if (!toastHost) return;
    const node = h(`div.toast.toast-${kind}`, { role: kind === "error" ? "alert" : "status" }, h("span", message));
    const close = () => { node.classList.add("leaving"); setTimeout(() => node.remove(), 200); };
    if (undo) node.append(h("button.toast-undo", { type: "button", onclick: () => { undo(); close(); } }, "Undo"));
    node.append(h("button.toast-close", { type: "button", aria: { label: "Dismiss" }, onclick: close }, icon("x", 14)));
    toastHost.append(node);
    while (toastHost.children.length > 3) toastHost.firstElementChild.remove();
    setTimeout(close, timeout);
  }

  // ---------- Dialogs (native <dialog>) ----------
  function dialog(title, body, actions = []) {
    const node = h("dialog.modal", { aria: { label: title } });
    const close = () => node.close();
    node.append(
      h("div.modal-head", h("h2", title), h("button.icon-btn", { type: "button", aria: { label: "Close" }, onclick: close }, icon("x"))),
      h("div.modal-body", body),
      actions.length ? h("div.modal-actions", actions.map((a) => h(`button.btn${a.primary ? ".btn-primary" : ""}${a.danger ? ".btn-danger" : ""}`,
        { type: "button", onclick: () => { if (a.run?.() !== false) close(); } }, a.label))) : null);
    node.addEventListener("close", () => node.remove());
    node.addEventListener("click", (event) => { if (event.target === node) close(); });
    document.body.append(node);
    node.showModal();
    return node;
  }

  function confirmDialog(title, message, label, run) {
    dialog(title, h("p", message), [{ label: "Cancel" }, { label, run, danger: true }]);
  }

  /** Dialog with text fields; calls run(values). If run throws, the message is shown and the dialog stays open. */
  function formDialog(title, fields, label, run) {
    const inputs = {};
    const error = h("p.form-error", { role: "alert" });
    let node;
    const submit = () => {
      try {
        run(Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, v.value])));
        node.close();
      } catch (err) {
        error.textContent = err.message;
      }
    };
    const form = h("form.form-stack", { onsubmit: (e) => { e.preventDefault(); submit(); } },
      fields.map((f) => {
        const input = f.multiline
          ? h("textarea.input", { rows: 3, maxLength: f.max || 500, placeholder: f.placeholder || "" })
          : h("input.input", { type: "text", maxLength: f.max || 60, placeholder: f.placeholder || "" });
        input.value = f.value || "";
        inputs[f.name] = input;
        return h("label.field", h("span.field-label", f.label), input);
      }),
      h("button", { type: "submit", hidden: true }));
    node = dialog(title, [form, error], [{ label: "Cancel" }, { label, primary: true, run: () => { submit(); return false; } }]);
    Object.values(inputs)[0]?.focus();
  }

  function newListDialog(onCreated) {
    formDialog("New list", [
      { name: "name", label: "Name", placeholder: "e.g. Weekend marathon" },
      { name: "description", label: "Description (optional)", multiline: true, placeholder: "What is this list for?" },
    ], "Create list", ({ name, description }) => {
      const list = ctx.library.createList(name, description);
      onCreated?.(list);
      toast(`Created list “${list.name}”`);
    });
  }

  /** Checklist of the user's lists for one film, plus a "new list" button. */
  function listPicker(film) {
    const body = h("div.list-picker");
    const render = () => {
      const lists = ctx.library.lists();
      body.replaceChildren(...(lists.length ? lists.map((list) => h("label.check-row",
        h("input", { type: "checkbox", checked: ctx.library.inList(list.id, film.key), onchange: () => {
          const added = ctx.library.toggleInList(list.id, film.key);
          toast(`${film.title} ${added ? "added to" : "removed from"} “${list.name}”`);
          render();
        } }),
        h("span.list-dot", { style: `background:${list.color}` }),
        h("span.check-label", list.name),
        h("span.muted", String(list.items.length))))
        : [h("p.muted", "No lists yet. Create one to group films your way: “Date night”, “Criterion to-do”, “Best of Kurosawa”…")]));
    };
    render();
    dialog(`Add “${film.title}” to lists`, body, [
      { label: "+ New list", run: () => { newListDialog((list) => { ctx.library.toggleInList(list.id, film.key); render(); }); return false; } },
      { label: "Done", primary: true },
    ]);
  }

  /** Removable filter chip. */
  const chip = (label, onRemove) => h("button.chip.chip-active", { type: "button", onclick: onRemove, aria: { label: `Remove filter: ${label}` } },
    h("span", label), icon("x", 12));

  /** Toggleable option chip with a count. */
  const optionChip = (label, active, count, onToggle) => h(`button.chip${active ? ".chip-on" : ""}`,
    { type: "button", aria: { pressed: String(active) }, onclick: onToggle, disabled: !active && count === 0 },
    h("span", label), count != null ? h("span.chip-count", String(count)) : null);

  /** Debounce for search inputs. */
  function debounce(fn, ms) {
    let timer = 0;
    return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), ms); };
  }

  /** Save a text file without a network request (a Blob URL is same-origin and allowed by the CSP). */
  function downloadText(filename, content, type = "application/json") {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const link = h("a", { href: url, download: filename });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  MR.ui = {
    h, append, icon, ctx, filmHref, personHref, browseHref, poster, filmCard, statusBadge, row,
    starRating, starsText, toast, dialog, confirmDialog, formDialog, newListDialog, listPicker,
    chip, optionChip, debounce, downloadText, toggleStatusToast, STATUS_ICON,
  };
})(globalThis);
