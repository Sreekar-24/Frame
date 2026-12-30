#!/usr/bin/env python3
"""Build the static Frame site: movie-data.js plus local poster and backdrop images.

Reads letterboxd-top-500.csv and, when TMDB_READ_ACCESS_TOKEN is set, adds TMDB details
(credits, keywords, ratings, links) and downloads posters and backdrops. Without a token it
builds a list-only site, so the page still works.

With --extra N it also adds N more TMDB films as a second catalogue: TMDB's top-rated films (Top 500
films left out), topped up with its most-voted films. Their filterable fields
go into movie-data.js; everything else (cast, synopsis, keywords...) goes into data/details-<n>.json
chunks that the page loads when one of those films is opened. Their images come from the TMDB CDN.

Security:
- The token is read only from the TMDB_READ_ACCESS_TOKEN environment variable.
- It goes only in the Authorization header of TMDB API calls. It is never printed, never
  written to a cache file, and never sent to the image CDN.
- Only with --embed-token is it written into config.js, so the page can search TMDB live.
  That makes the token public: anyone who opens the site can read it.
- Image paths, IMDb ids and YouTube keys from TMDB are validated against allowlist patterns.

Usage:
    python scripts/build_movie_data.py [--out _site] [--cache .tmdb-cache] [--min-posters 400]
                                       [--extra 10000] [--embed-token]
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
USER_AGENT = "Frame/3.0 (+https://github.com/Sreekar-24/Frame)"
IMAGE_PATH_RE = re.compile(r"^/[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp)$")
IMDB_RE = re.compile(r"^tt\d{6,10}$")
YOUTUBE_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
RETRY_STATUS = {429, 500, 502, 503, 504}
MAX_ATTEMPTS = 6
MAX_IMAGE_BYTES = 5 * 1024 * 1024
WORKERS = 8
SCHEMA = 4  # bump when the cached details format changes, so old entries are refetched
TOKEN_RE = re.compile(r"^[A-Za-z0-9._-]{20,1000}$")
MAX_EXTRA = 10000
MAX_PAGES = 500  # TMDB serves at most 500 pages of any list
PAGE_SIZE = 20
# Ranked TMDB lists for the extra catalogue, in order. The second tops up the first (see catalogue_ids).
CATALOGUE_SOURCES = (
    ("/movie/top_rated", {"language": "en-US"}),
    ("/discover/movie", {"language": "en-US", "sort_by": "vote_count.desc", "include_adult": "false",
                         "include_video": "false"}),
)
CHUNK_SIZE = 500  # extra films per data/details-<n>.json file
# Fields of an extra film kept in movie-data.js (used by search, filters and cards). The rest go into chunks.
INDEX_FIELDS = ("tmdbId", "title", "originalTitle", "releaseDate", "runtime", "genres", "countries",
                "originalLanguage", "directors", "rating", "votes")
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
        "title": (detail.get("title") or detail.get("original_title") or "").strip(),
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
    return fetch_movie(client, movie_id)


def fetch_movie(client: TmdbClient, movie_id: int) -> dict:
    """Return trimmed TMDB details for one TMDB id."""
    detail = client.get(f"/movie/{movie_id}", {
        "language": "en-US",
        "append_to_response": "credits,keywords,release_dates,videos,external_ids",
    })
    detail.setdefault("id", movie_id)
    return trim_details(detail)


def ranked_ids(client: TmdbClient, path: str, params: dict, count: int, skip: set[int] | frozenset = frozenset(),
               workers: int = 8) -> list[int]:
    """Up to `count` film ids from a paged TMDB list (`path`), in TMDB's order.

    Ids in `skip`, duplicates and adult titles are left out. Pages are fetched in batches until there are
    enough ids or the list ends (TMDB serves at most MAX_PAGES pages). A page that fails after retries is
    skipped (its films are simply missing); a 401 stops the build.
    """
    ids: list[int] = []
    seen = set(skip)

    def take(results: list) -> None:
        for item in results:
            movie_id = item.get("id") if isinstance(item, dict) else None
            if isinstance(movie_id, int) and not isinstance(movie_id, bool) and movie_id > 0 \
                    and movie_id not in seen and not item.get("adult"):
                seen.add(movie_id)
                ids.append(movie_id)

    def page(number: int) -> list:
        try:
            return client.get(path, {**params, "page": number}).get("results") or []
        except AuthError:
            raise
        except Exception as exc:  # one missing page must not stop the build
            print(f"WARN: {path} page {number} failed ({type(exc).__name__}: {exc})")
            return []

    if count <= 0:
        return []
    first = client.get(path, {**params, "page": 1})
    total = max(1, min(int(first.get("total_pages") or 1), MAX_PAGES))
    take(first.get("results") or [])
    number = 2
    with ThreadPoolExecutor(max_workers=workers) as pool:
        while len(ids) < count and number <= total:
            batch = range(number, min(total, number + -(-(count - len(ids)) // PAGE_SIZE) - 1) + 1)
            for results in pool.map(page, batch):  # map keeps page order
                take(results)
            number = batch.stop
    return ids[:count]


def catalogue_ids(client: TmdbClient, count: int, skip: set[int], workers: int = 8) -> list[int]:
    """Ids for the extra catalogue: TMDB's top-rated films, topped up with its most-voted films.

    One TMDB list serves at most MAX_PAGES * PAGE_SIZE (10,000) films, and the Top 500 films are left out,
    so top rated alone falls short of `count`.
    """
    ids: list[int] = []
    seen = set(skip)
    for path, params in CATALOGUE_SOURCES:
        if len(ids) >= count:
            break
        more = ranked_ids(client, path, params, count - len(ids), seen, workers)
        ids.extend(more)
        seen.update(more)
    return ids[:count]


def split_extra(details: dict, chunk: int) -> tuple[dict, dict]:
    """Split the trimmed details of a catalogue film into its movie-data.js entry and its chunk entry."""
    entry = {"source": "tmdb", "chunk": chunk, **{field: details.get(field) for field in INDEX_FIELDS},
             "poster": details.get("posterPath", "")}
    rest = {k: v for k, v in details.items() if k not in INDEX_FIELDS and k not in ("posterPath", "backdropPath")}
    rest["backdrop"] = details.get("backdropPath", "")
    return entry, rest


def genre_names(client: TmdbClient) -> dict[str, str]:
    """TMDB genre id -> name, so the page can show genres for live search results. Empty on failure."""
    try:
        data = client.get("/genre/movie/list", {"language": "en-US"})
    except AuthError:
        raise
    except Exception as exc:
        print(f"WARN: genre list failed ({type(exc).__name__}: {exc})")
        return {}
    return {str(g["id"]): g["name"].strip() for g in data.get("genres") or []
            if isinstance(g, dict) and isinstance(g.get("id"), int) and isinstance(g.get("name"), str) and g["name"].strip()}


def config_js(token: str | None) -> str:
    """The page's config.js. The token is only included when it looks like a TMDB token."""
    config = {"tmdbToken": token} if token and TOKEN_RE.match(token) else {}
    return f"window.MR_CONFIG = {json.dumps(config)};\n"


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
        return self._cached_fetch(key, lambda: fetch_details(self.client, title, year, override))

    def _cached_fetch(self, key: str, fetch) -> dict | None:
        """Cached details for `key`, calling fetch() (which may return None for "no match") when stale or missing."""
        entry = self._cached_details(key)
        if entry is None:
            details = fetch()
            entry = {"schema": SCHEMA, "fetchedAt": time.time(), "details": details}
            (self.details_dir / f"{key}.json").write_text(json.dumps(entry, ensure_ascii=False), encoding="utf-8")
        return dict(entry["details"]) if entry["details"] else None

    def extra_film(self, movie_id: int) -> tuple[dict | None, list[str]]:
        """Trimmed details for one catalogue film (TMDB top rated), or None with a problem message."""
        if self.stop.is_set():
            raise AuthError("stopped after an earlier authentication failure")
        try:
            details = self._cached_fetch(f"movie-{movie_id}", lambda: fetch_movie(self.client, movie_id))
        except AuthError:
            self.stop.set()
            raise
        except Exception as exc:  # one failed film must not stop the build
            return None, [f"TMDB film {movie_id}: lookup failed ({type(exc).__name__}: {exc})"]
        if not details or not details.get("title"):
            return None, [f"TMDB film {movie_id}: no title"]
        return details, []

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
        details.pop("title", None)  # the CSV title is what Letterboxd shows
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
    parser.add_argument("--extra", type=int, default=0,
                        help=f"also add TMDB's N top-rated films (0 to {MAX_EXTRA}; default: 0)")
    parser.add_argument("--embed-token", action="store_true",
                        help="write the token into config.js so the page can search TMDB live (makes it public)")
    args = parser.parse_args()
    if not 0 <= args.extra <= MAX_EXTRA:
        parser.error(f"--extra must be between 0 and {MAX_EXTRA}")
    return args


def build_extra(builder: Builder, client: TmdbClient, count: int, known_ids: set[int],
                out_dir: Path) -> tuple[list[dict], list[str]]:
    """Fetch the extra catalogue, write data/details-<n>.json chunks and return the movie-data.js entries."""
    ids = catalogue_ids(client, count, set(known_ids))
    print(f"Fetching details for {len(ids)} TMDB catalogue films", flush=True)
    found: list[dict] = []
    problems: list[str] = []
    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        for done, (details, film_problems) in enumerate(pool.map(builder.extra_film, ids), 1):
            problems.extend(film_problems)
            if details:
                found.append(details)
            if done % 1000 == 0:
                print(f"Processed {done}/{len(ids)} TMDB films", flush=True)
    data_dir = out_dir / "data"
    data_dir.mkdir(parents=True, exist_ok=True)
    entries: list[dict] = []
    for start in range(0, len(found), CHUNK_SIZE):
        chunk = start // CHUNK_SIZE
        details_by_id = {}
        for details in found[start:start + CHUNK_SIZE]:
            entry, rest = split_extra(details, chunk)
            entries.append(entry)
            details_by_id[str(details["tmdbId"])] = rest
        text = json.dumps({"chunk": chunk, "films": details_by_id}, ensure_ascii=False, separators=(",", ":"))
        (data_dir / f"details-{chunk}.json").write_text(text, encoding="utf-8")
    return entries, problems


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
    extra: list[dict] = []
    genres: dict[str, str] = {}
    if client:
        try:
            genres = genre_names(client)
            if args.extra:
                known = {f["tmdbId"] for f in films if f["tmdbId"]}
                extra, extra_problems = build_extra(builder, client, args.extra, known, out_dir)
                problems.extend(extra_problems)
        except AuthError as exc:
            print(f"::error::{exc}")
            return 1
    (out_dir / "config.js").write_text(config_js(token if args.embed_token else None), encoding="utf-8")
    payload = {
        "source": "Letterboxd Top 500 CSV" + (" + TMDB metadata" if client else "") + (" + TMDB catalogue" if extra else ""),
        "tmdb": client is not None,
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "tmdbGenres": genres,
        "films": films + extra,
    }
    data_js = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    (out_dir / "movie-data.js").write_text(f"window.MOVIE_DATA = {data_js};\n", encoding="utf-8")

    for problem in problems:
        print(f"WARN: {problem}")
    posters = sum(1 for f in films if f["poster"])
    backdrops = sum(1 for f in films if f["backdrop"])
    matched = sum(1 for f in films if f["tmdbId"])
    print(f"Wrote {out_dir.name}/movie-data.js: {len(films)} films, {matched} TMDB matches, "
          f"{posters} local posters, {backdrops} backdrops, {len(extra)} extra TMDB films"
          f"{', live search on' if args.embed_token and token else ''}.")

    if client and posters < args.min_posters:
        print(f"::error::Only {posters} posters were downloaded (minimum {args.min_posters}). Not publishing a partial build.")
        return 1
    if client and args.extra and len(extra) < args.extra * 0.8:
        print(f"::error::Only {len(extra)} of {args.extra} extra TMDB films were fetched. Not publishing a partial build.")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
