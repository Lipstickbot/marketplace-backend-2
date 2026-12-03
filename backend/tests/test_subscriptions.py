from datetime import UTC, datetime, timedelta

import pytest

from backend.app.subscriptions import subscription
from backend.tests.test_auth import auth
from backend.tests.test_integrations import environment, create


def entitlement(plan, days=30):
    return {"keme_subscription": {"plan": plan, "expires_at": (datetime.now(UTC) + timedelta(days=days)).isoformat()}}


def test_free_demo_keys_expiry_and_approved_paid_agent_require_subscription(environment):
    client, remote, engine = environment
    assert client.get("/api/subscriptions/current", headers=auth()).json()["plan"] == "free"
    assert client.post("/api/integrations", headers=auth(), json={
        "agent_slug": "marketing", "name": "Too long", "expires_in_days": 90}).status_code == 402
    key = create(client)["api_key"]
    row = remote.keys[0]
    assert 29 < (datetime.fromisoformat(row["expires_at"]) - datetime.now(UTC)).total_seconds() / 86400 <= 30
    remote.records["agents"][0].update(slug="keme-business-analytics", engine_slug="keme-business-analytics")
    assert client.post("/api/agents/keme-business-analytics/run", headers=auth(),
                       json={"message": "Прибыль?"}).status_code == 402
    assert not engine.requests
    assert client.post("/api/subscriptions/checkout/plus", headers=auth()).status_code == 503
    assert client.get("/api/subscriptions/current", headers=auth()).json()["plan"] == "free"


def test_paid_membership_is_rechecked_on_every_api_key_run_and_expiry(environment):
    client, remote, engine = environment
    remote.records["agents"][0].update(slug="keme-business-analytics", engine_slug="keme-business-analytics")
    remote.app_metadata["a"] = entitlement("plus")
    key = create(client, agent_slug="keme-business-analytics", expires_in_days=90)["api_key"]
    url = "/api/agents/keme-business-analytics/v1/chat/completions"
    payload = {"model": "keme/keme-business-analytics", "messages": [{"role": "user", "content": "Как считать прибыль?"}]}
    assert client.post(url, headers={"Authorization": "Bearer " + key}, json=payload).status_code == 200
    remote.app_metadata["a"] = entitlement("plus", days=-1)
    assert client.post(url, headers={"Authorization": "Bearer " + key}, json=payload).status_code == 402
    assert not engine.requests


@pytest.mark.parametrize("data", [{}, {"keme_subscription": None}, entitlement("pro", -1),
    {"keme_subscription": {"plan": "pro", "expires_at": "2099-01-01"}}, entitlement("admin")])
def test_invalid_or_expired_subscription_defaults_to_free(data):
    assert subscription(data) == ("free", None)


def test_prices_and_upgrade_levels_are_server_defined(environment):
    client, remote, _ = environment
    plans = client.get("/api/subscriptions/plans").json()["plans"]
    assert [(p["id"], p["price_minor"], p["api_key_days"]) for p in plans] == [
        ("free", 0, 30), ("plus", 2499000, 90), ("pro", 3599000, 365)]
    for plan, expected in (("plus", 90), ("pro", 365)):
        remote.app_metadata["a"] = entitlement(plan)
        assert client.get("/api/subscriptions/current", headers=auth()).json()["api_key_days"] == expected
