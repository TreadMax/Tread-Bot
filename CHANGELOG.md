# Changelog

## 2.0.0 — 2026-12-06

A full reliability, intelligence and security upgrade of the original Baileys + Gemini bot. Existing entry points (`index.js`, `handler.js`, `adapter.js`, `memory.js`, `persona.js`, `downloader.js`) are preserved or extended; working download and WhatsApp session architecture was not replaced.

### Added

- **Multi-provider AI**
  - AgentRouter provider with `chat`, `responses` and `anthropic` transports.
  - GPT-6.2 Sol primary, DeepSeek V4.1 Flash secondary, Gemini third.
  - Automatic capability-aware selection (vision/audio/PDF).
  - Retry with exponential backoff and jitter.
  - Error taxonomy: auth, permission, not found, timeout, rate limit, quota, server, network, invalid request, context length.
  - Provider cooldown, automatic recovery, health snapshots and usage/token stats.
  - Manual provider mode with an explicit fallback toggle.
  - Runtime model change and persistence.

- **Unified AI context**
  - One system prompt and one personality across all providers.
  - Provider-independent message history.
  - Current-message deduplication.
  - Quote, image, video-frame, audio and PDF handling.
  - History trimming and conversation summaries.
  - Commit-on-success only.

- **Memory**
  - Persistent short-term history per chat.
  - Long-term facts, profiles, preferences and summaries.
  - Heuristic + AI memory extraction in a background queue.
  - Memory search, delete, clear, export, TTL, limits and expiry.
  - Strict privacy: private facts never enter group context.
  - `!memory`, `!profile`, `!reset`, `!setmemory`, `!clearmemory`.

- **Personality**
  - Central Sudanese-Arabic persona with tone adaptation.
  - Owner/group/serious/sad/technical runtime addenda.
  - Owner instructions via `!setpersona`.
  - Anti-prompt-injection rules and no secret disclosure.

- **Commands**
  - General: help, ping, about, info, id, owner, ask, reset, memory, profile, stats, time, date, weather, translate, define, wiki, search, calculate, pick, choose, remind, timer, poll, vote, quote, joke, fact, motivate, shorten, summarize.
  - Media: dl, play, sticker, toimg, tovideo, toaudio, tomp3, tomp4, compress, resize, crop, blur, enhance, removebg, caption, ocr, lyrics, transcribe, videoinfo, mediainfo.
  - Group admin: warn, warnings, kick, ban, unban, mute, unmute, promote, demote, groupinfo, rules, setrules, welcome, goodbye, antilink, antispam, antiflood, lock, unlock, admins.
  - AI: status, providers, gpt, deepseek, gemini, auto, usage, health, reset, model.
  - Owner: restart, shutdown, broadcast, block, unblock, addowner, removeowner, addadmin, removeadmin, setprefix, setname, setbio, setmodel, setpersona, setmemory, clearmemory, backup, restore, logs, debug, maintenance, health, system, users, groups.

- **Group protection**
  - Warning system with optional auto-kick.
  - Anti-link, anti-spam, anti-flood.
  - Welcome/goodbye templates.
  - Rules storage.
  - Real WhatsApp permission checks and honest result reporting.

- **Media improvements**
  - Download queue with configurable concurrency and per-job cancellation.
  - Live progress updates with throttling.
  - Host allowlist + DNS/IP SSRF checks.
  - Stale-job cleanup instead of deleting the whole downloads directory at startup.
  - ffmpeg/ffprobe detection via env, `bin/`, winget and PATH.
  - Image tools (sharp) and video/audio conversions (ffmpeg).
  - AI caption/OCR/transcription where supported.

- **Operations**
  - Structured redacted logging with rotation.
  - Persistent stats, audit log and command stats.
  - Scheduler for reminders/timers.
  - Health/system/debug reports.
  - Backup/restore with safety backup.
  - Graceful shutdown.
  - Duplicate-message protection.
  - Per-chat AI queue.
  - Maintenance mode.
  - `npm test`, `npm run check`.

### Changed

- `memory.js` is now a compatibility facade over the persistent, privacy-aware memory manager.
- `handler.js` loads commands recursively, supports categories, permissions, dynamic prefixes and rate limits.
- `downloader.js` no longer deletes the downloads directory on import and no longer blocks the whole bot with a single `busy` flag.
- `persona.js` now prioritises natural Sudanese Arabic and builds runtime tone addenda.
- `.env.example`, `SETUP.md`, `README.md` and command documentation updated.
- `package.json` version `2.0.0`, added test/check scripts. No new runtime dependencies were added.

### Fixed

- AI failures no longer save failed/partial replies to history.
- The current user message is no longer duplicated on retry/fallback.
- Provider selection no longer retries invalid keys or invalid model IDs forever.
- Group admin actions no longer claim success before WhatsApp confirms.
- Removed the startup deletion of active/in-progress downloads.
- Old/non-image media no longer breaks image context handling.
- Memory is isolated between private chats and groups.

### Security

- Owner validation uses WhatsApp sender IDs (phone + LID), not message content.
- Secrets and full JIDs are redacted from logs.
- SSRF-safe fetch for user-influenced URLs.
- Host allowlist and DNS/IP checks for downloads.
- Subprocesses use argv arrays; no shell.
- File names, paths and backup names are sanitised.
- Rate limits for commands, AI and media.
- Audit entries for owner and moderation actions.
- Backup/restore require owner + confirmation.
- `.gitignore` excludes `.env`, sessions, data, backups, logs, downloads and binaries.

### Compatibility

- Node.js 20+.
- CommonJS entry point; Baileys loaded via dynamic import (existing approach preserved).
- Existing WhatsApp auth directory (`baileys_auth/`) is reused.
- Existing `.env` keys (`GEMINI_API_KEY`, `GEMINI_MODEL`, `OWNER_ID`, `PAIRING_PHONE`) remain valid.
- Existing download host allowlist and yt-dlp binary location preserved.

### Verification status

- Automated tests use mocked providers/fetch and a temporary database; no real API keys, WhatsApp connection or external services are used.
- Real AgentRouter, Gemini and WhatsApp behaviour must be verified after deployment with your credentials (`!ping`, `!ask`, `!ai health`, a test group).
- AgentRouter's WAF/client policy and model availability are external dependencies and may change.
- `gemini-3.5-flash` remains the default Gemini ID from the original project; verify the ID available to your key.
