// =====================================================================
//  BASKETBOL — NBA ve NBL (ESPN), Euroleague ve EuroCup (resmi servis)
//  Her takımın attığı/yediği sayıdan (evde/deplasmanda lig ortalamasına göre)
//  beklenen değer; çevresine normal dağılım. Bahis oranı kullanmaz.
//  Kendi kendini test: her maç yalnızca önceki maçlarla tahmin edilir,
//  olasılıklar o bahis türünün geçmiş isabetine göre düzeltilir.
// =====================================================================
const path = require('path');
const fs = require('fs');
const zlib = require('zlib');

const LIGLER = {
    nba: { ad: 'NBA', espn: 'nba', basAy: 10 },
    nbl: { ad: 'Avustralya NBL', espn: 'nbl', basAy: 9 },
    el: { ad: 'Euroleague', euro: 'E' },
    ec: { ad: 'EuroCup', euro: 'U' },
};
// Sayılan büyüklükler; sd = maç başı hata payının başlangıç değeri (test verisiyle güncellenir)
const STAT = {
    s: { ad: 'sayı', top: 18, takim: 11.5, fark: 13 },
    iy: { ad: 'ilk yarı', top: 13, takim: 8, fark: 9.5 },
    c1: { ad: '1. çeyrek', top: 9, takim: 6, fark: 7 },
    reb: { ad: 'ribaunt', top: 10, takim: 6, fark: 9 },
    ast: { ad: 'asist', top: 8, takim: 5, fark: 7 },
    uc: { ad: 'üçlük', top: 6, takim: 3.8, fark: 5.5 },
};
const KATEGORI = ['Maç kazananı', 'Handikap', 'Toplam sayı', 'Takım sayısı', 'İlk yarı', '1. çeyrek', 'Ribaunt', 'Asist', 'Üçlük'];

// ---------- Bahis kataloğu ----------
// tip: top (toplam), ev, dep, fark (kazanan / handikap). kay: modelin beklentisine göre çizgi kayması
const KAT = [];
const ek = o => KAT.push(o);
for (const [taraf, t] of [['ev', 1], ['dep', -1]]) {
    ek({ kat: 'Maç kazananı', ad: `{${taraf}} kazanır`, stat: 's', tip: 'fark', taraf: t, h: 0 });
    for (const h of [-12.5, -9.5, -6.5, -3.5, 3.5, 6.5, 9.5, 12.5]) ek({ kat: 'Handikap', ad: `{${taraf}} (${h > 0 ? '+' : ''}${h})`, stat: 's', tip: 'fark', taraf: t, h });
    ek({ kat: 'İlk yarı', ad: `İlk yarı {${taraf}}`, stat: 'iy', tip: 'fark', taraf: t, h: 0 });
    ek({ kat: '1. çeyrek', ad: `1. çeyrek {${taraf}}`, stat: 'c1', tip: 'fark', taraf: t, h: 0 });
}
function altUst(kat, stat, tip, on, kaymalar) { for (const kay of kaymalar) for (const ust of [true, false]) ek({ kat, ad: `${on} {c} ${ust ? 'Üst' : 'Alt'}`, stat, tip, kay, ust }); }
altUst('Toplam sayı', 's', 'top', 'Toplam sayı', [-20, -16, -12, -8, -4, 0, 4, 8, 12, 16, 20]);
altUst('Takım sayısı', 's', 'ev', '{ev}', [-12, -8, -4, 0, 4, 8, 12]);
altUst('Takım sayısı', 's', 'dep', '{dep}', [-12, -8, -4, 0, 4, 8, 12]);
altUst('İlk yarı', 'iy', 'top', 'İlk yarı toplam', [-12, -8, -4, 0, 4, 8, 12]);
altUst('1. çeyrek', 'c1', 'top', '1. çeyrek toplam', [-8, -5, -2, 0, 2, 5, 8]);
altUst('Ribaunt', 'reb', 'top', 'Toplam ribaunt', [-10, -7, -4, 0, 4, 7, 10]);
altUst('Asist', 'ast', 'top', 'Toplam asist', [-8, -5, -2, 0, 2, 5, 8]);
altUst('Üçlük', 'uc', 'top', 'Toplam üçlük', [-6, -4, -2, 0, 2, 4, 6]);

// ---------- Veri ----------
// Maç: {id, lig, t, ev, dep, bitti, v: {s:[ev,dep], iy, c1, reb, ast, uc}}
const sezonYili = () => { const d = new Date(); return d.getUTCMonth() >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1; };
async function al(url, json = true, deneme = 3) {
    try {
    const r = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { status: r.status });
    return await (json ? r.json() : r.text());
    } catch (e) {
        if (deneme <= 1) throw e;
        await new Promise(o => setTimeout(o, e.status === 429 ? 8000 * (4 - deneme) : 1500));
        return al(url, json, deneme - 1);
    }
}
async function espnCek(kod, L) {
    const y = sezonYili(), aylar = [], son = new Date(Date.now() + 8 * 864e5);
    for (let d = new Date(Date.UTC(y, L.basAy - 1, 1)); d <= son; d.setUTCMonth(d.getUTCMonth() + 1)) aylar.push(`${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
    const out = new Map();
    for (const a of aylar) {
        const j = await al(`https://site.api.espn.com/apis/site/v2/sports/basketball/${L.espn}/scoreboard?dates=${a}&limit=900`);
        for (const e of j.events || []) {
            if (e.season?.type === 1 || /preseason/i.test(e.season?.slug || '')) continue;
            const c = e.competitions?.[0]; if (!c || c.type?.abbreviation === 'ALLSTAR') continue;
            const H = c.competitors.find(x => x.homeAway === 'home'), A = c.competitors.find(x => x.homeAway === 'away');
            if (!H?.team || !A?.team) continue;
            const bitti = !!e.status?.type?.completed;
            if (!bitti && e.status?.type?.state !== 'pre') continue;
            const m = { id: `${kod}-${e.id}`, lig: kod, t: Date.parse(e.date), ev: H.team.displayName, dep: A.team.displayName, bitti, v: {} };
            if (bitti) {
                const iki = f => { const x = f(H), z = f(A); return Number.isFinite(x) && Number.isFinite(z) ? [x, z] : undefined; };
                const ceyrek = n => k => (k.linescores || []).length >= 4 ? k.linescores.slice(0, n).reduce((s, l) => s + l.value, 0) : NaN;
                const ist = ad => k => { const s = (k.statistics || []).find(s => s.name === ad); return s ? +s.displayValue : NaN; };
                m.v = { s: iki(k => +k.score), iy: iki(ceyrek(2)), c1: iki(ceyrek(1)), reb: iki(ist('rebounds')), ast: iki(ist('assists')), uc: iki(ist('threePointFieldGoalsMade')) };
                if (!m.v.s || !(m.v.s[0] + m.v.s[1])) continue;
            }
            out.set(m.id, m);
        }
    }
    return [...out.values()];
}
// Euroleague saatleri Orta Avrupa saati
function avrupaUtc(tarih, saat) {
    const t = Date.parse(`${tarih} ${saat || '20:00'} UTC`); if (!Number.isFinite(t)) return 0;
    const ad = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', timeZoneName: 'shortOffset' }).formatToParts(new Date(t)).find(p => p.type === 'timeZoneName')?.value || 'GMT+1';
    return t - (parseInt((ad.match(/[+-]\d+/) || ['+1'])[0], 10)) * 3600e3;
}
const xml = (metin, etiket) => metin.split(`<${etiket}>`).slice(1).map(p => p.split(`</${etiket}>`)[0]);
const alan = (b, a) => (b.match(new RegExp(`<${a}>([^<]*)</${a}>`)) || [])[1]?.trim().replace(/&amp;/g, '&').replace(/&apos;/g, "'") || '';
async function euroCek(kod, L) {
    const sezon = L.euro + sezonYili(), api = 'https://api-live.euroleague.net/v1';
    const prog = xml(await al(`${api}/schedules?seasonCode=${sezon}`, false), 'item');
    const out = new Map();
    for (const p of prog) {
        const m = { id: `${kod}-${alan(p, 'gamecode')}`, lig: kod, t: avrupaUtc(alan(p, 'date'), alan(p, 'startime')), ev: alan(p, 'hometeam'), dep: alan(p, 'awayteam'), bitti: false, v: {} };
        if (m.t && m.ev && m.dep) out.set(m.id, m);
    }
    for (const eski of D.ham[kod] || []) {                 // bilinen sonuçlar tekrar istenmez (servis sık isteği 429 ile reddediyor)
        const m = out.get(eski.id);
        if (m && eski.bitti) { m.bitti = true; m.v = eski.v; }
    }
    const turlar = [...new Set(prog.filter(p => alan(p, 'played') === 'true' && !out.get(`${kod}-${alan(p, 'gamecode')}`)?.bitti).map(p => +alan(p, 'gameday')))];
    for (const tur of turlar) {
        await new Promise(o => setTimeout(o, 700));
        for (const g of xml(await al(`${api}/results?seasonCode=${sezon}&gameNumber=${tur}`, false), 'game')) {
            const m = out.get(`${kod}-${alan(g, 'gamecode')}`), h = +alan(g, 'homescore'), a = +alan(g, 'awayscore');
            if (m && alan(g, 'played') === 'true' && h + a > 0) { m.bitti = true; m.v = { s: [h, a] }; }
        }
    }
    return [...out.values()];
}

// ---------- Model ----------
const K = 5;                                     // az maçlı takım lig ortalamasına bu kadar maç ağırlığıyla çekilir
const yeniLig = () => ({ st: {} });
function istat(L, s) { return L.st[s] || (L.st[s] = { n: 0, h: 0, a: 0, takim: {}, hata: { top: [0, 0], takim: [0, 0], fark: [0, 0] } }); }
const takim = (I, ad) => I.takim[ad] || (I.takim[ad] = { n: 0, a: 0, d: 0 });
function beklenti(L, s, ev, dep) {
    const I = L.st[s]; if (!I || I.n < 15) return null;
    const E = I.takim[ev], D2 = I.takim[dep]; if (!E || !D2 || E.n < 4 || D2.n < 4) return null;
    const bh = I.h / I.n, ba = I.a / I.n;
    const guc = (x, k) => x[k] / (x.n + K);
    const sd = tur => { const [kare, n] = I.hata[tur], p = STAT[s][tur]; return Math.sqrt((kare + 100 * p * p) / (n + 100)); };
    return { ev: bh + guc(E, 'a') + guc(D2, 'd'), dep: ba + guc(D2, 'a') + guc(E, 'd'), sdTop: sd('top'), sdTakim: sd('takim'), sdFark: sd('fark') };
}
function isle(L, m, tahmin) {                    // önce hata payını, sonra güçleri güncelle
    for (const [s, v] of Object.entries(m.v)) {
        if (!v) continue;
        const I = istat(L, s), [h, a] = v, x = tahmin?.[s];
        if (x) {
            const ek2 = (tur, e) => { I.hata[tur][0] += e * e; I.hata[tur][1]++; };
            ek2('top', h + a - x.ev - x.dep); ek2('fark', h - a - (x.ev - x.dep)); ek2('takim', h - x.ev); ek2('takim', a - x.dep);
        }
        const bh = I.n ? I.h / I.n : h, ba = I.n ? I.a / I.n : a;
        const E = takim(I, m.ev), D2 = takim(I, m.dep);
        E.n++; E.a += h - bh; E.d += a - ba; D2.n++; D2.a += a - ba; D2.d += h - bh;
        I.n++; I.h += h; I.a += a;
    }
}
const fi = x => {                                // standart normal birikimli dağılım
    const t = 1 / (1 + 0.2316419 * Math.abs(x)), p = Math.exp(-x * x / 2) / 2.5066283 * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    return x > 0 ? 1 - p : p;
};
// Bir maçın bütün olasılıkları ve çizgileri
function hesapla(L, m) {
    const tahmin = {}; for (const s of Object.keys(STAT)) { const b = beklenti(L, s, m.ev, m.dep); if (b) tahmin[s] = b; }
    if (!tahmin.s) return null;
    const p = new Float32Array(KAT.length).fill(NaN), c = new Float32Array(KAT.length).fill(NaN);
    KAT.forEach((k, i) => {
        const x = tahmin[k.stat]; if (!x) return;
        if (k.tip === 'fark') { c[i] = k.h; p[i] = 1 - fi((-k.h - k.taraf * (x.ev - x.dep)) / x.sdFark); return; }
        const mu = k.tip === 'top' ? x.ev + x.dep : x[k.tip], sd = k.tip === 'top' ? x.sdTop : x.sdTakim;
        c[i] = Math.floor(mu + k.kay) + 0.5;
        const ust = 1 - fi((c[i] - mu) / sd); p[i] = k.ust ? ust : 1 - ust;
    });
    return { p, c, tahmin };
}
function sonuc(k, i, c, v) {                     // 1 tuttu, 0 tutmadı, -1 veri yok / iade
    const x = v[k.stat]; if (!x) return -1;
    const [h, a] = x;
    if (k.tip === 'fark') { const f = k.taraf * (h - a) + k.h; return f === 0 ? -1 : f > 0 ? 1 : 0; }
    const d = k.tip === 'top' ? h + a : k.tip === 'ev' ? h : a;
    return (k.ust ? d > c[i] : d < c[i]) ? 1 : 0;
}

// ---------- Kendi kendini test ----------
const logit = p => { p = Math.min(0.995, Math.max(0.005, p)); return Math.log(p / (1 - p)); };
const sig = x => 1 / (1 + Math.exp(-x));
const duzelt = (kal, p) => p.map((v, i) => { const c = kal[i]; return Number.isNaN(v) || c.n < 50 ? v : sig(logit(v) + c.n / (c.n + 300) * (logit((c.t + 0.5) / (c.n + 1)) - logit(c.p / c.n))); });
const D = { son: 0, hata: '', yukleniyor: null, bitmis: [], gelecek: [], kal: KAT.map(() => ({ n: 0, p: 0, t: 0 })), lig: {}, ham: {} };

function testEt(maclar) {
    const kal = KAT.map(() => ({ n: 0, p: 0, t: 0 })), lig = {}, bitmis = [];
    const biten = maclar.filter(m => m.bitti).sort((a, b) => a.t - b.t);
    for (let i = 0; i < biten.length;) {
        const gun = Math.floor(biten[i].t / 864e5); let j = i; while (j < biten.length && Math.floor(biten[j].t / 864e5) === gun) j++;
        const grup = biten.slice(i, j).map(m => ({ m, r: hesapla(lig[m.lig] = lig[m.lig] || yeniLig(), m) }));
        for (const { m, r } of grup) {
            if (!r) continue;
            const o = Int8Array.from(KAT, (k, n) => Number.isNaN(r.p[n]) ? -1 : sonuc(k, n, r.c, m.v));
            bitmis.push({ m, p: duzelt(kal, r.p), c: r.c, o, ham: r.p });
        }
        for (const x of bitmis.slice(bitmis.length - grup.filter(g => g.r).length)) x.ham.forEach((v, n) => { if (!Number.isNaN(v) && x.o[n] >= 0) { kal[n].n++; kal[n].p += v; kal[n].t += x.o[n]; } });
        for (const { m, r } of grup) isle(lig[m.lig], m, r?.tahmin);
        i = j;
    }
    bitmis.forEach(x => delete x.ham); bitmis.reverse();
    Object.assign(D, { bitmis, kal, lig, gelecek: maclar.filter(m => !m.bitti).sort((a, b) => a.t - b.t) });
}
const TOHUM = path.join(__dirname, 'basketbol-tohum.json.gz');     // Avrupa maçlarının yedeği
function tohumOku() { try { for (const [k, v] of Object.entries(JSON.parse(zlib.gunzipSync(fs.readFileSync(TOHUM))))) if (!D.ham[k]) D.ham[k] = v; } catch (e) {} }
async function yukle() {
    tohumOku();
    const giris = Object.entries(LIGLER);
    let sira = Promise.resolve();                          // Avrupa ligleri aynı sunucudan: sırayla iste
    const r = await Promise.allSettled(giris.map(([k, L]) => {
        if (!L.euro) return espnCek(k, L);
        const is = sira.then(() => euroCek(k, L)); sira = is.catch(() => {}); return is;
    }));
    const hatalar = [];
    r.forEach((x, i) => { if (x.status === 'fulfilled') D.ham[giris[i][0]] = x.value; else hatalar.push(`${giris[i][1].ad}: ${x.reason?.message || x.reason}`); });
    D.hata = hatalar.join('; ');
    const tum = Object.values(D.ham).flat();
    if (tum.length) { testEt(tum); D.son = Date.now() - (hatalar.length ? 105 * 60e3 : 0); console.log(`🏀 Basketbol testi: ${D.bitmis.length} maç, ${D.gelecek.length} gelecek maç${D.hata ? ' · ' + D.hata : ''}`); }
}
function tazele() {
    if (!D.yukleniyor && Date.now() - D.son > 2 * 3600e3) D.yukleniyor = yukle().catch(e => { D.hata = e.message; console.log('Basketbol verisi alınamadı:', e.message); }).finally(() => { D.yukleniyor = null; });
}

// ---------- Seçim ve karne ----------
const tavanBul = q => 1 / Math.min(3, Math.max(1.05, parseFloat(q) || 1.2));
function sec(p, tavan) {
    const en = {};
    for (let i = 0; i < KAT.length; i++) { const v = p[i]; if (Number.isNaN(v) || v > tavan || v < 0.5) continue; const k = KAT[i].kat; if (en[k] == null || v > p[en[k]]) en[k] = i; }
    return KATEGORI.filter(k => en[k] != null).map(k => en[k]);
}
function bahis(i, x, ev, dep) {
    const ad = KAT[i].ad.split('{ev}').join(ev).split('{dep}').join(dep).replace('{c}', x.c[i]);
    return { kat: KAT[i].kat, ad, p: Math.round(x.p[i] * 1000) / 10, oran: Math.round(100 / x.p[i]) / 100, ...(x.o ? { tuttu: x.o[i] < 0 ? null : x.o[i] === 1 } : {}) };
}
const banko = l => l.slice().sort((a, b) => b.p - a.p).slice(0, 3);
function karne(tavan) {
    const t = {}, bk = { n: 0, p: 0, t: 0 }, ekle = (o, p, s) => { o.n++; o.p += p; o.t += s; };
    for (const x of D.bitmis) {
        const s = sec(x.p, tavan).filter(i => x.o[i] >= 0);
        for (const i of s) ekle(t[KAT[i].kat] = t[KAT[i].kat] || { n: 0, p: 0, t: 0 }, x.p[i], x.o[i]);
        for (const i of s.sort((a, b) => x.p[b] - x.p[a]).slice(0, 3)) ekle(bk, x.p[i], x.o[i]);
    }
    const oz = (ad, o) => ({ ad, n: o.n, tahmin: o.n ? Math.round(o.p / o.n * 1000) / 10 : null, gercek: o.n ? Math.round(o.t / o.n * 1000) / 10 : null });
    return [oz('En güvenli 3', bk), ...KATEGORI.filter(k => t[k]).map(k => oz(k, t[k]))];
}
function yaklasan(gun) {
    const simdi = Date.now();
    return D.gelecek.filter(m => m.t > simdi && m.t < simdi + gun * 864e5).map(m => { const r = D.lig[m.lig] && hesapla(D.lig[m.lig], m); return r ? { m, x: { p: duzelt(D.kal, r.p), c: r.c }, tahmin: r.tahmin } : null; }).filter(Boolean);
}
const temel = m => ({ id: m.id, t: m.t, lig: LIGLER[m.lig].ad, ev: m.ev, dep: m.dep });

module.exports = function basketbolModul(app) {
    app.get('/basketbol-ui.js', (req, res) => res.sendFile(path.join(__dirname, 'basketbol-ui.js')));
    const hazir = res => { tazele(); if (D.son) return true; res.json({ hazirlaniyor: true, hata: undefined, not: D.hata }); return false; };
    app.get('/api/basketbol/yaklasan', (req, res) => {
        if (!hazir(res)) return;
        const tavan = tavanBul(req.query.oran), gun = Math.min(7, Math.max(1, +req.query.gun || 2)), lig = String(req.query.lig || '');
        const maclar = yaklasan(gun).filter(y => !lig || y.m.lig === lig).map(({ m, x, tahmin }) => { const s = sec(x.p, tavan).map(i => bahis(i, x, m.ev, m.dep)); return { ...temel(m), beklenen: [Math.round(tahmin.s.ev), Math.round(tahmin.s.dep)], banko: banko(s), secim: s }; });
        res.json({ guncel: D.son, test: D.bitmis.length, ligler: Object.entries(LIGLER).map(([k, L]) => [k, L.ad]), uyari: D.hata, maclar });
    });
    app.get('/api/basketbol/mac/:id', (req, res) => {
        if (!hazir(res)) return;
        const y = yaklasan(7).find(y => y.m.id === req.params.id);
        if (!y) return res.status(404).json({ hata: 'Maç bulunamadı' });
        const bahisler = []; for (let i = 0; i < KAT.length; i++) { const v = y.x.p[i]; if (v >= 0.5 && v <= 0.97) bahisler.push(bahis(i, y.x, y.m.ev, y.m.dep)); }
        res.json({ ...temel(y.m), bahisler });
    });
    app.get('/api/basketbol/sonuclar', (req, res) => {
        if (!hazir(res)) return;
        const tavan = tavanBul(req.query.oran), lig = String(req.query.lig || ''), bas = Math.max(0, +req.query.bas || 0);
        const liste = lig ? D.bitmis.filter(x => x.m.lig === lig) : D.bitmis;
        res.json({ toplam: liste.length, ligler: Object.entries(LIGLER).map(([k, L]) => [k, L.ad]),
            maclar: liste.slice(bas, bas + 40).map(x => { const s = sec(x.p, tavan).map(i => bahis(i, x, x.m.ev, x.m.dep)); return { ...temel(x.m), skor: x.m.v.s.join('-'), iy: x.m.v.iy ? x.m.v.iy.join('-') : null, banko: banko(s), secim: s }; }) });
    });
    app.get('/api/basketbol/karne', (req, res) => { if (hazir(res)) res.json({ mac: D.bitmis.length, satirlar: karne(tavanBul(req.query.oran)) }); });
    setTimeout(tazele, 5000).unref();
    setInterval(tazele, 10 * 60e3).unref();
};
module.exports._test = { yukle, D, karne, tavanBul, yaklasan, sec, bahis, KAT };
