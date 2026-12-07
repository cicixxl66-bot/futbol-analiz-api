// =====================================================================
//  CANLI BOT — Betnano canlı analiz ve site oranlı (Bet Builder) kuponlar
//  Ana FutbolAnaliz botundan tamamen ayrı çalışır.
//  Başlat: node server.js   →  http://localhost:3100/canli
// =====================================================================
const express = require('express');
const fs = require('fs');
const path = require('path');

// .env dosyası varsa oku (ek paket gerekmez)
try {
    fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split(/\r?\n/).forEach(l => {
        const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
        if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    });
} catch (e) {}

const PORT = process.env.PORT || 3100;
const TELEGRAM_ENABLED = process.env.TELEGRAM_ENABLED === 'true';
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID || '';

async function sendTelegram(text) {
    if (!TELEGRAM_ENABLED || !TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) return false;
    try {
        const r = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: TELEGRAM_CHAT_ID, text: String(text).slice(0, 4000), parse_mode: 'HTML', disable_web_page_preview: true }),
        });
        return !!(await r.json()).ok;
    } catch (e) { console.log('Telegram gönderilemedi:', e.message); return false; }
}

const app = express();
app.use(express.json({ limit: '100kb' }));
app.get('/', (req, res) => res.redirect('/canli'));
app.get('/api/health', (req, res) => res.json({ ok: true }));
// Ana botun adresi (canlı paneldeki "Ana sayfa" düğmesi için)
app.get('/api/ayar', (req, res) => res.json({ anaSite: process.env.ANA_SITE || 'https://futbol-analiz-api-6.onrender.com/' }));

// Ana canlı panel: ESPN verisi (Betnano'dan bağımsız) → /canli
require('./espncanli')(app, { sendTelegram, telegramAcik: TELEGRAM_ENABLED && !!TELEGRAM_BOT_TOKEN });
// Betnano oran paneli ve site oranlı kuponlar (Betnano bot doğrulaması kalkınca çalışır) → /betnano, /kupon-bb
if (process.env.BETNANO_AKTIF !== 'false') {
    try { require('./canli')(app, { sendTelegram, telegramAcik: TELEGRAM_ENABLED && !!TELEGRAM_BOT_TOKEN }); require('./kupon')(app); }
    catch (e) { console.log('Betnano modülü yüklenemedi:', e.message); }
}

app.listen(PORT, () => {
    console.log(`✅ Canlı bot çalışıyor: http://localhost:${PORT}/canli`);
    console.log(`📊 Betnano oran paneli: http://localhost:${PORT}/betnano (Betnano engeli kalkınca)`);
    if (!TELEGRAM_ENABLED) console.log('ℹ️  Telegram kapalı (TELEGRAM_ENABLED=true ile açılır).');
});
