// =====================================================================
//  VOLEYBOL — Highlightly (ücretsiz plan: günde 100 istek, .env VOLEYBOL_API_KEY)
//  Takım gücü set sonuçlarından (Elo benzeri); set olasılığından set skoru,
//  set handikabı, toplam set ve sayı bahisleri. Bahis oranı kullanmaz.
//  Kendi kendini test: her maç yalnızca önceki maçlarla tahmin edilir.
//  Geçen sezon yalnızca güçlerin ısınması için kullanılır, testte sayılmaz.
// =====================================================================
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const LIGLER = {
    147156: 'Efeler Ligi', 148858: 'Sultanlar Ligi', 211832: 'CEV Şampiyonlar Ligi', 83331: 'İtalya SuperLega', 76523: 'İtalya Serie A1 (Kadın)',
    96947: 'Polonya PlusLiga', 102904: 'Polonya Tauron (Kadın)', 54397: 'Fransa Ligue A', 56950: 'Almanya Bundesliga', 57801: 'Almanya Bundesliga (Kadın)',
};
const SEZON = () => { const d = new Date(); return d.getUTCMonth() >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1; };
const TOHUM = path.join(__dirname, 'voleybol-tohum.json.gz');
const ONBELLEK = path.join(__dirname, 'voleybol-onbellek.json');
const YENILEME = 8 * 3600e3, YEDEK_HAK = 12;          // hak bu sayının altına inince istek atma

// ---------- Veri ----------
// maç: [id, zaman(dk), lig, ev, dep, sezon, setler|null]  setler: [[25,22],...]
const D = { mac: new Map(), alindi: 0, hata: '', kalan: null, yukleniyor: null, bitmis: [], gelecek: [], kal: null, lig: {}, guc: {}, denendi: 0 };
function diskten() {
    for (const [f, gz] of [[TOHUM, true], [ONBELLEK, false]]) {
        try {
            const ham = fs.readFileSync(f), j = JSON.parse(gz ? zlib.gunzipSync(ham) : ham);
            j.mac.forEach(m => D.mac.set(m[0], m)); D.alindi = Math.max(D.alindi, j.alindi || 0);
        } catch (e) {}
    }
}
const kaydet = (f, gz) => { const s = JSON.stringify({ alindi: D.alindi, mac: [...D.mac.values()] }); fs.writeFileSync(f, gz ? zlib.gzipSync(s, { level: 9 }) : s); };
async function istek(yol) {
    const key = process.env.VOLEYBOL_API_KEY;
    if (!key) throw new Error('VOLEYBOL_API_KEY tanımlı değil');
    if (D.kalan != null && D.kalan <= YEDEK_HAK) throw new Error('günlük istek hakkı azaldı');
    const r = await fetch('https://volleyball.highlightly.net' + yol, { headers: { 'x-rapidapi-key': key }, signal: AbortSignal.timeout(30000) });
    const k = r.headers.get('x-ratelimit-requests-remaining'); if (k != null) D.kalan = +k;
    if (!r.ok) throw new Error('voleybol servisi HTTP ' + r.status);
    return r.json();
}
function cevir(m, lig, sezon) {
    const durum = m.state?.description || '', ev = m.homeTeam?.name, dep = m.awayTeam?.name, t = Date.parse(m.date);
    if (!ev || !dep || !t) return null;
    let setler = null;
    if (/finished/i.test(durum)) {
        const s = m.state.score || {};
        setler = ['firstSet', 'secondSet', 'thirdSet', 'fourthSet', 'fifthSet'].map(k => String(s[k] || '').match(/(\d+)\s*-\s*(\d+)/)).filter(Boolean).map(x => [+x[1], +x[2]]);
        const w = setler.filter(x => x[0] > x[1]).length;
        if (Math.max(w, setler.length - w) !== 3) return null;          // eksik ya da hükmen
    } else if (!/not started/i.test(durum)) return null;
    return [m.id, Math.round(t / 6e4), lig, ev, dep, sezon, setler];
}
async function ligCek(lig, sezon) {
    for (let o = 0; o < 600; o += 100) {
        const j = await istek(`/matches?leagueId=${lig}&season=${sezon}&limit=100&offset=${o}`);
        for (const m of j.data || []) { const x = cevir(m, lig, sezon); if (x) D.mac.set(x[0], x); }
        if (o + 100 >= (j.pagination?.totalCount || 0)) break;
    }
}
async function yenile(sezonlar = [SEZON()]) {
    let tam = true; D.hata = '';
    for (const s of sezonlar) for (const lig of Object.keys(LIGLER)) {
        try { await ligCek(+lig, s); } catch (e) { D.hata = e.message; tam = false; if (/hakkı|tanımlı|429|401|403/.test(e.message)) return false; }
    }
    if (tam) { D.alindi = Date.now(); try { kaydet(ONBELLEK, false); } catch (e) {} }
    return tam;
}

// ---------- Model ----------
const sig = x => 1 / (1 + Math.exp(-x));
const logit = p => { p = Math.min(0.995, Math.max(0.005, p)); return Math.log(p / (1 - p)); };
const EV_AVANTAJ = 0.12, KAT_K = 0.14;
const SKORLAR = [[3, 0], [3, 1], [3, 2], [2, 3], [1, 3], [0, 3]];
function skorOlasilik(p) {
    const q = 1 - p, p5 = sig(0.85 * logit(p));                 // karar seti 15 sayı: sürpriz payı biraz yüksek
    return [p ** 3, 3 * p ** 3 * q, 6 * p * p * q * q * p5, 6 * p * p * q * q * (1 - p5), 3 * q ** 3 * p, q ** 3];
}
const yeniLig = () => ({ n: 0, w: 25.3 * 100, l: 20.3 * 100, s: 100, w5: 15.8 * 30, l5: 12.3 * 30, s5: 30, hata: { top: [0, 0], takim: [0, 0] } });
const sapma = (L, tur, on) => { const [k, n] = L.hata[tur]; return Math.sqrt((k + 60 * on * on) / (n + 60)); };
function sayiBeklentisi(L, i) {                  // set skoru i için [ev sayısı, dep sayısı]
    const [h, a] = SKORLAR[i], W = L.w / L.s, Y = L.l / L.s, W5 = L.w5 / L.s5, Y5 = L.l5 / L.s5, bes = h + a === 5;
    const hn = bes ? h - (h > a ? 1 : 0) : h, an = bes ? a - (a > h ? 1 : 0) : a;
    let e = hn * W + an * Y, d = an * W + hn * Y;
    if (bes) { e += h > a ? W5 : Y5; d += h > a ? Y5 : W5; }
    return [e, d];
}

// ---------- Bahis kataloğu ----------
const KATEGORI = ['Maç kazananı', 'Set handikabı', 'Toplam set', 'Set skoru', '1. set', 'Toplam sayı', 'Takım sayısı'];
const KAT = [];
for (const [t, yon] of [['ev', 1], ['dep', -1]]) {
    KAT.push({ kat: 'Maç kazananı', ad: `{${t}} kazanır`, tur: 'fark', yon, h: 0 });
    for (const h of [-2.5, -1.5, 1.5, 2.5]) KAT.push({ kat: 'Set handikabı', ad: `{${t}} (${h > 0 ? '+' : ''}${h} set)`, tur: 'fark', yon, h });
    KAT.push({ kat: '1. set', ad: `1. set {${t}}`, tur: 'ilk', yon });
}
for (const c of [3.5, 4.5]) for (const ust of [true, false]) KAT.push({ kat: 'Toplam set', ad: `Toplam set ${c} ${ust ? 'Üst' : 'Alt'}`, tur: 'set', c, ust });
SKORLAR.forEach((s, i) => KAT.push({ kat: 'Set skoru', ad: `Set skoru ${s[0]}-${s[1]}`, tur: 'skor', i }));
for (const [tur, kat, on, kaymalar] of [['top', 'Toplam sayı', 'Toplam sayı', [-28, -20, -12, -6, 0, 6, 12, 20, 28]], ['ev', 'Takım sayısı', '{ev}', [-18, -12, -6, 0, 6, 12]], ['dep', 'Takım sayısı', '{dep}', [-18, -12, -6, 0, 6, 12]]])
    for (const kay of kaymalar) for (const ust of [true, false]) KAT.push({ kat, ad: `${on} {c} ${ust ? 'Üst' : 'Alt'}`, tur, kay, ust });

const fi = x => { const t = 1 / (1 + 0.2316419 * Math.abs(x)), p = Math.exp(-x * x / 2) / 2.5066283 * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429)))); return x > 0 ? 1 - p : p; };
function hesapla(G, L, ev, dep) {
    const E = G[ev], A = G[dep]; if (!E || !A || E.n < 3 || A.n < 3) return null;
    const ps = sig(E.r - A.r + EV_AVANTAJ), P = skorOlasilik(ps), beklenen = SKORLAR.map((_, i) => sayiBeklentisi(L, i));
    const sdTop = sapma(L, 'top', 11), sdTakim = sapma(L, 'takim', 8);
    const ort = f => P.reduce((s, p, i) => s + p * f(beklenen[i]), 0);
    const mu = { top: ort(b => b[0] + b[1]), ev: ort(b => b[0]), dep: ort(b => b[1]) };
    const p = new Float32Array(KAT.length), c = new Float32Array(KAT.length).fill(NaN);
    KAT.forEach((k, n) => {
        const topla = f => P.reduce((s, x, i) => s + (f(SKORLAR[i]) ? x : 0), 0);
        if (k.tur === 'fark') p[n] = topla(([h, a]) => k.yon * (h - a) + k.h > 0);
        else if (k.tur === 'ilk') p[n] = k.yon > 0 ? ps : 1 - ps;
        else if (k.tur === 'set') p[n] = topla(([h, a]) => k.ust ? h + a > k.c : h + a < k.c);
        else if (k.tur === 'skor') p[n] = P[k.i];
        else {                                   // sayı: her set skoru için ayrı normal dağılım
            c[n] = Math.floor(mu[k.tur] + k.kay) + 0.5;
            const sd = k.tur === 'top' ? sdTop : sdTakim;
            const ust = P.reduce((s, x, i) => { const b = beklenen[i], m = k.tur === 'top' ? b[0] + b[1] : b[k.tur === 'ev' ? 0 : 1]; return s + x * (1 - fi((c[n] - m) / sd)); }, 0);
            p[n] = k.ust ? ust : 1 - ust;
        }
    });
    return { p, c, ps, P, beklenen, skor: SKORLAR[P.indexOf(Math.max(...P))] };
}
const ozet = setler => { const h = setler.filter(s => s[0] > s[1]).length; return { h, a: setler.length - h, e: setler.reduce((t, s) => t + s[0], 0), d: setler.reduce((t, s) => t + s[1], 0) }; };
function sonuc(k, c, setler, o) {                // 1 tuttu, 0 tutmadı
    if (k.tur === 'fark') return k.yon * (o.h - o.a) + k.h > 0 ? 1 : 0;
    if (k.tur === 'ilk') return k.yon * (setler[0][0] - setler[0][1]) > 0 ? 1 : 0;
    if (k.tur === 'set') return (k.ust ? o.h + o.a > k.c : o.h + o.a < k.c) ? 1 : 0;
    if (k.tur === 'skor') return o.h === SKORLAR[k.i][0] && o.a === SKORLAR[k.i][1] ? 1 : 0;
    const v = k.tur === 'top' ? o.e + o.d : k.tur === 'ev' ? o.e : o.d;
    return (k.ust ? v > c : v < c) ? 1 : 0;
}
function isle(G, L, m, x) {
    const [, , , ev, dep, , setler] = m, o = ozet(setler);
    if (x) {
        const i = SKORLAR.findIndex(s => s[0] === o.h && s[1] === o.a), b = x.beklenen[i];
        const ek = (tur, h) => { L.hata[tur][0] += h * h; L.hata[tur][1]++; };
        ek('top', o.e + o.d - b[0] - b[1]); ek('takim', o.e - b[0]); ek('takim', o.d - b[1]);
    }
    const E = G[ev] || (G[ev] = { r: 0, n: 0 }), A = G[dep] || (G[dep] = { r: 0, n: 0 });
    const p = sig(E.r - A.r + EV_AVANTAJ), fark = o.h - (o.h + o.a) * p;
    E.r += KAT_K * fark; A.r -= KAT_K * fark; E.n++; A.n++;
    setler.forEach(([h, a], i) => { if (i === 4) { L.w5 += Math.max(h, a); L.l5 += Math.min(h, a); L.s5++; } else { L.w += Math.max(h, a); L.l += Math.min(h, a); L.s++; } });
    L.n++;
}

// ---------- Kendi kendini test ----------
const duzelt = (kal, p) => p.map((v, i) => { const c = kal[i]; return c.n < 50 ? v : sig(logit(v) + c.n / (c.n + 300) * (logit((c.t + 0.5) / (c.n + 1)) - logit(c.p / c.n))); });
function testEt() {
    const kal = KAT.map(() => ({ n: 0, p: 0, t: 0 })), guc = {}, lig = {}, bitmis = [], sezonu = {};
    const tum = [...D.mac.values()].filter(m => m[6]).sort((a, b) => a[1] - b[1]), simdiki = SEZON();
    for (let i = 0; i < tum.length;) {
        const gun = Math.floor(tum[i][1] / 1440); let j = i; while (j < tum.length && Math.floor(tum[j][1] / 1440) === gun) j++;
        const grup = tum.slice(i, j).map(m => {
            const id = m[2], G = guc[id] || (guc[id] = {}), L = lig[id] || (lig[id] = yeniLig());
            if (sezonu[id] != null && sezonu[id] !== m[5]) Object.values(G).forEach(x => x.r *= 0.7);   // kadrolar değişti
            sezonu[id] = m[5];
            return { m, G, L, x: hesapla(G, L, m[3], m[4]) };
        });
        const yeni = [];
        for (const { m, x } of grup) {
            if (!x) continue;
            const s = ozet(m[6]), o = Int8Array.from(KAT, (k, n) => sonuc(k, x.c[n], m[6], s));
            const kayit = { m, p: duzelt(kal, x.p), c: x.c, o }; yeni.push({ kayit, ham: x.p });
            if (m[5] === simdiki) bitmis.push(kayit);
        }
        for (const { kayit, ham } of yeni) ham.forEach((v, n) => { kal[n].n++; kal[n].p += v; kal[n].t += kayit.o[n]; });
        for (const { m, G, L, x } of grup) isle(G, L, m, x);
        i = j;
    }
    bitmis.reverse();
    Object.assign(D, { bitmis, kal, guc, lig, gelecek: [...D.mac.values()].filter(m => !m[6]).sort((a, b) => a[1] - b[1]) });
}
async function yukle() {
    if (!D.mac.size) diskten();
    if (D.mac.size && !D.kal) testEt();
    if (Date.now() - D.alindi < YENILEME || Date.now() - D.denendi < 3600e3 || !process.env.VOLEYBOL_API_KEY) return;
    D.denendi = Date.now();
    await yenile(); testEt();
    console.log(`🏐 Voleybol testi: ${D.bitmis.length} maç · kalan istek ${D.kalan}${D.hata ? ' · ' + D.hata : ''}`);
}
function tazele() { if (!D.yukleniyor) D.yukleniyor = yukle().catch(e => { D.hata = e.message; console.log('Voleybol:', e.message); }).finally(() => { D.yukleniyor = null; }); }

// ---------- Seçim ve karne ----------
const tavanBul = q => 1 / Math.min(3, Math.max(1.05, parseFloat(q) || 1.2));
function sec(p, tavan) {
    const en = {};
    for (let i = 0; i < KAT.length; i++) { const v = p[i]; if (v > tavan || v < 0.5) continue; const k = KAT[i].kat; if (en[k] == null || v > p[en[k]]) en[k] = i; }
    return KATEGORI.filter(k => en[k] != null).map(k => en[k]);
}
function bahis(i, x, ev, dep) {
    const ad = KAT[i].ad.split('{ev}').join(ev).split('{dep}').join(dep).replace('{c}', x.c[i]);
    return { kat: KAT[i].kat, ad, p: Math.round(x.p[i] * 1000) / 10, oran: Math.round(100 / x.p[i]) / 100, ...(x.o ? { tuttu: x.o[i] === 1 } : {}) };
}
const banko = l => l.slice().sort((a, b) => b.p - a.p).slice(0, 3);
function karne(tavan) {
    const t = {}, bk = { n: 0, p: 0, t: 0 }, ekle = (o, p, s) => { o.n++; o.p += p; o.t += s; };
    for (const x of D.bitmis) {
        const s = sec(x.p, tavan);
        for (const i of s) ekle(t[KAT[i].kat] = t[KAT[i].kat] || { n: 0, p: 0, t: 0 }, x.p[i], x.o[i]);
        for (const i of s.sort((a, b) => x.p[b] - x.p[a]).slice(0, 3)) ekle(bk, x.p[i], x.o[i]);
    }
    const oz = (ad, o) => ({ ad, n: o.n, tahmin: o.n ? Math.round(o.p / o.n * 1000) / 10 : null, gercek: o.n ? Math.round(o.t / o.n * 1000) / 10 : null });
    return [oz('En güvenli 3', bk), ...KATEGORI.filter(k => t[k]).map(k => oz(k, t[k]))];
}
function yaklasan(gun) {
    const simdi = Date.now();
    return D.gelecek.filter(m => m[1] * 6e4 > simdi && m[1] * 6e4 < simdi + gun * 864e5).map(m => {
        const r = D.guc[m[2]] && hesapla(D.guc[m[2]], D.lig[m[2]], m[3], m[4]);
        return r ? { m, x: { p: duzelt(D.kal, r.p), c: r.c }, r } : null;
    }).filter(Boolean);
}
const temel = m => ({ id: String(m[0]), t: m[1] * 6e4, lig: LIGLER[m[2]], ev: m[3], dep: m[4] });
const ligListe = () => Object.entries(LIGLER);

module.exports = function voleybolModul(app) {
    app.get('/voleybol-ui.js', (req, res) => res.sendFile(path.join(__dirname, 'voleybol-ui.js')));
    const hazir = res => { tazele(); if (D.kal && D.mac.size) return true; res.json(process.env.VOLEYBOL_API_KEY ? { hazirlaniyor: true, not: D.hata } : { hata: 'Voleybol anahtarı bu sunucuda tanımlı değil (VOLEYBOL_API_KEY).' }); return false; };
    app.get('/api/voleybol/yaklasan', (req, res) => {
        if (!hazir(res)) return;
        const tavan = tavanBul(req.query.oran), gun = Math.min(7, Math.max(1, +req.query.gun || 3)), lig = String(req.query.lig || '');
        const maclar = yaklasan(gun).filter(y => !lig || String(y.m[2]) === lig).map(({ m, x, r }) => { const s = sec(x.p, tavan).map(i => bahis(i, x, m[3], m[4])); return { ...temel(m), skor: r.skor.join('-'), banko: banko(s), secim: s }; });
        res.json({ guncel: D.alindi, test: D.bitmis.length, ligler: ligListe(), anahtar: !!process.env.VOLEYBOL_API_KEY, maclar });
    });
    app.get('/api/voleybol/mac/:id', (req, res) => {
        if (!hazir(res)) return;
        const y = yaklasan(7).find(y => String(y.m[0]) === req.params.id);
        if (!y) return res.status(404).json({ hata: 'Maç bulunamadı' });
        const bahisler = []; for (let i = 0; i < KAT.length; i++) { const v = y.x.p[i]; if ((v >= 0.5 && v <= 0.97) || KAT[i].kat === 'Set skoru') bahisler.push(bahis(i, y.x, y.m[3], y.m[4])); }
        res.json({ ...temel(y.m), bahisler });
    });
    app.get('/api/voleybol/sonuclar', (req, res) => {
        if (!hazir(res)) return;
        const tavan = tavanBul(req.query.oran), lig = String(req.query.lig || ''), bas = Math.max(0, +req.query.bas || 0);
        const liste = lig ? D.bitmis.filter(x => String(x.m[2]) === lig) : D.bitmis;
        res.json({ toplam: liste.length, ligler: ligListe(), maclar: liste.slice(bas, bas + 40).map(x => {
            const s = sec(x.p, tavan).map(i => bahis(i, x, x.m[3], x.m[4])), o = ozet(x.m[6]);
            return { ...temel(x.m), skor: `${o.h}-${o.a}`, iy: x.m[6].map(y => y.join('-')).join(', '), banko: banko(s), secim: s };
        }) });
    });
    app.get('/api/voleybol/karne', (req, res) => { if (hazir(res)) res.json({ mac: D.bitmis.length, satirlar: karne(tavanBul(req.query.oran)) }); });
    setTimeout(tazele, 8000).unref();
    setInterval(tazele, 15 * 60e3).unref();
};
module.exports._test = { D, yenile, testEt, karne, tavanBul, yaklasan, sec, bahis, kaydet, TOHUM, LIGLER, SEZON };
