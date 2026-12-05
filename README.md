# Tread Bot 2.0

WhatsApp AI bot built on **Baileys**, with a single **Sudanese-Arabic persona**, unified memory, and automatic failover across:

1. **GPT-6.2 Sol** via AgentRouter
2. **DeepSeek V4.1 Flash** via AgentRouter
3. **Gemini** via the Google GenAI SDK

The bot starts on GPT, falls back automatically when a provider is down, rate-limited, out of quota or misconfigured, and returns to GPT when it recovers. One memory system and one personality are shared by all three providers.

> This repository is configured with placeholders only. Add your own keys in `.env`; never commit `.env`, `baileys_auth/`, `data/` or `backups/`.

---

## What is included

- **Multi-provider AI routing** — GPT → DeepSeek → Gemini, capability-aware, with retries, cooldowns, health tracking and automatic recovery.
- **One conversation** — switching provider never resets history or duplicates the current prompt. A reply is saved only after it is successfully delivered.
- **Private memory** — per-user and per-chat short-term history, long-term facts, profiles, summaries, search/export/delete, TTL and limits. Private facts are never injected into group chats.
- **Sudanese personality** — centralised in [persona.js](persona.js), with tone adaptation for casual, serious, sad, technical, owner and group contexts.
- **Commands** — general, media, AI, owner and group-admin sets. See [COMMANDS.md](COMMANDS.md).
- **Media** — yt-dlp queue with cancellation/progress, ffmpeg conversions, sharp image tools, Gemini audio transcription and AI image understanding.
- **Group safety** — warnings, anti-link, anti-spam, anti-flood, welcome/goodbye, rules, admin checks and honest action results.
- **Owner security** — ownership is checked against trusted WhatsApp sender IDs, never against claims in message text. Owner actions are audited.
- **Storage** — portable JSON collections with atomic writes, backups, restore and migrations. No native database build required on shared hosting.
- **Operations** — structured logs with secret redaction, health endpoints-as-commands, graceful shutdown, duplicate-message protection and per-chat queues.

---

## Requirements

- Node.js **20 or newer**
- npm
- Optional: **ffmpeg/ffprobe** for video/audio conversion and video stickers
- Optional: **yt-dlp** — the bot downloads it automatically into `bin/` on first use, or you can upload it
- A WhatsApp number for the bot
- At least one AI key (Gemini and/or AgentRouter)

---

## Quick start

```bash
npm install
cp .env.example .env      # Windows: copy .env.example .env
# edit .env with your keys, pairing phone and owner number
npm start
```

On first run:

1. If `PAIRING_PHONE` is set, the console prints a pairing code. On the bot's phone: **WhatsApp → Linked devices → Link a device → Link with phone number instead**.
2. If `PAIRING_PHONE` is empty, a QR code is printed.
3. Send `!ping` from your own WhatsApp. If it answers, the bot is connected.
4. Send `!id` in a private chat to confirm the number you should put in `OWNER_ID`.

---

## Where to put your keys

Edit `.env` (never `.env.example`):

| What | Variable | Where to get it |
|---|---|---|
| Gemini key | `GEMINI_API_KEY` | https://aistudio.google.com/apikey |
| AgentRouter key | `AGENTROUTER_API_KEY` | Your AgentRouter console/token page |
| Bot pairing number | `PAIRING_PHONE` | The bot's WhatsApp number, digits only, with country code |
| Your owner number | `OWNER_ID` | Your WhatsApp number (and/or LID), comma-separated |

The defaults for the AgentRouter models are the IDs supplied for this project:

```env
AGENTROUTER_GPT_MODEL=gpt-6.2-sol
AGENTROUTER_DEEPSEEK_MODEL=deepseek-v4.1-flash
```

**Verify these IDs in your own AgentRouter account.** If your account exposes a different ID, change the variable; no code change is needed. You can also change them at runtime with `!ai model gpt <model-id>` and `!ai model deepseek <model-id>`.

---

## AI routing

Default chain:

```
GPT-6.2 Sol  →  DeepSeek V4.1 Flash  →  Gemini
```

- Transient errors (timeout, 429 rate limit, 5xx, network) are retried with exponential backoff and jitter.
- Authentication, permission, unknown-model and malformed-request errors are not retried forever; the provider is cooled down and the next one is used.
- Quota exhaustion gets a long cooldown.
- A provider in cooldown is skipped until its cooldown expires, so the bot does not flap between models on every message.
- After cooldown, the primary is tried again. A success resets its failure count.
- `AI_AUTO_SWITCH=false` makes a successful fallback sticky until `!ai reset`.
- Manual selection (`!ai gpt`, `!ai deepseek`, `!ai gemini`) keeps fallback unless the owner disables it with `!ai fallback off`.

Owner commands: `!ai status`, `!ai providers`, `!ai usage`, `!ai health`, `!ai reset`, `!ai model`, and `!setmodel`.

### AgentRouter transports and verification

AgentRouter is an OpenAI-compatible gateway at a base URL such as `https://agentrouter.org/v1`. Because different models on such gateways can expose different wire protocols, each model has a configurable transport:

| Transport | Endpoint | Default for |
|---|---|---|
| `chat` | `/chat/completions` | DeepSeek |
| `responses` | `/responses` | GPT-6.2 Sol |
| `anthropic` | `/v1/messages` | optional fallback |

If a model rejects one endpoint with a hint to use `/v1/responses` (reported for newer GPT-6.x models), the bot retries the same provider on the other transport. This is enabled by `AGENTROUTER_AUTO_TRANSPORT=true`.

**Important limitation:** AgentRouter has been reported to reject some generic/plain HTTP clients behind its WAF even with a valid key. This project uses a standard HTTP client with normal headers; it does **not** impersonate another vendor's CLI. If AgentRouter rejects your client, the bot logs the category and fails over to DeepSeek/Gemini. Use AgentRouter's officially supported endpoint/plan or contact their support; do not treat a WAF rejection as a bot bug.

Verification note: the AgentRouter base URL and protocol details above were checked against public AgentRouter integration documentation and community reports during development. The official documentation domain returned an expired certificate at that time, and no live AgentRouter or Gemini request was made without your credentials. Always run `!ai health` after configuring your keys.

---

## Memory and privacy

- **Short-term**: last `MEMORY_MAX_MESSAGES` messages per chat, persisted.
- **Long-term**: facts per user, with type, importance, source and optional expiry.
- **Profiles**: preferred nickname, language, timezone, memory opt-out.
- **Summaries**: generated in the background when a conversation grows; used as compact context.
- **Isolation**:
  - A private chat's history/facts are never injected into a group.
  - Per-member facts learned in groups are stored privately and only used in that member's DM.
  - Group facts are separate from member facts.
  - Owner inspection is explicit, owner-only and audited.
- **Control**: `!memory`, `!profile`, `!reset`, `!setmemory`.

Commands that show or export private memory are DM-only. In a group they reply with a privacy notice.

---

## Media

Supported download hosts are allow-listed in [downloader.js](downloader.js). URLs are checked against the host list and resolved DNS/IPs to reduce SSRF risk. Downloads are queued (`DL_CONCURRENCY`), cancellable (`!dl cancel`), size-limited (`DL_MAX_MB`) and cleaned up after sending. Startup no longer deletes active downloads; only stale job directories are removed.

`!transcribe` and PDF/image analysis require Gemini because it is the configured provider with audio/PDF support. `!caption` and `!ocr` use any configured vision-capable provider (GPT or Gemini by default).

Platform support depends on the installed yt-dlp version and the platform's restrictions. YouTube frequently blocks data-center IPs; TikTok/Instagram/Facebook/X support varies. The bot reports the real error instead of claiming success.

---

## Commands

Full reference: [COMMANDS.md](COMMANDS.md).

Quick examples:

```
!ask شنو أفضل طريقة أتعلم Node.js؟
!memory show
!remind 10m اشرب ماء
!poll الغدا شنو؟ | كسرة | عصيدة
!dl https://youtu.be/...
!play محمد وردي
!sticker            (reply to an image/video)
!warn @user سبب
!ai status          (owner)
!backup             (owner)
```

---

## Deployment

- [SETUP.md](SETUP.md) — local setup and **Katabump/Pterodactyl** steps (Arabic).
- [OWNER_GUIDE.md](OWNER_GUIDE.md) — owner workflows and safety.
- [ARCHITECTURE.md](ARCHITECTURE.md) — modules, data flow and design decisions.
- [SECURITY.md](SECURITY.md) — secrets, permissions, SSRF, logging and backups.

---

## Tests

```bash
npm test
npm run check
```

The suite uses Node's built-in test runner and mocked HTTP/AI clients. It does not call real providers or WhatsApp. See [CHANGELOG.md](CHANGELOG.md) for what is and is not live-verified.

---

## Known limitations

- WhatsApp does not offer per-member mute; `!mute`/`!lock` close the group for everyone except admins.
- Actions such as kick/promote/demote/delete require the bot to be a group admin. The bot reports WhatsApp's actual response.
- `!search` requires a Brave or Tavily key. Without one it says so; it does not return fake results.
- `!removebg` requires a remove.bg key.
- Gemini audio/PDF support depends on the model and key.
- AgentRouter may enforce client/WAF restrictions outside this project's control.
- No live WhatsApp/API test was performed in the build environment; real-credential verification is required after deployment.

## License

ISC.
