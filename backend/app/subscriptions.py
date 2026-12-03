"""Subscription entitlements from server-controlled Supabase Auth app metadata."""
from datetime import UTC, datetime

from .errors import APIError

PLANS = {
    "free": {"name": "Free", "price_minor": 0, "api_key_days": 30},
    "plus": {"name": "Plus", "price_minor": 2499000, "api_key_days": 90},
    "pro": {"name": "Pro", "price_minor": 3599000, "api_key_days": 365},
}
DEMOS = {"marketing", "support", "hr"}
ANALYTICS = {"business-analytics", "keme-business-analytics"}


def subscription(metadata):
    value = metadata.get("keme_subscription", {}) if isinstance(metadata, dict) else {}
    if not isinstance(value, dict) or value.get("plan") not in {"plus", "pro"}:
        return "free", None
    try:
        expiry = datetime.fromisoformat(value["expires_at"].replace("Z", "+00:00"))
        if expiry.tzinfo is None or expiry <= datetime.now(UTC):
            return "free", None
    except (KeyError, TypeError, ValueError, AttributeError):
        return "free", None
    return value["plan"], expiry


def active_plan(user):
    if user.subscription_plan in {"plus", "pro"} and user.subscription_expires_at:
        if user.subscription_expires_at > datetime.now(UTC):
            return user.subscription_plan
    return "free"


def required_plan(agent):
    if agent.slug in DEMOS and agent.engine_slug == agent.slug:
        return "free"
    if agent.slug in ANALYTICS and agent.engine_slug == agent.slug:
        return "plus"
    return "pro"


def require_agent(user, agent):
    required = required_plan(agent)
    if list(PLANS).index(active_plan(user)) < list(PLANS).index(required):
        raise APIError(402, "subscription_required", f"Для этого агента нужен тариф {PLANS[required]['name']}.",
                       details={"required_plan": required})


def key_days(user, requested):
    maximum = PLANS[active_plan(user)]["api_key_days"]
    if requested > maximum:
        raise APIError(402, "subscription_key_limit", f"Ваш тариф позволяет создавать API-ключи до {maximum} дней.",
                       details={"max_days": maximum})
