"""Web Push (VAPID) via pywebpush."""
from __future__ import annotations

import json
import logging
import os
from dataclasses import dataclass
from typing import Any, Optional
from urllib.parse import quote

from pywebpush import WebPushException, webpush

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class PushPayload:
    title: str
    body: str
    url: str
    icon: Optional[str] = None
    tag: Optional[str] = None


def vapid_public_key() -> Optional[str]:
    key = os.getenv("VAPID_PUBLIC_KEY", "").strip()
    return key or None


def push_configured() -> bool:
    return bool(
        vapid_public_key()
        and os.getenv("VAPID_PRIVATE_KEY", "").strip()
        and os.getenv("VAPID_SUBJECT", "").strip()
    )


def _vapid_claims() -> dict[str, str]:
    subject = os.getenv("VAPID_SUBJECT", "mailto:admin@sinfonia.app").strip()
    return {"sub": subject}


def frontend_url() -> str:
    return os.getenv("FRONTEND_URL", "https://sinfonia-six.vercel.app").rstrip("/")


def build_song_url(
    *,
    lrclib_id: Optional[int],
    language: str,
    progress_ms: int,
    artist: str,
    title: str,
) -> str:
    base = frontend_url()
    lang = quote(language, safe="")
    if lrclib_id:
        progress_sec = max(0, int(progress_ms // 1000))
        return f"{base}/?song={int(lrclib_id)}&lang={lang}&t={progress_sec}"
    q = quote(f"{artist} {title}".strip(), safe="")
    return f"{base}/?q={q}&lang={lang}"


def payload_to_dict(payload: PushPayload) -> dict[str, Any]:
    data = {
        "title": payload.title,
        "body": payload.body,
        "url": payload.url,
    }
    if payload.icon:
        data["icon"] = payload.icon
    if payload.tag:
        data["tag"] = payload.tag
    return data


def send_web_push(
    *,
    endpoint: str,
    p256dh: str,
    auth: str,
    payload: PushPayload,
) -> tuple[bool, Optional[int]]:
    """Send one push notification. Returns (ok, http_status_if_failed)."""
    if not push_configured():
        return False, None
    subscription = {
        "endpoint": endpoint,
        "keys": {"p256dh": p256dh, "auth": auth},
    }
    private_key = os.getenv("VAPID_PRIVATE_KEY", "").strip()
    try:
        webpush(
            subscription_info=subscription,
            data=json.dumps(payload_to_dict(payload), ensure_ascii=False),
            vapid_private_key=private_key,
            vapid_claims=_vapid_claims(),
        )
        return True, None
    except WebPushException as exc:
        status = None
        if exc.response is not None:
            status = exc.response.status_code
        logger.warning("Web push failed (%s): %s", status, exc.message or exc)
        return False, status
    except Exception:
        logger.exception("Web push error")
        return False, None


def default_body(*, has_lrclib: bool, meaning_preview: Optional[str]) -> str:
    if meaning_preview:
        teaser = meaning_preview.strip()
        if len(teaser) > 140:
            teaser = teaser[:137].rstrip() + "…"
        return teaser
    if has_lrclib:
        return "Letra sincronizada + significado prontos no Sinfonia"
    return "Toca para ver a letra e o significado no Sinfonia"