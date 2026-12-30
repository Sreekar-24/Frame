# Frame

*Cinema, for the curious.* Frame (formerly MovieRoulette) is a cinematic site for [Letterboxd's Top 500](https://letterboxd.com/official/list/letterboxds-top-500-films/) and 10,000 more films from TMDB: discover, track and rate the films, and let the roulette pick tonight's film.

- **Design**: ink-black surfaces with a lime accent; DM Serif Display, Inter and IBM Plex Mono (self-hosted). A left rail on desktop becomes an icon rail on tablets and a bottom tab bar on phones. Motion includes scroll reveals, 3D poster tilt with a sheen, poster-coloured glows, rows where neighbouring cards shift on hover, genre tiles in each genre's own gradient, a Ken Burns hero, action bursts and roulette confetti. All of it is turned off under `prefers-reduced-motion`.
- **Catalogue**: the Letterboxd Top 500 (ranked), plus 10,000 more TMDB films: its top-rated list, topped up with its most-voted films. Any other film can be found through live TMDB search.
- **Home**: film of the day, your watchlist ("Up next") and shelves such as the Top 25, by decade and by genre.
- **Browse**: search, filters (genre with any/all matching, decade, runtime, TMDB rating, Letterboxd rank, country, language, your library status and lists), sorting, and grid or list view. Filters are kept in the URL, so a filtered view can be bookmarked or shared. A text search also shows "More from TMDB": matching films outside the catalogue, with paging.
- **Film pages**: poster, backdrop, synopsis, cast and crew, trailer, links to Letterboxd, TMDB and IMDb, and similar films. Films outside the Top 500 load their full details when you open them. A link to a film that doesn't exist shows a "Film not found" page; a network failure shows "Couldn't load film" with a Try again button.
- **Person pages**: every catalogue film a director, writer, actor, composer, cinematographer or editor worked on.
- **Library**: Watchlist, Watching and Watched shelves, half-star ratings, likes, priorities, notes, and your own lists. Drag or use the arrow buttons to reorder. Export and import a JSON backup.
- **Roulette**: spin across all films, your watchlist, a list, a person's films or the current filters, with options such as skipping films you've watched. Your last 50 spins are kept.

Your library is stored only in your browser (`localStorage`). It is never sent anywhere. Films you add from live search are saved in your browser too, so they are still there after a reload. A watchlist saved by the old "Jackpot Spinner" version is migrated automatically the first time the new site loads, and so is a library saved before the rename from MovieRoulette to Frame.

It is a static site hosted on **GitHub Pages**. The Top 500's details and images are fetched from TMDB **when the site is built** and stored with the site. The 10,000 extra films are also built in: their search and filter fields are in `movie-data.js`, and the rest of their details are in `data/details-<n>.json` files that load when needed. Their images come from TMDB's image CDN. Only live search and films outside the catalogue call the TMDB API from the browser (see [Security](#security) for the public token this needs).

## How it works

```
letterboxd-top-500.csv ─┐
tmdb-overrides.json ────┤
                        ├─► scripts/build_movie_data.py ─► _site/ (index.html, assets/, movie-data.js,
TMDB API (token in a ───┘        runs in GitHub Actions          posters/, backdrops/)
GitHub secret)                                                         │
                                                                       ▼
                                                              GitHub Pages deploy
```

- The TMDB token is stored as a GitHub Actions secret. The workflow builds with `--embed-token`, which also writes it into the public `config.js` so the browser can search TMDB live. Build without `--embed-token` to keep it private; live search is then turned off and the rest of the site still works.
- The workflow builds with `--extra 10000`. TMDB serves at most 10,000 films (500 pages) from any one list, and the Top 500 films are left out, so the top-rated list alone gives about 9,200. The build tops the catalogue up with TMDB's most-voted films (`/discover/movie`, `sort_by=vote_count.desc`) until it has 10,000. If fewer than 80% of these films arrive, the build fails and the live site stays as it was.
- `movie-data.js`, `config.js`, `data/`, `posters/` and `backdrops/` are **build output**. They are not committed to git; they ship only in the Pages deployment.
- Results are cached between runs for 30 days, so rebuilds are quick and call TMDB much less.
- `tmdb-overrides.json` pins the TMDB id for films that the title and year search matches wrongly. Each entry is keyed by Letterboxd slug and must repeat the CSV year, so a stale entry fails the build instead of silently pointing at the wrong film.

## Setup

### 1. Get a TMDB API Read Access Token

1. Create a free account at <https://www.themoviedb.org> and request an API key under **Settings → API**.
2. Copy the **API Read Access Token** (the long token). The build doesn't use the shorter "API Key".
3. If a token has ever been pasted into a chat, an email or a file, treat it as leaked: **regenerate it** on the same page.

### 2. Add the token as a repository secret

**Settings → Secrets and variables → Actions → New repository secret**

| Name | Value |
|---|---|
| `TMDB_READ_ACCESS_TOKEN` | your API Read Access Token |

### 3. Turn on GitHub Pages

**Settings → Pages → Build and deployment → Source: GitHub Actions**

### 4. Build and deploy

**Actions → Build and deploy to GitHub Pages → Run workflow**. The workflow also runs on every push to `main` and on the 1st of each month.

The site will be at **https://sreekar-24.github.io/Frame/**. The old `/MovieRoulette/` address no longer serves the site: GitHub redirects the repository after a rename, but not its Pages URL.

If the secret is missing, the build still succeeds and publishes a list-only site: browsing, the library and the roulette all work, but there are no posters or details. If the secret is set but TMDB rejects it, or fewer than 400 posters download, the build fails and the live site stays as it was.

The workflow runs the tests before building, so a failing test also leaves the live site as it was.

## Run locally (optional)

You need Python 3.10 or later. No packages are required.

```powershell
# PowerShell: type the token at the prompt, so it stays out of your shell history and any file
$env:TMDB_READ_ACCESS_TOKEN = Read-Host 'TMDB read access token' -MaskInput
python scripts/build_movie_data.py
Remove-Item Env:TMDB_READ_ACCESS_TOKEN
python -m http.server 8000 --directory _site
```

```bash
# macOS/Linux
read -rs TMDB_READ_ACCESS_TOKEN && export TMDB_READ_ACCESS_TOKEN
python3 scripts/build_movie_data.py
unset TMDB_READ_ACCESS_TOKEN
python3 -m http.server 8000 --directory _site
```

Then open <http://localhost:8000>. Leave the token out to build a list-only version. Options: `--out`, `--cache`, `--max-age-days`, `--min-posters`, `--extra N` (add N more TMDB films, up to 10,000; the first run takes a while, later runs use the cache) and `--embed-token` (turn on live search; this makes the token public) (see `--help`).

## Tests

No packages are needed: the app tests use Node's built-in test runner (Node 18 or later) and the build-script tests use `unittest`.

```powershell
node --test tests/core.test.js tests/library.test.js tests/tmdb.test.js   # app logic: data cleaning, search, filters, randomness, library storage, TMDB client
python -m unittest discover -s tests -v                                   # build script: TMDB parsing, overrides, cache schema, extra catalogue
```

## Security

| Area | Measure |
|---|---|
| Token | Stored in GitHub Actions secrets and read from an environment variable. It is never printed, cached or committed. **With `--embed-token` (as the workflow builds), it is public in `config.js`**, because a static site can only search TMDB live if the browser has the token. A TMDB read access token is read-only and can't change your account. If it is abused, regenerate it on TMDB and update the secret. If TMDB rejects it, the site turns live search off by itself. |
| Browser | A strict Content-Security-Policy (`default-src 'none'`, no inline scripts or styles). Scripts, styles and fonts load only from the site (`font-src 'self'`; the fonts are bundled in `assets/fonts`). Dynamic styling (images, genre colours, motion) is set through CSSOM custom properties, which the policy allows. Images load from the site and `image.tmdb.org`. Requests go only to the site and `api.themoviedb.org`. TMDB calls send no cookies or referrer. They have a timeout, and their results are cached briefly. |
| TMDB data | Every live TMDB response goes through the same validation as built data: allowlisted URLs, image paths and trailer keys, and capped numbers and lengths. Adult titles are dropped. |
| Rendering | All text goes into the page with `textContent` (never `innerHTML`). Links, image paths and trailer URLs are checked against an allowlist. |
| Your data | Library data and imported backups are validated (keys, statuses, ratings, sizes) before they are stored, so a hand-edited or malicious backup can't inject content. |
| Workflow | `GITHUB_TOKEN` is read-only (`contents: read`). Only the deploy job gets `pages: write`. Actions are pinned to full commit SHAs, and the checkout doesn't keep git credentials. Pull requests don't trigger the workflow, so forks never see the secret. |
| Repository | `.gitignore` excludes `.env*`, keys, build output and caches. |

## Credits

- Rankings: [Letterboxd Top 500](https://letterboxd.com/official/list/letterboxds-top-500-films/).
- Movie data and posters: [TMDB](https://www.themoviedb.org). **This product uses the TMDB API but is not endorsed or certified by TMDB.** See the [TMDB terms of use](https://www.themoviedb.org/api-terms-of-use).

## Files

| Path | Purpose |
|---|---|
| `index.html` | Page shell and Content-Security-Policy |
| `assets/css/app.css` | All styles: the Frame design system, layout, motion and breakpoints |
| `assets/fonts/` | Self-hosted fonts (SIL Open Font License; see its README) |
| `assets/js/motion.js` | Scroll reveals, tilt, spotlights, magnetic buttons, parallax, ambient colour, bursts, confetti, count-ups |
| `assets/js/core.js` | Film data cleaning, search, filters, people index, randomness (no DOM) |
| `assets/js/tmdb.js` | Live TMDB search and details client, and the store for library films outside the catalogue (no DOM) |
| `assets/js/library.js` | Your library: statuses, ratings, lists, order, spins, import/export, storage (no DOM) |
| `assets/js/ui.js`, `assets/js/app.js` | UI toolkit and icon set, router, rail navigation, header search and footer |
| `assets/js/views/*.js` | Home, Browse, Film, Person, Library and Roulette pages |
| `letterboxd-top-500.csv` | Source list: rank, title, year, Letterboxd URL |
| `tmdb-overrides.json` | Manual TMDB ids for films the automatic match gets wrong |
| `scripts/build_movie_data.py` | Build script (standard library only) |
| `tests/` | Node and Python unit tests |
| `.github/workflows/pages.yml` | Build and deploy to GitHub Pages |
| `.env.example` | Variable name for local builds (do not commit a real `.env`) |
