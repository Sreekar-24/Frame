"use strict";
/* Person page: every film in the catalogue a person worked on, grouped by role. */
(function (root) {
  const MR = root.MR;
  const { h, icon, ctx, filmCard, browseHref } = MR.ui;
  const views = (MR.views = MR.views || {});
  const ROLE_ORDER = ["Director", "Writer", "Cast", "Composer", "Cinematographer", "Editor"];
  const ROLE_TITLES = { Director: "Directed", Writer: "Written", Cast: "Acted in", Composer: "Music for", Cinematographer: "Shot", Editor: "Edited" };

  // Rebuilt when films are added (live search) or details are merged in (people come from details).
  let peopleCache = null;
  let peopleStamp = "";
  const people = () => {
    const stamp = `${ctx.films.length}:${ctx.films.reduce((n, f) => n + (f.partial ? 0 : 1), 0)}`;
    if (!peopleCache || stamp !== peopleStamp) { peopleCache = ctx.core.buildPeople(ctx.films); peopleStamp = stamp; }
    return peopleCache;
  };

  views.person = (route) => {
    const name = route.parts.slice(1).join("/");
    const person = people().get(name);
    if (!person) {
      return h("div.empty-state.page", h("h1", "Person not found"),
        h("p.muted", `Nobody called “${name}” is credited in the film data.`),
        h("a.btn", { href: "#/browse" }, "Browse films"));
    }
    const lib = ctx.library;
    const byRole = new Map();
    for (const credit of person.credits) {
      if (!byRole.has(credit.role)) byRole.set(credit.role, []);
      byRole.get(credit.role).push(credit);
    }
    const allFilms = [...new Map(person.credits.map((c) => [c.film.key, c.film])).values()];
    const watched = allFilms.filter((f) => lib.statusOf(f.key) === "watched").length;
    const years = allFilms.map((f) => f.year).filter(Boolean);
    const avg = allFilms.filter((f) => f.rating).reduce((s, f, _, a) => s + f.rating / a.length, 0);
    const roles = ROLE_ORDER.filter((r) => byRole.has(r));

    const sections = roles.map((role) => {
      const credits = byRole.get(role).slice().sort((a, b) => (a.film.year || 9999) - (b.film.year || 9999) || a.film.order - b.film.order);
      return h("section.detail-section",
        h("h2.section-title", `${ROLE_TITLES[role]} `, h("span.muted", `(${credits.length})`)),
        h("div.card-grid", credits.map((c) => filmCard(c.film, {
          meta: [c.film.year || "—", c.character ? ` · ${c.character}` : ""].join(""),
        }))));
    });

    return h("div.person-page",
      h("div.page-head.person-head.spot",
        h("div.person-avatar", { aria: { hidden: "true" } }, name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()),
        h("div",
          h("p.eyebrow", roles.join(" · ")),
          h("h1.page-title", name),
          h("p.muted",
            `${allFilms.length} film${allFilms.length === 1 ? "" : "s"}`,
            years.length ? ` · ${Math.min(...years)}–${Math.max(...years)}` : "",
            avg ? ` · average TMDB ★ ${avg.toFixed(1)}` : "",
            ` · you've watched ${watched}`),
          h("div.btn-row",
            h("a.btn", { href: browseHref({ person: name }) }, icon("filter", 16), "Filter in Browse"),
            allFilms.length > 1 ? h("a.btn", { href: `#/roulette?source=person&person=${encodeURIComponent(name)}` }, icon("dice", 16), "Spin their films") : null))),
      sections);
  };
})(globalThis);
