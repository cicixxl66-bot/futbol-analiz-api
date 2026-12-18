// =====================================================================
//  HAZIR KUPON MOTORU — Bet Builder (aynı maçta çoklu bahis)
//
//  1) Her maçın BB'ye açık pazarlarını Betnano akışından okur.
//  2) Oranlardan yarı bazlı gol modeli kurar (İY/2Y ev ve deplasman
//     gol beklentisi), modeli piyasaya oturtur.
//  3) Bacakların BİRLİKTE tutma olasılığını tam skor dağılımıyla hesaplar
//     (birbirine bağlı bahisler doğru hesaplanır).
//  4) Sitenin GERÇEK BB oranını sorar (get_bet_builder_odds), beklenen
//     değeri (EV) hesaplar, en iyi kombinleri seçer.
//  5) Maç kombinlerinden Güvenli / Dengeli / Yüksek hazır kuponlar üretir.
//  Bahis YAPMAZ.
// =====================================================================
const path = require('path');

const ENV = process.env;
const UFUK_SAAT   = parseFloat(ENV.KUPON_UFUK_SAAT) || 72;      // kaç saat ilerisi taransın
const YENILE_DK   = parseFloat(ENV.KUPON_YENILE_DK) || 15;      // tarama sıklığı
const MIN_BACAK_P = parseFloat(ENV.KUPON_MIN_BACAK) || 0.70;    // tek bacak en az bu olasılıkta olsun
const ES_ZAMAN    = 1;                                          // aynı anda kaç maç işlensin (site sınırı yüzünden 1)
const ARALIK_MS   = 250;                                        // siteye sorgular arası bekleme
const KUPON_MIN_EV = parseFloat(ENV.KUPON_MIN_EV) || -0.10;     // site payı bundan büyük kombinler hazır kupona girmez

// Olasılık bantları (adil oran = 1 / olasılık)
const BANT = [
    { ad: 'guvenli', etiket: 'Güvenli', min: 1.22, max: 1.50 },
    { ad: 'dengeli', etiket: 'Dengeli', min: 1.50, max: 1.90 },
    { ad: 'cesur',   etiket: 'Cesur',   min: 1.90, max: 2.80 },
];
const BANT_SORGU = 2;          // her bantta sitenin gerçek oranını sorduğumuz aday sayısı

// ---------- Skor ızgarası (İY ev, İY dep, 2Y ev, 2Y dep) ----------
const G = 7, N = G * G * G * G;
const H1 = new Uint8Array(N), A1 = new Uint8Array(N), H2 = new Uint8Array(N), A2 = new Uint8Array(N);
for (let c = 0; c < N; c++) { H1[c] = Math.floor(c / 343); A1[c] = Math.floor(c / 49) % 7; H2[c] = Math.floor(c / 7) % 7; A2[c] = c % 7; }
const pois = l => { const a = new Float64Array(G); let p = Math.exp(-l); for (let k = 0; k < G; k++) { a[k] = p; p = p * l / (k + 1); } return a; };
function hucreler(lam) {   // lam = [İY ev, İY dep, 2Y ev, 2Y dep]
    const [a, b, c, d] = lam.map(pois), out = new Float64Array(N); let s = 0;
    for (let i = 0; i < N; i++) { const v = a[H1[i]] * b[A1[i]] * c[H2[i]] * d[A2[i]]; out[i] = v; s += v; }
    for (let i = 0; i < N; i++) out[i] /= s;
    return out;
}
const maske = f => { const m = new Uint8Array(N); for (let i = 0; i < N; i++) m[i] = f(H1[i], A1[i], H2[i], A2[i]) ? 1 : 0; return m; };
const olas = (P, mk) => { let s = 0; for (let i = 0; i < N; i++) if (mk[i]) s += P[i]; return s; };

// ---------- Pazar → koşul ----------
const yarim = b => b != null && Math.abs((b % 1) - 0.5) < 1e-9;      // sadece x.5 çizgileri (iade yok)
const ouF = (deger, tip, b) => tip === 'Over' ? (...x) => deger(...x) > b : tip === 'Under' ? (...x) => deger(...x) < b : null;
const GOL_PAZAR = {
    OverUnder:                              { d: (h1, a1, h2, a2) => h1 + a1 + h2 + a2 },
    HalfTimeOverUnder:                      { d: (h1, a1) => h1 + a1 },
    '2ndHalfTotalOver/Under':               { d: (h1, a1, h2, a2) => h2 + a2 },
    Team1OverUnder:                         { d: (h1, a1, h2) => h1 + h2 },
    Team2OverUnder:                         { d: (h1, a1, h2, a2) => a1 + a2 },
    HalfTimeTeam1OverUnder:                 { d: h1 => h1 },
    HalfTimeTeam2OverUnder:                 { d: (h1, a1) => a1 },
    SecondHalfHomeTeamTotalGoalsOverUnder:  { d: (h1, a1, h2) => h2 },
    SecondHalfAwayTeamTotalGoalsOverUnder:  { d: (h1, a1, h2, a2) => a2 },
};
const SONUC_PAZAR = {   // [ev golü, dep golü] fonksiyonu
    P1XP2:            (h1, a1, h2, a2) => [h1 + h2, a1 + a2],
    HalfTimeResult:   (h1, a1) => [h1, a1],
    SecondHalfResult: (h1, a1, h2, a2) => [h2, a2],
};
const KG_PAZAR = {
    BothTeamsToScore:          (h1, a1, h2, a2) => [h1 + h2, a1 + a2],
    '1stHalfBothTeamsToScore': (h1, a1) => [h1, a1],
    '2ndHalfBothTeamsToScore': (h1, a1, h2, a2) => [h2, a2],
};
const DIGER_PAZAR = {   // gollerden bağımsız kabul edilen pazarlar: piyasa olasılığı kullanılır
    CornersOverUnder: 'korner', HalfTimeCornersOverUnder: 'korner',
    YellowCardsOverUnder: 'kart', '1stHalfYellowCardsOver/Under': 'kart',
    Team1YellowCardsOverUnder: 'kart', Team2YellowCardsOverUnder: 'kart',
};

const evTip = e => e.type || e.type_1 || '';
function kosul(m, e) {
    const t = evTip(e);
    if (GOL_PAZAR[m.type]) { if (!yarim(m.base)) return null; return ouF(GOL_PAZAR[m.type].d, t, m.base); }
    if (SONUC_PAZAR[m.type]) {
        const f = SONUC_PAZAR[m.type];
        if (t === 'P1' || t === 'W1') return (...x) => { const [h, a] = f(...x); return h > a; };
        if (t === 'X') return (...x) => { const [h, a] = f(...x); return h === a; };
        if (t === 'P2' || t === 'W2') return (...x) => { const [h, a] = f(...x); return h < a; };
        return null;
    }
    if (m.type === '1X12X2') {
        const f = SONUC_PAZAR.P1XP2;
        if (t === '1X') return (...x) => { const [h, a] = f(...x); return h >= a; };
        if (t === '12') return (...x) => { const [h, a] = f(...x); return h !== a; };
        if (t === 'X2') return (...x) => { const [h, a] = f(...x); return h <= a; };
        return null;
    }
    if (KG_PAZAR[m.type]) {
        const f = KG_PAZAR[m.type];
        if (t === 'Yes') return (...x) => { const [h, a] = f(...x); return h > 0 && a > 0; };
        if (t === 'No') return (...x) => { const [h, a] = f(...x); return !(h > 0 && a > 0); };
    }
    return null;
}

// Marjı temizlenmiş piyasa olasılıkları (aynı pazar içindeki seçenekler)
function marjsiz(m) {
    const ev = Object.values(m.event || {}).filter(e => e.price > 1);
    const top = ev.reduce((s, e) => s + 1 / e.price, 0);
    const out = new Map(); if (!top) return out;
    for (const e of ev) out.set(e.id, (1 / e.price) / top);
    return out;
}

// ---------- Nelder-Mead ----------
function nelderMead(f, x0, iter = 400) {
    const n = x0.length; let s = [x0.slice()];
    for (let i = 0; i < n; i++) { const x = x0.slice(); x[i] += 0.25; s.push(x); }
    let fs = s.map(f);
    for (let k = 0; k < iter; k++) {
        const ix = fs.map((v, i) => i).sort((a, b) => fs[a] - fs[b]); s = ix.map(i => s[i]); fs = ix.map(i => fs[i]);
        if (Math.abs(fs[n] - fs[0]) < 1e-10) break;
        const c = new Array(n).fill(0); for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) c[j] += s[i][j] / n;
        const yans = c.map((v, j) => v + (v - s[n][j])), fr = f(yans);
        if (fr < fs[0]) { const gen = c.map((v, j) => v + 2 * (v - s[n][j])), fe = f(gen); if (fe < fr) { s[n] = gen; fs[n] = fe; } else { s[n] = yans; fs[n] = fr; } }
        else if (fr < fs[n - 1]) { s[n] = yans; fs[n] = fr; }
        else { const dar = c.map((v, j) => v + 0.5 * (s[n][j] - v)), fd = f(dar);
            if (fd < fs[n]) { s[n] = dar; fs[n] = fd; } else { for (let i = 1; i <= n; i++) { s[i] = s[i].map((v, j) => s[0][j] + 0.5 * (v - s[0][j])); fs[i] = f(s[i]); } } }
    }
    const b = fs.indexOf(Math.min(...fs)); return { x: s[b], f: fs[b] };
}

// ---------- Maç modeli ----------
function modelKur(pazarlar) {
    // Hedefler: gol pazarlarının marjsız olasılıkları
    const hedef = [];
    for (const m of pazarlar) {
        const q = marjsiz(m); if (!q.size) continue;
        for (const e of Object.values(m.event || {})) {
            const f = kosul(m, e); if (!f || !q.has(e.id)) continue;
            const ana = m.type === 'P1XP2' || (m.type === 'OverUnder' && m.base === 2.5) || m.type === 'HalfTimeOverUnder' && m.base === 0.5;
            hedef.push({ mk: maske(f), q: q.get(e.id), w: ana ? 3 : 1 });
        }
    }
    if (hedef.length < 6) return null;
    // Başlangıç: toplam 2.6 gol, %45 ilk yarı, ev/dep 1X2'den
    const ms = pazarlar.find(m => m.type === 'P1XP2'), msq = ms ? marjsiz(ms) : new Map();
    const evs = ms ? Object.values(ms.event) : [];
    const p1 = msq.get(evs.find(e => ['P1', 'W1'].includes(evTip(e)))?.id) ?? 0.4, p2 = msq.get(evs.find(e => ['P2', 'W2'].includes(evTip(e)))?.id) ?? 0.3;
    const pay = Math.min(0.75, Math.max(0.25, 0.5 + (p1 - p2) * 0.6));
    const T = 2.6, x0 = [T * 0.45 * pay, T * 0.45 * (1 - pay), T * 0.55 * pay, T * 0.55 * (1 - pay)].map(Math.log);
    const kayip = x => { const P = hucreler(x.map(Math.exp)); let s = 0; for (const h of hedef) { const d = olas(P, h.mk) - h.q; s += h.w * d * d; } return s; };
    const sonuc = nelderMead(kayip, x0);
    const lam = sonuc.x.map(Math.exp);
    return { lam, P: hucreler(lam), hata: Math.sqrt(sonuc.f / hedef.reduce((s, h) => s + h.w, 0)) };
}

// ---------- Bacaklar ----------
function bacaklar(pazarlar, model) {
    const out = [];
    for (const m of pazarlar) {
        const q = marjsiz(m);
        for (const e of Object.values(m.event || {})) {
            if (!(e.price >= 1.03)) continue;
            const ad = `${(m.name || '').trim()}: ${(e.name || '').trim()}${m.base != null && m.base !== '' ? ` (${m.base})` : ''}`;
            const sec = { MarketId: m.id, SelectionId: e.id, SelectionTypeId: e.type_id, SelectionName: e.type ?? e.type_1 };
            if (e.home_value != null) sec.HomeValue = e.home_value;
            if (e.away_value != null) sec.AwayValue = e.away_value;
            const f = kosul(m, e);
            if (f) {
                const mk = maske(f), p = olas(model.P, mk);
                if (p >= MIN_BACAK_P) out.push({ grup: 'gol', ad, oran: e.price, p, q: q.get(e.id) ?? null, mk, sec, pazar: m.type });
            } else if (DIGER_PAZAR[m.type] && yarim(m.base)) {
                const p = q.get(e.id);
                if (p != null && p >= MIN_BACAK_P) out.push({ grup: DIGER_PAZAR[m.type], ad, oran: e.price, p, q: p, sec, pazar: m.type });
            }
        }
    }
    return out;
}

// Kombin olasılığı: gol bacakları tam dağılımla, korner/kart bağımsız
function kombinP(P, legs) {
    const gol = legs.filter(l => l.grup === 'gol');
    let pg = 1;
    if (gol.length) { pg = 0; for (let i = 0; i < N; i++) { if (!P[i]) continue; let ok = true; for (const l of gol) if (!l.mk[i]) { ok = false; break; } if (ok) pg += P[i]; } }
    return legs.filter(l => l.grup !== 'gol').reduce((p, l) => p * l.p, pg);
}

function adaylar(P, legs) {
    const gol = legs.filter(l => l.grup === 'gol').sort((a, b) => b.p - a.p).slice(0, 14);
    const kor = legs.filter(l => l.grup === 'korner').sort((a, b) => b.p - a.p).slice(0, 3);
    const kart = legs.filter(l => l.grup === 'kart').sort((a, b) => b.p - a.p).slice(0, 2);
    const golSet = [[]];
    for (let i = 0; i < gol.length; i++) { golSet.push([gol[i]]); for (let j = i + 1; j < gol.length; j++) { golSet.push([gol[i], gol[j]]); for (let k = j + 1; k < gol.length; k++) golSet.push([gol[i], gol[j], gol[k]]); } }
    const out = [];
    for (const gs of golSet) for (const k of [null, ...kor]) for (const c of [null, ...kart]) {
        const legsC = [...gs, k, c].filter(Boolean);
        if (legsC.length < 2 || legsC.length > 4) continue;
        const p = kombinP(P, legsC);
        const adil = 1 / p;
        if (adil < BANT[0].min || adil > BANT[BANT.length - 1].max) continue;
        // Gereksiz bacak olmasın: her bacak olasılığı en az %1.5 düşürmeli
        let gereksiz = false;
        for (let i = 0; i < legsC.length && !gereksiz; i++) { const pw = kombinP(P, legsC.filter((x, j) => j !== i)); if (pw - p < 0.015) gereksiz = true; }
        if (gereksiz) continue;
        // Aynı pazardan çelişen/çakışan iki seçim olmasın
        const anahtar = legsC.map(l => l.pazar).sort().join('|');
        if (new Set(legsC.map(l => l.pazar)).size !== legsC.length) continue;
        // Tahmini site oranı: tek oranların çarpımı × bağlantı düzeltmesi
        const tekP = legsC.reduce((s, l) => s * l.p, 1), tekO = legsC.reduce((s, l) => s * l.oran, 1);
        const tahmin = tekO * tekP / p;
        out.push({ legs: legsC, p, adil, tahmin, evTahmin: p * tahmin - 1, anahtar });
    }
    return out;
}

// ---------- Swarm erişimi (canli.js'teki bağlantı) ----------
let IC = null;
const bekle = ms => new Promise(r => setTimeout(r, ms));
// Siteye sırayla, aralıklı ve hata olursa tekrar deneyerek sor
let sonIstek = 0;
async function sor(cmd, params, ms) {
    for (let deneme = 0; deneme < 3; deneme++) {
        const bek = sonIstek + ARALIK_MS - Date.now(); if (bek > 0) await bekle(bek);
        sonIstek = Date.now();
        try {
            const r = await IC.gonder(cmd, params, ms);
            if (r && r.code === 0) return r;
            K.sonHata = `${cmd}: kod ${r?.code} ${r?.msg || ''}`.trim();
        } catch (e) { K.sonHata = `${cmd}: ${e.message}`; }
        await bekle(1500 * (deneme + 1));
    }
    throw new Error(K.sonHata || cmd + ' başarısız');
}
async function bbOran(secimler) {
    const r = await sor('get_bet_builder_odds', { selections: secimler }, 15000);
    const d = r?.data?.details;
    if (r?.data?.result !== 0 || !d || (d.RejectedIds || []).length) return null;
    return { toplam: d.TotalOdd, macBasi: d.OddsPerMatch || [] };
}
async function bbPazarlar(gid) {
    const r = await sor('get', {
        source: 'betting',
        what: { market: ['id', 'type', 'name', 'base'], event: ['id', 'type', 'type_1', 'name', 'price', 'base', 'home_value', 'away_value', 'type_id'] },
        where: { game: { id: +gid }, market: { available_for_betbuilder: 1 } }, subscribe: false,
    }, 20000);
    return Object.values(r?.data?.data?.market || {});
}

// ---------- Maç analizi ----------
const K = { maclar: new Map(), son: 0, calisiyor: false, hata: '', sonHata: '', kuponCache: new Map(), neden: {}, taranan: 0, sira: 0 };

async function macAnaliz(x) {
    const { g, c } = x;
    const pazarlar = await bbPazarlar(g.id);
    if (pazarlar.length < 10) { K.neden['BB pazarı yok/az'] = (K.neden['BB pazarı yok/az'] || 0) + 1; return null; }
    const model = modelKur(pazarlar); if (!model) { K.neden['model kurulamadı'] = (K.neden['model kurulamadı'] || 0) + 1; return null; }
    const legs = bacaklar(pazarlar, model);
    const takim = a => a.replace(/Team 1\s*:?/g, g.team1_name + ':').replace(/Team 2\s*:?/g, g.team2_name + ':').replace(/1\. Takım/g, g.team1_name).replace(/2\. Takım/g, g.team2_name).replace(/::/g, ':').replace(/\s+/g, ' ');
    for (const l of legs) l.ad = takim(l.ad);
    const ad = adaylar(model.P, legs);
    const secimler = [];
    for (const b of BANT) {
        const bantta = ad.filter(a => a.adil >= b.min && a.adil < b.max).sort((u, v) => v.evTahmin - u.evTahmin || v.p - u.p);
        const denendi = [];
        for (const a of bantta) {
            if (denendi.length >= BANT_SORGU) break;
            if (denendi.some(d => d.anahtar === a.anahtar)) continue;   // aynı pazar seti → çeşit olsun
            const o = await bbOran(a.legs.map(l => l.sec)).catch(() => null);
            denendi.push(a);
            if (!o) continue;
            a.site = o.toplam; a.ev = a.p * a.site - 1;
        }
        const en = denendi.filter(a => a.site).sort((u, v) => v.ev - u.ev)[0];
        if (en) secimler.push({ bant: b.ad, bantAd: b.etiket, ...ozetKombin(en) });
    }
    const [l1, l2, l3, l4] = model.lam;
    return {
        id: g.id, ev: g.team1_name, dep: g.team2_name, lig: (c.name || '').trim(), ligId: c.id, baslama: g.start_ts * 1000,
        model: { iyEv: +l1.toFixed(2), iyDep: +l2.toFixed(2), ikiyEv: +l3.toFixed(2), ikiyDep: +l4.toFixed(2), beklenenGol: +(l1 + l2 + l3 + l4).toFixed(2), uyumHatasi: +(model.hata * 100).toFixed(1) },
        bbPazar: pazarlar.length, kombinler: secimler, zaman: Date.now(),
    };
}
const ozetKombin = a => ({
    olasilik: +a.p.toFixed(4), adilOran: +a.adil.toFixed(2), siteOran: a.site, ev: +a.ev.toFixed(4),
    bacaklar: a.legs.map(l => ({ ad: l.ad, oran: l.oran, olasilik: +l.p.toFixed(3), sec: l.sec })),
});

async function tara() {
    if (K.calisiyor || !IC || !IC.S.bagli) return;
    K.calisiyor = true; K.hata = ''; K.neden = {}; K.taranan = 0; K.sira = 0;
    try {
        const simdi = Date.now();
        const list = IC.tumMaclar().filter(x => !IC.canliMi(x.g) && x.g.start_ts * 1000 > simdi + 5 * 60e3 && x.g.start_ts * 1000 < simdi + UFUK_SAAT * 3600e3)
            .sort((a, b) => a.g.start_ts - b.g.start_ts);
        K.toplam = list.length;
        let i = 0;
        const isci = async () => {
            while (i < list.length) {
                const x = list[i++];
                const eski = K.maclar.get(x.g.id);
                if (eski && simdi - eski.zaman < YENILE_DK * 60e3) continue;
                K.sira = i;
                try { const r = await macAnaliz(x); if (r) { K.maclar.set(x.g.id, r); K.taranan++; } else K.maclar.delete(x.g.id); }
                catch (e) { K.hata = e.message; K.neden['hata'] = (K.neden['hata'] || 0) + 1; }
            }
        };
        await Promise.all(Array.from({ length: ES_ZAMAN }, isci));
        for (const [id, m] of K.maclar) if (m.baslama < simdi) K.maclar.delete(id);
        K.son = Date.now(); K.kuponCache.clear();
    } finally { K.calisiyor = false; }
}

// ---------- Hazır kuponlar ----------
const KUPON_TIP = [
    { ad: 'Güvenli', bant: ['guvenli'], hedef: 1.7, maxMac: 3 },
    { ad: 'Dengeli', bant: ['dengeli', 'guvenli'], hedef: 2.8, maxMac: 4 },
    { ad: 'Yüksek', bant: ['cesur', 'dengeli'], hedef: 6, maxMac: 5 },
];
async function kuponlar(bitis) {
    const anahtar = String(bitis || 0);
    const c = K.kuponCache.get(anahtar); if (c && Date.now() - c.t < 5 * 60e3) return c.v;
    const maclar = [...K.maclar.values()].filter(m => m.baslama > Date.now() && (!bitis || m.baslama <= bitis));
    const out = [];
    for (const tip of KUPON_TIP) {
        // Her maçtan, bu kupon tipine uyan en iyi kombin
        const adaylar = [];
        for (const m of maclar) {
            const k = m.kombinler.filter(k => tip.bant.includes(k.bant) && k.ev >= KUPON_MIN_EV).sort((a, b) => (tip.bant.indexOf(a.bant) - tip.bant.indexOf(b.bant)) || (b.ev - a.ev))[0];
            if (k) adaylar.push({ m, k });
        }
        adaylar.sort((a, b) => (b.k.ev - a.k.ev) || (b.k.olasilik - a.k.olasilik));
        const sec = []; let oran = 1;
        for (const a of adaylar) { if (sec.length >= tip.maxMac || oran >= tip.hedef) break; sec.push(a); oran *= a.k.siteOran; }
        if (sec.length < 2) continue;
        // Sitenin toplam oranını doğrula
        let toplam = oran;
        try { const o = await bbOran(sec.flatMap(a => a.k.bacaklar.map(b => b.sec))); if (o?.toplam) toplam = o.toplam; } catch (e) {}
        const p = sec.reduce((s, a) => s * a.k.olasilik, 1);
        out.push({
            ad: tip.ad, toplamOran: +toplam.toFixed(2), olasilik: +p.toFixed(4), ev: +(p * toplam - 1).toFixed(4),
            maclar: sec.map(({ m, k }) => ({ id: m.id, ev: m.ev, dep: m.dep, lig: m.lig, baslama: m.baslama, oran: k.siteOran, olasilik: k.olasilik, macEv: k.ev, bacaklar: k.bacaklar.map(b => ({ ad: b.ad, oran: b.oran, olasilik: b.olasilik })) })),
        });
    }
    K.kuponCache.set(anahtar, { t: Date.now(), v: out });
    return out;
}

// ---------- Express ----------
// ---------- Betnano sekmesi için BB oranları (ana site sorar) ----------
// kod: ev05/dep05 = takım 0,5 Üst, ev15/dep15 = takım 1,5 Üst, o15/o25 = maç 1,5/2,5 Üst; "_" ile birleşik = Bet Builder
const BB_PARCA = { ev05: ['Team1OverUnder', 0.5], dep05: ['Team2OverUnder', 0.5], ev15: ['Team1OverUnder', 1.5], dep15: ['Team2OverUnder', 1.5], o15: ['OverUnder', 1.5], o25: ['OverUnder', 2.5] };
const BBC = new Map();   // `${gid}|${kod}` → { t, v }
function ustSecim(pazarlar, tip, cizgi) {
    const m = pazarlar.find(x => x.type === tip && +x.base === cizgi); if (!m) return null;
    const e = Object.values(m.event || {}).find(x => /over|üst/i.test(x.type || x.type_1 || x.name || '')); if (!e || !(e.price > 1)) return null;
    const sec = { MarketId: m.id, SelectionId: e.id, SelectionTypeId: e.type_id, SelectionName: e.type ?? e.type_1 };
    if (e.home_value != null) sec.HomeValue = e.home_value;
    if (e.away_value != null) sec.AwayValue = e.away_value;
    return { sec, oran: e.price };
}
async function bbOranlari(istek) {
    const out = {};
    for (const { id, k } of istek.slice(0, 120)) {
        const gid = +id, kodlar = (k || []).filter(x => x.split('_').every(p => BB_PARCA[p])).slice(0, 8);
        const lazim = kodlar.filter(x => { const c = BBC.get(gid + '|' + x); return !(c && Date.now() - c.t < 10 * 60e3); });
        if (lazim.length) {
            let pz = []; try { pz = await bbPazarlar(gid); } catch (e) { continue; }
            for (const kod of lazim) {
                const par = kod.split('_').map(p => ustSecim(pz, ...BB_PARCA[p]));
                let v = null;
                if (par.every(Boolean)) {
                    if (par.length === 1) v = par[0].oran;
                    else { try { const r = await bbOran(par.map(x => x.sec)); v = r && r.toplam > 1 ? +r.toplam : null; } catch (e) {} }
                }
                BBC.set(gid + '|' + kod, { t: Date.now(), v });
            }
        }
        out[gid] = {}; for (const x of kodlar) { const c = BBC.get(gid + '|' + x); if (c && c.v) out[gid][x] = c.v; }
    }
    return out;
}

module.exports = function kuponModul(app) {
    IC = require('./canli').ic;
    app.post('/api/bb-oran', async (req, res) => {
        try { if (!IC) throw new Error('Betnano bağlantısı yok'); res.json(await bbOranlari(Array.isArray(req.body?.istek) ? req.body.istek : [])); }
        catch (e) { res.status(500).json({ hata: e.message }); }
    });
    app.get('/kupon-bb', (req, res) => res.sendFile(path.join(__dirname, 'kupon.html')));
    app.get('/api/kupon', async (req, res) => {
        const bitis = +req.query.bitis || 0;
        if (!K.calisiyor && Date.now() - K.son > YENILE_DK * 60e3) tara();
        try {
            const k = await kuponlar(bitis);
            const maclar = [...K.maclar.values()].filter(m => m.baslama > Date.now() && (!bitis || m.baslama <= bitis))
                .map(m => ({ ...m, kombinler: m.kombinler.map(k => ({ ...k, bacaklar: k.bacaklar.map(({ sec, ...b }) => b) })) }))
                .sort((a, b) => a.baslama - b.baslama);
            res.json({ durum: { son: K.son, calisiyor: K.calisiyor, macSayisi: K.maclar.size, hata: K.hata, sonHata: K.sonHata, ilerleme: `${K.sira}/${K.toplam || 0}`, atlanan: K.neden }, kuponlar: k, maclar });
        } catch (e) { res.status(500).json({ hata: e.message }); }
    });
    app.post('/api/kupon/yenile', (req, res) => { for (const m of K.maclar.values()) m.zaman = 0; tara(); res.json({ ok: true }); });
    // Arka planda sürekli taramaz; kupon sayfası açıldığında (15 dk'da bir) tarar.
};
module.exports._test = { modelKur, bacaklar, adaylar, kombinP, kosul, marjsiz, hucreler, maske, olas, macAnaliz, K };
