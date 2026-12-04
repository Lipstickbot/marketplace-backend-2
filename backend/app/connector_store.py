"""Private encrypted channel configuration, isolated from user document buckets."""
import base64
import hashlib
import json

import httpx
from cryptography.fernet import Fernet, InvalidToken

from .errors import APIError

BUCKET = "keme-connectors"


class ConnectorStore:
    def __init__(self, runtime):
        runtime.require_configured()
        self.runtime = runtime
        key = runtime.settings.supabase_secret_key.get_secret_value()
        self.cipher = Fernet(base64.urlsafe_b64encode(hashlib.sha256(("keme-channel-secrets-v1:" + key).encode()).digest()))

    async def http(self, method, path, **kwargs):
        try:
            return await self.runtime.client.request(method, self.runtime.settings.supabase_url + "/storage/v1/" + path,
                headers={"apikey": self.runtime.settings.supabase_secret_key.get_secret_value(), **kwargs.pop("headers", {})}, **kwargs)
        except httpx.RequestError:
            raise APIError(503, "channel_storage_unavailable", "Хранилище подключений временно недоступно.") from None

    async def ensure_bucket(self):
        reply = await self.http("GET", "bucket/" + BUCKET)
        if reply.status_code == 404 or (reply.status_code == 400 and str(reply.json().get("statusCode")) == "404"):
            reply = await self.http("POST", "bucket", json={"id": BUCKET, "name": BUCKET, "public": False,
                "file_size_limit": 65536, "allowed_mime_types": ["application/octet-stream"]})
            if reply.status_code in (400, 409):
                reply = await self.http("GET", "bucket/" + BUCKET)
            elif reply.status_code < 400:
                reply = await self.http("GET", "bucket/" + BUCKET)
        if reply.status_code >= 400 or reply.json().get("public") is not False:
            raise APIError(503, "channel_storage_unavailable", "Не удалось подготовить приватное хранилище подключений.")

    async def save(self, integration_id, kind, data):
        await self.ensure_bucket()
        payload = self.cipher.encrypt(json.dumps(data, ensure_ascii=False).encode())
        reply = await self.http("POST", f"object/{BUCKET}/{integration_id}/{kind}.bin", content=payload,
            headers={"Content-Type": "application/octet-stream", "x-upsert": "true"})
        if reply.status_code >= 400:
            raise APIError(503, "channel_storage_unavailable", "Не удалось сохранить настройки подключения.")

    async def load(self, integration_id, kind):
        reply = await self.http("GET", f"object/{BUCKET}/{integration_id}/{kind}.bin")
        if reply.status_code == 404 or (reply.status_code == 400 and str(reply.json().get("statusCode")) == "404"):
            return None
        if reply.status_code >= 400:
            raise APIError(503, "channel_storage_unavailable", "Не удалось прочитать настройки подключения.")
        try:
            return json.loads(self.cipher.decrypt(reply.content))
        except (InvalidToken, ValueError):
            raise APIError(503, "channel_config_unreadable", "Настройки подключения недоступны. Перенастройте канал.") from None

    async def claim(self, integration_id, event_id):
        """Storage insert is atomic: duplicate webhook deliveries cannot run twice."""
        digest = hashlib.sha256(event_id.encode()).hexdigest()
        reply = await self.http("POST", f"object/{BUCKET}/{integration_id}/events/{digest}.bin", content=b"1",
            headers={"Content-Type": "application/octet-stream", "x-upsert": "false"})
        if reply.status_code in (400, 409) and reply.json().get("error") in ("Duplicate", "Asset Already Exists", "AlreadyExists"):
            return False
        if reply.status_code >= 400:
            raise APIError(503, "channel_event_not_saved", "Не удалось зарегистрировать сообщение.")
        return True
