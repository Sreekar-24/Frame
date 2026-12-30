# MovieRoulette: Jackpot Spinner

A casino-style wheel with two modes:

- **Number Draw** picks a random number in any range, up to 1,000,000 numbers.
- **Movie Roulette** picks a film from [Letterboxd's Top 500](https://letterboxd.com/official/list/letterboxds-top-500-films/) and shows its poster, synopsis, director, runtime, genres and cast. Each pick is saved to a watchlist in your browser, where you can mark it as watched.

It is a static site hosted on **GitHub Pages**. Movie details and posters are fetched from TMDB **when the site is built** and stored with the site, so the page itself never calls an API and never needs a key.

## How it works

```
letterboxd-top-500.csv ─┐
                        ├─► scripts/build_movie_data.py ─► _site/ (index.html, app.js, styles.css,
TMDB API (token in a ───┘        runs in GitHub Actions          movie-data.js, posters/*.jpg)
GitHub secret)                                                         │
                                                                       ▼
                                                              GitHub Pages deploy
```

- The TMDB token exists only as a GitHub Actions secret and is used only during the build.
- `movie-data.js` and `posters/` are **build output**. They are not committed to git; they ship only in the Pages deployment.
- Results are cached between runs for 30 days, so rebuilds are quick and call TMDB much less.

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

If the secret is missing, the build still succeeds and publishes a list-only site: the wheel works, but there are no posters or details. If the secret is set but TMDB rejects it, or fewer than 400 posters download, the build fails and the live site stays as it was.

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

## Security

| Area | Measure |
|---|---|
| Secret | Stored only in GitHub Actions secrets and read from an environment variable. Never printed, cached, committed or sent to the image CDN. |
| Browser | No API calls at runtime. A strict Content-Security-Policy (`default-src 'none'`, `connect-src 'none'`) allows only scripts, styles and images from the site itself. |
| Rendering | All text goes into the page with `textContent` (never `innerHTML`). Links and poster paths are checked against an allowlist. |
| Workflow | `GITHUB_TOKEN` is read-only (`contents: read`). Only the deploy job gets `pages: write`. Actions are pinned to full commit SHAs, and the checkout doesn't keep git credentials. Pull requests don't trigger the workflow, so forks never see the secret. |
| Repository | `.gitignore` excludes `.env*`, keys, build output and caches. |

## Credits

- Rankings: [Letterboxd Top 500](https://letterboxd.com/official/list/letterboxds-top-500-films/).
- Movie data and posters: [TMDB](https://www.themoviedb.org). **This product uses the TMDB API but is not endorsed or certified by TMDB.** See the [TMDB terms of use](https://www.themoviedb.org/api-terms-of-use).

## Files

| Path | Purpose |
|---|---|
| `index.html`, `styles.css`, `app.js` | The app (no frameworks, no build step) |
| `letterboxd-top-500.csv` | Source list: rank, title, year, Letterboxd URL |
| `scripts/build_movie_data.py` | Build script (standard library only) |
| `.github/workflows/pages.yml` | Build and deploy to GitHub Pages |
| `.env.example` | Variable name for local builds (do not commit a real `.env`) |
