#!/usr/bin/env python3
"""Measure the user-facing /api/search path against a lyrics corpus."""
from __future__ import annotations

import argparse
import json
import re
import statistics
import sys
import time
import unicodedata
from pathlib import Path
from typing import Any, Optional
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from app.services.search_normalize import _ALIAS_GROUPS  # noqa: E402

USER_AGENT = "Sinfonia (https://github.com/joaquimmulaza/sinfonia_)"
JA_KO_RANGES = (
    (0x3040, 0x30FF),
    (0x3400, 0x9FFF),
    (0xAC00, 0xD7AF),
    (0x1100, 0x11FF),
)
VERSION_MARKERS = (
    "remix", "live", "ao vivo", "acoustic", "acústico", "acustico",
    "cover", "karaoke", "instrumental", "sped up", "slowed",
    "english version", "versão inglês", "versao ingles", "nightcore",
)


def has_ja_or_ko(text: str) -> bool:
    for ch in text or "":
        code = ord(ch)
        if any(start <= code <= end for start, end in JA_KO_RANGES):
            return True
    return False


def fold_for_match(text: str) -> str:
    raw = (text or "").strip()
    if has_ja_or_ko(raw):
        return raw.casefold()
    decomposed = unicodedata.normalize("NFKD", raw)
    stripped = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return stripped.casefold()


_PUNCT = re.compile(r"[^\w\s]+", re.UNICODE)
# Catalogue spellings the strict matcher misses. Not generated romanizations.
_MATCH_ALIASES = tuple(
    group for group in _ALIAS_GROUPS if len(group) >= 2
) + (
    ("jay-z", "jay z", "jayz"),
    ("blackpink", "블랙핑크"),
)


def fold_alias(text: str) -> str:
    """Comparison key for the corpus matcher: punctuation becomes space."""
    folded = fold_for_match(text)
    folded = _PUNCT.sub(" ", folded)
    return re.sub(r"\s+", " ", folded).strip()


def contains_phrase(haystack: str, needle: str) -> bool:
    if not haystack or not needle:
        return False
    if has_ja_or_ko(needle) or has_ja_or_ko(haystack):
        return needle in haystack
    return re.search(rf"(^|\s){re.escape(needle)}($|\s)", haystack) is not None


def alias_forms(text: str) -> set[str]:
    folded = fold_alias(text)
    forms = {folded} if folded else set()
    for group in _MATCH_ALIASES:
        keys = [fold_alias(alias) for alias in group if fold_alias(alias)]
        if any(contains_phrase(folded, key) or key == folded for key in keys):
            forms.update(keys)
    return forms


def names_match(expected: str, got: str, *, allow_tokens: bool) -> bool:
    exp = fold_alias(expected)
    actual = fold_alias(got)
    if not exp:
        return allow_tokens
    if contains_phrase(actual, exp) or contains_phrase(exp, actual):
        return True
    for left in alias_forms(expected):
        if left and (contains_phrase(actual, left) or contains_phrase(left, actual)):
            return True
        for right in alias_forms(got):
            if left and right and (
                left == right or contains_phrase(right, left) or contains_phrase(left, right)
            ):
                return True
    if allow_tokens:
        return bool(set(exp.split()) & set(actual.split()))
    return False


def percentile(values: list[float], p: float) -> Optional[float]:
    if not values:
        return None
    ordered = sorted(values)
    if len(ordered) == 1:
        return ordered[0]
    rank = (len(ordered) - 1) * p
    low = int(rank)
    high = min(low + 1, len(ordered) - 1)
    weight = rank - low
    return ordered[low] * (1 - weight) + ordered[high] * weight


def request_json(url: str, timeout: float) -> tuple[int, Any, dict[str, str], float]:
    started = time.perf_counter()
    req = Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    try:
        with urlopen(req, timeout=timeout) as response:
            body = response.read()
            elapsed = time.perf_counter() - started
            headers = {k.lower(): v for k, v in response.headers.items()}
            payload = json.loads(body.decode("utf-8") or "null")
            return response.status, payload, headers, elapsed
    except HTTPError as exc:
        elapsed = time.perf_counter() - started
        headers = {k.lower(): v for k, v in exc.headers.items()} if exc.headers else {}
        raw = exc.read() if exc.fp else b""
        try:
            payload = json.loads(raw.decode("utf-8") or "null")
        except ValueError:
            payload = {"detail": raw.decode("utf-8", errors="replace")}
        return exc.code, payload, headers, elapsed
    except (URLError, TimeoutError, ValueError) as exc:
        elapsed = time.perf_counter() - started
        return 0, {"detail": str(exc)}, {}, elapsed


def honour_429(status: int, headers: dict[str, str], default_wait: float) -> bool:
    if status != 429:
        return False
    raw = headers.get("retry-after", "")
    try:
        wait = float(raw) if raw else default_wait
    except ValueError:
        wait = default_wait
    wait = max(wait, 0.5)
    print(f"  429: waiting {wait:.1f}s (Retry-After)", flush=True)
    time.sleep(wait)
    return True


def get_with_retry(url: str, timeout: float, retries: int = 3) -> tuple[int, Any, dict[str, str], float]:
    last = (0, {"detail": "no attempt"}, {}, 0.0)
    for _ in range(retries):
        last = request_json(url, timeout)
        if honour_429(last[0], last[2], default_wait=2.0):
            continue
        return last
    return last


def candidate_matches_legacy(candidate: dict, expected: dict) -> bool:
    """Strict matcher used in the first BEFORE/AFTER tables."""
    title = fold_for_match(str(candidate.get("title") or ""))
    artist = fold_for_match(str(candidate.get("artist") or ""))
    exp_title = fold_for_match(str(expected.get("title") or ""))
    exp_artist = fold_for_match(str(expected.get("artist") or ""))
    title_ok = bool(exp_title) and (exp_title in title or title in exp_title)
    artist_ok = (not exp_artist) or (exp_artist in artist or artist in exp_artist)
    if not artist_ok and exp_artist:
        exp_tokens = set(exp_artist.split())
        artist_ok = bool(exp_tokens & set(artist.split()))
    return title_ok and artist_ok


def candidate_matches(candidate: dict, expected: dict) -> bool:
    """Accept known aliases so a real hit is not scored as a miss."""
    title_ok = names_match(
        str(expected.get("title") or ""),
        str(candidate.get("title") or ""),
        allow_tokens=False,
    )
    artist_ok = names_match(
        str(expected.get("artist") or ""),
        str(candidate.get("artist") or ""),
        allow_tokens=True,
    )
    return title_ok and artist_ok


def version_markers_in(text: str) -> set[str]:
    folded = fold_for_match(text)
    return {marker for marker in VERSION_MARKERS if fold_for_match(marker) in folded}


def is_wrong_version(candidate: dict, expected: dict, query: str, matcher=candidate_matches) -> bool:
    if not matcher(candidate, expected):
        return True
    title = str(candidate.get("title") or "")
    asked = version_markers_in(query) | version_markers_in(str(expected.get("title") or ""))
    got = version_markers_in(title)
    extra = got - asked
    return bool(extra)


def problem_bucket(item: dict) -> str:
    tags = set(item.get("tags") or [])
    if "no_lrclib_lyrics" in tags:
        return "no_lrclib_lyrics"
    if "wrong_version" in tags or tags & {"remix", "live", "acoustic", "cover"}:
        return "wrong_version"
    if tags & {
        "natural", "lyrics_prefix", "feat", "order", "punctuation",
        "romanized", "romaji", "hangul", "kana", "kanji", "accentless",
    }:
        return "natural_language"
    return "clean"


def measure(base_url: str, corpus: dict, delay: float, timeout: float) -> dict:
    base = base_url.rstrip("/")
    rows = []
    latencies: list[float] = []
    upstreams: list[int] = []
    found = 0
    top1 = 0
    found_legacy = 0
    top1_legacy = 0
    zero = 0
    false_nf = 0
    errors = 0
    buckets: dict[str, dict[str, int]] = {}
    buckets_legacy: dict[str, dict[str, int]] = {}
    metadata_hits = 0
    metadata_found = 0
    metadata_found_legacy = 0
    unavailable = 0
    failure_types: dict[str, int] = {}

    queries = corpus["queries"]
    for index, item in enumerate(queries, start=1):
        query = item["query"]
        expected = item["expected"]
        bucket = problem_bucket(item)
        buckets.setdefault(bucket, {"n": 0, "found": 0, "top1": 0, "zero": 0, "false_nf": 0})
        buckets_legacy.setdefault(bucket, {"n": 0, "found": 0, "top1": 0, "zero": 0, "false_nf": 0})
        buckets[bucket]["n"] += 1
        buckets_legacy[bucket]["n"] += 1
        print(f"[{index}/{len(queries)}] {query}", flush=True)
        url = f"{base}/api/search?{urlencode({'q': query})}"
        status, payload, headers, elapsed = get_with_retry(url, timeout)
        latencies.append(elapsed)
        upstream_raw = headers.get("x-search-upstream-requests")
        try:
            upstream = int(upstream_raw) if upstream_raw is not None else (1 if status == 200 else 0)
        except ValueError:
            upstream = 1 if status == 200 else 0
        upstreams.append(upstream)
        row: dict[str, Any] = {
            "id": item["id"],
            "query": query,
            "bucket": bucket,
            "status": status,
            "search_s": round(elapsed, 3),
            "upstream": upstream,
        }
        if status != 200:
            errors += 1
            row["error"] = status
            rows.append(row)
            time.sleep(delay)
            continue
        candidates = payload.get("candidates") or []
        row["n_candidates"] = len(candidates)
        row["search_status"] = payload.get("status")
        row["metadata"] = headers.get("x-search-metadata") or "none"
        row["failure"] = headers.get("x-search-failure") or "none"
        row["top"] = None
        if candidates:
            top = candidates[0]
            row["top"] = {
                "id": top.get("id"),
                "title": top.get("title"),
                "artist": top.get("artist"),
                "has_lyrics": top.get("has_lyrics", True),
            }
        row["candidates"] = [
            {"id": c.get("id"), "title": c.get("title"), "artist": c.get("artist")}
            for c in candidates
        ]
        match = next((c for c in candidates if candidate_matches(c, expected)), None)
        match_legacy = next((c for c in candidates if candidate_matches_legacy(c, expected)), None)
        row["found"] = bool(match)
        row["found_legacy"] = bool(match_legacy)
        row["top1"] = bool(candidates) and candidate_matches(candidates[0], expected) and not is_wrong_version(candidates[0], expected, query)
        row["top1_legacy"] = (
            bool(candidates)
            and candidate_matches_legacy(candidates[0], expected)
            and not is_wrong_version(candidates[0], expected, query, matcher=candidate_matches_legacy)
        )
        row["zero"] = len(candidates) == 0
        failure = str(row.get("failure") or "none")
        failure_types[failure] = failure_types.get(failure, 0) + 1
        row["unavailable"] = payload.get("status") == "unavailable" or failure not in {"none", "not_found", ""}
        # Empty because a provider failed is not a false not-found.
        row["false_nf"] = bool(row["zero"] and not row["unavailable"])
        if row.get("metadata") == "musicbrainz":
            metadata_hits += 1
            if row["found"]:
                metadata_found += 1
            if row["found_legacy"]:
                metadata_found_legacy += 1
        if row["found"]:
            found += 1
            buckets[bucket]["found"] += 1
        if row["found_legacy"]:
            found_legacy += 1
            buckets_legacy[bucket]["found"] += 1
        if row["top1"]:
            top1 += 1
            buckets[bucket]["top1"] += 1
        if row["top1_legacy"]:
            top1_legacy += 1
            buckets_legacy[bucket]["top1"] += 1
        if row["unavailable"]:
            unavailable += 1
        if row["zero"]:
            zero += 1
            buckets[bucket]["zero"] += 1
            buckets_legacy[bucket]["zero"] += 1
            if row["false_nf"]:
                false_nf += 1
                buckets[bucket]["false_nf"] += 1
                buckets_legacy[bucket]["false_nf"] += 1
        rows.append(row)
        time.sleep(delay)

    n = len(queries)
    return {
        "base_url": base,
        "n": n,
        "found_correct": found,
        "found_correct_rate": round(found / n, 4) if n else 0,
        "found_correct_legacy": found_legacy,
        "found_correct_legacy_rate": round(found_legacy / n, 4) if n else 0,
        "correct_version_at_1": top1,
        "correct_version_at_1_rate": round(top1 / n, 4) if n else 0,
        "correct_version_at_1_legacy": top1_legacy,
        "correct_version_at_1_legacy_rate": round(top1_legacy / n, 4) if n else 0,
        "zero_result": zero,
        "zero_result_rate": round(zero / n, 4) if n else 0,
        "false_not_found": false_nf,
        "unavailable": unavailable,
        "failure_types": failure_types,
        "errors": errors,
        "latency_p50_s": None if not latencies else round(percentile(latencies, 0.50) or 0, 3),
        "latency_p95_s": None if not latencies else round(percentile(latencies, 0.95) or 0, 3),
        "latency_mean_s": None if not latencies else round(statistics.mean(latencies), 3),
        "upstream_mean": None if not upstreams else round(statistics.mean(upstreams), 3),
        "upstream_p50": None if not upstreams else percentile([float(x) for x in upstreams], 0.50),
        "buckets": buckets,
        "buckets_legacy": buckets_legacy,
        "musicbrainz_queries": metadata_hits,
        "musicbrainz_found_correct": metadata_found,
        "musicbrainz_found_correct_legacy": metadata_found_legacy,
        "rows": rows,
    }


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", required=True)
    parser.add_argument("--corpus", required=True)
    parser.add_argument("--delay", type=float, default=0.35)
    parser.add_argument("--timeout", type=float, default=30.0)
    parser.add_argument("--out", required=True)
    args = parser.parse_args()
    corpus = json.loads(Path(args.corpus).read_text(encoding="utf-8"))
    report = measure(args.base_url, corpus, args.delay, args.timeout)
    summary = {k: v for k, v in report.items() if k != "rows"}
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    Path(args.out).write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
