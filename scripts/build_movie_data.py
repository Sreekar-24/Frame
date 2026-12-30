#!/usr/bin/env python3
"""Build the static MovieRoulette site: movie-data.js plus local poster and backdrop images.

Reads letterboxd-top-500.csv and, when TMDB_READ_ACCESS_TOKEN is set, adds TMDB details
(credits, keywords, ratings, links) and downloads posters and backdrops. Without a token it
builds a list-only site, so the page still works.

Security:
- The token is read only from the TMDB_READ_ACCESS_TOKEN environment variable.
- It goes only in the Authorization header of TMDB API calls. It is never printed,
  never written to any output or cache file, and never sent to the image CDN.
- Image paths, IMDb ids and YouTube keys from TMDB are validated against allowlist patterns.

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
import unicodedata
import urllib.error
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlencode, urlparse
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
CSV_PATH = ROOT / "letterboxd-top-500.csv"
OVERRIDES_PATH = ROOT / "tmdb-overrides.json"
SITE_FILES = ("index.html",)
SITE_DIRS = ("assets",)
API = "https://api.themoviedb.org/3"
IMG = "https://image.tmdb.org/t/p/"
IMAGE_SIZES = {"posters": "w500", "backdrops": "w1280"}
USER_AGENT = "MovieRoulette/3.0 (+https://github.com/Sreekar-24/MovieRoulette)"
IMAGE_PATH_RE = re.compile(r"^/[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp)$")
IMDB_RE = re.compile(r"^tt\d{6,10}$")
YOUTUBE_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
RETRY_STATUS = {429, 500, 502, 503, 504}
MAX_ATTEMPTS = 6
MAX_IMAGE_BYTES = 5 * 1024 * 1024
WORKERS = 8
SCHEMA = 3  # bump when the cached details format changes, so old entries are refetched
CAST_LIMIT = 15
CREW_LIMIT = 4
KEYWORD_LIMIT = 25
WRITER_JOBS = ("Screenplay", "Writer", "Story", "Novel", "Author", "Original Story")
COMPOSER_JOBS = ("Original Music Composer", "Music", "Composer")

EMPTY_DETAILS = {
    "tmdbId": None, "tmdbUrl": "", "imdbId": "", "originalTitle": "", "overview": "", "tagline": "",
    "releaseDate": "", "runtime": 0, "certification": "", "genres": [], "keywords": [],
    "countries": [], "languages": [], "originalLanguage": "", "directors": [], "writers": [],
    "composers": [], "cinematographers": [], "editors": [], "cast": [], "rating": 0, "votes": 0,
    "collection": "", "trailer": "",
}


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
            retry_after = exc.headers.get("Retry-After", "") if exc.headers else ""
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
    def download_image(size: str, image_path: str) -> bytes:
        """Fetch an image from the public image CDN. The token is deliberately not sent."""

        def call():
            request = Request(IMG + size + image_path, headers={"User-Agent": USER_AGENT})
            with urlopen(request, timeout=45) as response:
                return response.read(MAX_IMAGE_BYTES + 1)

        data = _with_retries(call)
        if len(data) > MAX_IMAGE_BYTES:
            raise ValueError("image is larger than 5 MB")
        if not image_extension(data):
            raise ValueError("image response was not a JPEG, PNG or WebP image")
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
    """Fold a title for comparison: strip accents, '&' -> 'and', British -> US 'colour', drop punctuation."""
    folded = unicodedata.normalize("NFKD", title.lower())
    folded = "".join(ch for ch in folded if not unicodedata.combining(ch))
    folded = folded.replace("&", " and ").replace("colour", "color")
    return re.sub(r"[^a-z0-9]+", "", folded)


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


def letterboxd_slug(url: str) -> str:
    match = re.match(r"^/film/([a-z0-9-]+)/?$", urlparse(url).path)
    return match.group(1) if match else ""


def cache_key(title: str, year: str, override: int | None = None) -> str:
    raw = f"{normalize(title)}|{year}" + (f"|{override}" if override else "")
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:16]


def _names(crew: list[dict], jobs: tuple[str, ...]) -> list[str]:
    """Unique crew names for the given jobs, in TMDB order, capped at CREW_LIMIT."""
    names: list[str] = []
    for person in crew:
        name = (person.get("name") or "").strip()
        if person.get("job") in jobs and name and name not in names:
            names.append(name)
    return names[:CREW_LIMIT]


def _certification(release_dates: dict) -> str:
    for country in release_dates.get("results", []):
        if country.get("iso_3166_1") == "US":
            for entry in country.get("release_dates", []):
                cert = (entry.get("certification") or "").strip()
                if re.fullmatch(r"[A-Za-z0-9+-]{1,8}", cert):
                    return cert
    return ""


def _trailer(videos: dict) -> str:
    candidates = [v for v in videos.get("results", [])
                  if v.get("site") == "YouTube" and v.get("type") == "Trailer" and YOUTUBE_RE.match(v.get("key") or "")]
    candidates.sort(key=lambda v: (not v.get("official"), v.get("iso_639_1") != "en"))
    return f"https://www.youtube.com/watch?v={candidates[0]['key']}" if candidates else ""


def _image_path(value) -> str:
    return value if isinstance(value, str) and IMAGE_PATH_RE.match(value) else ""


def trim_details(detail: dict) -> dict:
    """Turn a TMDB /movie response (with appended credits etc.) into the compact site format."""
    movie_id = int(detail["id"])
    credits = detail.get("credits") or {}
    crew = credits.get("crew") or []
    spoken = {lang.get("iso_639_1"): lang.get("english_name") or lang.get("name") or ""
              for lang in detail.get("spoken_languages") or []}
    original_language = detail.get("original_language") or ""
    imdb_id = detail.get("imdb_id") or (detail.get("external_ids") or {}).get("imdb_id") or ""
    cast = []
    for person in (credits.get("cast") or [])[:CAST_LIMIT]:
        name = (person.get("name") or "").strip()
        if name:
            cast.append({"name": name, "character": (person.get("character") or "").strip()[:80]})
    keywords = ((detail.get("keywords") or {}).get("keywords") or [])[:KEYWORD_LIMIT]
    return {
        "tmdbId": movie_id,
        "tmdbUrl": f"https://www.themoviedb.org/movie/{movie_id}",
        "imdbId": imdb_id if IMDB_RE.match(imdb_id) else "",
        "originalTitle": detail.get("original_title") or "",
        "overview": detail.get("overview") or "",
        "tagline": detail.get("tagline") or "",
        "releaseDate": detail.get("release_date") or "",
        "runtime": int(detail.get("runtime") or 0),
        "certification": _certification(detail.get("release_dates") or {}),
        "genres": [g["name"] for g in detail.get("genres") or [] if g.get("name")],
        "keywords": [k["name"] for k in keywords if k.get("name")],
        "countries": [c["name"] for c in detail.get("production_countries") or [] if c.get("name")],
        "languages": [name for name in spoken.values() if name],
        "originalLanguage": spoken.get(original_language) or original_language.upper(),
        "directors": _names(crew, ("Director",)),
        "writers": _names(crew, WRITER_JOBS),
        "composers": _names(crew, COMPOSER_JOBS),
        "cinematographers": _names(crew, ("Director of Photography",)),
        "editors": _names(crew, ("Editor",)),
        "cast": cast,
        "rating": round(float(detail.get("vote_average") or 0), 1),
        "votes": int(detail.get("vote_count") or 0),
        "collection": (detail.get("belongs_to_collection") or {}).get("name") or "",
        "trailer": _trailer(detail.get("videos") or {}),
        "posterPath": _image_path(detail.get("poster_path")),
        "backdropPath": _image_path(detail.get("backdrop_path")),
    }


def fetch_details(client: TmdbClient, title: str, year: str, override: int | None = None) -> dict | None:
    """Return trimmed TMDB details for the film, or None if there is no confident match."""
    movie_id = override
    if movie_id is None:
        params = {"query": title, "include_adult": "false", "language": "en-US", "page": 1}
        match = None
        if year.isdigit():
            results = client.get("/search/movie", {**params, "year": year}).get("results", [])
            match = choose_result(results, title, year)
        if not match:
            match = choose_result(client.get("/search/movie", params).get("results", []), title, year)
        if not match:
            return None
        movie_id = int(match["id"])
    detail = client.get(f"/movie/{movie_id}", {
        "language": "en-US",
        "append_to_response": "credits,keywords,release_dates,videos,external_ids",
    })
    detail.setdefault("id", movie_id)
    return trim_details(detail)


def image_name(kind: str, image_path: str) -> str:
    """Stable file stem for a TMDB image, so a changed poster on TMDB is downloaded again."""
    return hashlib.sha256(f"{IMAGE_SIZES[kind]}{image_path}".encode("utf-8")).hexdigest()[:16]


class Builder:
    def __init__(self, client: TmdbClient | None, cache_dir: Path, out_dir: Path, max_age_days: int,
                 overrides: dict[str, int] | None = None):
        self.client = client
        self.overrides = overrides or {}
        self.out_dir = out_dir
        self.details_dir = cache_dir / "details"
        self.image_cache = cache_dir / "images"
        self.max_age = max_age_days * 86400
        self.stop = threading.Event()  # set on an auth failure so the other workers stop early
        for folder in (self.details_dir, self.image_cache, *(out_dir / kind for kind in IMAGE_SIZES)):
            folder.mkdir(parents=True, exist_ok=True)

    def _cached_details(self, key: str) -> dict | None:
        path = self.details_dir / f"{key}.json"
        try:
            entry = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None
        if entry.get("schema") != SCHEMA or time.time() - entry.get("fetchedAt", 0) > self.max_age:
            return None
        return entry

    def _details(self, key: str, title: str, year: str, override: int | None) -> dict | None:
        entry = self._cached_details(key)
        if entry is None:
            details = fetch_details(self.client, title, year, override)
            entry = {"schema": SCHEMA, "fetchedAt": time.time(), "details": details}
            (self.details_dir / f"{key}.json").write_text(json.dumps(entry, ensure_ascii=False), encoding="utf-8")
        return dict(entry["details"]) if entry["details"] else None

    def _image(self, kind: str, image_path: str) -> str:
        """Return the site-relative image path, downloading into the cache if needed."""
        stem = image_name(kind, image_path)
        cached = next((p for p in self.image_cache.glob(f"{stem}.*") if p.suffix in {".jpg", ".png", ".webp"}), None)
        if cached is None:
            data = TmdbClient.download_image(IMAGE_SIZES[kind], image_path)
            cached = self.image_cache / f"{stem}{image_extension(data)}"
            cached.write_bytes(data)
        shutil.copyfile(cached, self.out_dir / kind / cached.name)
        return f"./{kind}/{cached.name}"

    def build_film(self, row: dict) -> tuple[dict, list[str]]:
        title = (row.get("Title") or "").strip()
        year = (row.get("Year") or "").strip()
        url = (row.get("Letterboxd URL") or "").strip()
        film = {"rank": int(row["Rank"]), "title": title, "year": year, "url": url,
                "poster": "", "backdrop": "", **json.loads(json.dumps(EMPTY_DETAILS))}
        if self.client is None:
            return film, []
        if self.stop.is_set():
            raise AuthError("stopped after an earlier authentication failure")

        override = self.overrides.get(letterboxd_slug(url))
        key = cache_key(title, year, override)
        try:
            details = self._details(key, title, year, override)
        except AuthError:
            self.stop.set()
            raise
        except Exception as exc:  # one failed film must not stop the build
            return film, [f"lookup failed ({type(exc).__name__}: {exc})"]
        if details is None:
            return film, ["no confident TMDB match (add it to tmdb-overrides.json)"]

        images = {"poster": details.pop("posterPath", ""), "backdrop": details.pop("backdropPath", "")}
        film.update(details)
        problems = [] if images["poster"] else ["TMDB has no poster"]
        for field, kind in (("poster", "posters"), ("backdrop", "backdrops")):
            if not images[field]:
                continue
            try:
                film[field] = self._image(kind, images[field])
            except AuthError:
                self.stop.set()
                raise
            except Exception as exc:
                problems.append(f"{field} download failed ({type(exc).__name__}: {exc})")
        return film, problems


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


def read_overrides(rows: list[dict]) -> dict[str, int]:
    """Load tmdb-overrides.json: {"<letterboxd slug>": {"tmdbId": 123, "year": "1959"}}.

    The year must match the CSV row, so a stale override can't silently attach the wrong film.
    """
    if not OVERRIDES_PATH.exists():
        return {}
    raw = json.loads(OVERRIDES_PATH.read_text(encoding="utf-8"))
    years = {letterboxd_slug(r["Letterboxd URL"].strip()): r["Year"].strip() for r in rows}
    overrides = {}
    for slug, entry in raw.items():
        if slug.startswith("_"):
            continue  # comment keys
        tmdb_id = entry.get("tmdbId") if isinstance(entry, dict) else None
        if not isinstance(tmdb_id, int) or isinstance(tmdb_id, bool) or tmdb_id <= 0:
            sys.exit(f"ERROR: {OVERRIDES_PATH.name}: '{slug}' needs a positive integer tmdbId.")
        if slug not in years:
            print(f"WARN: {OVERRIDES_PATH.name}: '{slug}' is not in the CSV; ignored.")
            continue
        if str(entry.get("year", "")) != years[slug]:
            sys.exit(f"ERROR: {OVERRIDES_PATH.name}: '{slug}' year {entry.get('year')!r} "
                     f"does not match the CSV year {years[slug]!r}.")
        overrides[slug] = tmdb_id
    return overrides


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--out", default="_site", help="output folder for the static site (default: _site)")
    parser.add_argument("--cache", default=".tmdb-cache", help="cache folder for TMDB responses and images")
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
    overrides = read_overrides(rows)
    if out_dir.exists():
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True)
    for name in SITE_FILES:
        shutil.copyfile(ROOT / name, out_dir / name)
    for name in SITE_DIRS:
        shutil.copytree(ROOT / name, out_dir / name)
    (out_dir / ".nojekyll").write_text("", encoding="utf-8")

    builder = Builder(client, cache_dir, out_dir, args.max_age_days, overrides)
    films: list[dict] = []
    problems: list[str] = []
    try:
        with ThreadPoolExecutor(max_workers=WORKERS) as pool:
            for done, (film, film_problems) in enumerate(pool.map(builder.build_film, rows), 1):
                films.append(film)
                problems.extend(f"#{film['rank']} {film['title']} ({film['year']}): {p}" for p in film_problems)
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
    (out_dir / "movie-data.js").write_text(f"window.MOVIE_DATA = {data_js};\n", encoding="utf-8")

    for problem in problems:
        print(f"WARN: {problem}")
    posters = sum(1 for f in films if f["poster"])
    backdrops = sum(1 for f in films if f["backdrop"])
    matched = sum(1 for f in films if f["tmdbId"])
    print(f"Wrote {out_dir.name}/movie-data.js: {len(films)} films, {matched} TMDB matches, "
          f"{posters} local posters, {backdrops} backdrops.")

    if client and posters < args.min_posters:
        print(f"::error::Only {posters} posters were downloaded (minimum {args.min_posters}). Not publishing a partial build.")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
