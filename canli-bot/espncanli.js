// =====================================================================
//  ESPN CANLI — Betnano'ya bağlı olmadan canlı maç takibi
//  Kaynak: ESPN'in herkese açık skorbord / maç özeti verisi (ücretsiz, anahtarsız)
//  - Canlı maçları dakika dakika izler: şut, isabetli şut, korner, topa sahip olma
//  - Kendi "maç momentumu" grafiğini ve yaklaşık xG'yi hesaplar
//  - Baskı / gol / kırmızı kart / "skor baskıyı yansıtmıyor" uyarıları (ekran + Telegram)
// =====================================================================
const fs = require('fs');
const path = require('path');

const ENV = process.env;
const LIGLER = {
    'uefa.champions': ['Şampiyonlar Ligi', 'AVR'], 'uefa.europa': ['Avrupa Ligi', 'AVR'], 'uefa.europa.conf': ['Konferans Ligi', 'AVR'],
    'tur.1': ['Süper Lig', 'TR'], 'eng.1': ['Premier Lig', 'ENG'], 'eng.2': ['Championship', 'ENG'],
    'esp.1': ['La Liga', 'ESP'], 'esp.2': ['La Liga 2', 'ESP'], 'ger.1': ['Bundesliga', 'GER'], 'ger.2': ['2. Bundesliga', 'GER'],
    'ita.1': ['Serie A', 'ITA'], 'ita.2': ['Serie B', 'ITA'], 'fra.1': ['Ligue 1', 'FRA'], 'fra.2': ['Ligue 2', 'FRA'],
    'ned.1': ['Eredivisie', 'NED'], 'por.1': ['Liga Portugal', 'POR'], 'sco.1': ['İskoç Premiership', 'SCO'], 'sco.2': ['İskoç Championship', 'SCO'],
    'bel.1': ['Belçika Pro Lig', 'BEL'], 'gre.1': ['Yunanistan Süper Lig', 'GRE'],
};
const API = 'https://site.api.espn.com/apis/site/v2/sports/soccer/';
const CANLI_ARALIK = (parseFloat(ENV.ESPN_CANLI_SN) || 45) * 1000;      // canlı maç varken yoklama aralığı
const PROGRAM_ARALIK = 10 * 60e3;                                         // fikstür yenileme
const ESIK = {
    baski: parseFloat(ENV.ESPN_ESIK_BASKI) || 10,    // son 10 dk baskı puanı (isabet 3, şut 1, korner 1)
    baskiOran: 3,                                     // baskı yapan taraf rakibin en az kaç katı
    xgFark: parseFloat(ENV.ESPN_ESIK_XG) || 1.2,      // "skor baskıyı yansıtmıyor" için xG farkı
};
const BEKLEME = { baski: 10, xg: 20 };                // aynı uyarı için dakika
const KAYIT = path.join(__dirname, 'canli-gecmis.json');
const AGIRLIK = { isabet: 3, sut: 1, korner: 1 };

const S = {
    maclar: new Map(),     // id → maç
    uyarilar: [], sseler: new Set(), sonProgram: 0, sonCanli: 0, hata: '', sendTelegram: null, tgAcik: false,
    ozetOnbellek: new Map(),
};

const sayi = v => { const n = parseFloat(v); return isFinite(n) ? n : 0; };
const esc = s => String(s ?? '').replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]);
async function getJson(url) {
    const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
}
const gunStr = t => { const d = new Date(t); return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`; };
const ayStr = t => gunStr(t).slice(0, 6);

// Takım istatistiği (skorbord / özet ortak)
function istatOku(list) {
    const m = {}; for (const s of list || []) m[s.name] = s.displayValue;
    return {
        sut: sayi(m.totalShots), isabet: sayi(m.shotsOnTarget), korner: sayi(m.wonCorners), top: m.possessionPct != null ? sayi(m.possessionPct) : null,
        faul: sayi(m.foulsCommitted), sari: m.yellowCards != null ? sayi(m.yellowCards) : null, kirmizi: m.redCards != null ? sayi(m.redCards) : null,
        ofsayt: m.offsides != null ? sayi(m.offsides) : null, kurtaris: m.saves != null ? sayi(m.saves) : null, engellenen: m.blockedShots != null ? sayi(m.blockedShots) : null,
        pas: m.totalPasses != null ? sayi(m.totalPasses) : null, pasYuzde: m.passPct != null ? sayi(m.passPct) : null,
    };
}
// Yaklaşık xG: isabetli şut ~0.26, diğer şut ~0.045, penaltı 0.76 (şuttan türetilmiş kaba tahmin)
function yaklasikXg(ist, pen) {
    if (!ist) return 0;
    const digerSut = Math.max(0, ist.sut - ist.isabet);
    return +(ist.isabet * 0.26 + digerSut * 0.045 + (pen || 0) * 0.5).toFixed(2);
}
function dakikaBul(st) {
    const sec = sayi(st?.clock);
    const per = st?.period || 0;
    let dk = Math.max(1, Math.ceil(sec / 60));
    if (per === 1) dk = Math.min(dk, 45 + 15);
    return { dk, yazi: st?.displayClock || (dk + "'"), devre: per };
}

function macGuncelle(e, slug) {
    const c = e.competitions?.[0]; if (!c) return;
    const ev = c.competitors.find(x => x.homeAway === 'home'), dep = c.competitors.find(x => x.homeAway === 'away');
    if (!ev || !dep) return;
    const st = e.status || c.status || {};
    const durum = st.type?.state || 'pre';
    const id = String(e.id);
    let m = S.maclar.get(id);
    const takim = t => ({ id: t.team.id, ad: t.team.displayName, kisa: t.team.abbreviation || t.team.shortDisplayName, logo: t.team.logo || `https://a.espncdn.com/i/teamlogos/soccer/500/${t.team.id}.png`, renk: t.team.color ? '#' + t.team.color : null });
    if (!m) {
        m = { id, lig: slug, ligAd: LIGLER[slug][0], ulke: LIGLER[slug][1], zaman: new Date(e.date).getTime(), ev: takim(ev), dep: takim(dep),
            seri: [], son: null, izlemeBas: null, olaylar: [], skor: [0, 0], durum, dakika: null, uyariZaman: {}, pen: [0, 0] };
        S.maclar.set(id, m);
    }
    m.zaman = new Date(e.date).getTime();
    const oncekiDurum = m.durum, oncekiSkor = m.skor.slice();
    m.durum = durum;
    m.durumYazi = st.type?.shortDetail || st.type?.description || '';
    m.skor = [sayi(ev.score), sayi(dep.score)];
    m.dakika = durum === 'in' ? dakikaBul(st) : null;
    // Olaylar (gol, kart)
    if (Array.isArray(c.details)) {
        m.olaylar = c.details.map(d => ({
            dk: d.clock?.displayValue || '', sn: sayi(d.clock?.value),
            tip: d.redCard ? 'kirmizi' : d.yellowCard ? 'sari' : d.scoringPlay ? (d.ownGoal ? 'kk' : d.penaltyKick ? 'pen' : 'gol') : (d.type?.text || ''),
            taraf: d.team?.id === m.ev.id ? 'ev' : d.team?.id === m.dep.id ? 'dep' : null,
            oyuncu: d.athletesInvolved?.[0]?.shortName || d.athletesInvolved?.[0]?.displayName || '',
        })).filter(o => ['gol', 'pen', 'kk', 'sari', 'kirmizi'].includes(o.tip));
        m.pen = [m.olaylar.filter(o => o.tip === 'pen' && o.taraf === 'ev').length, m.olaylar.filter(o => o.tip === 'pen' && o.taraf === 'dep').length];
    }
    const istEv = istatOku(ev.statistics), istDep = istatOku(dep.statistics);
    if (ev.statistics?.length) m.ist = { ev: istEv, dep: istDep };

    // Dakikalık anlık görüntü → momentum
    if (durum === 'in' && m.ist && m.dakika) {
        const dk = m.dakika.dk;
        const ss = { dk, ev: { ...m.ist.ev }, dep: { ...m.ist.dep } };
        if (!m.son) { m.izlemeBas = dk; m.son = ss; }
        else {
            const fark = taraf => {
                const a = ss[taraf], b = m.son[taraf];
                const dIsabet = Math.max(0, a.isabet - b.isabet), dSut = Math.max(0, (a.sut - a.isabet) - (b.sut - b.isabet)), dKorner = Math.max(0, a.korner - b.korner);
                return { puan: dIsabet * AGIRLIK.isabet + dSut * AGIRLIK.sut + dKorner * AGIRLIK.korner, isabet: dIsabet, sut: dSut + dIsabet, korner: dKorner };
            };
            const fe = fark('ev'), fd = fark('dep');
            if (fe.puan || fd.puan || dk !== m.son.dk) {
                // Aynı dakikadaysa üstüne ekle
                const son = m.seri[m.seri.length - 1];
                if (son && son.dk === dk) { son.ev += fe.puan; son.dep += fd.puan; son.evIs += fe.isabet; son.depIs += fd.isabet; }
                else m.seri.push({ dk, ev: fe.puan, dep: fd.puan, evIs: fe.isabet, depIs: fd.isabet });
                m.son = ss;
            }
        }
    }
    // Uyarılar
    if (durum === 'in') {
        if (oncekiDurum === 'in' && (m.skor[0] !== oncekiSkor[0] || m.skor[1] !== oncekiSkor[1])) {
            const atan = m.skor[0] > oncekiSkor[0] ? 'ev' : 'dep';
            const b = baski10(m);
            const baskiVardi = b[atan] >= ESIK.baski * 0.6 && b[atan] > b[atan === 'ev' ? 'dep' : 'ev'];
            uyar(m, 'gol', `⚽ GOL: ${m[atan].ad}`, baskiVardi ? 'Gol öncesi bu takım baskıdaydı (son 10 dk baskı ' + b[atan] + ').' : 'Gol baskıya karşı geldi.', atan);
        }
        const kirmiziSay = m.olaylar.filter(o => o.tip === 'kirmizi').length;
        if (m.kirmiziSay != null && kirmiziSay > m.kirmiziSay) {
            const o = m.olaylar.filter(o => o.tip === 'kirmizi').pop();
            uyar(m, 'kirmizi', `🟥 Kırmızı kart: ${o?.taraf ? m[o.taraf].ad : ''}`, `${o?.oyuncu || ''} ${o?.dk || ''}`.trim(), o?.taraf);
        }
        m.kirmiziSay = kirmiziSay;
        baskiKontrol(m);
    }
}

function baski10(m) {
    if (!m.dakika) return { ev: 0, dep: 0, evIs: 0, depIs: 0 };
    const sinir = m.dakika.dk - 10;
    const r = { ev: 0, dep: 0, evIs: 0, depIs: 0 };
    for (const s of m.seri) if (s.dk > sinir) { r.ev += s.ev; r.dep += s.dep; r.evIs += s.evIs; r.depIs += s.depIs; }
    return r;
}
function xgHesap(m) {
    if (!m.ist) return null;
    return { ev: yaklasikXg(m.ist.ev, m.pen[0]), dep: yaklasikXg(m.ist.dep, m.pen[1]) };
}
function baskiKontrol(m) {
    const b = baski10(m);
    // izleme en az 6 dakikadır sürüyor olmalı (yoksa ilk fark tek seferde birikir)
    if (m.izlemeBas == null || m.dakika.dk - m.izlemeBas < 6) return;
    for (const [t, r] of [['ev', 'dep'], ['dep', 'ev']]) {
        if (b[t] >= ESIK.baski && b[t] >= ESIK.baskiOran * Math.max(1, b[r]) && b[t + 'Is'] >= 2) {
            uyar(m, 'baski_' + t, `🔥 Baskı: ${m[t].ad}`, `Son 10 dk: ${b[t + 'Is']} isabetli şut, baskı ${b[t]} – rakip ${b[r]}. Skor ${m.skor[0]}-${m.skor[1]}.`, t, BEKLEME.baski);
        }
    }
    const xg = xgHesap(m);
    if (xg && m.dakika.dk >= 30) {
        for (const [t, r, i] of [['ev', 'dep', 0], ['dep', 'ev', 1]]) {
            const onde = m.skor[i] > m.skor[1 - i];
            if (xg[t] - xg[r] >= ESIK.xgFark && !onde) {
                uyar(m, 'xg_' + t, `📈 Skor oyunu yansıtmıyor: ${m[t].ad}`, `Yaklaşık xG ${xg[t]} – ${xg[r]}, skor ${m.skor[0]}-${m.skor[1]}.`, t, BEKLEME.xg);
            }
        }
    }
}

function uyar(m, tip, baslik, detay, taraf, bekleDk) {
    const simdi = Date.now();
    if (bekleDk && m.uyariZaman[tip] && simdi - m.uyariZaman[tip] < bekleDk * 60e3) return;
    m.uyariZaman[tip] = simdi;
    const u = { id: simdi + '-' + m.id + '-' + tip, zaman: simdi, macId: m.id, tip: tip.split('_')[0], taraf, baslik, detay,
        ev: m.ev.ad, dep: m.dep.ad, lig: m.ligAd, skor: `${m.skor[0]}-${m.skor[1]}`, dakika: m.dakika?.yazi || '' };
    S.uyarilar.unshift(u); S.uyarilar.length = Math.min(S.uyarilar.length, 200);
    yayinla('uyari', u);
    console.log(`🔔 ${baslik} | ${u.ev} ${u.skor} ${u.dep} (${u.dakika}) ${detay}`);
    if (S.tgAcik && S.sendTelegram) S.sendTelegram(`<b>${esc(baslik)}</b>\n${esc(u.ev)} ${u.skor} ${esc(u.dep)} · ${esc(u.dakika)}\n<i>${esc(u.lig)}</i>\n${esc(detay)}`);
}
function yayinla(olay, veri) {
    const s = `event: ${olay}\ndata: ${JSON.stringify(veri)}\n\n`;
    for (const r of S.sseler) { try { r.write(s); } catch (e) {} }
}

// ---------------- Yoklama ----------------
async function programCek() {
    const simdi = Date.now();
    const aylar = [...new Set([ayStr(simdi - 864e5), ayStr(simdi + 2 * 864e5)])];
    let hata = 0;
    for (const slug of Object.keys(LIGLER)) {
        for (const a of aylar) {
            try {
                const j = await getJson(`${API}${slug}/scoreboard?dates=${a}&limit=500`);
                for (const e of j.events || []) {
                    const t = new Date(e.date).getTime();
                    if (t > simdi - 864e5 && t < simdi + 2 * 864e5) macGuncelle(e, slug);
                }
            } catch (e) { hata++; S.sonHata = slug + ': ' + e.message; }
        }
    }
    S.hata = hata ? `${hata} lig okunamadı (${S.sonHata})` : '';
    if (hata) console.log('ESPN okuma hatası:', S.hata);
    S.sonProgram = simdi;
}
// Canlı ya da başlamak üzere maçı olan ligleri günlük skorbordla sık yokla
async function canliCek() {
    const simdi = Date.now();
    const hedef = new Map(); // slug → gün kümeleri
    for (const m of S.maclar.values()) {
        const yakin = m.durum === 'in' || (m.durum === 'pre' && m.zaman - simdi < 10 * 60e3 && m.zaman - simdi > -3 * 3600e3);
        if (!yakin) continue;
        if (!hedef.has(m.lig)) hedef.set(m.lig, new Set());
        hedef.get(m.lig).add(gunStr(m.zaman));
    }
    for (const [slug, gunler] of hedef) for (const g of gunler) {
        try {
            const j = await getJson(`${API}${slug}/scoreboard?dates=${g}`);
            for (const e of j.events || []) macGuncelle(e, slug);
        } catch (e) {}
    }
    S.sonCanli = simdi;
    if (hedef.size) yayinla('guncel', { zaman: simdi });
}
function temizle() {
    const sinir = Date.now() - 36 * 3600e3;
    for (const [id, m] of S.maclar) if (m.zaman < sinir) S.maclar.delete(id);
}
function kaydet() {
    try {
        const veri = [...S.maclar.values()].filter(m => m.seri.length).map(m => ({ id: m.id, seri: m.seri, son: m.son, izlemeBas: m.izlemeBas, uyariZaman: m.uyariZaman, kirmiziSay: m.kirmiziSay }));
        fs.writeFileSync(KAYIT, JSON.stringify({ veri, uyarilar: S.uyarilar.slice(0, 100) }));
    } catch (e) {}
}
function yukle() {
    try {
        const j = JSON.parse(fs.readFileSync(KAYIT, 'utf8'));
        S.yuklenen = new Map(j.veri.map(v => [v.id, v]));
        S.uyarilar = j.uyarilar || [];
    } catch (e) { S.yuklenen = new Map(); }
}
function yukleneniUygula() {
    if (!S.yuklenen) return;
    for (const [id, v] of S.yuklenen) { const m = S.maclar.get(id); if (m && !m.seri.length) Object.assign(m, v); }
    S.yuklenen = null;
}

// Seçili maç için ek ayrıntı (engellenen şut, kurtarış, ofsayt, kart) — 50 sn önbellek
async function ozet(m) {
    const ob = S.ozetOnbellek.get(m.id);
    if (ob && Date.now() - ob.t < 50e3) return ob.v;
    try {
        const j = await getJson(`${API}${m.lig}/summary?event=${m.id}`);
        const tk = j.boxscore?.teams || [];
        const bul = id => tk.find(t => t.team?.id === id);
        const v = { ev: bul(m.ev.id) ? istatOku(bul(m.ev.id).statistics) : null, dep: bul(m.dep.id) ? istatOku(bul(m.dep.id).statistics) : null,
            stadyum: j.gameInfo?.venue?.fullName || '', hakem: j.gameInfo?.officials?.[0]?.displayName || '' };
        S.ozetOnbellek.set(m.id, { t: Date.now(), v });
        return v;
    } catch (e) { return ob?.v || null; }
}

function ozetSatir(m) {
    const b = baski10(m);
    return {
        id: m.id, lig: m.lig, ligAd: m.ligAd, ulke: m.ulke, zaman: m.zaman, durum: m.durum, durumYazi: m.durumYazi, dakika: m.dakika,
        skor: m.skor, ev: m.ev, dep: m.dep, baski10: { ev: b.ev, dep: b.dep }, xg: xgHesap(m),
        sut: m.ist ? [m.ist.ev.isabet + '/' + m.ist.ev.sut, m.ist.dep.isabet + '/' + m.ist.dep.sut] : null,
        uyariSay: S.uyarilar.filter(u => u.macId === m.id).length,
    };
}

module.exports = function (app, opts = {}) {
    S.sendTelegram = opts.sendTelegram; S.tgAcik = opts.telegramAcik !== false && !!opts.sendTelegram;
    const anaSite = (ENV.ANA_SITE || 'https://futbol-analiz-api-6.onrender.com/').replace(/\/?$/, '/');

    app.get('/canli', (req, res) => res.sendFile(path.join(__dirname, 'panel.html')));
    app.get('/api/espn/durum', (req, res) => res.json({
        kaynak: 'ESPN', sonProgram: S.sonProgram, sonCanli: S.sonCanli, hata: S.hata,
        canli: [...S.maclar.values()].filter(m => m.durum === 'in').length, mac: S.maclar.size,
        telegram: S.tgAcik, esik: ESIK, anaSite,
    }));
    app.get('/api/espn/maclar', (req, res) => {
        const l = [...S.maclar.values()].map(ozetSatir).sort((a, b) => (a.durum === 'in' ? 0 : a.durum === 'pre' ? 1 : 2) - (b.durum === 'in' ? 0 : b.durum === 'pre' ? 1 : 2) || (a.durum === 'post' ? b.zaman - a.zaman : a.zaman - b.zaman));
        res.json(l);
    });
    app.get('/api/espn/mac/:id', async (req, res) => {
        const m = S.maclar.get(String(req.params.id));
        if (!m) return res.status(404).json({ hata: 'Maç bulunamadı' });
        const ek = m.durum !== 'pre' ? await ozet(m) : null;
        res.json({ ...ozetSatir(m), ist: m.ist, ek, seri: m.seri, izlemeBas: m.izlemeBas, olaylar: m.olaylar, baski: baski10(m),
            tahminLink: anaSite + 'yeni#/mac/e' + m.id, uyarilar: S.uyarilar.filter(u => u.macId === m.id).slice(0, 30) });
    });
    app.get('/api/espn/uyarilar', (req, res) => res.json(S.uyarilar.slice(0, 100)));
    app.get('/api/espn/akis', (req, res) => {
        res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
        res.flushHeaders?.(); res.write(': ok\n\n');
        S.sseler.add(res);
        const hb = setInterval(() => { try { res.write(': ping\n\n'); } catch (e) {} }, 25e3);
        req.on('close', () => { clearInterval(hb); S.sseler.delete(res); });
    });

    yukle();
    const programDongu = async () => { try { await programCek(); yukleneniUygula(); temizle(); } catch (e) { S.hata = e.message; } };
    programDongu().then(() => {
        const n = [...S.maclar.values()];
        console.log(`✅ ESPN canlı: ${n.length} maç (${n.filter(m => m.durum === 'in').length} canlı) takipte`);
    });
    setInterval(programDongu, PROGRAM_ARALIK);
    setInterval(() => { canliCek().catch(() => {}); }, CANLI_ARALIK);
    setInterval(kaydet, 60e3);
};
module.exports._test = { S, macGuncelle, baski10, xgHesap, yaklasikXg, LIGLER };
