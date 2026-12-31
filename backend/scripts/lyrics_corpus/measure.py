#!/usr/bin/env python3
"""Phase 0 lyrics measurement: LRCLIB-only vs sequential fallback.

Runs the hand-reviewable corpus against a configurable API base URL.
Requests are sequential, with a delay, and HTTP 429 honours Retry-After.

Does not apply NFD or accent stripping to Japanese or Korean text.
"""
from __future__ import annotations

import argparse
import json
import statistics
import sys
import time
import unicodedata
from pathlib import Path
from typing import Any, Optional
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

HERE = Path(__file__).resolve().parent
DEFAULT_CORPUS = HERE / "queries.json"
USER_AGENT = "Sinfonia (https://github.com/joaquimmulaza/sinfonia_)"
JA_KO_RANGES = (
    (0x3040, 0x30FF),  # kana
    (0x3400, 0x9FFF),  # CJK
    (0xAC00, 0xD7AF),  # Hangul syllables
    (0x1100, 0x11FF),  # Hangul jamo
)


def has_ja_or_ko(text: str) -> bool:
    for ch in text or "":
        code = ord(ch)
        if any(start <= code <= end for start, end in JA_KO_RANGES):
            return True
    return False


def fold_for_match(text: str) -> str:
    """Latin accent-insensitive fold. Japanese/Korean stay intact (no NFD strip)."""
    raw = (text or "").strip()
    if has_ja_or_ko(raw):
        return raw.casefold()
    decomposed = unicodedata.normalize("NFKD", raw)
    stripped = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return stripped.casefold()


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


def candidate_matches(candidate: dict, expected: dict) -> bool:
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


def pick_candidate(candidates: list[dict], expected: dict) -> Optional[dict]:
    for candidate in candidates:
        if candidate_matches(candidate, expected):
            return candidate
    return candidates[0] if candidates else None


def classify_error(status: int, payload: Any) -> str:
    if status == 429:
        return "rate_limited"
    if status in (502, 503, 504) or status == 0:
        return "error"
    if status == 404:
        return "no_lyrics"
    detail = ""
    if isinstance(payload, dict):
        detail = str(payload.get("detail") or "")
    if "timed out" in detail.lower() or "timeout" in detail.lower():
        return "timeout"
    return "error"


def measure_api(base_url: str, corpus: dict, delay: float, timeout: float) -> dict:
    base = base_url.rstrip("/")
    rows = []
    lrclib_hits = 0
    fallback_hits = 0
    source_wins: dict[str, int] = {}
    errors: dict[str, int] = {}
    latencies: list[float] = []

    for index, item in enumerate(corpus["queries"], start=1):
        query = item["query"]
        expected = item["expected"]
        print(f"[{index}/{len(corpus['queries'])}] {query}", flush=True)
        search_url = f"{base}/api/search?{urlencode({'q': query})}"
        status, payload, headers, search_s = get_with_retry(search_url, timeout)
        row: dict[str, Any] = {
            "id": item["id"],
            "query": query,
            "search_status": status,
            "search_s": round(search_s, 3),
        }
        if status != 200:
            kind = classify_error(status, payload)
            errors[kind] = errors.get(kind, 0) + 1
            row["error"] = kind
            rows.append(row)
            time.sleep(delay)
            continue

        candidates = payload.get("candidates") or []
        picked = pick_candidate(candidates, expected)
        if not picked:
            row["lrclib_hit"] = False
            row["fallback_hit"] = False
            row["error"] = "no_lyrics"
            errors["no_lyrics"] = errors.get("no_lyrics", 0) + 1
            rows.append(row)
            time.sleep(delay)
            continue

        lyrics_url = f"{base}/api/lyrics/{int(picked['id'])}"
        l_status, l_payload, l_headers, lyrics_s = get_with_retry(lyrics_url, timeout)
        total_s = search_s + lyrics_s
        latencies.append(total_s)
        row.update(
            {
                "picked_id": picked.get("id"),
                "picked_title": picked.get("title"),
                "picked_artist": picked.get("artist"),
                "lyrics_status": l_status,
                "lyrics_s": round(lyrics_s, 3),
                "total_s": round(total_s, 3),
            }
        )
        if l_status == 200 and isinstance(l_payload, dict) and l_payload.get("lyrics"):
            source = str(l_payload.get("source") or "unknown")
            row["source"] = source
            row["fallback_hit"] = True
            fallback_hits += 1
            source_wins[source] = source_wins.get(source, 0) + 1
            lrclib_only = source == "lrclib"
            row["lrclib_hit"] = lrclib_only
            if lrclib_only:
                lrclib_hits += 1
        else:
            kind = classify_error(l_status, l_payload)
            row["error"] = kind
            row["lrclib_hit"] = False
            row["fallback_hit"] = False
            errors[kind] = errors.get(kind, 0) + 1
        rows.append(row)
        time.sleep(delay)

    n = len(corpus["queries"])
    return {
        "mode": "api",
        "base_url": base,
        "n": n,
        "lrclib_only_hits": lrclib_hits,
        "lrclib_only_hit_rate": round(lrclib_hits / n, 4) if n else 0,
        "with_fallback_hits": fallback_hits,
        "with_fallback_hit_rate": round(fallback_hits / n, 4) if n else 0,
        "per_source_wins": source_wins,
        "latency_p50_s": None if not latencies else round(percentile(latencies, 0.50) or 0, 3),
        "latency_p95_s": None if not latencies else round(percentile(latencies, 0.95) or 0, 3),
        "errors": errors,
        "rows": rows,
    }


def measure_direct(corpus: dict, delay: float) -> dict:
    """Call LRCLIB, then each alternative source, from this machine."""
    sys.path.insert(0, str(HERE.parents[1]))
    import asyncio

    from app.services import lrclib
    from app import lyrics_resolver

    async def one(item: dict) -> dict:
        expected = item["expected"]
        artist = expected["artist"]
        title = expected["title"]
        duration = expected.get("duration_s")
        started = time.perf_counter()
        lrclib_hit = False
        source = None
        error = None
        try:
            found = await lrclib.search(f"{artist} {title}")
            match = None
            for candidate in found:
                if candidate_matches(
                    {"title": candidate.title, "artist": candidate.artist}, expected
                ):
                    match = candidate
                    break
            if match:
                track = await lrclib.get_track(match.id)
                resolved = lyrics_resolver._from_lrclib_track(track) if track else None
                if resolved and resolved.synced:
                    lrclib_hit = True
                    source = "lrclib"
        except Exception as exc:
            error = type(exc).__name__

        fallback_hit = lrclib_hit
        attempts = []
        if not lrclib_hit:
            report = await lyrics_resolver._try_fallback_sources(
                artist, title, duration, require_synced=True
            )
            attempts = [
                {"source": a.source, "outcome": a.outcome, "retry_after": a.retry_after}
                for a in report.attempts
            ]
            if report.lyrics:
                fallback_hit = True
                source = report.lyrics.source
            elif report.transient_failure:
                error = next(
                    (a.outcome for a in report.attempts if a.outcome in lyrics_resolver._TRANSIENT_OUTCOMES),
                    "error",
                )
            else:
                error = error or "no_lyrics"
        elapsed = time.perf_counter() - started
        return {
            "id": item["id"],
            "query": item["query"],
            "lrclib_hit": lrclib_hit,
            "fallback_hit": fallback_hit,
            "source": source,
            "error": error,
            "attempts": attempts,
            "total_s": round(elapsed, 3),
        }

    async def run() -> list[dict]:
        rows = []
        for index, item in enumerate(corpus["queries"], start=1):
            print(f"[direct {index}/{len(corpus['queries'])}] {item['query']}", flush=True)
            rows.append(await one(item))
            await asyncio.sleep(delay)
        return rows

    rows = asyncio.run(run())
    n = len(rows)
    lrclib_hits = sum(1 for r in rows if r["lrclib_hit"])
    fallback_hits = sum(1 for r in rows if r["fallback_hit"])
    source_wins: dict[str, int] = {}
    errors: dict[str, int] = {}
    latencies = [r["total_s"] for r in rows]
    for row in rows:
        if row.get("source"):
            source_wins[row["source"]] = source_wins.get(row["source"], 0) + 1
        if row.get("error") and not row.get("fallback_hit"):
            errors[row["error"]] = errors.get(row["error"], 0) + 1
    return {
        "mode": "direct",
        "n": n,
        "lrclib_only_hits": lrclib_hits,
        "lrclib_only_hit_rate": round(lrclib_hits / n, 4) if n else 0,
        "with_fallback_hits": fallback_hits,
        "with_fallback_hit_rate": round(fallback_hits / n, 4) if n else 0,
        "per_source_wins": source_wins,
        "latency_p50_s": None if not latencies else round(percentile(latencies, 0.50) or 0, 3),
        "latency_p95_s": None if not latencies else round(percentile(latencies, 0.95) or 0, 3),
        "errors": errors,
        "rows": rows,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Measure LRCLIB vs sequential lyrics fallback")
    parser.add_argument("--base-url", default="", help="Sinfonia API base URL, e.g. http://127.0.0.1:8000")
    parser.add_argument("--corpus", default=str(DEFAULT_CORPUS))
    parser.add_argument("--delay", type=float, default=1.0, help="Seconds between queries")
    parser.add_argument("--timeout", type=float, default=30.0)
    parser.add_argument("--direct", action="store_true", help="Also probe LRCLIB and fallbacks from this machine")
    parser.add_argument("--out", default="", help="Write the full JSON report here")
    args = parser.parse_args()

    corpus = json.loads(Path(args.corpus).read_text(encoding="utf-8"))
    reports = []
    if args.base_url:
        reports.append(measure_api(args.base_url, corpus, args.delay, args.timeout))
    if args.direct or not args.base_url:
        reports.append(measure_direct(corpus, args.delay))

    summary = []
    for report in reports:
        summary.append({k: v for k, v in report.items() if k != "rows"})
        print(json.dumps(summary[-1], ensure_ascii=False, indent=2))

    if args.out:
        Path(args.out).write_text(
            json.dumps({"reports": reports}, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
