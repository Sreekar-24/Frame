#!/usr/bin/env python3
"""Build the static Jackpot Spinner site: movie-data.js plus local poster files.

Reads letterboxd-top-500.csv and, when TMDB_READ_ACCESS_TOKEN is set, adds TMDB details
and downloads posters. Without a token it builds a list-only site, so the page still works.

Security:
- The token is read only from the TMDB_READ_ACCESS_TOKEN environment variable.
- It goes only in the Authorization header of TMDB API calls. It is never printed,
  never written to any output or cache file, and never sent to the image CDN.

Usage:
    python scripts/build_movie_data.py [--out _site] [--cache .tmdb-cache] [--min-posters 400]
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
import os
import re
import shutil
import sys
import threading
import time
import urllib.error
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlencode, urlparse
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
CSV_PATH = ROOT / "letterboxd-top-500.csv"
SITE_FILES = ("index.html", "app.js", "styles.css")
API = "https://api.themoviedb.org/3"
IMG = "https://image.tmdb.org/t/p/w500"
USER_AGENT = "JackpotMovieRoulette/2.0 (+https://github.com/Sreekar-24/MovieRoulette)"
POSTER_PATH_RE = re.compile(r"^/[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp)$")
RETRY_STATUS = {429, 500, 502, 503, 504}
MAX_ATTEMPTS = 6
MAX_IMAGE_BYTES = 5 * 1024 * 1024
WORKERS = 8
CAST_LIMIT = 12


class AuthError(RuntimeError):
    """TMDB rejected the token. Stop the build instead of producing 500 warnings."""


def _with_retries(action):
    """Run action(), retrying on transient HTTP and network errors with backoff."""
    for attempt in range(MAX_ATTEMPTS):
        try:
            return action()
        except urllib.error.HTTPError as exc:
            if exc.code == 401:
                raise AuthError("TMDB returned 401 Unauthorized. Check the TMDB_READ_ACCESS_TOKEN secret.") from None
            if exc.code not in RETRY_STATUS or attempt == MAX_ATTEMPTS - 1:
                raise
            retry_after = exc.headers.get("Retry-After", "")
            delay = float(retry_after) if retry_after.isdigit() else min(2 ** attempt, 30)
        except (TimeoutError, urllib.error.URLError):
            if attempt == MAX_ATTEMPTS - 1:
                raise
            delay = min(2 ** attempt, 30)
        time.sleep(delay)
    raise RuntimeError("retries exhausted")  # not reached


class TmdbClient:
    def __init__(self, token: str):
        self._headers = {
            "Authorization": f"Bearer {token}",
            "Accept": "application/json",
            "User-Agent": USER_AGENT,
        }

    def get(self, path: str, params: dict | None = None) -> dict:
        url = API + path + ("?" + urlencode(params) if params else "")

        def call():
            with urlopen(Request(url, headers=self._headers), timeout=35) as response:
                return json.loads(response.read().decode("utf-8"))

        return _with_retries(call)

    @staticmethod
    def download_image(poster_path: str) -> bytes:
        """Fetch a poster from the public image CDN. The token is deliberately not sent."""

        def call():
            request = Request(IMG + poster_path, headers={"User-Agent": USER_AGENT})
            with urlopen(request, timeout=45) as response:
                return response.read(MAX_IMAGE_BYTES + 1)

        data = _with_retries(call)
        if len(data) > MAX_IMAGE_BYTES:
            raise ValueError("poster is larger than 5 MB")
        if not image_extension(data):
            raise ValueError("poster response was not a JPEG, PNG or WebP image")
        return data


def image_extension(data: bytes) -> str:
    if data.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return ".webp"
    return ""


def normalize(title: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", title.lower())


def choose_result(results: list[dict], title: str, year: str) -> dict | None:
    """Pick the TMDB search result that best matches the title and year, or None."""
    wanted = normalize(title)
    best, best_score = None, 0
    for item in results:
        names = {normalize(item.get("title") or ""), normalize(item.get("original_title") or "")} - {""}
        release = (item.get("release_date") or "")[:4]
        score = 0
        if wanted in names:
            score += 100
        elif any(wanted in name or name in wanted for name in names):
            score += 45
        if year and release == year:
            score += 35
        elif year.isdigit() and release.isdigit() and abs(int(release) - int(year)) <= 1:
            score += 15
        if item.get("poster_path"):
            score += 5
        if score > best_score:
            best, best_score = item, score
    return best if best_score >= 45 else None
def cache_key(title: str, year: str) -> str:
    return hashlib.sha256(f"{normalize(title)}|{year}".encode("utf-8")).hexdigest()[:16]


def fetch_details(client: TmdbClient, title: str, year: str) -> dict | None:
    """Search TMDB for the film and return trimmed details, or None if there is no confident match."""
    params = {"query": title, "include_adult": "false", "language": "en-US", "page": 1}
    match = None
    if year.isdigit():
        match = choose_result(client.get("/search/movie", {**params, "year": year}).get("results", []), title, year)
    if not match:
        match = choose_result(client.get("/search/movie", params).get("results", []), title, year)
    if not match:
        return None

    movie_id = int(match["id"])
    detail = client.get(f"/movie/{movie_id}", {"language": "en-US", "append_to_response": "credits"})
    credits = detail.get("credits") or {}
    poster_path = detail.get("poster_path") or match.get("poster_path") or ""
    return {
        "tmdbId": movie_id,
        "tmdbUrl": f"https://www.themoviedb.org/movie/{movie_id}",
        "overview": detail.get("overview") or "",
        "tagline": detail.get("tagline") or "",
        "director": ", ".join(p["name"] for p in credits.get("crew", []) if p.get("job") == "Director" and p.get("name")),
        "runtime": f"{detail['runtime']} min" if detail.get("runtime") else "",
        "country": ", ".join(c["name"] for c in detail.get("production_countries", []) if c.get("name")),
        "genres": [g["name"] for g in detail.get("genres", []) if g.get("name")],
        "cast": [p["name"] for p in credits.get("cast", [])[:CAST_LIMIT] if p.get("name")],
        "posterPath": poster_path if POSTER_PATH_RE.match(poster_path) else "",
    }


class Builder:
    def __init__(self, client: TmdbClient | None, cache_dir: Path, out_dir: Path, max_age_days: int):
        self.client = client
        self.details_dir = cache_dir / "details"
        self.poster_cache = cache_dir / "posters"
        self.out_posters = out_dir / "posters"
        self.max_age = max_age_days * 86400
        self.stop = threading.Event()  # set on an auth failure so the other workers stop early
        for folder in (self.details_dir, self.poster_cache, self.out_posters):
            folder.mkdir(parents=True, exist_ok=True)

    def _cached_details(self, key: str) -> dict | None:
        path = self.details_dir / f"{key}.json"
        try:
            entry = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None
        if time.time() - entry.get("fetchedAt", 0) > self.max_age:
            return None
        return entry

    def _details(self, key: str, title: str, year: str) -> dict | None:
        entry = self._cached_details(key)
        if entry is None:
            entry = {"fetchedAt": time.time(), "details": fetch_details(self.client, title, year)}
            (self.details_dir / f"{key}.json").write_text(json.dumps(entry, ensure_ascii=False), encoding="utf-8")
        return entry["details"]

    def _poster(self, key: str, poster_path: str) -> str:
        """Return the site-relative poster path, downloading into the cache if needed."""
        cached = next((p for p in self.poster_cache.glob(f"{key}.*") if p.suffix in {".jpg", ".png", ".webp"}), None)
        if cached is None:
            data = TmdbClient.download_image(poster_path)
            cached = self.poster_cache / f"{key}{image_extension(data)}"
            cached.write_bytes(data)
        shutil.copyfile(cached, self.out_posters / cached.name)
        return f"./posters/{cached.name}"

    def build_film(self, row: dict) -> tuple[dict, str | None]:
        title = (row.get("Title") or "").strip()
        year = (row.get("Year") or "").strip()
        film = {
            "rank": int(row["Rank"]),
            "title": title,
            "year": year,
            "url": (row.get("Letterboxd URL") or "").strip(),
            "poster": "", "overview": "", "tagline": "", "director": "",
            "runtime": "", "country": "", "genres": [], "cast": [],
            "tmdbId": None, "tmdbUrl": "",
        }
        if self.client is None:
            return film, None
        if self.stop.is_set():
            raise AuthError("stopped after an earlier authentication failure")

        key = cache_key(title, year)
        try:
            details = self._details(key, title, year)
        except AuthError:
            self.stop.set()
            raise
        except Exception as exc:  # one failed film must not stop the build
            return film, f"lookup failed ({type(exc).__name__}: {exc})"
        if details is None:
            return film, "no confident TMDB match"

        poster_path = details.pop("posterPath", "")
        film.update(details)
        if not poster_path:
            return film, "TMDB has no poster"
        try:
            film["poster"] = self._poster(key, poster_path)
        except AuthError:
            self.stop.set()
            raise
        except Exception as exc:
            return film, f"poster download failed ({type(exc).__name__}: {exc})"
        return film, None


def read_rows() -> list[dict]:
    with CSV_PATH.open(encoding="utf-8-sig", newline="") as handle:
        rows = list(csv.DictReader(handle))
    if len(rows) < 450:
        sys.exit(f"ERROR: expected about 500 rows in {CSV_PATH.name}, found {len(rows)}.")
    for row in rows:
        if not (row.get("Rank") or "").strip().isdigit() or not (row.get("Title") or "").strip():
            sys.exit(f"ERROR: invalid CSV row: {row!r}")
        url = urlparse((row.get("Letterboxd URL") or "").strip())
        if url.scheme != "https" or url.hostname != "letterboxd.com":
            sys.exit(f"ERROR: row {row['Rank']} has a Letterboxd URL that is not https://letterboxd.com/...")
    return rows
def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--out", default="_site", help="output folder for the static site (default: _site)")
    parser.add_argument("--cache", default=".tmdb-cache", help="cache folder for TMDB responses and posters")
    parser.add_argument("--max-age-days", type=int, default=30, help="refresh cached TMDB details older than this")
    parser.add_argument("--min-posters", type=int, default=400,
                        help="fail when a TMDB build ends with fewer posters than this (default: 400)")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    out_dir = (ROOT / args.out).resolve()
    cache_dir = (ROOT / args.cache).resolve()
    if out_dir == ROOT or ROOT not in out_dir.parents:
        sys.exit("ERROR: --out must be a subfolder of the repository.")

    token = os.environ.get("TMDB_READ_ACCESS_TOKEN", "").strip()
    client = TmdbClient(token) if token else None
    if client is None:
        print("::warning::TMDB_READ_ACCESS_TOKEN is not set. Building a list-only site with no posters or details.")

    rows = read_rows()
    if out_dir.exists():
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True)
    for name in SITE_FILES:
        shutil.copyfile(ROOT / name, out_dir / name)
    (out_dir / ".nojekyll").write_text("", encoding="utf-8")

    builder = Builder(client, cache_dir, out_dir, args.max_age_days)
    films: list[dict] = []
    problems: list[str] = []
    try:
        with ThreadPoolExecutor(max_workers=WORKERS) as pool:
            for done, (film, problem) in enumerate(pool.map(builder.build_film, rows), 1):
                films.append(film)
                if problem:
                    problems.append(f"#{film['rank']} {film['title']} ({film['year']}): {problem}")
                if client and done % 50 == 0:
                    print(f"Processed {done}/{len(rows)} films", flush=True)
    except AuthError as exc:
        print(f"::error::{exc}")
        return 1

    films.sort(key=lambda f: f["rank"])
    payload = {
        "source": "Letterboxd Top 500 CSV" + (" + TMDB metadata" if client else ""),
        "tmdb": client is not None,
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "films": films,
    }
    data_js = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    (out_dir / "movie-data.js").write_text(f"window.JACKPOT_MOVIE_DATA = {data_js};\n", encoding="utf-8")

    for problem in problems:
        print(f"WARN: {problem}")
    posters = sum(1 for f in films if f["poster"])
    matched = sum(1 for f in films if f["tmdbId"])
    print(f"Wrote {out_dir.name}/movie-data.js: {len(films)} films, {matched} TMDB matches, {posters} local posters.")

    if client and posters < args.min_posters:
        print(f"::error::Only {posters} posters were downloaded (minimum {args.min_posters}). Not publishing a partial build.")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
