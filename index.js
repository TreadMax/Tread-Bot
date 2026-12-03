const {
    default: makeWASocket,
    useMultiFileAuthState,
    DisconnectReason,
    fetchLatestBaileysVersion
} = require('@whiskeysockets/baileys');
const qrcode = require('qrcode-terminal');
const pino = require('pino');

const AUTH_FOLDER = './baileys_auth';

console.log('📌 بدأ تنفيذ الكود...');

async function startBot() {
    const { state, saveCreds } = await useMultiFileAuthState(AUTH_FOLDER);
    const { version } = await fetchLatestBaileysVersion();

    const sock = makeWASocket({
        version,
        auth: state,
        logger: pino({ level: 'silent' }),
        browser: ['Tread-Bot', 'Chrome', '1.0.0']
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
            console.log('📲 رمز QR قيد الإنشاء...');
            qrcode.generate(qr, { small: true });
        }

        if (connection === 'open') {
            console.log('✅ WhatsApp client جاهز!');
            console.log('🔐 تم تسجيل الدخول!');
        }

        if (connection === 'close') {
            const statusCode = lastDisconnect?.error?.output?.statusCode;
            const reason = lastDisconnect?.error?.message || statusCode || 'غير معروف';
            console.log('❌ تم قطع الاتصال:', reason);

            const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
            if (shouldReconnect) {
                console.log('🔄 جاري إعادة الاتصال...');
                await startBot();
            } else {
                console.error('❌ فشل المصادقة: تم تسجيل الخروج من الجلسة. امسح مجلد baileys_auth وأعد مسح QR.');
            }
        }
    });

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
        if (type !== 'notify') return;

        for (const msg of messages) {
            if (!msg.message || msg.key.fromMe) continue;

            const senderJid = msg.key.remoteJid;
            const text =
                msg.message.conversation ||
                msg.message.extendedTextMessage?.text ||
                '';

            if (!text.trim()) continue;

            if (text.trim() === '!ping') {
                await sock.sendMessage(senderJid, { text: 'pong!' }, { quoted: msg });
            }
        }
    });
}

startBot().catch((err) => {
    console.error('❌ خطأ أثناء تشغيل البوت:', err);
});