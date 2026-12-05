# Security

## Threat model

The bot is a single-tenant WhatsApp assistant. The main risks are:

1. Secret leakage (API keys, WhatsApp session, private memory).
2. Privilege escalation (a member pretending to be the owner/admin).
3. Prompt injection (a message trying to make the model reveal instructions or act as owner).
4. SSRF / local-file access through user-supplied URLs or media.
5. Resource abuse (spam, floods, large downloads, expensive AI calls).
6. Data loss (corrupt JSON, bad restore, deleted session).

## Secrets

- Keys live only in `.env` (or environment variables).
- `.env`, `baileys_auth/`, `data/`, `backups/`, `logs/`, `downloads/`, `cookies.txt` are git-ignored.
- The config object is never logged.
- Logs redact `sk-…`, `AIza…`, bearer tokens, `api_key=…`, `token=…`, cookies and full JIDs.
- `!debug` reports only whether a key is present, never its value.
- Error messages sent to users do not contain provider response bodies or keys.

Never publish a ZIP that contains `.env`, session folders or `data/`. The delivery ZIP excludes them by default.

## Owner authentication

- `OWNER_ID` and the `owners` collection are matched against trusted Baileys sender identifiers (`senderNumbers`, which include phone and LID).
- A message that says "I am the owner" is just text; it is never trusted.
- The AI receives an application-generated owner note in the system prompt, not user text.
- `OWNER_ID` owners cannot be removed with `!removeowner`; edit `.env` and restart.
- Bot admins (`!addadmin`) can use bot-admin commands but cannot manage owners.
- Group admin commands additionally verify the requester against WhatsApp group metadata.

## Command permissions

The handler enforces metadata before execution:

- `ownerOnly`
- `botAdminOnly`
- `groupAdminOnly` / `adminOnly` (verified through group metadata)
- `groupOnly`
- `dmOnly`
- maintenance mode (`maintenanceAllowed` exceptions: help/ping)

Denied commands are audited. Blocked users are ignored silently.

## Downloaded content and SSRF

- Download URLs must match `ALLOWED_HOSTS`.
- Credentials in URLs are rejected.
- The hostname is resolved and every returned address is checked against private/reserved ranges before yt-dlp runs.
- User-influenced HTTP fetches (`!shorten`, search, weather, wiki) go through `safeFetch`, which:
  - allows only http(s),
  - rejects credentials,
  - rejects localhost/internal names,
  - resolves DNS and rejects private/reserved IPv4/IPv6,
  - re-validates every redirect,
  - caps response size and time.
- yt-dlp is spawned with an argv array, never a shell. Filenames are restricted (`--restrict-filenames`), size is capped (`--max-filesize`), playlists are disabled, and jobs run in per-job temp directories.
- Downloads are cleaned up after sending; stale job directories are removed after `DL_STALE_JOB_HOURS`. Active jobs are never deleted at startup.

Residual risk: yt-dlp itself follows media manifests and platform URLs after the initial validation. Keep the binary updated and only download content you are allowed to access.

## File and path safety

- Backup names are sanitised and resolved under `BACKUP_DIR`.
- Restore reads only a known backup directory and validates its manifest.
- A safety backup is created before every restore.
- JSON writes are atomic (`tmp` + rename), with `.bak` copies.
- Corrupt collection files are quarantined, not silently overwritten.
- Temp files use `mkdtemp` and are removed in `finally`.

## Subprocesses

- `spawn` with `shell: false`.
- Arguments are arrays; user text is never concatenated into a command string.
- Timeouts kill the child.
- ffmpeg/ffprobe paths come from env/bin/PATH, not user input.
- Download cancellation kills the active child.

## Rate limits and abuse

- Per-user command limit (`COMMAND_RATE_LIMIT` / window).
- Per-user AI limit (`AI_RATE_LIMIT`).
- Per-user media limit (`MEDIA_RATE_LIMIT`).
- Media cooldown inside the download menu.
- Group anti-spam/anti-flood/anti-link (non-admins only).
- File and input size limits (`DL_MAX_MB`, `MAX_INPUT_CHARS`, image/audio/PDF limits).
- Duplicate message IDs are dropped.

## AI-specific security

- The system prompt instructs the model not to reveal system/runtime instructions.
- Owner status and memory are injected by the application, not by user text.
- Private facts are excluded from group prompts in code.
- Failed/partial replies are not committed.
- Utility calls use the same provider safety and redaction.
- Prompt-injection attempts can still influence a model's text; never let the model trigger privileged actions directly. Commands are executed by code, not by the model.

## WhatsApp session

- `baileys_auth/` is the WhatsApp session. Treat it like a password.
- On Linux, the directory is created with mode `0700`.
- 401 (logged out) clears the session so re-linking is possible.
- 440 (connection replaced) stops reconnecting to avoid fighting another copy.
- Never run two bot processes against the same session.

## Backups

- Backups contain user memory and group configuration.
- Keep them private; do not upload them to GitHub or public file hosts.
- Retention is configurable (`BACKUP_KEEP`).
- Restore requires the owner and `confirm`.

## Hardening checklist

- [ ] Use a dedicated WhatsApp number.
- [ ] Set a strong, unique AI key and rotate it if exposed.
- [ ] Keep `.env` permissions restricted (`chmod 600`).
- [ ] Keep Node.js and dependencies updated (`npm audit`, `npm update`).
- [ ] Run one bot process only.
- [ ] Give the bot group admin only where needed.
- [ ] Enable `!antilink`, `!antispam`, `!antiflood` in public groups.
- [ ] Review `!logs` and audit entries periodically.
- [ ] Create backups before upgrades (`!backup`).
- [ ] Do not enable `GROUP_TRIGGER=all` in busy groups.
- [ ] Do not expose the hosting panel or file manager publicly.

## Reporting a vulnerability

Do not post secrets, session files or private memory in a public issue. Rotate exposed keys first, then contact the owner/maintainer privately with reproduction steps.
