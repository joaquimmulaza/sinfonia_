"""Success measurement: daily sums in Supabase, with no account, no id and no IP.

The phone decides what to count (frontend/src/lib/metrics.js); this only checks each event against the
fixed list below and adds +1 to the row (day, event, values). Nothing about a person is stored, and this
module writes no logs, so the request's address goes nowhere. Design: docs/medicao/README.md.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Iterable, Optional

import httpx

from app.services.cache_store import _headers, make_client, supabase_settings

MAX_EVENTS = 20
INCREMENT_FUNCTION = "metric_increment"

# The same list as the app's. Anything else is dropped.
EVENTS: dict[str, dict[str, tuple[str, ...]]] = {
    "primeira_visita": {"origem": ("direto", "convite", "musica", "partilha"), "instalada": ("sim", "nao")},
    "dia_ativo": {"semana": ("0", "1", "2", "3+")},
    "semana_ativa": {},
    "regresso": {"semana": ("1", "2"), "instalada": ("sim", "nao")},
    "musica_pedida": {"como": ("nome", "link", "ficheiro")},
    "letra_mostrada": {
        "como": ("nome", "link", "ficheiro", "desafio", "partilha"),
        "espera": ("ate5", "5a15", "15a30", "mais30"),
    },
    "musica_nao_encontrada": {
        "como": ("nome", "link", "ficheiro"),
        "motivo": ("nao_reconhecida", "sem_resultados", "erro", "limite"),
    },
    "musica_percebida": {"como": ("leitura", "desafio"), "primeira_da_semana": ("sim", "nao")},
    "desafio_feito": {"nivel": ("ouvi", "percebi", "domino"), "origem": ("musica", "convite", "semana")},
    "cartao_partilhado": {
        "tipo": ("verso", "resultado"),
        "formato": ("story", "feed"),
        "acao": ("partilhar", "descarregar"),
    },
    "convite_criado": {"tipo": ("desafio", "encontro")},
    "convite_aberto": {"tipo": ("desafio", "encontro")},
    "convite_feito": {"tipo": ("desafio", "encontro")},
    "expressao_revista": {"certa": ("sim", "nao")},
}


def props_key(name: Any, props: Any) -> Optional[str]:
    """The row's values as 'key=value;key=value' (sorted), or None when the event is not on the list."""
    if not isinstance(name, str) or name not in EVENTS:
        return None
    if props is None:
        props = {}
    if not isinstance(props, dict):
        return None
    allowed = EVENTS[name]
    parts = []
    for key, value in props.items():
        if key not in allowed or not isinstance(value, str) or value not in allowed[key]:
            return None
        parts.append(f"{key}={value}")
    return ";".join(sorted(parts))


def clean_batch(events: Any) -> list[tuple[str, str]]:
    """The valid (event, values) pairs of a batch, at most MAX_EVENTS. Invalid ones are skipped."""
    if not isinstance(events, list):
        return []
    out: list[tuple[str, str]] = []
    for item in events[:MAX_EVENTS]:
        if not isinstance(item, dict):
            continue
        key = props_key(item.get("e"), item.get("p"))
        if key is not None:
            out.append((item["e"], key))
    return out


def today_utc(now: Optional[datetime] = None) -> str:
    return (now or datetime.now(timezone.utc)).astimezone(timezone.utc).date().isoformat()


async def record(pairs: Iterable[tuple[str, str]], now: Optional[datetime] = None) -> int:
    """Add +1 per pair to today's rows. Returns how many were added; failures count nothing and stay quiet."""
    pairs = list(pairs)
    config = supabase_settings()
    if not pairs or config is None:
        return 0
    url, key = config
    day = today_utc(now)
    added = 0
    try:
        async with make_client() as client:
            for event, props in pairs:
                response = await client.post(
                    f"{url}/rest/v1/rpc/{INCREMENT_FUNCTION}",
                    headers={**_headers(key), "Content-Type": "application/json"},
                    json={"p_day": day, "p_event": event, "p_props": props},
                )
                if response.status_code < 300:
                    added += 1
    except httpx.HTTPError:
        return added
    return added
