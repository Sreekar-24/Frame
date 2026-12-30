# MovieRoulette

A Letterboxd/IMDb-style site for [Letterboxd's Top 500](https://letterboxd.com/official/list/letterboxds-top-500-films/): discover, track and rate the films, and let the roulette pick tonight's film.

- **Home**: film of the day, your watchlist ("Up next") and shelves such as the Top 25, by decade and by genre.
- **Browse**: search, filters (genre with any/all matching, decade, runtime, TMDB rating, rank, country, language, your library status and lists), sorting, and grid or list view. Filters are kept in the URL, so a filtered view can be bookmarked or shared.
- **Film pages**: poster, backdrop, synopsis, cast and crew, trailer, links to Letterboxd, TMDB and IMDb, and similar films.
- **Person pages**: every Top 500 film a director, writer, actor, composer, cinematographer or editor worked on.
- **Library**: Watchlist, Watching and Watched shelves, half-star ratings, likes, priorities, notes, and your own lists. Drag or use the arrow buttons to reorder. Export and import a JSON backup.
- **Roulette**: spin across the Top 500, your watchlist, a list, a person's films or the current filters, with options such as skipping films you've watched. Your last 50 spins are kept.

Your library is stored only in your browser (`localStorage`). Nothing is sent anywhere. A watchlist saved by the old "Jackpot Spinner" version is migrated automatically the first time the new site loads.

It is a static site hosted on **GitHub Pages**. Movie details and images are fetched from TMDB **when the site is built** and stored with the site, so the page itself never calls an API and never needs a key.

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

- The TMDB token exists only as a GitHub Actions secret and is used only during the build.
- `movie-data.js`, `posters/` and `backdrops/` are **build output**. They are not committed to git; they ship only in the Pages deployment.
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

The site will be at **https://sreekar-24.github.io/MovieRoulette/**.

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

Then open <http://localhost:8000>. Leave the token out to build a list-only version. Options: `--out`, `--cache`, `--max-age-days`, `--min-posters` (see `--help`).

## Tests

No packages are needed: the app tests use Node's built-in test runner (Node 18 or later) and the build-script tests use `unittest`.

```powershell
node --test tests/core.test.js tests/library.test.js   # app logic: data cleaning, search, filters, randomness, library storage
python -m unittest discover -s tests -v                # build script: TMDB parsing, overrides, cache schema
```

## Security

| Area | Measure |
|---|---|
| Secret | Stored only in GitHub Actions secrets and read from an environment variable. Never printed, cached, committed or sent to the image CDN. |
| Browser | No API calls at runtime. A strict Content-Security-Policy (`default-src 'none'`, `connect-src 'none'`, no inline scripts or styles) allows only scripts, styles and images from the site itself. |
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
| `assets/css/app.css` | All styles |
| `assets/js/core.js` | Film data cleaning, search, filters, people index, randomness (no DOM) |
| `assets/js/library.js` | Your library: statuses, ratings, lists, order, spins, import/export, storage (no DOM) |
| `assets/js/ui.js`, `assets/js/app.js` | UI toolkit, router, header search and footer |
| `assets/js/views/*.js` | Home, Browse, Film, Person, Library and Roulette pages |
| `letterboxd-top-500.csv` | Source list: rank, title, year, Letterboxd URL |
| `tmdb-overrides.json` | Manual TMDB ids for films the automatic match gets wrong |
| `scripts/build_movie_data.py` | Build script (standard library only) |
| `tests/` | Node and Python unit tests |
| `.github/workflows/pages.yml` | Build and deploy to GitHub Pages |
| `.env.example` | Variable name for local builds (do not commit a real `.env`) |
