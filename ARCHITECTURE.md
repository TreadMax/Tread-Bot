# Architecture

## 1. High-level flow

```
WhatsApp ──Baileys──▶ adapter.js ──▶ index.js
                                      │
                    ┌─────────────────┼──────────────────┐
                    ▼                 ▼                  ▼
             moderation         command handler      AI pipeline
             (groups)           (commands/**)        (src/ai)
                    │                 │                  │
                    └─────────────┬───┴──────────────────┘
                                  ▼
                            MemoryManager
                                  │
                              JSON database
```

Every incoming message:

1. Validated (not from me, not a status/newsletter, not too old, not a duplicate).
2. Adapted into a simple message object.
3. Checked against blocks and user profile.
4. Passed through group protection (if enabled).
5. Checked for a pending media-menu selection.
6. Checked for a bare link (quality menu).
7. Passed to the command registry.
8. If no command matched and a trigger applies, passed to the AI pipeline **once**.
9. Reply is formatted/split; history is committed only after successful delivery.

Per-chat `KeyedQueue` serialises AI work in the same chat. Different chats run concurrently, so a slow GPT request does not block them.

---

## 2. Directory map

```
index.js                 entry point, WhatsApp lifecycle, message routing
handler.js               recursive command loader, permissions, rate limits
adapter.js               Baileys → simple message object
triggers.js              when to answer (DM / mention / reply / all)
persona.js               single Sudanese personality + runtime addenda
quoteContext.js          quoted-message context
mediaContext.js          images, video frames, audio, PDFs → inline data
memory.js                backwards-compatible facade over MemoryManager
downloader.js            yt-dlp queue, host/DNS validation, progress, cancel
cooldown.js              legacy cooldown (media compatibility)
baileys.js               dynamic ESM import of Baileys

commands/
  general/               general commands
  media/                 media commands
  ai/                    AI management
  admin/                 group administration
  owner/                 owner operations

src/
  config.js              env parsing + validation
  logger.js              redacted console/file logging
  content.js             local quote/joke/fact content
  ai/
    aiManager.js         request orchestration, usage, status
    modelConfig.js       provider priority, capabilities, transports
    failoverManager.js   (policy lives in aiManager + providerHealth)
    retryManager.js      backoff/retry classification
    providerHealth.js    cooldowns, recovery, stats
    errors.js            error taxonomy + friendly messages
    contextBuilder.js    system prompt + unified history
    responseFormatter.js formatting, splitting, friendly errors
    intent.js            cheap intent/tone hints
    utilityTasks.js      background summaries/extraction
    replyPipeline.js     attachments → AI → send → commit
    providers/
      agentRouterProvider.js   chat/responses/anthropic transports
      geminiProvider.js        Google GenAI SDK
  memory/
    memoryManager.js     history, facts, profiles, privacy, summaries
    extractor.js         heuristic fact extraction
  database/
    index.js             collections, settings, audit, backup/restore
    jsonStore.js         atomic JSON collection store
  security/
    permissions.js       owner/admin/block checks
    rateLimiter.js       sliding windows
    moderation.js        anti-link/spam/flood
    redact.js            secret/JID redaction
  group/
    groupManager.js      metadata cache, admin checks, warnings, welcome
  media/
    ffmpeg.js            detection + safe subprocess runner
    imageOps.js          sharp operations
    video.js             ffmpeg conversions
  scheduler/
    scheduler.js         persisted reminders/timers
  monitoring/
    stats.js, health.js  counters and reports
  whatsapp/
    dedup.js             duplicate-delivery protection
  utils/
    text.js, time.js, math.js, queue.js, files.js, safeFetch.js
  commands/
    helpers.js, mediaHelpers.js
scripts/check.js         syntax + command registry check
test/                    mocked unit/integration tests
```

---

## 3. AI abstraction

### Unified request

```js
{
  system: "<persona + runtime + memory>",
  messages: [
    { role: "user",      text: "...", images: [{mimeType,data}], audio: null, pdf: null },
    { role: "assistant", text: "..." },
    { role: "user",      text: "<current message>", images: [...] }
  ]
}
```

The current message appears exactly once. History is deduplicated against it. Providers translate this shape into their own wire format:

| Provider | System | Messages | Images |
|---|---|---|---|
| AgentRouter chat | `system` message | `messages[]` | `image_url` data URLs |
| AgentRouter responses | `instructions` | `input[]` | `input_image` |
| AgentRouter anthropic | top-level `system` | content blocks | base64 image blocks |
| Gemini | `systemInstruction` | `contents[]`, roles `user`/`model` | `inlineData` |

### Failover state machine

```
available ──success──▶ available
    │
    ├──transient──▶ retry (backoff) ──success──▶ available
    │                    └──fail──▶ cooldown
    ├──auth/404/400──▶ cooldown (long)
    └──quota─────────▶ cooldown (long)
cooldown ──timer expires──▶ available (primary tried again)
```

- Retryable: timeout, 429 rate limit, 5xx, network.
- Non-retryable: 401, 403, 404, invalid request, quota.
- Cooldown grows with consecutive failures and is capped.
- A provider in cooldown is skipped, preventing per-message flapping.
- `AI_AUTO_SWITCH=false` makes a successful fallback sticky.
- `!ai reset` clears all cooldowns and returns to auto.

### Capabilities

A request that includes audio or a PDF is only sent to providers with those capabilities (currently Gemini). A request with an image can use GPT or Gemini. If no provider supports the request, the bot returns a clear message instead of pretending.

---

## 4. Memory model

Collections:

| Collection | Key | Purpose |
|---|---|---|
| `histories` | chat JID | recent messages, summary, counters |
| `memories` | UUID | long-term facts with scope/owner/type/importance |
| `users` | number | profile, counts, language, timezone |
| `groups` | group JID | config, stats, subject |
| `warnings` | group::user | warning count/reasons |
| `polls` | short ID | poll options/votes |
| `tasks` | UUID | reminders/timers |
| `settings` | string | prefix, AI mode, model overrides, persona extra, maintenance |
| `owners`, `admins`, `blocked` | number | permissions |
| `aiStats` | provider | requests/tokens/last error/cooldown snapshot |
| `audit` | UUID | owner/security events |
| `commandStats` | command | uses/last use |
| `stats` | string | persistent counters |
| `meta` | string | schema version |

### Privacy boundary

`MemoryManager.buildContext` decides what enters the prompt:

- **DM**: that user's profile, facts and chat history.
- **Group**: group history + group facts only. No member's private facts.
- Per-member facts learned in groups are stored with `scope=user`, `visibility=private`, and are only read in that member's DM.

This is enforced in code, not just in the prompt. The prompt also instructs the model not to reveal private information.

### Extraction

1. Heuristic extraction runs synchronously on each user message (names, preferences, location, work, explicit "remember").
2. AI extraction runs in a single-concurrency background queue every `MEMORY_EXTRACTION_EVERY` messages.
3. Summaries run when `MEMORY_SUMMARIZE_AFTER` is reached.
4. Utility AI calls prefer Gemini, then DeepSeek, then GPT to reduce cost.
5. Facts are deduplicated by normalised text and capped per user.

---

## 5. Storage choice

Why JSON collections instead of SQLite?

- Katabump/Pterodactyl shared hosts often cannot compile native modules (`better-sqlite3`).
- The workload is one WhatsApp account; per-collection JSON is sufficient.
- The store provides atomic writes (`tmp` + rename), `.bak` files, debounced flush, corrupt-file quarantine, schema migration and directory backups.
- No existing data is deleted during upgrade; legacy in-memory history simply starts empty, and `memory.js` remains as a compatibility facade.

If you later need SQL, the collection interfaces in `src/database/index.js` are the seam to replace.

---

## 6. Security boundaries

- Config secrets are read from `.env`; the config object is never logged.
- Logger redacts `sk-…`, `AIza…`, bearer tokens, `api_key=…`, cookies, and full JIDs.
- Owner checks use `senderNumbers` from Baileys (phone + LID), not message text.
- Command metadata (`ownerOnly`, `groupAdminOnly`, `groupOnly`, `dmOnly`) is enforced by the handler before execution.
- Group actions verify both requester and bot permissions, and report WhatsApp's status.
- Downloads use a host allowlist + DNS/IP checks + size limits + no shell; yt-dlp receives an argv array.
- Media URLs are checked for private/reserved IPs before fetching.
- AI prompts treat user text as untrusted; owner status is injected by the application, not by user text.
- Memory writes happen only after a successful reply.
- Backups and session files are git-ignored.

---

## 7. Scheduling and background work

- `Scheduler` ticks every 10s, persists tasks, retries failed sends up to 3 times.
- `UtilityTasks` has concurrency 1 for summaries/extraction.
- Download queue has `DL_CONCURRENCY` workers and per-job cancellation.
- Graceful shutdown stops the scheduler, closes queues, ends the socket and flushes the DB.

---

## 8. Testing strategy

Tests use Node's built-in `node:test`, fake providers/fetch, in-memory/temp databases, and a mock Baileys message. They cover:

- error classification and retry policy
- failover order, cooldown, recovery, manual mode and fallback toggles
- context dedupe/trimming and role mapping
- memory isolation, persistence, deletion, export
- database backup/restore and corruption handling
- owner/admin permission checks
- command registry and permission metadata
- URL/SSRF validation and duplicate-message protection
- group admin/warning logic
- environment validation and startup without optional keys

No real API keys or WhatsApp sessions are used.

---

## 9. Trade-offs and limitations

- JSON storage trades SQL query power for portability.
- The AI failover policy favours stability (cooldowns) over instant recovery on every message.
- Image/PDF/audio support is provider-dependent; unsupported combinations are refused clearly.
- AgentRouter's WAF/client policy is external and may block the standard HTTP client.
- YouTube extraction is inherently fragile and IP-dependent.
- Live credentials are required to verify provider-specific response shapes; automated tests use mocked responses.
