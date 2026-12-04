"""User-configured delivery channels. Tokens stay in encrypted private storage."""
from datetime import UTC, datetime
import hashlib
import hmac
import json
import re
import secrets
from typing import Literal
from urllib.parse import urlsplit
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Request, Response
from pydantic import Field, SecretStr, field_validator
import httpx

from .connector_store import ConnectorStore
from .errors import APIError
from .execution import Engine, Store
from .integrations import Integration, TABLE, ChatInput, chat_completion, context_for_config, owned
from .marketplace import Business, validated
from .models import InputModel

router = APIRouter(tags=["Delivery channels"])
Kind = Literal["website", "telegram", "whatsapp"]


class ChannelInput(InputModel):
    kind: Kind
    origins: list[str] = Field(default_factory=list, max_length=5)
    title: str = Field(default="Помощник", min_length=1, max_length=60)
    accent: str = Field(default="#1656d8", pattern=r"^#[A-Fa-f0-9]{6}$")
    publish_to_visitors: bool = False
    telegram_token: SecretStr | None = Field(default=None, max_length=150)
    replace_webhook: bool = False
    phone_number_id: str = Field(default="", pattern=r"^[0-9]{0,30}$")
    whatsapp_token: SecretStr | None = Field(default=None, max_length=4096)
    app_secret: SecretStr | None = Field(default=None, max_length=64)

    @field_validator("origins")
    @classmethod
    def valid_origins(cls, values):
        result = []
        for value in values:
            parsed = urlsplit(value)
            if (parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password
                    or parsed.path not in ("", "/") or parsed.query or parsed.fragment or parsed.port not in (None, 443)):
                raise ValueError("Укажите HTTPS-адрес сайта без пути")
            result.append("https://" + parsed.hostname.lower())
        return list(dict.fromkeys(result))


async def config_for_owner(integration_id, user, store):
    rows = await store.request("GET", TABLE, params={**owned(user), "id": "eq." + str(integration_id), "limit": "1"})
    if not isinstance(rows, list) or len(rows) != 1:
        raise APIError(404, "integration_not_found", "Подключение не найдено.")
    config = validated(Integration, rows[0])
    if config.user_id != user.user_id or config.company_id != user.company_id:
        raise APIError(404, "integration_not_found", "Подключение не найдено.")
    await context_for_config(config, store)
    return config


async def active_context(integration_id, store):
    rows = await store.request("GET", TABLE, params={"id": "eq." + str(integration_id), "limit": "1"})
    if not isinstance(rows, list) or len(rows) != 1:
        raise APIError(404, "channel_not_found", "Канал недоступен.")
    return await context_for_config(validated(Integration, rows[0]), store)


def channel_url(store, integration_id, suffix):
    return store.settings.connector_public_url + f"/api/channels/{integration_id}/{suffix}"


async def telegram(request, token, method, payload=None):
    if not re.fullmatch(r"[0-9]{5,20}:[A-Za-z0-9_-]{20,100}", token):
        raise APIError(422, "invalid_bot_token", "Проверьте токен бота из BotFather.")
    try:
        reply = await request.app.state.connector_http.post(f"https://api.telegram.org/bot{token}/{method}", json=payload or {})
        data = reply.json()
        if reply.status_code >= 400 or data.get("ok") is not True:
            raise ValueError()
        return data["result"]
    except (httpx.RequestError, ValueError, KeyError):
        raise APIError(502, "telegram_unavailable", "Telegram не подтвердил запрос. Проверьте токен и попробуйте ещё раз.") from None


def public_config(data, store, integration_id):
    kind = data["kind"]
    result = {"kind": kind, "enabled": data.get("enabled", True), "status": data.get("status", "configured")}
    if kind == "website":
        result.update(title=data["title"], origins=data["origins"], accent=data.get("accent", "#1656d8"),
            widget_url=channel_url(store, integration_id, "widget/" + data["public_id"]))
    elif kind == "telegram":
        result.update(bot_username=data["bot_username"])
    elif kind == "whatsapp":
        result.update(phone_number_id=data["phone_number_id"], webhook_url=channel_url(store, integration_id, "whatsapp/webhook"))
    return result


@router.get("/integrations/{integration_id}/channels")
async def list_channels(integration_id: UUID, user: Business, store: Store):
    await config_for_owner(integration_id, user, store)
    storage = ConnectorStore(store)
    rows = []
    for kind in ("website", "telegram", "whatsapp"):
        data = await storage.load(integration_id, kind)
        if data:
            rows.append(public_config(data, store, integration_id))
    return {"channels": rows}


@router.post("/integrations/{integration_id}/channels")
async def configure_channel(integration_id: UUID, body: ChannelInput, user: Business, store: Store, request: Request):
    await config_for_owner(integration_id, user, store)
    request.app.state.auth_limiter.check("channel-config:" + str(user.user_id))
    storage = ConnectorStore(store)
    data = {"kind": body.kind, "enabled": True, "status": "configured"}
    if not body.publish_to_visitors:
        raise APIError(422, "channel_public_consent", "Разрешите агенту отвечать посетителям по выбранным инструкциям и документам.")
    if body.kind == "website":
        if not body.origins or not body.publish_to_visitors:
            raise APIError(422, "widget_public_consent", "Укажите адрес сайта и разрешите ответы его посетителям.")
        data.update(origins=body.origins, title=body.title, accent=body.accent, public_id=secrets.token_urlsafe(32))
    elif body.kind == "telegram":
        if not body.telegram_token:
            raise APIError(422, "bot_token_required", "Добавьте токен бота из BotFather.")
        token = body.telegram_token.get_secret_value()
        bot = await telegram(request, token, "getMe")
        if not isinstance(bot, dict) or bot.get("is_bot") is not True or not re.fullmatch(r"[A-Za-z0-9_]{5,32}", bot.get("username", "")):
            raise APIError(422, "invalid_bot", "Telegram не подтвердил бота. Проверьте токен из BotFather.")
        info = await telegram(request, token, "getWebhookInfo")
        url = channel_url(store, integration_id, "telegram/webhook")
        if info.get("url") and info["url"] != url and not body.replace_webhook:
            raise APIError(409, "bot_already_connected", "У бота уже есть другой webhook. Подтвердите замену, чтобы подключить его к Keme AI.")
        data.update(token=token, bot_username=bot.get("username", ""), secret=secrets.token_urlsafe(32))
        # Persist before registration so Telegram can immediately deliver updates.
        await storage.save(integration_id, body.kind, data)
        try:
            await telegram(request, token, "setWebhook", {"url": url, "secret_token": data["secret"],
                "allowed_updates": ["message"], "drop_pending_updates": False})
        except APIError:
            data["enabled"] = False
            await storage.save(integration_id, body.kind, data)
            raise
    else:
        if not (body.whatsapp_token and body.app_secret and body.phone_number_id):
            raise APIError(422, "whatsapp_fields_required", "Укажите Phone Number ID, токен доступа и App Secret из Meta.")
        if not re.fullmatch(r"[a-fA-F0-9]{32}", body.app_secret.get_secret_value()):
            raise APIError(422, "invalid_app_secret", "Проверьте App Secret приложения Meta.")
        data.update(token=body.whatsapp_token.get_secret_value(), app_secret=body.app_secret.get_secret_value(),
            phone_number_id=body.phone_number_id, verify_token=secrets.token_urlsafe(32), status="awaiting_webhook")
        # Token is sent as a header only, never in a URL or browser response.
        try:
            reply = await request.app.state.connector_http.get("https://graph.facebook.com/v25.0/" + body.phone_number_id,
                headers={"Authorization": "Bearer " + data["token"]}, params={"fields": "id"})
            if reply.status_code >= 400 or reply.json().get("id") != body.phone_number_id:
                raise ValueError()
        except (httpx.RequestError, ValueError):
            raise APIError(422, "whatsapp_not_verified", "Meta не подтвердила доступ к номеру. Проверьте Phone Number ID и токен.") from None
    await storage.save(integration_id, body.kind, data)
    result = public_config(data, store, integration_id)
    if body.kind == "whatsapp":
        result["verify_token"] = data["verify_token"]
    return result


@router.delete("/integrations/{integration_id}/channels/{kind}", status_code=204)
async def disable_channel(integration_id: UUID, kind: Kind, user: Business, store: Store):
    await config_for_owner(integration_id, user, store)
    storage = ConnectorStore(store)
    data = await storage.load(integration_id, kind)
    if data:
        data["enabled"] = False
        await storage.save(integration_id, kind, data)
    return Response(status_code=204)


async def load_enabled(integration_id, kind, store):
    data = await ConnectorStore(store).load(integration_id, kind)
    if not data or not data.get("enabled"):
        raise APIError(404, "channel_disabled", "Канал отключён или не настроен.")
    return data


async def channel_answer(integration_id, text, store, engine, request):
    context = await active_context(integration_id, store)
    config, _ = context
    return await chat_completion(ChatInput(model="keme/" + config.agent_slug,
        messages=[{"role": "user", "content": text}]), context, engine, store, request)


class Probe(InputModel):
    message: str = Field(min_length=1, max_length=4000)


@router.post("/integrations/{integration_id}/probe")
async def probe(integration_id: UUID, body: Probe, user: Business, store: Store, engine: Engine, request: Request):
    await config_for_owner(integration_id, user, store)
    return await channel_answer(integration_id, body.message, store, engine, request)


async def deliver_telegram(integration_id, token, chat_id, text, store, engine, request):
    try:
        result = await channel_answer(integration_id, text, store, engine, request)
        answer = result["choices"][0]["message"]["content"] or "Не удалось подготовить ответ."
        # Revocation between generation and delivery must also stop the response.
        await active_context(integration_id, store)
        current = await load_enabled(integration_id, "telegram", store)
        if not hmac.compare_digest(current["token"], token):
            return
        await telegram(request, token, "sendMessage", {"chat_id": chat_id, "text": answer[:4000]})
    except APIError:
        # A failed delivery is never replayed automatically: avoid duplicate runs or messages.
        return


@router.post("/channels/{integration_id}/telegram/webhook")
async def telegram_webhook(integration_id: UUID, request: Request, store: Store, engine: Engine, tasks: BackgroundTasks):
    data = await load_enabled(integration_id, "telegram", store)
    if not hmac.compare_digest(request.headers.get("X-Telegram-Bot-Api-Secret-Token", ""), data["secret"]):
        raise APIError(403, "invalid_webhook", "Подпись webhook не принята.")
    await active_context(integration_id, store)
    try:
        event = await request.json()
    except ValueError:
        raise APIError(422, "invalid_webhook", "Некорректное сообщение.") from None
    if not isinstance(event, dict):
        raise APIError(422, "invalid_webhook", "Некорректное сообщение.")
    message = event.get("message", {})
    if not isinstance(message, dict) or not isinstance(event.get("update_id"), int):
        return {"ok": True}
    chat = message.get("chat", {})
    text = message.get("text")
    # Private chats only; do not accidentally expose a company's documents in groups.
    if not isinstance(chat, dict) or chat.get("type") != "private" or not isinstance(chat.get("id"), int):
        return {"ok": True}
    if not isinstance(text, str) or not 1 <= len(text) <= 4000:
        return {"ok": True}
    timestamp = message.get("date")
    if not isinstance(timestamp, int) or abs(datetime.now(UTC).timestamp() - timestamp) > 86400:
        return {"ok": True}
    request.app.state.auth_limiter.check("telegram-chat:" + str(integration_id) + ":" + str(chat["id"]))
    request.app.state.channel_limiter.check("telegram-total:" + str(integration_id))
    if await ConnectorStore(store).claim(integration_id, "telegram:" + str(event["update_id"])):
        tasks.add_task(deliver_telegram, integration_id, data["token"], chat["id"], text, store, engine, request)
    return {"ok": True}


@router.get("/channels/{integration_id}/whatsapp/webhook")
async def whatsapp_challenge(integration_id: UUID, request: Request, store: Store):
    data = await load_enabled(integration_id, "whatsapp", store)
    await active_context(integration_id, store)
    params = request.query_params
    if (params.get("hub.mode") != "subscribe" or not hmac.compare_digest(params.get("hub.verify_token", ""), data["verify_token"])
            or not re.fullmatch(r"[A-Za-z0-9_-]{1,200}", params.get("hub.challenge", ""))):
        raise APIError(403, "invalid_webhook", "Проверка webhook не пройдена.")
    return Response(params["hub.challenge"], media_type="text/plain")


async def deliver_whatsapp(integration_id, data, recipient, text, store, engine, request):
    try:
        result = await channel_answer(integration_id, text, store, engine, request)
        answer = result["choices"][0]["message"]["content"] or "Не удалось подготовить ответ."
        await active_context(integration_id, store)
        current = await load_enabled(integration_id, "whatsapp", store)
        if not hmac.compare_digest(current["token"], data["token"]):
            return
        await request.app.state.connector_http.post("https://graph.facebook.com/v25.0/" + data["phone_number_id"] + "/messages",
            headers={"Authorization": "Bearer " + data["token"]},
            json={"messaging_product": "whatsapp", "to": recipient, "type": "text", "text": {"body": answer[:4000]}})
    except (APIError, httpx.RequestError):
        return


@router.post("/channels/{integration_id}/whatsapp/webhook")
async def whatsapp_webhook(integration_id: UUID, request: Request, store: Store, engine: Engine, tasks: BackgroundTasks):
    data = await load_enabled(integration_id, "whatsapp", store)
    raw = await request.body()
    signature = "sha256=" + hmac.new(data["app_secret"].encode(), raw, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(signature, request.headers.get("X-Hub-Signature-256", "")):
        raise APIError(403, "invalid_webhook", "Подпись webhook не принята.")
    await active_context(integration_id, store)
    try:
        event = json.loads(raw)
    except ValueError:
        raise APIError(422, "invalid_webhook", "Некорректное сообщение.") from None
    if not isinstance(event, dict) or event.get("object") != "whatsapp_business_account":
        return {"ok": True}
    entries = event.get("entry", [])
    if not isinstance(entries, list):
        return {"ok": True}
    for entry in entries[:10]:
        if not isinstance(entry, dict) or not isinstance(entry.get("changes"), list):
            continue
        for change in entry["changes"][:10]:
            value = change.get("value", {}) if isinstance(change, dict) else {}
            if not isinstance(value, dict) or not isinstance(value.get("metadata"), dict) or value["metadata"].get("phone_number_id") != data["phone_number_id"]:
                continue
            messages = value.get("messages", [])
            if not isinstance(messages, list):
                continue
            for message in messages[:10]:
                if not isinstance(message, dict) or message.get("type") != "text":
                    continue
                text = message.get("text", {}).get("body") if isinstance(message.get("text"), dict) else None
                recipient, event_id = message.get("from", ""), message.get("id", "")
                if (not isinstance(text, str) or not 1 <= len(text) <= 4000 or not isinstance(recipient, str)
                        or not re.fullmatch(r"[0-9]{5,20}", recipient) or not isinstance(event_id, str) or not 1 <= len(event_id) <= 200):
                    continue
                try:
                    if abs(datetime.now(UTC).timestamp() - int(message.get("timestamp", "0"))) > 86400:
                        continue
                except (TypeError, ValueError):
                    continue
                request.app.state.auth_limiter.check("whatsapp-chat:" + str(integration_id) + ":" + recipient)
                request.app.state.channel_limiter.check("whatsapp-total:" + str(integration_id))
                if await ConnectorStore(store).claim(integration_id, "whatsapp:" + event_id):
                    tasks.add_task(deliver_whatsapp, integration_id, data, recipient, text, store, engine, request)
    return {"ok": True}
