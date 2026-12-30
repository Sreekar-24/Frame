"""Unit tests for scripts/build_movie_data.py. Run with: python -m unittest discover -s tests -v"""
from __future__ import annotations

import json
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import build_movie_data as b  # noqa: E402


class HelperTests(unittest.TestCase):
    def test_names_filters_jobs_dedupes_and_caps(self):
        crew = [{"name": "A", "job": "Screenplay"}, {"name": "A", "job": "Writer"}, {"name": " ", "job": "Writer"},
                {"name": "B", "job": "Director"}] + [{"name": f"W{i}", "job": "Story"} for i in range(10)]
        names = b._names(crew, b.WRITER_JOBS)
        self.assertEqual(names[0], "A")
        self.assertNotIn("B", names)
        self.assertEqual(len(names), b.CREW_LIMIT)

    def test_certification_uses_first_valid_us_rating(self):
        data = {"results": [
            {"iso_3166_1": "GB", "release_dates": [{"certification": "15"}]},
            {"iso_3166_1": "US", "release_dates": [{"certification": ""}, {"certification": "<script>"}, {"certification": "PG-13"}]},
        ]}
        self.assertEqual(b._certification(data), "PG-13")
        self.assertEqual(b._certification({}), "")

    def test_trailer_prefers_official_english_and_validates_key(self):
        videos = {"results": [
            {"site": "YouTube", "type": "Trailer", "key": "bad key!", "official": True, "iso_639_1": "en"},
            {"site": "Vimeo", "type": "Trailer", "key": "abcdefghijk"},
            {"site": "YouTube", "type": "Teaser", "key": "teaserteasr"},
            {"site": "YouTube", "type": "Trailer", "key": "unofficial1", "official": False, "iso_639_1": "en"},
            {"site": "YouTube", "type": "Trailer", "key": "officialjp1", "official": True, "iso_639_1": "ja"},
            {"site": "YouTube", "type": "Trailer", "key": "officialen1", "official": True, "iso_639_1": "en"},
        ]}
        self.assertEqual(b._trailer(videos), "https://www.youtube.com/watch?v=officialen1")
        self.assertEqual(b._trailer({}), "")

    def test_normalize_and_choose_result(self):
        self.assertEqual(b.normalize("Amélie & the Colour"), "amelieandthecolor")
        results = [
            {"id": 1, "title": "Harakiri", "release_date": "2011-05-19", "poster_path": "/a.jpg"},
            {"id": 2, "title": "Harakiri", "original_title": "切腹", "release_date": "1962-09-16"},
        ]
        self.assertEqual(b.choose_result(results, "Harakiri", "1962")["id"], 2)
        self.assertIsNone(b.choose_result([{"id": 3, "title": "Something Else", "release_date": "1962"}], "Harakiri", "1962"))

    def test_letterboxd_slug_and_cache_key(self):
        self.assertEqual(b.letterboxd_slug("https://letterboxd.com/film/seven-samurai/"), "seven-samurai")
        self.assertEqual(b.letterboxd_slug("https://letterboxd.com/user/list/"), "")
        self.assertNotEqual(b.cache_key("Harakiri", "1962"), b.cache_key("Harakiri", "1962", 14537))
        self.assertEqual(b.cache_key("Harakiri", "1962"), b.cache_key("harakiri!", "1962"))

    def test_image_extension(self):
        self.assertEqual(b.image_extension(b"\xff\xd8\xff\xe0rest"), ".jpg")
        self.assertEqual(b.image_extension(b"\x89PNG\r\n\x1a\nrest"), ".png")
        self.assertEqual(b.image_extension(b"RIFF\x00\x00\x00\x00WEBPrest"), ".webp")
        self.assertEqual(b.image_extension(b"<html>"), "")


SAMPLE_DETAIL = {
    "id": 14537, "imdb_id": "tt0056058", "title": "Harakiri", "original_title": "切腹",
    "overview": "A samurai...", "tagline": "", "release_date": "1962-09-16", "runtime": 133,
    "genres": [{"name": "Drama"}, {"name": "History"}, {}],
    "spoken_languages": [{"iso_639_1": "ja", "english_name": "Japanese", "name": "日本語"}],
    "original_language": "ja", "production_countries": [{"name": "Japan"}],
    "vote_average": 8.567, "vote_count": 1200, "belongs_to_collection": None,
    "poster_path": "/abc_DEF-1.jpg", "backdrop_path": "../../etc/passwd",
    "credits": {"cast": [{"name": "Tatsuya Nakadai", "character": "Hanshiro"}, {"name": "", "character": "x"}],
                "crew": [{"name": "Masaki Kobayashi", "job": "Director"}, {"name": "Toru Takemitsu", "job": "Original Music Composer"}]},
    "keywords": {"keywords": [{"name": "samurai"}, {"name": "revenge"}]},
    "release_dates": {"results": []}, "videos": {"results": []},
}


class TrimDetailsTests(unittest.TestCase):
    def test_trim_details_maps_and_validates(self):
        d = b.trim_details(SAMPLE_DETAIL)
        self.assertEqual(d["tmdbId"], 14537)
        self.assertEqual(d["tmdbUrl"], "https://www.themoviedb.org/movie/14537")
        self.assertEqual(d["imdbId"], "tt0056058")
        self.assertEqual(d["genres"], ["Drama", "History"])
        self.assertEqual(d["originalLanguage"], "Japanese")
        self.assertEqual(d["directors"], ["Masaki Kobayashi"])
        self.assertEqual(d["composers"], ["Toru Takemitsu"])
        self.assertEqual(d["cast"], [{"name": "Tatsuya Nakadai", "character": "Hanshiro"}])
        self.assertEqual(d["rating"], 8.6)
        self.assertEqual(d["collection"], "")
        self.assertEqual(d["posterPath"], "/abc_DEF-1.jpg")
        self.assertEqual(d["backdropPath"], "", "path traversal must be rejected")

    def test_trim_details_has_every_site_field(self):
        d = b.trim_details(SAMPLE_DETAIL)
        # title is only used for TMDB catalogue films; build_film drops it for the Letterboxd Top 500.
        self.assertEqual(set(b.EMPTY_DETAILS) | {"title", "posterPath", "backdropPath"}, set(d))

    def test_trim_details_rejects_bad_imdb_id_and_falls_back_to_external_ids(self):
        self.assertEqual(b.trim_details({**SAMPLE_DETAIL, "imdb_id": "javascript:x"})["imdbId"], "")
        self.assertEqual(b.trim_details({**SAMPLE_DETAIL, "imdb_id": None, "external_ids": {"imdb_id": "tt1234567"}})["imdbId"], "tt1234567")


ROWS = [
    {"Rank": "1", "Title": "Harakiri", "Year": "1962", "Letterboxd URL": "https://letterboxd.com/film/harakiri/"},
    {"Rank": "2", "Title": "Seven Samurai", "Year": "1954", "Letterboxd URL": "https://letterboxd.com/film/seven-samurai/"},
]


class OverrideTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / "tmdb-overrides.json"
        patcher = mock.patch.object(b, "OVERRIDES_PATH", self.path)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.addCleanup(self.tmp.cleanup)

    def write(self, data):
        self.path.write_text(json.dumps(data), encoding="utf-8")

    def test_missing_file_means_no_overrides(self):
        self.assertEqual(b.read_overrides(ROWS), {})

    def test_valid_override_and_comment_keys(self):
        self.write({"_comment": "ignored", "harakiri": {"tmdbId": 14537, "year": "1962"}})
        self.assertEqual(b.read_overrides(ROWS), {"harakiri": 14537})

    def test_year_mismatch_stops_the_build(self):
        self.write({"harakiri": {"tmdbId": 14537, "year": "1963"}})
        with self.assertRaises(SystemExit):
            b.read_overrides(ROWS)

    def test_invalid_ids_stop_the_build(self):
        for bad in (0, -1, "14537", True, None):
            self.write({"harakiri": {"tmdbId": bad, "year": "1962"}})
            with self.subTest(bad=bad), self.assertRaises(SystemExit):
                b.read_overrides(ROWS)

    def test_unknown_slug_is_ignored(self):
        self.write({"not-in-csv": {"tmdbId": 1, "year": "2000"}})
        with mock.patch("builtins.print"):
            self.assertEqual(b.read_overrides(ROWS), {})

    def test_repository_overrides_file_is_valid(self):
        """The committed tmdb-overrides.json must load against the committed CSV."""
        repo_overrides = Path(__file__).resolve().parents[1] / "tmdb-overrides.json"
        with mock.patch.object(b, "OVERRIDES_PATH", repo_overrides), mock.patch("builtins.print"):
            overrides = b.read_overrides(b.read_rows())
        self.assertTrue(all(isinstance(v, int) and v > 0 for v in overrides.values()))


class DetailsCacheTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        root = Path(self.tmp.name)
        self.builder = b.Builder(client=object(), cache_dir=root / "cache", out_dir=root / "out", max_age_days=30)
        self.key = b.cache_key("Harakiri", "1962")
        self.path = self.builder.details_dir / f"{self.key}.json"
        self.fresh = b.trim_details(SAMPLE_DETAIL)

    def seed(self, schema, age_seconds=0, details="fresh"):
        entry = {"schema": schema, "fetchedAt": time.time() - age_seconds,
                 "details": self.fresh if details == "fresh" else details}
        self.path.write_text(json.dumps(entry), encoding="utf-8")

    def details(self):
        with mock.patch.object(b, "fetch_details", return_value=self.fresh) as fetch:
            result = self.builder._details(self.key, "Harakiri", "1962", None)
        return result, fetch.call_count

    def test_current_schema_cache_hit_skips_tmdb(self):
        self.seed(b.SCHEMA)
        result, calls = self.details()
        self.assertEqual(calls, 0)
        self.assertEqual(result["tmdbId"], 14537)

    def test_old_schema_is_refetched_and_rewritten(self):
        self.seed(b.SCHEMA - 1)
        _, calls = self.details()
        self.assertEqual(calls, 1)
        self.assertEqual(json.loads(self.path.read_text(encoding="utf-8"))["schema"], b.SCHEMA)

    def test_stale_entry_is_refetched(self):
        self.seed(b.SCHEMA, age_seconds=31 * 86400)
        self.assertEqual(self.details()[1], 1)

    def test_corrupt_cache_is_refetched(self):
        self.path.write_text("{oops", encoding="utf-8")
        self.assertEqual(self.details()[1], 1)

    def test_cached_no_match_returns_none(self):
        self.seed(b.SCHEMA, details=None)
        result, calls = self.details()
        self.assertIsNone(result)
        self.assertEqual(calls, 0)

    def test_returned_details_are_a_copy(self):
        self.seed(b.SCHEMA)
        first, _ = self.details()
        first.pop("posterPath")
        second, _ = self.details()
        self.assertIn("posterPath", second)

    def test_list_only_build_uses_empty_details(self):
        builder = b.Builder(None, Path(self.tmp.name) / "c2", Path(self.tmp.name) / "o2", 30)
        film, problems = builder.build_film(ROWS[0])
        self.assertEqual(problems, [])
        self.assertEqual(film["rank"], 1)
        self.assertEqual(film["poster"], "")
        self.assertIsNone(film["tmdbId"])


class ExtraCatalogueTests(unittest.TestCase):
    def test_split_extra_keeps_index_fields_and_moves_the_rest(self):
        details = b.trim_details(SAMPLE_DETAIL)
        entry, rest = b.split_extra(details, 3)
        self.assertEqual(entry["source"], "tmdb")
        self.assertEqual(entry["chunk"], 3)
        self.assertEqual(set(entry), {"source", "chunk", "poster", *b.INDEX_FIELDS})
        self.assertEqual(entry["poster"], details["posterPath"])
        self.assertEqual(rest["backdrop"], details["backdropPath"])
        self.assertFalse(set(rest) & set(b.INDEX_FIELDS))
        self.assertNotIn("posterPath", rest)
        self.assertNotIn("backdropPath", rest)

    def test_config_js_only_embeds_a_valid_token(self):
        token = "eyJhbGciOiJIUzI1NiJ9.abc-DEF_123"
        self.assertEqual(b.config_js(token), f'window.MR_CONFIG = {{"tmdbToken": "{token}"}};\n')
        for bad in (None, "", "short", 'x" ; alert(1) //aaaaaaaaaaaaaaaa'):
            self.assertEqual(b.config_js(bad), "window.MR_CONFIG = {};\n")

    def test_genre_names_validates_and_survives_errors(self):
        client = mock.Mock()
        client.get.return_value = {"genres": [{"id": 28, "name": " Action "}, {"id": "x", "name": "Bad"},
                                              {"id": 12, "name": ""}, "junk"]}
        self.assertEqual(b.genre_names(client), {"28": "Action"})
        client.get.side_effect = OSError("down")
        with mock.patch("builtins.print"):
            self.assertEqual(b.genre_names(client), {})
        client.get.side_effect = b.AuthError("401")
        with self.assertRaises(b.AuthError):
            b.genre_names(client)

    def test_ranked_ids_orders_dedupes_skips_and_survives_failed_pages(self):
        def get(path, params):
            page = params["page"]
            if page == 3:
                raise OSError("timeout")
            results = [{"id": page * 100 + i} for i in range(b.PAGE_SIZE)]
            if page == 2:
                results[0] = {"id": 100}  # duplicate of page 1
                results[1] = {"id": 7, "adult": True}
                results[2] = {"id": True}
            return {"total_pages": 900, "results": results}

        client = mock.Mock()
        client.get.side_effect = get
        with mock.patch("builtins.print"):
            ids = b.ranked_ids(client, "/movie/top_rated", {}, 4 * b.PAGE_SIZE, skip={101}, workers=2)
        self.assertEqual(ids[:3], [100, 102, 103])  # 101 skipped
        self.assertNotIn(101, ids)
        self.assertNotIn(7, ids)
        self.assertEqual(len(ids), len(set(ids)))
        self.assertFalse(any(300 <= i < 400 for i in ids))
        # Skipped, duplicate and failed entries are made up from later pages until the count is reached.
        self.assertEqual(len(ids), 4 * b.PAGE_SIZE)
        pages = [call.args[1]["page"] for call in client.get.call_args_list]
        self.assertEqual(sorted(pages), list(range(1, max(pages) + 1)))
        self.assertLessEqual(max(pages), 7)

    def test_ranked_ids_stops_at_the_end_of_the_list(self):
        client = mock.Mock()
        client.get.side_effect = lambda path, params: {
            "total_pages": 2, "results": [{"id": params["page"] * 100 + i} for i in range(b.PAGE_SIZE)]}
        ids = b.ranked_ids(client, "/x", {}, 1000, workers=2)
        self.assertEqual(len(ids), 2 * b.PAGE_SIZE)
        self.assertEqual(client.get.call_count, 2)
        self.assertEqual(b.ranked_ids(client, "/x", {}, 0), [])

    def test_catalogue_ids_tops_up_top_rated_with_most_voted(self):
        top_rated, voted = b.CATALOGUE_SOURCES[0][0], b.CATALOGUE_SOURCES[1][0]

        def get(path, params):
            page = params["page"]
            if path == top_rated:  # a short list: 2 pages, ids 1..40
                return {"total_pages": 2, "results": [{"id": (page - 1) * b.PAGE_SIZE + i + 1} for i in range(b.PAGE_SIZE)]}
            # most voted overlaps with top rated (ids 31..) before new ids (1000+)
            start = 31 if page == 1 else 1000 + page * b.PAGE_SIZE
            return {"total_pages": 500, "results": [{"id": start + i} for i in range(b.PAGE_SIZE)]}

        client = mock.Mock()
        client.get.side_effect = get
        ids = b.catalogue_ids(client, 60, skip={1, 2}, workers=2)
        self.assertEqual(len(ids), 60)
        self.assertEqual(len(ids), len(set(ids)))
        self.assertEqual(ids[:38], list(range(3, 41)))  # top rated first, Top 500 ids skipped
        self.assertTrue(all(i >= 41 for i in ids[38:]))
        self.assertTrue(any(call.args[0] == voted for call in client.get.call_args_list))
        self.assertEqual(b.CATALOGUE_SOURCES[1][1]["sort_by"], "vote_count.desc")

        client.get.reset_mock()
        self.assertEqual(len(b.catalogue_ids(client, 30, skip=set(), workers=2)), 30)
        self.assertFalse(any(call.args[0] == voted for call in client.get.call_args_list))


if __name__ == "__main__":
    unittest.main()
