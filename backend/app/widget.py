"""Isolated visitor chat. Public widget IDs never contain an owner's API key."""
import hmac
from html import escape
from pathlib import Path
from uuid import UUID

from fastapi import APIRouter, Request
from fastapi.responses import HTMLResponse, Response
from pydantic import Field

from .channels import active_context, load_enabled
from .errors import APIError
from .execution import Engine, Store
from .integrations import ChatInput, ChatMessage, chat_completion
from .models import InputModel

router = APIRouter(tags=["Website widget"])
ASSETS = Path(__file__).with_name("widget_assets")


@router.get("/channels/widget-loader.js")
async def loader():
    return Response((ASSETS / "loader.js").read_text(encoding="utf-8"), media_type="text/javascript")


@router.get("/channels/widget-client.js")
async def client_script():
    return Response((ASSETS / "client.js").read_text(encoding="utf-8"), media_type="text/javascript")


async def widget_config(integration_id, public_id, store):
    data = await load_enabled(integration_id, "website", store)
    if not hmac.compare_digest(public_id, data["public_id"]):
        raise APIError(404, "widget_not_found", "Виджет недоступен.")
    return data


@router.get("/channels/{integration_id}/widget/{public_id}")
async def widget_page(integration_id: UUID, public_id: str, store: Store):
    data = await widget_config(integration_id, public_id, store)
    await active_context(integration_id, store)
    body = (ASSETS / "chat.html").read_text(encoding="utf-8").replace("__TITLE__", escape(data["title"]))
    body = body.replace("#1656d8", data.get("accent", "#1656d8"))
    return HTMLResponse(body, headers={
        "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors "
            + " ".join([*data["origins"], store.settings.connector_public_url, "https://keme-ai.onrender.com"]),
        "Referrer-Policy": "no-referrer", "Permissions-Policy": "camera=(), microphone=(), geolocation=()"})


class WidgetMessage(InputModel):
    messages: list[ChatMessage] = Field(min_length=1, max_length=11)


@router.post("/channels/{integration_id}/widget/{public_id}/message")
async def widget_message(integration_id: UUID, public_id: str, body: WidgetMessage, request: Request, store: Store, engine: Engine):
    await widget_config(integration_id, public_id, store)
    if request.headers.get("origin") != store.settings.connector_public_url:
        raise APIError(403, "widget_origin_rejected", "Источник запроса не разрешён.")
    if any(message.role == "system" for message in body.messages) or body.messages[-1].role != "user":
        raise APIError(422, "invalid_messages", "Отправьте текст сообщения посетителя.")
    ip = request.client.host if request.client else "unknown"
    request.app.state.auth_limiter.check("widget:" + str(integration_id) + ":" + ip)
    request.app.state.channel_limiter.check("widget-total:" + str(integration_id))
    context = await active_context(integration_id, store)
    config, _ = context
    return await chat_completion(ChatInput(model="keme/" + config.agent_slug, messages=body.messages), context, engine, store, request)
