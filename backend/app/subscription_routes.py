from fastapi import APIRouter

from .errors import APIError
from .marketplace import Business
from .subscriptions import PLANS, active_plan

router = APIRouter(prefix="/subscriptions", tags=["Subscriptions"])


@router.get("/plans")
async def plans():
    return {"plans": [{"id": key, **value, "currency": "KZT", "billing_period": "month",
                       "checkout_available": key == "free"} for key, value in PLANS.items()]}


@router.get("/current")
async def current(user: Business):
    plan = active_plan(user)
    return {"plan": plan, "api_key_days": PLANS[plan]["api_key_days"],
            "expires_at": user.subscription_expires_at if plan != "free" else None}


@router.post("/checkout/{plan}")
async def checkout(plan: str, user: Business):
    if plan not in PLANS:
        raise APIError(404, "plan_not_found", "Тариф не найден.")
    if plan == "free":
        return {"status": "free", "plan": active_plan(user)}
    raise APIError(503, "subscription_checkout_unavailable",
                   "Оплата подписки пока недоступна. Для активации тарифа подключается магазин оплаты.")
