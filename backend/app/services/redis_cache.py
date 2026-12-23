"""L1 cache and per-IP rate limiting via Upstash Redis REST (httpx only).

When no Upstash/Vercel KV REST credentials are set, or Redis is down,
every call is a no-op: reads miss, writes are skipped, and rate limiting allows traffic.
"""
from __future__ import annotations

import json
import logging
import os
from typing import Any, Optional

import httpx

logger = logging.getLogger(__name__)

TIMEOUT_SECONDS = 2.0
NEGATIVE_TTL_SECONDS = 15 * 60
DEFAULT_LYRICS_TTL = 24 * 60 * 60
DEFAULT_ANALYSIS_TTL = 7 * 24 * 60 * 60

RATE_LIMIT_PREFIX = "sinfonia:rl:gemini:"
NEGATIVE_PREFIX = "sinfonia:neg:"


def _env_nonempty(*names: str) -> str:
    """Return the first non-empty env var (ignoring whitespace-only values)."""
    for name in names:
        value = os.getenv(name, "").strip()
        if value:
            return value
    return ""


def _settings() -> Optional[tuple[str, str]]:
    url = _env_nonempty("UPSTASH_REDIS_REST_URL", "KV_REST_API_URL").rstrip("/")
    token = _env_nonempty("UPSTASH_REDIS_REST_TOKEN", "KV_REST_API_TOKEN")
    if not url.startswith("https://") or not token:
        return None
    return url, token


def rate_limit_max() -> int:
    try:
        return max(1, int(os.getenv("GEMINI_RATE_LIMIT_MAX", "30")))
    except ValueError:
        return 30


def rate_limit_window_seconds() -> int:
    try:
        return max(1, int(os.getenv("GEMINI_RATE_LIMIT_WINDOW_SECONDS", "60")))
    except ValueError:
        return 60


def configured() -> bool:
    return _settings() is not None


async def _command(*args: str) -> Optional[Any]:
    config = _settings()
    if not config:
        return None
    url, token = config
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT_SECONDS) as client:
            response = await client.post(
                url,
                headers={"Authorization": f"Bearer {token}"},
                json=list(args),
            )
            response.raise_for_status()
            body = response.json()
    except (httpx.HTTPError, ValueError, TypeError) as exc:
        logger.warning("Upstash Redis request failed: %s", type(exc).__name__)
        return None
    if isinstance(body, dict) and body.get("error"):
        logger.warning("Upstash Redis error: %s", body.get("error"))
        return None
    return body.get("result") if isinstance(body, dict) else body


async def get_json(key: str) -> Optional[Any]:
    raw = await _command("GET", key)
    if raw is None:
        return None
    if isinstance(raw, str):
        try:
            return json.loads(raw)
        except json.JSONDecodeError:
            return None
    return raw


async def set_json(key: str, value: Any, ttl_seconds: int) -> None:
    payload = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    await _command("SET", key, payload, "EX", str(int(ttl_seconds)))


async def set_string(key: str, value: str, ttl_seconds: int) -> None:
    await _command("SET", key, value, "EX", str(int(ttl_seconds)))


async def get_string(key: str) -> Optional[str]:
    raw = await _command("GET", key)
    if raw is None:
        return None
    if isinstance(raw, str):
        return raw
    return str(raw)


async def set_negative(key: str) -> None:
    await set_json(f"{NEGATIVE_PREFIX}{key}", {"miss": True}, NEGATIVE_TTL_SECONDS)


async def is_negative(key: str) -> bool:
    hit = await get_json(f"{NEGATIVE_PREFIX}{key}")
    return bool(hit)


async def check_rate_limit(client_ip: str) -> tuple[bool, int]:
    """Return (allowed, retry_after_seconds). Allows all traffic when Redis is unavailable."""
    if not client_ip:
        client_ip = "unknown"
    window = rate_limit_window_seconds()
    limit = rate_limit_max()
    redis_key = f"{RATE_LIMIT_PREFIX}{client_ip}"
    count = await _command("INCR", redis_key)
    if count is None:
        return True, 0
    if count == 1:
        await _command("EXPIRE", redis_key, str(window))
    if count <= limit:
        return True, 0
    ttl = await _command("TTL", redis_key)
    try:
        retry = int(ttl) if ttl is not None and int(ttl) > 0 else window
    except (TypeError, ValueError):
        retry = window
    return False, retry


def lyrics_key(track_key: str) -> str:
    return f"sinfonia:lyrics:{track_key}"


def lrclib_track_key(lrclib_id: int) -> str:
    """Maps an LRCLIB track id to the canonical track_key used for lyrics L1."""
    return f"sinfonia:lrclib:{int(lrclib_id)}"


def analysis_translation_key(track_key: str, lang: str) -> str:
    return f"sinfonia:analysis:tr:{track_key}:{lang}"


def analysis_meaning_key(track_key: str, lang: str) -> str:
    return f"sinfonia:analysis:mn:{track_key}:{lang}"


def analysis_full_key(track_key: str, lang: str) -> str:
    return f"sinfonia:analysis:full:{track_key}:{lang}"