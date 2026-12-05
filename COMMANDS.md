# Tread Bot — Command Reference

Default prefix: `!` (change with `!setprefix <prefix>`, owner only).

Permissions:

- **Everyone** — works in private chats and in groups where the bot is addressed, unless marked.
- **DM** — private chat only (privacy commands).
- **Group admin** — WhatsApp group admin or bot owner.
- **Bot admin** — owner or a bot-level admin (`!addadmin`).
- **Owner** — verified via trusted WhatsApp sender IDs, never via text claims.

Commands that change WhatsApp state only report success after WhatsApp accepts the action.

---

## General

| Command | Usage | Notes |
|---|---|---|
| `!help` | `!help [command]` | Lists commands; hides owner commands from non-owners. |
| `!ping` | `!ping` | Latency, uptime, AI status. Works in maintenance mode. |
| `!about` | `!about` | Version, providers, memory stats. |
| `!info` | `!info` | Chat/profile info. |
| `!id` | `!id` | Your WhatsApp IDs; full in DM, masked in groups. |
| `!owner` | `!owner` | Owner info; full IDs only for the owner. |
| `!ask` | `!ask <question>` | AI answer, also works in groups without mention. |
| `!reset` | `!reset` / `!reset facts confirm` / `!reset all confirm` | Clears chat memory; facts require confirmation. Group history reset needs group admin/owner. |
| `!memory` | `!memory [help\|show\|search\|add\|delete\|clear\|export]` | Private memory. Detail commands are DM-only. |
| `!profile` | `!profile` / `!profile set name <name>` / `set lang ar\|en` / `set timezone <IANA>` | Profile edits are DM-only. |
| `!stats` | `!stats` | Your stats; owner sees global stats. |
| `!time` | `!time [city\|timezone]` | Uses `TZ` by default. |
| `!date` | `!date [timezone]` | Today's date. |
| `!weather` | `!weather [city]` | Open-Meteo, no API key. Default Khartoum. |
| `!translate` | `!translate <lang> <text>` | AI translation; reply to text also works. |
| `!define` | `!define <word>` | English via dictionaryapi.dev; Arabic via AI. |
| `!wiki` | `!wiki [lang] <topic>` | Wikipedia search + intro summary. |
| `!search` | `!search <query>` | Requires `BRAVE_SEARCH_API_KEY` or `TAVILY_API_KEY`; otherwise says so. |
| `!calculate` | `!calculate 12*(3+4)` | Safe parser; no `eval`. |
| `!pick` | `!pick tea, coffee, juice` | Random choice. |
| `!choose` | `!choose tea, coffee` | Alias-style random choice. |
| `!remind` | `!remind 10m text` / `!remind 21:30 text` / `!remind list` / `!remind cancel <id>` | Persistent scheduler, max 30 days. |
| `!timer` | `!timer 5m [label]` / `!timer list` / `!timer cancel <id>` | Persistent timer. |
| `!poll` | `!poll Question \| option1 \| option2` / `results <id>` / `list` / `close <id>` / `delete <id> confirm` | Up to 10 options, 5 open polls per chat. |
| `!vote` | `!vote <pollId> <optionNumber>` | One vote per user; voting again replaces it. |
| `!quote` | `!quote [topic]` | Local quote collection. |
| `!joke` | `!joke` | Local, clean jokes. |
| `!fact` | `!fact` | Local facts. |
| `!motivate` | `!motivate` | Local motivational line. |
| `!shorten` | `!shorten <url>` | TinyURL; public http(s) URLs only. |
| `!summarize` | `!summarize <text>` or reply to text | AI summary. |

---

## AI management (owner only)

| Command | Effect |
|---|---|
| `!ai status` | Active mode, provider chain, cooldowns, totals. |
| `!ai providers` | Configured providers, masked keys, models, transports, capabilities. |
| `!ai gpt` | Manually prefer GPT; fallback stays enabled unless turned off. |
| `!ai deepseek` | Manually prefer DeepSeek. |
| `!ai gemini` | Manually prefer Gemini. |
| `!ai auto` | Restore GPT → DeepSeek → Gemini. |
| `!ai fallback on\|off` | Explicitly enable/disable fallback. |
| `!ai usage` | Local token/request statistics. |
| `!ai health` | Real health request per configured provider (uses a few tokens). |
| `!ai reset` | Clear cooldowns and return to auto mode. |
| `!ai model <provider> <id>` | Change a model at runtime; persisted in `data/settings.json`. |

Related: `!setmodel`, which accepts `auto`, a provider name, or `provider model-id`.

---

## Media

| Command | Usage | Notes |
|---|---|---|
| `!dl` | `!dl [audio] <link>` | Quality menu or direct audio. `!dl cancel`, `!dl status`. |
| `!play` | `!play <song name\|link>` | yt-dlp search or link; sends audio. |
| `!sticker` | reply to image/GIF/short video | Converts to WebP sticker; video needs ffmpeg. |
| `!toimg` | reply to sticker/image | Converts to PNG. |
| `!tovideo` | reply to image/sticker | 3-second MP4. |
| `!toaudio` | reply to video/audio/document | m4a audio. |
| `!tomp3` | reply to video/audio/document | MP3. |
| `!tomp4` | reply to video/audio/document | MP4. |
| `!compress` | reply to image/video | Image quality 70 / video CRF 28. |
| `!resize` | `!resize 800x600` or `50%` | Images, max 4096px. |
| `!crop` | `!crop 512` or `!crop 800x600` | Centre crop/cover. |
| `!blur` | `!blur [1-100]` | Images. |
| `!enhance` | reply to image | Normalise + sharpen + slight saturation. |
| `!removebg` | reply to image | Requires `REMOVEBG_API_KEY`. |
| `!caption` | reply to image/video | AI description; custom instruction supported. |
| `!ocr` | reply to image/PDF | AI text extraction. |
| `!lyrics` | `!lyrics artist - title` | lyrics.ovh. |
| `!transcribe` | reply to voice/audio | Gemini only. |
| `!videoinfo` | `!videoinfo <link>` | yt-dlp metadata. |
| `!mediainfo` | reply to audio/video/document | ffprobe metadata. |

Media commands are rate-limited (`MEDIA_RATE_LIMIT`). Downloads respect `DL_MAX_MB`. Only allow-listed hosts are accepted.

---

## Group administration

| Command | Permission | Notes |
|---|---|---|
| `!warn @user [reason]` | Group admin | Cannot warn admins/protected users. Auto-kick only if `autoKick` and bot is admin. |
| `!warnings [@user]` | Self; others need group admin | Shows warning history. |
| `!kick @user [reason]` | Group admin + bot admin | Refuses admins; reports WhatsApp status. |
| `!ban @user [reason]` | Group admin + bot admin | Kick + bot block. |
| `!unban @user\|number` | Group admin | Removes bot block; does not re-add to group. |
| `!mute` / `!lock` | Group admin + bot admin | Group announcement mode. |
| `!unmute` / `!unlock` | Group admin + bot admin | Opens group. |
| `!promote @user` | Group admin + bot admin | Refuses protected users. |
| `!demote @user` | Group admin + bot admin | Refuses protected users. |
| `!groupinfo` | Everyone in group | Subject, description, counts, flags, bot-admin status. |
| `!rules` | Everyone in group | Stored rules. |
| `!setrules <text>` / `!setrules clear` | Group admin | Max 2000 chars. |
| `!welcome [on\|off\|set <text>]` | Group admin | Placeholders `{user}`, `{group}`. |
| `!goodbye [on\|off\|set <text>]` | Group admin | Placeholders `{user}`, `{group}`. |
| `!antilink on\|off` | Group admin | Bot must be admin to delete. |
| `!antispam on\|off\|kick\|warn` | Group admin | Repeated identical messages. |
| `!antiflood on\|off` | Group admin | 15 messages / 15s triggers a warning. |
| `!admins` | Everyone in group | Lists group admins. |

Group protection runs before commands/AI. Group admins and the owner are exempt. If the bot is not an admin it cannot delete/kick and says so.

---

## Owner

| Command | Usage | Notes |
|---|---|---|
| `!restart` | `!restart confirm` | Requires a process manager/panel to come back. |
| `!shutdown` | `!shutdown confirm` | Stops the process. |
| `!broadcast` | `!broadcast <text>` | Sends to all known chats, throttled. |
| `!block` | `!block <number\|@user>` | Blocks bot use. Cannot block owners. |
| `!unblock` | `!unblock <number\|@user>` | Removes bot block. |
| `!addowner` | `!addowner <number>` | Adds a DB owner. |
| `!removeowner` | `!removeowner <number> confirm` | `OWNER_ID` env owners are protected. |
| `!addadmin` | `!addadmin <number>` | Bot-level admin. |
| `!removeadmin` | `!removeadmin <number>` | Removes bot admin. |
| `!setprefix` | `!setprefix .` | 1–3 chars, no spaces. |
| `!setname` | `!setname Tread` | WhatsApp profile name (1–25 chars). |
| `!setbio` | `!setbio <text>` | WhatsApp status (1–139 chars). |
| `!setmodel` | `!setmodel [provider] [model-id]` | AI mode/model. |
| `!setpersona` | `!setpersona <text>` / `reset` | Extra owner instructions for all providers. |
| `!setmemory` | `!setmemory on\|off [global\|chat\|user]` / `status` | Memory controls. |
| `!clearmemory` | `!clearmemory confirm` / `user <number> confirm` / `global confirm` | Destructive; audited. |
| `!backup` | `!backup [label]` / `!backup list` | Creates/list backups. |
| `!restore` | `!restore <name> confirm` | Restores; creates a safety backup first. |
| `!logs` | `!logs [1-200]` | Tail of redacted log. |
| `!debug` | `!debug` | Diagnostics; no secret values. |
| `!maintenance` | `!maintenance on\|off\|status` | Non-owner commands blocked except `help`/`ping`. |
| `!health` | `!health` | System + AI snapshot. |
| `!system` | `!system` | Detailed runtime stats. |
| `!users` | `!users [search]` | Known users. |
| `!groups` | `!groups [search]` | Known groups. |

All owner commands are audited (actor, action, target, time) in the `audit` collection.

---

## Prefix and language

- Default prefix `!`; Arabic aliases are provided for many commands (e.g. `!تحميل`, `!ذاكرة`, `!تحذير`).
- Responses follow the user's language; the default personality is natural Sudanese Arabic.
- `!setmemory off` stops new memory persistence for that user/chat; existing memory remains until `!reset facts confirm` or `!memory clear confirm`.
