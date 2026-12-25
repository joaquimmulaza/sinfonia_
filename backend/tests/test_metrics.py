import json
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import metrics

client = TestClient(app)
ORIGIN = "http://localhost:5173"


def test_props_key_accepts_only_listed_values():
    assert metrics.props_key("regresso", {"semana": "1", "instalada": "sim"}) == "instalada=sim;semana=1"
    assert metrics.props_key("semana_ativa", {}) == ""
    assert metrics.props_key("semana_ativa", None) == ""
    assert metrics.props_key("regresso", {"semana": "9"}) is None
    assert metrics.props_key("regresso", {"semana": "1", "nome": "Ana"}) is None
    assert metrics.props_key("regresso", {"semana": 1}) is None
    assert metrics.props_key("inventado", {}) is None
    assert metrics.props_key(None, {}) is None


def test_clean_batch_skips_bad_events_and_caps_the_batch():
    good = {"e": "musica_pedida", "p": {"como": "nome"}}
    bad = {"e": "musica_pedida", "p": {"como": "https://example.com"}}
    assert metrics.clean_batch([good, bad, "x", {"e": "semana_ativa"}]) == [("musica_pedida", "como=nome"), ("semana_ativa", "")]
    assert len(metrics.clean_batch([good] * 50)) == metrics.MAX_EVENTS
    assert metrics.clean_batch("nope") == []


def test_today_is_the_utc_day():
    assert metrics.today_utc(datetime(2026, 12, 25, 23, 30, tzinfo=timezone.utc)) == "2026-12-25"


def test_app_and_api_lists_match():
    """The app keeps the same list (frontend/src/lib/metrics.js); a change on one side must reach the other."""
    import pathlib
    import re

    source = (pathlib.Path(__file__).resolve().parents[2] / "frontend/src/lib/metrics.js").read_text(encoding="utf-8")
    block = source[source.index("export const EVENTS = {"):source.index("\n}\n", source.index("export const EVENTS = {"))]
    names = re.findall(r"^\s{4}(\w+): \{", block, flags=re.M)
    assert names == list(metrics.EVENTS)
    for name, allowed in metrics.EVENTS.items():
        line = next(l for l in block.splitlines() if l.strip().startswith(f"{name}:"))
        for key, values in allowed.items():
            found = re.search(rf"{key}: \[([^\]]*)\]", line)
            assert found, (name, key)
            assert tuple(re.findall(r"'([^']*)'", found.group(1))) == values


@pytest.fixture
def recorded(monkeypatch):
    calls = []

    async def fake_record(pairs, now=None):
        calls.append(list(pairs))
        return len(calls[-1])

    monkeypatch.setattr(metrics, "record", fake_record)
    return calls


def test_endpoint_adds_listed_events_from_the_app(recorded):
    body = json.dumps({"events": [{"e": "musica_pedida", "p": {"como": "link"}}, {"e": "x", "p": {}}]})
    response = client.post("/api/m", content=body, headers={"Origin": ORIGIN, "Content-Type": "text/plain"})
    assert response.status_code == 204
    assert recorded == [[("musica_pedida", "como=link")]]


def test_endpoint_refuses_other_sites(recorded):
    body = json.dumps({"events": [{"e": "semana_ativa", "p": {}}]})
    assert client.post("/api/m", content=body, headers={"Origin": "https://example.com"}).status_code == 403
    assert client.post("/api/m", content=body).status_code == 403
    assert recorded == []


def test_endpoint_refuses_large_or_broken_bodies(recorded):
    assert client.post("/api/m", content="x" * 9000, headers={"Origin": ORIGIN}).status_code == 413
    assert client.post("/api/m", content="{not json", headers={"Origin": ORIGIN}).status_code == 400
    assert recorded == []


@pytest.mark.asyncio
async def test_record_without_supabase_adds_nothing(monkeypatch):
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_SERVICE_KEY", raising=False)
    assert await metrics.record([("semana_ativa", "")]) == 0


@pytest.mark.asyncio
async def test_record_calls_the_increment_function(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_KEY", "service-key")
    sent = []

    class FakeResponse:
        status_code = 204

    class FakeClient:
        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url, headers=None, json=None):
            sent.append((url, json))
            return FakeResponse()

    monkeypatch.setattr(metrics, "make_client", lambda: FakeClient())
    added = await metrics.record([("regresso", "instalada=sim;semana=1")], now=datetime(2026, 12, 25, tzinfo=timezone.utc))
    assert added == 1
    assert sent == [(
        "https://example.supabase.co/rest/v1/rpc/metric_increment",
        {"p_day": "2026-12-25", "p_event": "regresso", "p_props": "instalada=sim;semana=1"},
    )]
