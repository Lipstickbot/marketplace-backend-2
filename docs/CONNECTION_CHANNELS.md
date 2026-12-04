# Delivery channels

The agent workspace now offers Website, Telegram, WhatsApp, Claude, Claude Code and API targets. An existing agent integration remains the authority for the owner, company, selected documents, task, subscription and expiry. There is no arbitrary repository execution or access to a user's project files.

## Website

The wizard stores an HTTPS origin, assistant title and accent colour, and returns a loader snippet with a public random widget identifier. The snippet contains no integration API key. The loader adds a floating launcher in a Shadow DOM and renders chat in a sandboxed iframe. It does not modify the host stylesheet or existing controls. Installing the snippet requires access to the customer's site; restrictive site CSP must permit the backend script and frame origin.

The iframe's `frame-ancestors` policy permits the configured site origins and Keme's preview origins. Visitor requests are public access to the specifically configured agent, not authentication as the owner. Origin headers are not an anti-bot mechanism: HTTP clients can forge them. Website owners must explicitly permit use of their task and selected documents for visitor answers. Do not attach private internal documents to a public channel. Messages use the existing execution and audit path. Limits are per process (per visitor and total channel); enforce shared quotas at the proxy before scaling to multiple replicas.

## Telegram

The owner supplies a BotFather token in a password field. The backend verifies it using `getMe`, checks `getWebhookInfo`, and registers a webhook with a random secret header. An existing webhook on another service is never replaced without explicit owner confirmation. Only private text chats are processed. Group chats and stale updates are ignored.

## WhatsApp

The owner supplies Phone Number ID, a Cloud API access token and the Meta App Secret. The backend verifies number access, returns a callback URL and a one-time-displayed verification token. The owner must complete webhook verification in their own Meta app and subscribe to `messages`. A saved configuration is **not** proof that Meta subscriptions or production approvals have been completed. HMAC-SHA256 is verified over the raw incoming request before processing a message. Only incoming text messages for the configured phone ID are accepted; this is not a bulk or proactive messaging feature. Review current Meta terms for the intended business use case.

Telegram and WhatsApp use persistent atomic event claims to reject duplicate deliveries. Execution happens after webhook acknowledgement in a FastAPI background task. This avoids waiting for an LLM in the webhook HTTP response, but it is not a durable job queue: a process interruption after acknowledgement can lose a response. Uncertain outgoing sends are not retried automatically. Use a durable queue and delivery monitoring before promising guaranteed delivery or high-volume production use. Disabling a channel immediately prevents new Keme replies; provider webhook registration should also be removed in the provider dashboard when retiring a bot or number.

## Claude and Claude Code

`POST /api/agents/{slug}/mcp` provides stateless JSON MCP requests. It supports initialize, ping, tools/list and tools/call for `ask_agent`. Authentication uses `Authorization: Bearer <scoped integration key>`; a URL never contains the key. The wizard provides a URL and header setup for Claude and a user-scope command for Claude Code. The tool sends only the provided message to the configured agent and does not edit local files. The response may still contain untrusted model output; a client decides what to do with it.

Supported negotiated protocol versions are 2025-03-26, 2025-06-18 and 2025-11-25. The service is stateless and does not advertise SSE subscriptions, resources or prompts. Real Claude account setup must be verified by the customer; account policies can affect custom connector availability.

## Secret storage and deployment

The backend automatically creates a **private** `keme-connectors` Supabase Storage bucket on first save. No new application table or migration is required. No browser policies are added. Configuration objects are Fernet-encrypted with a purpose-separated key derived from the server Supabase secret. **Rotating that server secret requires reconfiguring channels or migrating their encrypted records with the previous key.** API keys are still stored only as hashes in the existing table. Bot/access tokens are never returned by channel list endpoints or stored in browser storage. Deduplication objects contain event identifier hashes, not message text.

`CONNECTOR_PUBLIC_URL` defaults to `https://keme-ai-platform.onrender.com`; override it only with the canonical public backend origin. HTTP is permitted only for loopback development. Deploy the Python `cryptography` dependency and widget assets along with the backend. The frontend can be deployed after the backend routes are available.

No live provider credential is required for unit tests. `backend/tests/test_channels.py` covers scoped MCP execution, revocation, ownership, widget origin checks, encryption, webhook signatures and deduplication with mocked providers. Real external Telegram, Meta and Claude connections require credentials/configuration from their respective owners and must not be presented as verified by these mock tests.
