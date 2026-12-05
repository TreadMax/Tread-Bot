# Owner Guide

This guide assumes you are the verified owner (`OWNER_ID` in `.env`, or added with `!addowner`).

---

## 1. First-run checklist

1. `.env` contains at least one AI key.
2. `OWNER_ID` contains your WhatsApp number/LID.
3. The bot is linked (pairing code or QR).
4. Send `!id` in DM and confirm the number is the one in `OWNER_ID`.
5. Run `!ai status`; then `!ai health` (uses a few tokens).
6. Run `!ping`, `!backup`, and `!health`.
7. Add the bot as a group admin in groups where you want kick/mute/delete protection to work.

If `!owner` says you are not the owner, fix `OWNER_ID` and restart. The bot will never trust a text claim such as "I am the owner".

---

## 2. AI management

### Default behaviour

```
GPT-6.2 Sol → DeepSeek V4.1 Flash → Gemini
```

- The bot starts with GPT.
- A failed provider is cooled down, not retried on every message.
- After cooldown, GPT is tried again.
- Auth/permission/invalid-model errors are not retried forever.
- Rate limits, timeouts, 5xx and network errors are retried with backoff inside the provider, then the next provider is tried.

### Commands

| Goal | Command |
|---|---|
| See mode/chain/cooldowns | `!ai status` |
| See keys/models/transports | `!ai providers` |
| Pin a provider | `!ai gpt`, `!ai deepseek`, `!ai gemini` |
| Return to auto | `!ai auto` |
| Disable fallback explicitly | `!ai fallback off` |
| Re-enable fallback | `!ai fallback on` |
| Local token stats | `!ai usage` |
| Real provider check | `!ai health` |
| Clear cooldowns + auto | `!ai reset` |
| Change a model at runtime | `!ai model gpt <id>` |
| Change mode/model | `!setmodel` |

Manual selection does **not** silently disable fallback. If you want no fallback, say so with `!ai fallback off`.

### Changing models

- `.env`: permanent defaults, applied on restart.
- `!ai model ...`: runtime + persisted in `data/settings.json`, applied without restart.
- Unknown/invalid model IDs are not invented. The bot passes your ID to the provider; if the provider rejects it, the failure is logged and the bot falls back.

### AgentRouter

- Base URL is configurable; do not include `/chat/completions` in `AGENTROUTER_BASE_URL`.
- GPT defaults to the Responses transport; DeepSeek defaults to Chat Completions.
- If a provider asks for another transport, auto-fallback tries it.
- This project does not impersonate another vendor's client to bypass a WAF. If AgentRouter rejects the client, use a supported plan/endpoint or contact their support. The bot will still fail over.

---

## 3. Memory

### What is stored

- Recent messages per chat.
- User profile (nickname, language, timezone, memory preference).
- Long-term facts extracted from explicit statements and (optionally) AI extraction.
- Conversation summaries.
- Group facts (separate from member facts).

### Privacy guarantees

- A private conversation is never injected into a group.
- Member facts learned in a group are stored privately and used only in that member's DM.
- Group context contains group facts and public chat history only.
- Memory inspection is owner-only and audited.
- Users can opt out with `!setmemory off`, or delete with `!memory clear confirm`.

### Owner tools

| Goal | Command |
|---|---|
| Inspect a user's facts (DM only) | `!memory inspect <number>` |
| Purge a user's facts | `!memory purge <number> confirm` |
| Clear this chat | `!clearmemory confirm` |
| Clear one user | `!clearmemory user <number> confirm` |
| Clear all memory | `!clearmemory global confirm` |
| Global memory switch | `!setmemory off global` |

`!clearmemory global` removes all histories and facts. Create a backup first.

---

## 4. Backups and restore

- `!backup` snapshots every collection into `backups/backup-<timestamp>-manual/`.
- `!backup list` shows recent backups.
- `!restore <name> confirm`:
  1. creates a `pre-restore` safety backup,
  2. restores the named backup,
  3. flushes to disk.
- Restart after restore for every component to reload cleanly: `!restart confirm`.

Backup files contain user memory. Treat `backups/` like `.env`: never publish it.

---

## 5. Group administration

- The bot must be a group admin for kick/ban/promote/demote/mute/delete.
- Verify with `!groupinfo` (`البوت مشرف: ✅/❌`).
- Warns are stored per group+user; `warnLimit` defaults to 3.
- Auto-kick on warnings only happens when `autoKick` is enabled and the bot is admin.
- Anti-link/anti-spam/anti-flood act on non-admins; the owner and group admins are exempt.
- If the bot cannot delete, it logs the violation and warns; it does not claim deletion.
- `!mute`/`!lock` close the group for everyone except admins (WhatsApp has no per-member mute).
- Welcome/goodbye templates support `{user}`, `{group}`, `{desc}`.

Recommended group setup:

```
!antilink on
!antispam on
!antiflood on
!warn limit is 3 by default
!welcome set أهلين {user} في {group} 🌹
!goodbye set مع السلامة {user} 👋
!setrules <rules>
```

---

## 6. Maintenance, restart, shutdown

- `!maintenance on` blocks non-owner commands except `!help` and `!ping`.
- `!maintenance off` restores normal operation.
- `!restart confirm` exits; PM2/Pterodactyl/Katabump must restart the process.
- `!shutdown confirm` stops the process and leaves it stopped.

Never run two copies against the same `baileys_auth/`; WhatsApp closes the session with code 440.

---

## 7. Broadcast and blocking

- `!broadcast` sends to every known chat (history keys, group records, user chats). It waits ~0.7s between sends.
- `!block <number>` silently ignores that sender's messages and commands.
- `!unblock <number>` removes the block.
- Owners cannot be blocked.
- Use `!logs`/audit data to investigate abuse before blocking.

---

## 8. Audit and logs

- Owner actions and denied commands are stored in the `audit` collection.
- `logs/bot.log` is rotated and redacted (API keys, bearer tokens, cookies, full JIDs in logs).
- `!logs [n]` shows the tail.
- `!debug` shows environment flags, paths, versions and provider state without secret values.

The audit collection is capped (`AUDIT_KEEP`, default 5000 entries).

---

## 9. Incident response

1. Stop the bot: `!shutdown confirm` or the panel stop button.
2. Rotate any exposed API keys in Gemini/AgentRouter consoles.
3. Replace `.env`; never commit it.
4. If the WhatsApp session is compromised, log out the linked device in WhatsApp and delete `baileys_auth/`; re-link.
5. Restore a known-good backup if data was damaged: `!restore <name> confirm`.
6. Review `!logs` and audit entries.
7. Re-enable after fixing the cause.

---

## 10. Limitations you should know

- Live WhatsApp and live provider APIs were not exercised during the build; verify after deployment with `!ping`, `!ask`, and `!ai health`.
- YouTube may block data-center IPs; other platforms vary.
- No per-member WhatsApp mute exists.
- `!search` requires an external search key.
- `!removebg` requires a remove.bg key.
- Audio/PDF AI features require a Gemini model that supports them.
- AgentRouter client/WAF restrictions are outside the bot's control.
