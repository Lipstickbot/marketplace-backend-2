"""Stateless MCP tools over HTTP, scoped to an existing revocable agent key."""
from typing import Any

from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, StrictInt, StrictStr

from .errors import APIError
from .execution import Engine, Store
from .integrations import Context, ChatInput, chat_completion, require_matching_agent

router = APIRouter(tags=["Agent MCP connector"])
VERSIONS = ("2025-03-26", "2025-06-18", "2025-11-25")


class RPC(BaseModel):
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)
    jsonrpc: str = Field(pattern=r"^2\.0$")
    id: StrictInt | StrictStr | None = None
    method: str = Field(min_length=1, max_length=100)
    params: dict[str, Any] = Field(default_factory=dict)


@router.post("/agents/{agent_slug}/mcp", dependencies=[Depends(require_matching_agent)])
async def mcp(body: RPC, context: Context, engine: Engine, store: Store, request: Request):
    origin = request.headers.get("origin")
    if origin and origin not in {*store.settings.cors_origins, store.settings.connector_public_url}:
        raise APIError(403, "mcp_origin_rejected", "Источник MCP-запроса не разрешён.")
    if body.id is None:
        if body.method.startswith("notifications/"):
            return Response(status_code=202)
        return JSONResponse({"jsonrpc": "2.0", "id": None, "error": {"code": -32600, "message": "Request id required"}}, status_code=400)
    base = {"jsonrpc": "2.0", "id": body.id}
    config, _ = context
    if body.method == "initialize":
        version = body.params.get("protocolVersion")
        return {**base, "result": {"protocolVersion": version if version in VERSIONS else VERSIONS[-1],
            "capabilities": {"tools": {}}, "serverInfo": {"name": "keme-ai", "version": "1.0.0"},
            "instructions": "Call ask_agent to consult the configured Keme AI agent. It does not edit your files or website."}}
    if body.method == "ping":
        return {**base, "result": {}}
    if body.method == "tools/list":
        return {**base, "result": {"tools": [{"name": "ask_agent", "title": "Спросить агента Keme AI",
            "description": "Consult the configured agent for this connection. Sends the provided message to Keme AI; does not modify local files.",
            "inputSchema": {"type": "object", "properties": {"message": {"type": "string", "minLength": 1, "maxLength": 4000}},
                            "required": ["message"], "additionalProperties": False},
            "annotations": {"readOnlyHint": False, "destructiveHint": False, "idempotentHint": False, "openWorldHint": True}}]}}
    if body.method == "tools/call":
        args = body.params.get("arguments", {})
        if (body.params.get("name") != "ask_agent" or not isinstance(args, dict) or set(args) != {"message"}
                or not isinstance(args["message"], str) or not 1 <= len(args["message"]) <= 4000):
            return {**base, "error": {"code": -32602, "message": "Expected ask_agent with a text message (1–4000 characters)"}}
        try:
            result = await chat_completion(ChatInput(model="keme/" + config.agent_slug,
                messages=[{"role": "user", "content": args["message"]}]), context, engine, store, request)
            text = result["choices"][0]["message"]["content"]
            return {**base, "result": {"content": [{"type": "text", "text": text}], "isError": result["keme"]["status"] != "success"}}
        except APIError as error:
            return {**base, "result": {"content": [{"type": "text", "text": error.message}], "isError": True}}
    return {**base, "error": {"code": -32601, "message": "Method not found"}}
