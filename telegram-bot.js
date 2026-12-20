// Telegram botu: komutla kupon (ör. "3 oran ver"), sabah otomatik analiz + kupon.
// YALNIZ TELEGRAM_ENABLED=true + TOKEN + CHAT_ID olan makinede (PC) çalışır; herkese açık sitede kapalıdır.
// Sadece sahibin sohbetine (TELEGRAM_CHAT_ID) cevap verir; başkasından gelen mesaj yok sayılır.
const fs = require('fs'), path = require('path');
const STATE = path.join(__dirname, 'veri', 'telegram-bot-durum.json');
const virg = (x, n = 2) => Number(x).toFixed(n).replace('.', ',');
const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const sa = t => new Date(t).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' });
const tarihTR = (d = new Date()) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' });

module.exports = function (app) {
    const TOKEN = process.env.TELEGRAM_BOT_TOKEN, CHAT = String(process.env.TELEGRAM_CHAT_ID || '');
    // İki kip: PC (TELEGRAM_ENABLED=true, getUpdates) ya da bulut (TELEGRAM_BOT_RENDER=true, webhook).
    // Bulut kipi eski herkese açık Telegram uçlarını AÇMAZ (onlar yalnız TELEGRAM_ENABLED ile açılır).
    const BULUT = process.env.TELEGRAM_BOT_RENDER === 'true', KEY = process.env.TELEGRAM_WEBHOOK_KEY || '', CRON = process.env.TELEGRAM_CRON_KEY || '';
    if (!TOKEN || !CHAT || !(BULUT ? KEY.length >= 16 : process.env.TELEGRAM_ENABLED === 'true')) return;
    const PORT = process.env.PORT || 3000, YEREL = `http://127.0.0.1:${PORT}`;
    let durum = {}; try { durum = JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { }
    const kaydet = () => { try { fs.writeFileSync(STATE, JSON.stringify(durum)); } catch { } };

    async function tg(method, body) {
        const r = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(40e3) });
        const j = await r.json().catch(() => ({})); if (!j.ok) throw new Error(`telegram ${method}: ${j.description || r.status}`); return j.result;
    }
    async function yaz(text) {
        for (let i = 0; i < text.length; i += 3800) await tg('sendMessage', { chat_id: CHAT, text: text.slice(i, i + 3800), parse_mode: 'HTML', disable_web_page_preview: true });
    }
    const yerel = async (yol, govde) => {
        const r = await fetch(YEREL + yol, govde ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(govde), signal: AbortSignal.timeout(90e3) } : { signal: AbortSignal.timeout(90e3) });
        return r.json();
    };

    // ---- kupon üret + denetle + biçimle ----
    async function kuponMesaji(q, baslik) {
        const qs = new URLSearchParams({ gun: 'bugun', ...q }).toString();
        let v = await yerel('/api/yazici?' + qs);
        for (let i = 0; i < 14 && v && v.hazirlaniyor; i++) { await new Promise(r => setTimeout(r, 10e3)); v = await yerel('/api/yazici?' + qs); }
        if (!v || v.hata || v.hazirlaniyor || !v.kupon || !v.kupon.bacak || !v.kupon.bacak.length) return { yok: true, mesaj: `⚠️ ${esc((v && (v.hata || v.not)) || 'Bu ayarla uygun kupon çıkmadı.')}\nBir üst oran ya da "banko" dene.` };
        const k = v.kupon; let den = null;
        try { den = await yerel('/api/denetim', { bacak: k.bacak }); } catch { }
        const sat = [`<b>${esc(baslik || v.baslik || 'KUPON')}</b>`, ''];
        k.bacak.forEach((b, i) => {
            const d = den && den.bacak && den.bacak[i] && den.bacak[i].d;
            sat.push(`${i + 1}. ${d ? d.simge + ' ' : ''}<b>${esc(b.ev)} - ${esc(b.dep)}</b>`);
            sat.push(`    ${sa(b.t)} · ${esc(b.lig)} · ${esc(b.bahis)} @ <b>${virg(b.oran)}</b> · bot %${Math.round((b.p || 0) * 100)}`);
        });
        sat.push('', `Toplam oran: <b>${virg(k.oran)}</b> · bot ihtimali: <b>%${virg((k.p || 0) * 100, 1)}</b>`);
        if (den) { sat.push('', `🔍 Denetim: <b>${den.simge} ${esc(den.karar)}</b>`); (den.aciklama || []).slice(0, 4).forEach(p => sat.push('• ' + esc(p))); }
        sat.push('', '<i>Tahmindir, garanti değildir; sorumlu oyna.</i>');
        return { yok: false, mesaj: sat.join('\n'), karar: den && den.karar, kupon: k };
    }

    // ---- bugünün maç analizleri ----
    async function analizMesaji() {
        const j = await yerel('/api/pazar/yaklasan?gun=1');
        const bas = Date.now() - 5 * 60e3, bit = (() => { const d = new Date(tarihTR() + 'T00:00:00+03:00'); return d.getTime() + 24 * 3600e3; })();
        const l = (j.maclar || []).filter(m => m.t ? (m.t >= bas && m.t < bit) : true);
        if (!l.length) return '📅 Bugün için analiz edilecek maç bulunamadı.';
        const sat = [`📊 <b>Bugünün maç analizleri</b> (${l.length} maç)`, ''];
        l.slice(0, 25).forEach(m => {
            const a = m.atar || {}, s = (m.secim || []).slice(0, 2).map(x => `${esc(x.ad || x.bahis || x.sab || '')} %${Math.round((x.p || 0) * 100)}`).filter(x => x.trim() !== '%0').join(' · ');
            sat.push(`• <b>${esc(m.ev)} - ${esc(m.dep)}</b>${m.t ? ' ' + sa(m.t) : ''}${m.banko ? ' ⭐' : ''}`);
            if (s) sat.push('   ' + s);
        });
        return sat.join('\n');
    }

    // ---- komut ayrıştırma ----
    const YARDIM = `<b>Komutlar</b>\n• <code>3 oran ver</code> / <code>5 oran</code> / <code>10 oran</code> — hedef orana kupon\n• <code>banko 2 oran</code> — daha sağlam (Betnano'da gerçekten olan) bahisler\n• <code>yarın 3 oran</code> — yarının maçlarından\n• <code>analiz</code> — bugünün maç analizleri\n• <code>günün kuponu</code> — botun en beğendiği kuponlar\n• <code>yardım</code>`;
    function ayristir(t) {
        const s = t.toLocaleLowerCase('tr').replace(/ı/g, 'i').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ş/g, 's').replace(/ö/g, 'o').replace(/ç/g, 'c').trim();
        if (/^\/?(start|yardim|help|komut)/.test(s)) return { c: 'yardim' };
        if (/analiz|bugun.*mac|maclar/.test(s) && !/oran/.test(s)) return { c: 'analiz' };
        if (/gunun kupon|kuponlar|otomatik|ne var|oner/.test(s) && !/\d/.test(s)) return { c: 'gunluk' };
        const m = s.match(/(\d+(?:[.,]\d+)?)\s*(?:oran|x)?/);
        if (m && (/oran|kupon|ver|x/.test(s) || /^\/?kupon/.test(s))) {
            const hedef = parseFloat(m[1].replace(',', '.'));
            if (hedef >= 1.2 && hedef <= 500) return { c: 'kupon', q: { hedef: String(hedef), ...(/banko|saglam|garanti/.test(s) ? { banko: '1' } : {}), ...(/yarin/.test(s) ? { gun: 'yarin' } : {}) } };
        }
        return { c: 'bilinmiyor' };
    }
    async function isle(t) {
        const k = ayristir(t);
        if (k.c === 'yardim' || k.c === 'bilinmiyor') return yaz(k.c === 'yardim' ? YARDIM : '🤔 Anlamadım.\n\n' + YARDIM);
        if (k.c === 'analiz') { await yaz('⏳ Analizler hazırlanıyor…'); return yaz(await analizMesaji()); }
        if (k.c === 'gunluk') return gunluk(true, true);
        await yaz(`⏳ ${k.q.hedef} oranlık kupon hazırlanıyor…`);
        const r = await kuponMesaji(k.q, `${k.q.banko ? 'BANKO ' : ''}${k.q.hedef} ORAN KUPON`);
        return yaz(r.mesaj);
    }

    // ---- otomatik: sabah analiz + botun beğendiği kuponlar (denetimi ❌ olmayanlar) ----
    async function gunluk(zorla, hepsi) {
        const bugun = tarihTR();
        if (!zorla && durum.gunluk === bugun) return;
        if (!zorla) { durum.gunluk = bugun; kaydet(); }
        try {
            await yaz(await analizMesaji());
            let gonderilen = 0;
            for (const [hedef, banko] of [[2, 1], [3, 0], [5, 0]]) {
                const r = await kuponMesaji({ hedef: String(hedef), ...(banko ? { banko: '1' } : {}) }, `${banko ? 'BANKO ' : ''}${hedef} ORAN · botun seçimi`);
                if (r.yok || (!hepsi && r.karar === 'OYNANMAZ')) continue;
                await yaz(r.mesaj); gonderilen++;
            }
            if (!gonderilen) await yaz('Bugün denetimden geçen güvenli bir kupon çıkmadı; zorlamıyorum. İstersen "3 oran ver" yaz.');
        } catch (e) { console.error('[telegram-bot] günlük:', e.message); if (!zorla) { durum.gunluk = null; kaydet(); } }
    }

    // ---- mesaj işleme (iki kip ortak) ----
    async function mesajIsle(m) {
        if (!m || !m.text || String(m.chat && m.chat.id) !== CHAT) return;   // yalnız sahibi
        try { await isle(m.text); } catch (e) { await yaz('⚠️ Hata: ' + esc(e.message)).catch(() => { }); }
    }
    const saat = () => +new Date().toLocaleTimeString('en-GB', { hour: '2-digit', timeZone: 'Europe/Istanbul' }).slice(0, 2);
    const esit = (a, b) => { try { return a.length === b.length && require('crypto').timingSafeEqual(Buffer.from(a), Buffer.from(b)); } catch { return false; } };

    if (BULUT) {
        app.post('/telegram-webhook/:k', require('express').json({ limit: '200kb' }), (req, res) => {
            if (!esit(String(req.params.k), KEY) || !esit(String(req.get('x-telegram-bot-api-secret-token') || ''), KEY)) return res.status(404).end();
            res.json({ ok: true });
            const u = req.body || {}; if (u.update_id != null) { if (u.update_id <= (durum.son || 0)) return; durum.son = u.update_id; }
            mesajIsle(u.message);
        });
        // Dışarıdan zamanlanmış tetik: sabah analiz + kuponlar (Render uyuyabildiği için dış çağrı uyandırır)
        app.get('/api/telegram-bot/sabah', (req, res) => {
            if (!CRON || !esit(String(req.query.k || ''), CRON)) return res.status(404).end();
            res.json({ ok: true }); gunluk(true);
        });
        const url = (process.env.RENDER_EXTERNAL_URL || '').replace(/\/$/, '');
        setTimeout(async () => {
            if (!url) return console.error('[telegram-bot] RENDER_EXTERNAL_URL yok, webhook kurulamadı');
            try { await tg('setWebhook', { url: `${url}/telegram-webhook/${KEY}`, secret_token: KEY, allowed_updates: ['message'], drop_pending_updates: false }); console.log('[telegram-bot] webhook kuruldu'); }
            catch (e) { console.error('[telegram-bot] webhook:', e.message); }
        }, 5e3).unref();
        return;
    }

    // ---- PC kipi: getUpdates döngüsü (bulutta webhook varsa susar) ----
    let offset = durum.offset || 0, calisiyor = true;
    async function dongu() {
        while (calisiyor) {
            try {
                const wi = await tg('getWebhookInfo', {});
                if (wi && wi.url) { await new Promise(r => setTimeout(r, 5 * 60e3)); continue; }   // bulut botu aktif; çakışma olmasın
                const up = await tg('getUpdates', { offset, timeout: 25, allowed_updates: ['message'] });
                for (const u of up) { offset = u.update_id + 1; durum.offset = offset; kaydet(); await mesajIsle(u.message); }
            } catch (e) { console.error('[telegram-bot]', e.message); await new Promise(r => setTimeout(r, 8e3)); }
        }
    }
    setTimeout(() => {
        dongu();
        console.log('[telegram-bot] komut dinleme açık (PC)');
        setInterval(async () => { try { const wi = await tg('getWebhookInfo', {}); if (wi && wi.url) return; } catch { } if (saat() >= 9 && saat() < 22) gunluk(false); }, 5 * 60e3).unref();
    }, 15e3).unref();
    app.post('/api/telegram-bot/simdi', async (req, res) => { if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) return res.status(403).end(); gunluk(true); res.json({ ok: true }); });
};
