# تشغيل Tread Bot 2.0

دليل مختصر وعملي. الإعدادات كلها من ملف `.env` فقط.

---

## 1. المتطلبات

- Node.js **20 أو أحدث**
- npm
- رقم واتساب للبوت
- مفتاح Gemini و/أو مفتاح AgentRouter
- اختياري: ffmpeg / ffprobe (للتحويلات الصوتية والفيديو والملصقات المتحركة)
- yt-dlp: البوت ينزّلو تلقائيًا لأول مرة، أو ارفعو في مجلد `bin`

---

## 2. إعداد الملفات

1. حمّل المشروع وفك الضغط.
2. افتح Terminal في مجلد المشروع:

```bash
npm install
```

3. انسخ `.env.example` إلى `.env`:

- Windows: `copy .env.example .env`
- Linux/macOS: `cp .env.example .env`

4. افتح `.env` واملأ القيم (التفاصيل تحت).
5. شغّل:

```bash
npm start
```

---

## 3. القيم المطلوبة في `.env`

### مفتاح Gemini

```env
GEMINI_API_KEY=ضع_مفتاح_جيميناي_هنا
GEMINI_MODEL=gemini-3.5-flash
```

الموديل لازم يكون متاح لحسابك. لو مش متأكد، افتح Google AI Studio وشوف أسماء الموديلات المتاحة لحسابك.

### مفتاح AgentRouter

```env
AGENTROUTER_API_KEY=ضع_مفتاح_AgentRouter_هنا
AGENTROUTER_BASE_URL=https://agentrouter.org/v1
AGENTROUTER_GPT_MODEL=gpt-6.2-sol
AGENTROUTER_DEEPSEEK_MODEL=deepseek-v4.1-flash
AGENTROUTER_GPT_TRANSPORT=responses
AGENTROUTER_DEEPSEEK_TRANSPORT=chat
AGENTROUTER_AUTO_TRANSPORT=true
```

- مفتاح AgentRouter مش مفتاح OpenAI رسمي.
- أسماء الموديلات يجب أن تطابق اللي في حسابك بالضبط.
- لو GPT رجع خطأ يطلب `/v1/responses`، البوت بيجرب الـ transport التاني تلقائيًا لو `AGENTROUTER_AUTO_TRANSPORT=true`.
- لو AgentRouter رفض عميل Node العادي بسبب WAF/خطة الحساب، البوت بيسجل السبب ويعمل failover. استخدم الـ endpoint الرسمي المدعوم لحسابك أو تواصل مع دعم AgentRouter.

### رقم البوت للربط

```env
PAIRING_PHONE=249XXXXXXXXX
```

- أرقام فقط، مع كود الدولة، بدون `+` أو مسافات.
- يُستخدم مرة واحدة لطلب كود الربط.

### رقم المالك

```env
OWNER_ID=249XXXXXXXXX
```

- رقمك مع كود الدولة.
- تقدر تحط LID كمان مفصول بفاصلة: `OWNER_ID=249...,123456789...`
- البوت بيتحقق من الملكية من معرّفات واتساب الموثوقة، مش من كلام المستخدم.
- بعد التشغيل، افتح محادثة خاصة مع البوت واكتب `!id`، وانسخ الرقم/الـ ID لو احتجت.

---

## 4. الربط واتساب

1. شغّل `npm start`.
2. في السجل هيظهر:
   - `🔑 pairing code for 249...: XXXX-XXXX` لو `PAIRING_PHONE` متظبط.
   - أو QR code لو `PAIRING_PHONE` فاضي.
3. في تلفون البوت:
   - واتساب → الأجهزة المرتبطة → ربط جهاز → **الربط برقم الهاتف بدلاً من ذلك**.
   - أدخل الكود.
4. أول مرة ممكن تشوف `connection closed (code=515)` — دا طبيعي وبيرجع لوحدو.
5. جرب `!ping` من رقمك.
6. جرب `!ai health` من حساب المالك (بيستهلك tokens بسيطة).

---

## 5. لوحة Katabump / Pterodactyl

### أ. الرفع الأول

1. من تبويب **Files**:
   - امسح `node_modules` و`package-lock.json` القديمين لو موجودين.
   - امسح `baileys_auth` و`bot-session` و`.wwebjs_cache` لو كان في نسخة قديمة.
   - **لا تمسح** `.env` الحالي.
2. ارفع ملف المشروع (ZIP) واختار **Unarchive**.
3. تأكد إن `index.js` و`package.json` في المجلد الرئيسي مش جوه مجلد فرعي.
4. افتح `.env` واملأ:
   ```env
   GEMINI_API_KEY=...
   AGENTROUTER_API_KEY=...
   AGENTROUTER_BASE_URL=https://agentrouter.org/v1
   AGENTROUTER_GPT_MODEL=gpt-6.2-sol
   AGENTROUTER_DEEPSEEK_MODEL=deepseek-v4.1-flash
   PAIRING_PHONE=249XXXXXXXXX
   OWNER_ID=249XXXXXXXXX
   ```
5. شغّل السيرفر. اللوحة هتعمل `npm install` تلقائيًا لو الegg بيسمح.
6. راقب السجل للـ pairing code.

### ب. ffmpeg على الاستضافة

- بعض eggs بتجي فيها ffmpeg. جرّب `!tomp3`؛ لو ظهر إن ffmpeg ناقص:
  - ارفع `ffmpeg` و`ffprobe` (نسخة Linux x86_64/Musl حسب السيرفر) في مجلد `bin`.
  - أو ظبط `FFMPEG_PATH` و`FFPROBE_PATH` في `.env`.
- البوت بيدوّر كمان في `PATH` و`bin/` قبل ما يقول إنه ناقص.

### ج. yt-dlp

- البوت بينزّل `yt-dlp` تلقائيًا في `bin/` أول استخدام لـ `!dl`.
- لو GitHub محجوب من السيرفر، ارفع `yt-dlp` يدويًا في `bin` واعمل `chmod +x`.
- أو ظبط `YTDLP_PATH` لمسار الملف.

### د. إعادة التشغيل

- لو اللوحة بتشغّل البوت تلقائيًا بعد التوقف، `!restart confirm` كافي.
- لو ما في process manager، شغّلو من الكونسول بعد الإيقاف.
- `!shutdown confirm` بيوقف العملية عمدًا.

### هـ. التحديث من GitHub

لو بترفع الكود على GitHub وبتسحب على السيرفر، لازم ترفع الملفات الجديدة **وتحذف** الملفات القديمة. وإلا السيرفر هيفضل يشغّل الكود القديم.

---

## 6. التخزين والنسخ الاحتياطي

- البيانات في `data/` (JSON منظم، كتابة atomically).
- النسخ الاحتياطية في `backups/`.
- السجلات في `logs/bot.log` مع تدوير.
- الجلسة في `baileys_auth/`.
- **لا ترفع** `.env` ولا `baileys_auth` ولا `data` ولا `backups` على GitHub ولا تشاركها.
- من البوت:
  - `!backup` — نسخة احتياطية.
  - `!backup list` — القائمة.
  - `!restore <الاسم> confirm` — استعادة (بيعمل نسخة أمان قبل الاستعادة).
  - `!logs 50` — آخر السطور.

---

## 7. أعطال شائعة

| المشكلة | السبب / الحل |
|---|---|
| `GEMINI_API_KEY is missing` | ما في مشكلة الآن — البوت يقدر يشتغل بدون AI. أضف مفتاح واحد على الأقل لو عايز الردود الذكية. |
| `injected env (0)` | `.env` ناقص/اسمه غلط/مش في المجلد الرئيسي. |
| `code=440` | نسخة تانية من البوت شغالة بنفس الجلسة. اقفلها. |
| `code=401` | واتساب فصل الجلسة. البوت بيمسح `baileys_auth` ويطلب ربط جديد. |
| `code=515` | طبيعي بعد الربط. |
| `code=403` | الرقم محظور/مرفوض من واتساب. |
| المنشن ما اشتغل | تأكد إن البوت عضو في القروب. شغّل `DEBUG_TRIGGERS=true` مؤقتًا. |
| البوت مش عارفني مالك | اكتب `!id` في الخاص، حط الرقم في `OWNER_ID`، وأعد التشغيل. |
| `!search` ما شغال | أضف `BRAVE_SEARCH_API_KEY` أو `TAVILY_API_KEY`. |
| `!removebg` ما شغال | أضف `REMOVEBG_API_KEY`. |
| `!transcribe` ما شغال | يحتاج `GEMINI_API_KEY` وموديل يدعم الصوت. |
| ffmpeg ناقص | راجع القسم 5-ب. |
| يوتيوب محجوب | جرب رابط تاني، أو `COOKIES_FILE`، أو `YTDLP_PROXY`. استخدم المحتوى اللي عندك حق الوصول ليه فقط. |

---

## 8. أوامر التشغيل السريع

```bash
npm start        # تشغيل
npm test         # اختبارات بدون شبكة
npm run check    # فحص الصياغة + تحميل الأوامر
```

---

## 9. ملاحظات أمنية

- ما تديش حد ملف `.env` أو جلسة `baileys_auth`.
- خلي `OWNER_ID` رقمك أنت فقط.
- راجع `SECURITY.md`.
- البوت ما بيكشف مفاتيح API في السجلات أو الردود.
- الأوامر الحساسة تتطلب `confirm` وبتتسجل في audit log.
