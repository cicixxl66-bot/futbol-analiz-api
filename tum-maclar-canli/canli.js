// =====================================================================
//  CANLI MODÜL — Betnano (BetConstruct "Swarm") veri akışından oran ve
//  canlı istatistik okur; ana ligleri otomatik bulur, oran oynaklığını
//  ölçer, canlı baskıyı analiz eder ve uyarı üretir.
//  Bahis YAPMAZ. Sadece okur ve uyarır.
//
//  Kullanım (proxy.js içinde):  require('./canli')(app, { sendTelegram });
//  Panel:  http://localhost:3000/canli
// =====================================================================
const fs = require('fs');
const path = require('path');

// ---------- Ayarlar (.env ile değiştirilebilir) ----------
const ENV = process.env;
// Betnano alan adı sık değişiyor (betnano2059, 2060…). Sabit yönlendirme adresinden güncelini bul.
const ADRES_LINK = ENV.BETNANO_ADRES_LINK || 'https://nanoadres.link';
let   SITE_URL   = (ENV.BETNANO_URL || 'https://www.betnano2060.direct').replace(/\/+$/, '');
let   SWARM_URL  = ENV.CANLI_SWARM_URL || 'wss://eu-swarm-newm.btcoservice45.com';
let   SITE_ID    = parseInt(ENV.CANLI_SITE_ID, 10) || 372;
const TG_ON      = (ENV.CANLI_TELEGRAM || 'true') === 'true';
const MAC_ONU_SAAT = parseFloat(ENV.CANLI_MAC_ONU_SAAT) || 168;     // kaç saat ilerisinin maçları (7 gün)
const KESIF_SAAT   = parseFloat(ENV.CANLI_KESIF_SAAT) || 6;          // lig listesi kaç saatte bir yenilensin
const BEKLEME_DK   = parseFloat(ENV.CANLI_UYARI_BEKLEME_DK) || 8;    // aynı maç + aynı uyarı tekrar süresi

// Eşikler — backtest sonrası buradan oynanır
const ESIK = {
    baskiEndeks: parseFloat(ENV.CANLI_ESIK_BASKI) || 70,   // 0-100 gol baskı endeksi
    tekTarafPay: 0.68,                                     // son 10 dk tehlikeli atak payı
    tekTarafMinDA: 12,
    tekTarafMinSOT: 2,
    canliOranKayma: 0.15,                                  // 5 dk'da %15 oran hareketi (gol yokken)
    macOnuOranKayma: 0.08,                                 // 60 dk'da %8 (maç önü "steam")
};

const UYARI_DOSYA = path.join(__dirname, 'canli-uyarilar.jsonl');
const LIG_DOSYA   = path.join(__dirname, 'canli-ligler.json');   // {"ekle":[id], "cikar":[id]} isteğe bağlı

// Avrupa kupaları (keşfin kaynağı: ŞL + AL takımları)
const UCL = 566, UEL = 1861, UECL = 18278410;
const KUPA_IDS = [UCL, UEL, UECL];

// Bilinen ilk iki lig (siteden okunan kimlikler). Diğer ülkeler otomatik bulunur.
const BILINEN = {
    Turkey: [3013, 3014], England: [538, 539], Spain: [545, 553], Germany: [541, 542],
    Italy: [543, 544], France: [548, 549], Portugal: [560, 561], Netherlands: [1957, 1958],
    Greece: [1884, 27887], Denmark: [1833, 1830],
};
const HARIC_RE = /kupa|cup|pokal|copa|coupe|trophy|taça|beker|u1\d|u2\d|kadın|women|sonuç|turnuva|istatisti|özel|kart|korner|outright|kazanan|süper kupa|super cup|play-?off|amateur|regional|reserve|rezerv|youth|genç/i;
// 2. kademe tahmini: güçlü isim = 2 puan, zayıf ("... 2") = 1 puan
const IKINCI_GUCLU = /championship|challenger|segunda|eerste|2\. ?(liga|bundesliga|division)|serie b|ligue 2|liga 2|superettan|obos|\bi liga|first division|1\. ?(lig|division|liga|divisjon)|chance liga|super league 2|süper lig 2/i;
const IKINCI_ZAYIF = /\b2\b|\bii\b|second/i;
const ikinciPuan = ad => IKINCI_GUCLU.test(ad) ? 2 : IKINCI_ZAYIF.test(ad) ? 1 : 0;

// ---------- WebSocket ----------
let WSImpl = null, WS_NODE_PKG = false;
try { WSImpl = require('ws'); WS_NODE_PKG = true; } catch (e) { WSImpl = globalThis.WebSocket || null; }

// ---------- Durum ----------
const S = {
    ws: null, bagli: false, sonVeri: 0, hata: '',
    rid: 0, bekleyen: new Map(),
    subId: null, ham: {},                       // abonelik ağacı: region→competition→game→market→event
    ligler: [],                                 // [{id, ad, ulke, ulkeAd, kademe}]
    ligSet: new Set(), sonKesif: 0,
    oranGecmis: new Map(),                      // `${gid}|${sel}` → [[ts, fiyat]]
    statGecmis: new Map(),                      // gid → [{t, m, s1, s2, da1, da2, sot1, sot2, c1, c2}]
    skorGecmis: new Map(),                      // gid → [[ts, "1-0"]]
    uyarilar: [], sonUyari: new Map(),
    sseler: new Set(),
};

const now = () => Date.now();
const num = v => (v == null || v === '' || isNaN(+v)) ? null : +v;
const esc = s => String(s == null ? '' : s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

function gonder(command, params, ms = 20000) {
    return new Promise((res, rej) => {
        if (!S.ws || !S.bagli) return rej(new Error('bağlı değil'));
        const rid = 'c' + (++S.rid);
        const t = setTimeout(() => { S.bekleyen.delete(rid); rej(new Error('zaman aşımı: ' + command)); }, ms);
        S.bekleyen.set(rid, d => { clearTimeout(t); res(d); });
        S.ws.send(JSON.stringify({ command, params, rid }));
    });
}

// null = sil, nesne = birleştir
function birlestir(hedef, delta) {
    for (const k of Object.keys(delta)) {
        const v = delta[k];
        if (v === null) delete hedef[k];
        else if (typeof v === 'object' && !Array.isArray(v) && hedef[k] && typeof hedef[k] === 'object') birlestir(hedef[k], v);
        else hedef[k] = v;
    }
}

// nanoadres.link → 302 → https://www.betnanoXXXX.direct/tr : güncel alan adını çıkar
async function guncelAdresiBul() {
    if (ENV.BETNANO_URL) return;                       // elle sabitlenmişse dokunma
    const ua = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' };
    let hedef = null;
    try {
        const r = await fetch(ADRES_LINK, { redirect: 'manual', headers: ua, signal: AbortSignal.timeout(8000) });
        hedef = r.headers.get('location');
        if (!hedef) {                                   // yönlendirme sayfa içindeyse bağlantıyı ara
            const html = await r.text();
            hedef = (html.match(/https?:\/\/(?:www\.)?betnano[\w.-]+/i) || [])[0] || null;
        }
    } catch (e) {}
    if (!hedef) {
        try { const r = await fetch(ADRES_LINK, { headers: ua, signal: AbortSignal.timeout(8000) }); if (/betnano/i.test(r.url)) hedef = r.url; } catch (e) {}
    }
    if (!hedef) return;
    try {
        const yeni = new URL(hedef, ADRES_LINK).origin;
        if (/betnano/i.test(yeni) && yeni !== SITE_URL) { console.log('🔗 Betnano güncel adres:', yeni); SITE_URL = yeni; }
    } catch (e) {}
}

// Siteden güncel soket adresi + site_id
async function ayarlariSitedenOku() {
    await guncelAdresiBul();
    try {
        const r = await fetch(SITE_URL + '/conf.json', { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(8000) });
        if (!r.ok) return;
        const c = await r.json();
        const s = JSON.stringify(c);
        const url = c?.app?.swarm?.socketUrl || (s.match(/"socketUrl"\s*:\s*"(wss:[^"]+)"/) || [])[1];
        const sid = (s.match(/"site_id"\s*:\s*(\d+)/) || [])[1];
        if (url && !ENV.CANLI_SWARM_URL) SWARM_URL = url;
        if (sid && !ENV.CANLI_SITE_ID) SITE_ID = +sid;
    } catch (e) { /* site WAF'a takılırsa varsayılanlarla devam */ }
}

function baglan() {
    if (!WSImpl) { S.hata = 'WebSocket yok: "npm install" çalıştır (ws paketi)'; console.log('❌ Canlı modül: ' + S.hata); return; }
    const opts = WS_NODE_PKG ? { headers: { Origin: SITE_URL, 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } } : undefined;
    const ws = WS_NODE_PKG ? new WSImpl(SWARM_URL, opts) : new WSImpl(SWARM_URL);
    S.ws = ws;
    ws.onopen = async () => {
        S.bagli = true; S.hata = '';
        try {
            const r = await gonder('request_session', { site_id: SITE_ID, language: 'tur' });
            if (r.code !== 0) throw new Error('oturum açılamadı (kod ' + r.code + ')');
            await kesif(true);
            await abone();
            S.deneme = 0;
            console.log(`✅ Canlı modül bağlandı: ${S.ligler.length} lig takipte`);
        } catch (e) { S.hata = e.message; console.log('❌ Canlı modül:', e.message); try { ws.close(); } catch (_) {} }
    };
    ws.onmessage = ev => {
        let d; try { d = JSON.parse(String(ev.data)); } catch (e) { return; }
        S.sonVeri = now();
        if (d.rid && d.rid !== '0' && S.bekleyen.has(d.rid)) { const f = S.bekleyen.get(d.rid); S.bekleyen.delete(d.rid); f(d); return; }
        if (d.rid === '0' && d.data && S.subId && d.data[S.subId]) {
            const delta = d.data[S.subId];
            birlestir(S.ham, delta);
            const ids = new Set();
            for (const r of Object.values(delta.region || {})) if (r) for (const c of Object.values(r.competition || {})) if (c) for (const gid of Object.keys(c.game || {})) ids.add(gid);
            isle(ids);
        }
    };
    ws.onclose = () => {
        S.bagli = false; S.subId = null;
        for (const f of S.bekleyen.values()) try { f({ code: -1 }); } catch (_) {}
        S.bekleyen.clear();
        S.deneme = (S.deneme || 0) + 1;
        const bekle = Math.min(120e3, 5e3 * Math.pow(2, Math.min(S.deneme - 1, 5)));   // 5, 10, 20, 40, 80, 120 sn
        setTimeout(() => ayarlariSitedenOku().finally(baglan), bekle);
    };
    ws.onerror = e => { S.hata = 'bağlantı hatası' + (e && e.message ? ': ' + e.message : ''); };
}

// ---------- Lig keşfi ----------
async function kesif(zorla) {
    if (!zorla && now() - S.sonKesif < KESIF_SAAT * 3600e3) return false;
    const r = await gonder('get', {
        source: 'betting',
        what: { region: ['id', 'alias', 'name'], competition: ['id', 'name', 'order'], game: ['id', 'team1_id', 'team2_id'] },
        where: { sport: { alias: 'Soccer' } }, subscribe: false,
    }, 45000);
    if (!r || r.code !== 0 || !r.data?.data?.region) {
        if (S.ligSet.size) return false;                       // eski liste duruyor, onunla devam
        // Keşif başarısız: bilinen ana ligler + Avrupa kupalarıyla başla
        S.ligler = [...KUPA_IDS.map(id => ({ id, ad: id === UCL ? 'UEFA Şampiyonlar Ligi' : id === UEL ? 'UEFA Avrupa Ligi' : 'UEFA Konferans Ligi', ulke: 'Europe', ulkeAd: 'Avrupa Kupaları', kademe: 0 })),
            ...Object.entries(BILINEN).flatMap(([u, ids]) => ids.map((id, i) => ({ id, ad: '', ulke: u, ulkeAd: u, kademe: i + 1 })))];
        S.ligSet = new Set(S.ligler.map(l => l.id)); S.sonKesif = now() - (KESIF_SAAT - 0.25) * 3600e3;   // 15 dk sonra yeniden dene
        console.log('ℹ️  Canlı modül: lig keşfi başarısız (kod ' + (r && r.code) + '), bilinen liglerle devam.');
        return true;
    }
    const regions = Object.values(r?.data?.data?.region || {});
    // ŞL + AL takımları
    const kupaTakim = new Set();
    for (const rg of regions) for (const c of Object.values(rg.competition || {}))
        if (c.id === UCL || c.id === UEL) for (const g of Object.values(c.game || {})) { if (g.team1_id) kupaTakim.add(g.team1_id); if (g.team2_id) kupaTakim.add(g.team2_id); }

    let ek = { ekle: [], cikar: [] };
    try { ek = Object.assign(ek, JSON.parse(fs.readFileSync(LIG_DOSYA, 'utf8'))); } catch (e) {}

    const ligler = [];
    for (const rg of regions) {
        const comps = Object.values(rg.competition || {});
        if (rg.alias === 'Europe') {
            for (const c of comps) if (KUPA_IDS.includes(c.id)) ligler.push({ id: c.id, ad: c.name.trim(), ulke: 'Europe', ulkeAd: 'Avrupa Kupaları', kademe: 0 });
            continue;
        }
        const adaylar = comps.filter(c => !HARIC_RE.test(c.name));
        const takimSay = c => Object.values(c.game || {}).reduce((n, g) => n + (kupaTakim.has(g.team1_id) ? 1 : 0) + (kupaTakim.has(g.team2_id) ? 1 : 0), 0);
        const kupaliLig = adaylar.map(c => [c, takimSay(c)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
        let ikili;
        if (BILINEN[rg.alias]) ikili = BILINEN[rg.alias].map(id => comps.find(c => c.id === id)).filter(Boolean);   // her zaman takipte
        else {
            if (!kupaliLig.length) continue;                   // bu ülkenin ŞL/AL'de takımı yok
            const ilk = kupaliLig[0][0];
            const ikinci = adaylar.filter(c => c.id !== ilk.id && ikinciPuan(c.name) > 0)
                .sort((a, b) => (ikinciPuan(b.name) - ikinciPuan(a.name)) || ((a.order ?? 1e9) - (b.order ?? 1e9)) || (Object.keys(b.game || {}).length - Object.keys(a.game || {}).length))[0];
            ikili = [ilk, ikinci].filter(Boolean);
        }
        ikili.forEach((c, i) => ligler.push({ id: c.id, ad: c.name.trim(), ulke: rg.alias, ulkeAd: rg.name, kademe: i + 1 }));
    }
    // Elle ekleme / çıkarma
    for (const id of ek.ekle || []) if (!ligler.some(l => l.id === id)) {
        for (const rg of regions) { const c = (rg.competition || {})[id]; if (c) ligler.push({ id, ad: c.name.trim(), ulke: rg.alias, ulkeAd: rg.name, kademe: 9 }); }
    }
    const cikar = new Set(ek.cikar || []);
    S.ligler = ligler.filter(l => !cikar.has(l.id));
    const yeniSet = new Set(S.ligler.map(l => l.id));
    const degisti = yeniSet.size !== S.ligSet.size || [...yeniSet].some(id => !S.ligSet.has(id));
    S.ligSet = yeniSet; S.sonKesif = now();
    return degisti;
}

async function abone() {
    if (!S.ligSet.size) throw new Error('takip edilecek lig yok');
    if (S.subId) { try { await gonder('unsubscribe', { subid: S.subId }); } catch (e) {} S.subId = null; }
    const r = await gonder('get', {
        source: 'betting',
        what: {
            region: ['id', 'alias', 'name'], competition: ['id', 'name'],
            game: ['id', 'team1_name', 'team2_name', 'start_ts', 'type', 'info', 'stats', 'is_blocked', 'markets_count', 'text_info'],
            market: ['id', 'type', 'base', 'name'], event: ['id', 'type', 'name', 'price', 'base', 'order'],
        },
        where: {
            sport: { alias: 'Soccer' },
            competition: { id: { '@in': [...S.ligSet] } },
            game: { '@or': [{ type: 1 }, { start_ts: { '@lt': Math.floor(now() / 1000 + MAC_ONU_SAAT * 3600) } }] },
            market: { type: { '@in': ['P1XP2', 'OverUnder', 'Team1ScoreYes/no', 'Team2ScoreYes/No', 'OutcomeAndTotal15'] } },
        },
        subscribe: true,
    }, 60000);
    if (r.code !== 0 || !r.data) throw new Error('abonelik reddedildi (kod ' + r.code + (r.msg ? ', ' + r.msg : '') + ')');
    S.subId = r.data.subid;
    S.ham = r.data.data || {};
    const ids = new Set();
    for (const rg of Object.values(S.ham.region || {})) for (const c of Object.values(rg.competition || {})) for (const gid of Object.keys(c.game || {})) ids.add(gid);
    isle(ids);
}

// ---------- Ağaçtan maç okuma ----------
function macBul(gid) {
    for (const rg of Object.values(S.ham.region || {})) for (const c of Object.values(rg.competition || {})) {
        const g = (c.game || {})[gid]; if (g && g.team1_name) return { g, c, rg };
    }
    return null;
}
function tumMaclar() {
    const out = [];
    for (const rg of Object.values(S.ham.region || {})) for (const c of Object.values(rg.competition || {}))
        for (const g of Object.values(c.game || {})) if (g && g.team1_name) out.push({ g, c, rg });
    return out;
}

function oranlar(g) {
    const ms = {}; let au = null; const b4 = {};
    const ouList = [];
    for (const m of Object.values(g.market || {})) {
        const ev = Object.values(m.event || {});
        // Bot Betnano kuponu: ev gol atar, deplasman gol atar, MS 1 / MS 2 ve 1,5 Üst
        if (m.type === 'Team1ScoreYes/no' || m.type === 'Team2ScoreYes/No') {
            const k = m.type.startsWith('Team1') ? 'ev' : 'dep';
            const e = ev.find(x => /evet|yes/i.test(x.name || x.type || '')), h = ev.find(x => /hayır|hayir|^no$/i.test(String(x.name || x.type || '').trim()));
            if (e) b4[k] = num(e.price); if (h) b4[k + 'H'] = num(h.price);
            continue;
        }
        if (m.type === 'OutcomeAndTotal15') {
            for (const e of ev) { const n = String(e.name || '').replace(/\s+/g, ' ').trim(); if (/^W1 ve Üst/i.test(n)) b4.ms1u = num(e.price); if (/^W2 ve Üst/i.test(n)) b4.ms2u = num(e.price); }
            continue;
        }
        if (m.type === 'P1XP2') {
            for (const e of ev) {
                const t = (e.type || '').toUpperCase(), n = (e.name || '').trim().toLowerCase();
                const k = t === 'P1' || t === 'W1' || n === 'w1' ? '1' : t === 'X' || n.startsWith('berab') ? 'X' : t === 'P2' || t === 'W2' || n === 'w2' ? '2' : null;
                if (k) ms[k] = num(e.price);
            }
            if (!ms['1'] && ev.length === 3) { const s = ev.sort((a, b) => (a.order ?? 0) - (b.order ?? 0)); ms['1'] = num(s[0].price); ms.X = num(s[1].price); ms['2'] = num(s[2].price); }
        } else if (m.type === 'OverUnder') {
            const o = ev.find(e => /over|üst/i.test(e.type || e.name)), u = ev.find(e => /under|alt/i.test(e.type || e.name));
            if (o && u && o.price && u.price) ouList.push({ cizgi: num(m.base ?? o.base), ust: num(o.price), alt: num(u.price) });
        }
    }
    if (ouList.length) au = ouList.sort((a, b) => Math.abs(a.ust - a.alt) - Math.abs(b.ust - b.alt))[0];   // ana çizgi
    return { ms, au, b4 };
}

function statOku(g) {
    const st = g.stats || {}, v = (k, t) => num(st[k]?.['team' + t + '_value']) ?? 0;
    return {
        da1: v('dangerous_attack', 1), da2: v('dangerous_attack', 2),
        sot1: v('shot_on_target', 1), sot2: v('shot_on_target', 2),
        soff1: v('shot_off_target', 1), soff2: v('shot_off_target', 2),
        c1: v('corner', 1), c2: v('corner', 2),
        yc1: v('yellow_card', 1), yc2: v('yellow_card', 2), rc1: v('red_card', 1), rc2: v('red_card', 2),
        sv1: v('goalkeeper_save', 1), sv2: v('goalkeeper_save', 2),
        f1: v('foul', 1), f2: v('foul', 2),
    };
}
const statVar = s => (s.da1 + s.da2 + s.sot1 + s.sot2 + s.c1 + s.c2) > 0;

function canliMi(g) {
    const st = g.info?.current_game_state || '';
    return g.type === 1 && st !== 'notstarted' && st !== 'finished';
}
function dakika(g) { return parseInt(g.info?.current_game_time, 10) || 0; }
function skor(g) { return `${num(g.info?.score1) ?? 0}-${num(g.info?.score2) ?? 0}`; }

// ---------- Geçmiş kaydı ----------
function ekle(map, key, deger, ts, max = 400) {
    let a = map.get(key); if (!a) map.set(key, a = []);
    const son = a[a.length - 1];
    if (son && son[1] === deger) return false;
    a.push([ts, deger]); if (a.length > max) a.splice(0, a.length - max);
    return true;
}
function oncekiDeger(a, ts) {              // ts anında (veya öncesinde) geçerli değer
    if (!a || !a.length) return null;
    let r = null; for (const p of a) { if (p[0] <= ts) r = p; else break; }
    return r || a[0];
}

function isle(ids) {
    const ts = now();
    for (const gid of ids) {
        const x = macBul(gid); if (!x) continue;
        const { g } = x;
        const { ms, au } = oranlar(g);
        for (const k of ['1', 'X', '2']) if (ms[k]) ekle(S.oranGecmis, gid + '|' + k, ms[k], ts);
        if (au) { ekle(S.oranGecmis, gid + '|O' + au.cizgi, au.ust, ts); ekle(S.oranGecmis, gid + '|U' + au.cizgi, au.alt, ts); }
        if (canliMi(g)) {
            ekle(S.skorGecmis, gid, skor(g), ts, 30);
            const s = statOku(g);
            let a = S.statGecmis.get(gid); if (!a) S.statGecmis.set(gid, a = []);
            const son = a[a.length - 1], m = dakika(g);
            const sk = skor(g).split('-').map(Number);
            const kayit = { t: ts, m, s1: sk[0], s2: sk[1], ...s };
            if (!son || son.m !== m || son.da1 !== s.da1 || son.da2 !== s.da2 || son.sot1 !== s.sot1 || son.sot2 !== s.sot2 || son.c1 !== s.c1 || son.c2 !== s.c2) {
                a.push(kayit); if (a.length > 600) a.splice(0, a.length - 600);
            }
            analizEt(gid, x);
        } else {
            macOnuAnaliz(gid, x);
        }
    }
}

// ---------- Analiz ----------
function son10(gid, g) {
    const a = S.statGecmis.get(gid) || []; if (!a.length) return null;
    const cur = a[a.length - 1], m = cur.m;
    let eski = null;
    for (const p of a) { if (p.m <= m - 10) eski = p; else break; }
    let tahmini = false;
    if (!eski) {                                // yeterli geçmiş yok → maç başından ortalama
        tahmini = true;
        const oran = m > 0 ? Math.min(1, 10 / m) : 1;
        eski = {}; for (const k of ['da1', 'da2', 'sot1', 'sot2', 'c1', 'c2']) eski[k] = cur[k] * (1 - oran);
    }
    const d = {}; for (const k of ['da1', 'da2', 'sot1', 'sot2', 'c1', 'c2']) d[k] = Math.max(0, Math.round((cur[k] - eski[k]) * 10) / 10);
    const da = d.da1 + d.da2, sot = d.sot1 + d.sot2, c = d.c1 + d.c2;
    const endeks = Math.min(100, Math.round(da * 2.5 + sot * 12 + c * 5));
    const pay1 = da ? d.da1 / da : 0.5;
    return { ...d, da, sot, c, endeks, pay1, tahmini, dakika: m };
}

function volatilite(gid, pencereDk = 30) {
    const ts = now(), bas = ts - pencereDk * 60e3;
    let kare = 0, hareket = 0;
    for (const k of ['1', 'X', '2']) {
        const a = (S.oranGecmis.get(gid + '|' + k) || []).filter(p => p[0] >= bas);
        for (let i = 1; i < a.length; i++) { const r = Math.log(a[i][1] / a[i - 1][1]); kare += r * r; hareket++; }
    }
    const v = Math.sqrt(kare) * 100;
    return { deger: Math.round(v * 10) / 10, hareket, seviye: v < 3 ? 'Düşük' : v < 8 ? 'Orta' : 'Yüksek' };
}

function oranDegisim(gid, sel, dk) {
    const a = S.oranGecmis.get(gid + '|' + sel); if (!a || a.length < 2) return null;
    const cur = a[a.length - 1][1], eski = oncekiDeger(a, now() - dk * 60e3)[1];
    return eski ? (cur - eski) / eski : null;
}

function skorDegistiMi(gid, dk) {
    const a = S.skorGecmis.get(gid) || []; const bas = now() - dk * 60e3;
    return a.some((p, i) => i > 0 && p[0] >= bas);
}

function uyar(gid, x, tur, baslik, detay, oncelik = 'orta', telegram = true) {
    const anahtar = gid + '|' + tur, ts = now();
    if (ts - (S.sonUyari.get(anahtar) || 0) < BEKLEME_DK * 60e3) return;
    S.sonUyari.set(anahtar, ts);
    const { g, c } = x;
    const { ms, au } = oranlar(g);
    const u = {
        id: ts + '-' + gid + '-' + tur, ts, tur, oncelik, baslik, detay,
        macId: +gid, lig: (c.name || '').trim(), ev: g.team1_name, dep: g.team2_name,
        dakika: canliMi(g) ? dakika(g) : null, skor: canliMi(g) ? skor(g) : null, oranlar: { ms, au },
    };
    S.uyarilar.unshift(u); if (S.uyarilar.length > 300) S.uyarilar.length = 300;
    try { fs.appendFileSync(UYARI_DOSYA, JSON.stringify(u) + '\n'); } catch (e) {}
    const msg = `data: ${JSON.stringify(u)}\n\n`;
    for (const r of S.sseler) try { r.write(msg); } catch (e) {}
    if (telegram && TG_ON && S.tgAcik) {
        const ikon = { gol_baskisi: '🔥', tek_taraf: '⚡', oran_kaymasi: '📉', mac_onu_kayma: '💧', gol: '⚽' }[tur] || '🔔';
        const oranTxt = [ms['1'] && `MS ${ms['1']} / ${ms.X} / ${ms['2']}`, au && `${au.cizgi} Ü ${au.ust} · A ${au.alt}`].filter(Boolean).join('\n');
        S.sendTelegram(`${ikon} <b>${esc(baslik)}</b>\n${esc(u.ev)} - ${esc(u.dep)}${u.skor ? ` (${u.skor}, ${u.dakika}')` : ''}\n<i>${esc(u.lig)}</i>\n${esc(detay)}${oranTxt ? '\n' + esc(oranTxt) : ''}`);
    }
}

function analizEt(gid, x) {
    const { g } = x;
    const m = dakika(g);
    const a = S.skorGecmis.get(gid) || [];
    if (a.length >= 2 && a[a.length - 1][0] > now() - 5000 && a[a.length - 1][1] !== a[a.length - 2][1])
        uyar(gid, x, 'gol', 'GOL', `Skor ${a[a.length - 2][1]} → ${a[a.length - 1][1]}`, 'dusuk', false);

    const s = son10(gid, g);
    if (s && m >= 15 && m <= 85 && !s.tahmini) {
        const [s1, s2] = skor(g).split('-').map(Number);
        const { au } = oranlar(g);
        if (s.endeks >= ESIK.baskiEndeks)
            uyar(gid, x, 'gol_baskisi', 'Gol baskısı yüksek',
                `Son 10 dk: ${s.da} tehlikeli atak, ${s.sot} isabetli şut, ${s.c} korner (endeks ${s.endeks}). ` +
                (au ? `Takip: ${au.cizgi} Üst @${au.ust}` : 'Sıradaki gol / Üst takip edilebilir'), 'yuksek');
        const bask = s.pay1 >= ESIK.tekTarafPay ? 1 : (1 - s.pay1) >= ESIK.tekTarafPay ? 2 : 0;
        if (bask && s.da >= ESIK.tekTarafMinDA && s['sot' + bask] >= ESIK.tekTarafMinSOT) {
            const onde = bask === 1 ? s1 > s2 : s2 > s1;
            if (!onde) {
                const ad = bask === 1 ? g.team1_name : g.team2_name;
                uyar(gid, x, 'tek_taraf', `${ad} baskı kuruyor`,
                    `Son 10 dk tehlikeli atakların %${Math.round((bask === 1 ? s.pay1 : 1 - s.pay1) * 100)}'i ${ad}'da, ${s['sot' + bask]} isabetli şut. Skor ${s1}-${s2}.`, 'yuksek');
            }
        }
    }
    // Gol olmadan sert oran hareketi
    if (!skorDegistiMi(gid, 5)) {
        for (const k of ['1', 'X', '2']) {
            const d = oranDegisim(gid, k, 5);
            if (d != null && Math.abs(d) >= ESIK.canliOranKayma && !(k === 'X' && m >= 75)) {
                const ad = k === '1' ? g.team1_name : k === '2' ? g.team2_name : 'Beraberlik';
                uyar(gid, x, 'oran_kaymasi', `Oran ${d < 0 ? 'düştü' : 'yükseldi'}: ${ad}`,
                    `5 dk içinde %${Math.round(d * 100)} (gol yok). Sahada bir şey olmuş olabilir (kart, sakatlık, baskı).`, 'orta');
                break;
            }
        }
    }
}

function macOnuAnaliz(gid, x) {
    const { g } = x;
    const kalan = g.start_ts * 1000 - now();
    if (kalan < 0 || kalan > 6 * 3600e3) return;
    for (const k of ['1', 'X', '2']) {
        const d = oranDegisim(gid, k, 60);
        if (d != null && d <= -ESIK.macOnuOranKayma) {
            const ad = k === '1' ? g.team1_name : k === '2' ? g.team2_name : 'Beraberlik';
            uyar(gid, x, 'mac_onu_kayma', `Maç önü para girişi: ${ad}`,
                `Son 60 dk'da oran %${Math.round(-d * 100)} düştü. Başlamasına ${Math.round(kalan / 60e3)} dk.`, 'orta');
            break;
        }
    }
}

// ---------- API çıktıları ----------
function ozet(x) {
    const { g, c, rg } = x, gid = String(g.id);
    const { ms, au, b4 } = oranlar(g);
    const canli = canliMi(g);
    const lig = S.ligler.find(l => l.id === c.id);
    const o = {
        id: g.id, ligId: c.id, lig: (c.name || '').trim(), ulke: rg.alias, ulkeAd: rg.name, kademe: lig?.kademe ?? 9,
        ev: g.team1_name, dep: g.team2_name, baslama: g.start_ts * 1000, canli,
        dakika: canli ? dakika(g) : null, durum: g.info?.current_game_state || null, skor: canli ? skor(g) : null,
        kilitli: !!g.is_blocked, marketSay: g.markets_count || 0,
        ms, au, b4, hareket: { '1': oranDegisim(gid, '1', 15), X: oranDegisim(gid, 'X', 15), '2': oranDegisim(gid, '2', 15) },
        vol: volatilite(gid),
    };
    if (canli) {
        const s = statOku(g);
        o.stat = statVar(s) ? s : null;
        o.son10 = o.stat ? son10(gid, g) : null;
    }
    return o;
}

function detay(gid) {
    const x = macBul(gid); if (!x) return null;
    const o = ozet(x);
    const gecmis = {};
    for (const [k, a] of S.oranGecmis) if (k.startsWith(gid + '|')) gecmis[k.slice(gid.length + 1)] = a;
    o.oranGecmis = gecmis;
    o.statGecmis = (S.statGecmis.get(gid) || []).map(p => [p.m, p.da1, p.da2, p.sot1, p.sot2, p.c1, p.c2, p.s1, p.s2]);
    o.uyarilar = S.uyarilar.filter(u => u.macId === +gid).slice(0, 30);
    return o;
}

const zamanUygun = (g, bitis) => !bitis || canliMi(g) || g.start_ts * 1000 <= bitis;

// ---------- Express ----------
module.exports = function canliModul(app, opts = {}) {
    S.sendTelegram = opts.sendTelegram;
    S.tgAcik = opts.telegramAcik !== false && !!opts.sendTelegram;

    app.get('/betnano', (req, res) => res.sendFile(path.join(__dirname, 'betnano.html')));

    app.get('/api/canli/durum', (req, res) => res.json({
        bagli: S.bagli && !!S.subId, hata: S.hata, sonVeri: S.sonVeri, ligSayisi: S.ligler.length,
        macSayisi: tumMaclar().length, telegram: TG_ON && S.tgAcik, esik: ESIK, kaynak: SITE_URL,
    }));

    app.get('/api/canli/ligler', (req, res) => {
        const say = {};
        const bitis = +req.query.bitis || 0;
        for (const { g, c } of tumMaclar().filter(x => zamanUygun(x.g, bitis))) { const s = say[c.id] = say[c.id] || { toplam: 0, canli: 0 }; s.toplam++; if (canliMi(g)) s.canli++; }
        res.json(S.ligler.map(l => ({ ...l, ...(say[l.id] || { toplam: 0, canli: 0 }) })));
    });

    app.get('/api/canli/maclar', (req, res) => {
        const lig = req.query.lig ? +req.query.lig : null, mod = req.query.mod || 'hepsi';
        const bitis = +req.query.bitis || 0;           // ms: maç önü maçları bu zamana kadar (0 = sınırsız)
        let list = tumMaclar().filter(x => (!lig || x.c.id === lig) && zamanUygun(x.g, bitis)).map(ozet);
        if (mod === 'canli') list = list.filter(m => m.canli);
        if (mod === 'maconu') list = list.filter(m => !m.canli);
        list.sort((a, b) => (b.canli - a.canli) || (a.kademe - b.kademe) || (a.baslama - b.baslama));
        res.json(list);
    });

    app.get('/api/canli/mac/:id', (req, res) => {
        const d = detay(String(req.params.id));
        d ? res.json(d) : res.status(404).json({ hata: 'maç bulunamadı' });
    });

    app.get('/api/canli/uyarilar', (req, res) => res.json(S.uyarilar.slice(0, 100)));

    app.get('/api/canli/akis', (req, res) => {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
        res.write('retry: 4000\n\n');
        S.sseler.add(res);
        const hb = setInterval(() => { try { res.write(': ping\n\n'); } catch (e) {} }, 25e3);
        req.on('close', () => { clearInterval(hb); S.sseler.delete(res); });
    });

    // Başlat
    ayarlariSitedenOku().finally(baglan);
    // Periyodik: lig keşfi + maç önü penceresini kaydırmak için yeniden abone ol
    setInterval(async () => {
        if (!S.bagli) return;
        try { await kesif(false); await abone(); } catch (e) { console.log('Canlı modül yenileme:', e.message); }
    }, 30 * 60e3);
    // Veri akışı durduysa bağlantıyı yenile
    setInterval(() => { if (S.bagli && S.sonVeri && now() - S.sonVeri > 3 * 60e3) { try { S.ws.close(); } catch (e) {} } }, 60e3);
    // Eski geçmişi temizle
    setInterval(() => {
        const aktif = new Set(tumMaclar().map(x => String(x.g.id)));
        for (const k of S.oranGecmis.keys()) if (!aktif.has(k.split('|')[0])) S.oranGecmis.delete(k);
        for (const k of S.statGecmis.keys()) if (!aktif.has(k)) S.statGecmis.delete(k);
        for (const k of S.skorGecmis.keys()) if (!aktif.has(k)) S.skorGecmis.delete(k);
    }, 15 * 60e3);
};
module.exports.ic = { S, gonder, tumMaclar, canliMi };
module.exports._test = { S, birlestir, oranlar, statOku, son10, volatilite, kesif, abone, baglan };
