// =====================================================================
//  PAZAR — verimizin izin verdiği bütün bahis türleri (bahis oranı kullanmaz)
//  Gol (maç, takım, yarı, handikap, kombo), korner, sarı kart, şut, faul.
//  Kendi kendini test: bu sezonun her maçı yalnızca önceki maçlarla tahmin
//  edilir; her bahis türünün olasılığı o ana kadarki isabetine göre düzeltilir.
//  Veri yenilendikçe (12 saatte bir) test baştan çalışır.
// =====================================================================
const path = require('path');
const T = require('./tahmin')._test;

const G = 7, N = G ** 4;                       // yarı başına takım golü 0..6
const H1 = new Uint8Array(N), A1 = new Uint8Array(N), H2 = new Uint8Array(N), A2 = new Uint8Array(N);
for (let c = 0; c < N; c++) { H1[c] = Math.floor(c / G ** 3); A1[c] = Math.floor(c / G ** 2) % G; H2[c] = Math.floor(c / G) % G; A2[c] = c % G; }

// ---------- Bahis kataloğu ----------
// {kat, ad, tur:'gol'|'sayi', ...}  Adlarda {ev} ve {dep} takım adıyla değiştirilir.
const KAT = [];
const golB = (kat, ad, f, o = {}) => {          // o.yari: ilk/ikinci yarı verisi gerekir
    const h = []; for (let i = 0; i < N; i++) if (f(H1[i], A1[i], H2[i], A2[i])) h.push(i);
    KAT.push({ kat, ad, tur: 'gol', f, hucre: Uint16Array.from(h), yari: !!o.yari });
};
const MS = (a, b, c, d) => [a + c, b + d];
golB('Maç sonucu', 'MS 1 ({ev})', (a, b, c, d) => a + c > b + d);
golB('Maç sonucu', 'Beraberlik', (a, b, c, d) => a + c === b + d);
golB('Maç sonucu', 'MS 2 ({dep})', (a, b, c, d) => a + c < b + d);
golB('Maç sonucu', 'Çifte şans 1X', (a, b, c, d) => a + c >= b + d);
golB('Maç sonucu', 'Çifte şans X2', (a, b, c, d) => a + c <= b + d);
golB('Maç sonucu', 'Çifte şans 12', (a, b, c, d) => a + c !== b + d);
for (const l of [0.5, 1.5, 2.5, 3.5, 4.5]) { golB('Toplam gol', `Maç ${l} Üst`, (a, b, c, d) => a + b + c + d > l); golB('Toplam gol', `Maç ${l} Alt`, (a, b, c, d) => a + b + c + d < l); }
golB('Toplam gol', 'Karşılıklı gol var', (a, b, c, d) => a + c > 0 && b + d > 0);
golB('Toplam gol', 'Karşılıklı gol yok', (a, b, c, d) => !(a + c > 0 && b + d > 0));
for (const l of [0.5, 1.5, 2.5]) {
    golB('Takım golü', `{ev} ${l} Üst`, (a, b, c) => a + c > l); golB('Takım golü', `{ev} ${l} Alt`, (a, b, c) => a + c < l);
    golB('Takım golü', `{dep} ${l} Üst`, (a, b, c, d) => b + d > l); golB('Takım golü', `{dep} ${l} Alt`, (a, b, c, d) => b + d < l);
}
for (const h of [-1.5, 1.5, -2.5, 2.5]) {
    const y = h > 0 ? '+' + h : h;
    golB('Handikap', `{ev} (${y})`, (a, b, c, d) => a + c + h > b + d); golB('Handikap', `{dep} (${y})`, (a, b, c, d) => b + d + h > a + c);
}
const yr = { yari: true };
golB('Yarılar', 'İlk yarı 1 ({ev})', (a, b) => a > b, yr); golB('Yarılar', 'İlk yarı beraberlik', (a, b) => a === b, yr); golB('Yarılar', 'İlk yarı 2 ({dep})', (a, b) => a < b, yr);
golB('Yarılar', 'İlk yarı çifte şans 1X', (a, b) => a >= b, yr); golB('Yarılar', 'İlk yarı çifte şans X2', (a, b) => a <= b, yr);
for (const l of [0.5, 1.5, 2.5]) {
    golB('Yarılar', `İlk yarı ${l} Üst`, (a, b) => a + b > l, yr); golB('Yarılar', `İlk yarı ${l} Alt`, (a, b) => a + b < l, yr);
    golB('Yarılar', `İkinci yarı ${l} Üst`, (a, b, c, d) => c + d > l, yr); golB('Yarılar', `İkinci yarı ${l} Alt`, (a, b, c, d) => c + d < l, yr);
}
golB('Yarılar', '{ev} ilk yarı gol atar', a => a > 0, yr); golB('Yarılar', '{dep} ilk yarı gol atar', (a, b) => b > 0, yr);
golB('Yarılar', '{ev} ikinci yarı gol atar', (a, b, c) => c > 0, yr); golB('Yarılar', '{dep} ikinci yarı gol atar', (a, b, c, d) => d > 0, yr);
golB('Yarılar', 'İki yarıda da gol olur', (a, b, c, d) => a + b > 0 && c + d > 0, yr);
golB('Yarılar', '{ev} bir yarıyı kazanır', (a, b, c, d) => a > b || c > d, yr); golB('Yarılar', '{dep} bir yarıyı kazanır', (a, b, c, d) => b > a || d > c, yr);
for (const [ik, fi] of [['1', (a, b) => a > b], ['X', (a, b) => a === b], ['2', (a, b) => a < b]])
    for (const [mk, fm] of [['1', (h, x) => h > x], ['X', (h, x) => h === x], ['2', (h, x) => h < x]])
        golB('Yarılar', `İY/MS ${ik}/${mk}`, (a, b, c, d) => fi(a, b) && fm(...MS(a, b, c, d)), yr);
for (const [cs, f] of [['1X', (h, a) => h >= a], ['X2', (h, a) => h <= a], ['12', (h, a) => h !== a]]) {
    golB('Kombo', `${cs} ve 1.5 Üst`, (a, b, c, d) => f(a + c, b + d) && a + b + c + d > 1.5);
    golB('Kombo', `${cs} ve 3.5 Alt`, (a, b, c, d) => f(a + c, b + d) && a + b + c + d < 3.5);
}
golB('Kombo', 'KG var ve 2.5 Üst', (a, b, c, d) => a + c > 0 && b + d > 0 && a + b + c + d > 2.5);

// Sayılan istatistikler: korner, kart, şut, isabetli şut, faul
const IST = { korner: ['ch', 'ca'], kart: ['yh', 'ya'], sut: ['th', 'ta'], isabet: ['sh', 'sa'], faul: ['kh', 'ka'] };
const sayiB = (kat, ad, ist, kim, cizgi, ust) => KAT.push({ kat, ad, tur: 'sayi', ist, kim, cizgi, ust });
function cizgiler(kat, ist, etiket, top, ev, dep) {
    for (const [kim, on, liste] of [['top', `Toplam ${etiket}`, top], ['ev', `{ev} ${etiket}`, ev], ['dep', `{dep} ${etiket}`, dep]])
        for (const l of liste) { sayiB(kat, `${on} ${l} Üst`, ist, kim, l, true); sayiB(kat, `${on} ${l} Alt`, ist, kim, l, false); }
}
cizgiler('Korner', 'korner', 'korner', [7.5, 8.5, 9.5, 10.5, 11.5, 12.5], [2.5, 3.5, 4.5, 5.5, 6.5], [2.5, 3.5, 4.5, 5.5]);
cizgiler('Sarı kart', 'kart', 'sarı kart', [2.5, 3.5, 4.5, 5.5, 6.5], [0.5, 1.5, 2.5, 3.5], [0.5, 1.5, 2.5, 3.5]);
cizgiler('Şut', 'sut', 'şut', [20.5, 22.5, 24.5, 26.5, 28.5], [8.5, 10.5, 12.5, 14.5], [6.5, 8.5, 10.5, 12.5]);
cizgiler('Şut', 'isabet', 'isabetli şut', [6.5, 7.5, 8.5, 9.5, 10.5], [2.5, 3.5, 4.5, 5.5], [1.5, 2.5, 3.5, 4.5]);
cizgiler('Faul', 'faul', 'faul', [19.5, 21.5, 23.5, 25.5, 27.5], [8.5, 10.5, 12.5], [8.5, 10.5, 12.5]);
for (const [kat, ist, et] of [['Korner', 'korner', 'korner'], ['Sarı kart', 'kart', 'sarı kart'], ['Şut', 'isabet', 'isabetli şut']]) {
    KAT.push({ kat, ad: `En çok ${et}: {ev}`, tur: 'fark', ist, taraf: 1 }); KAT.push({ kat, ad: `En çok ${et}: {dep}`, tur: 'fark', ist, taraf: -1 });
}
const KATLAR = [...new Set(KAT.map(k => k.kat))];

// ---------- Şut / faul modeli (korner ve kart tahmin.js'den gelir) ----------
const bos = () => ({ n: 0, f: 0, a: 0 });
const yeniSayac = () => ({ takim: {}, lig: {}, top: {} });
function sayacEkle(S, r) {
    for (const [ist, [h, a]] of Object.entries(IST)) {
        if (r[h] == null || r[a] == null) continue;
        const ek = (o, f, g) => { o.n++; o.f += f; o.a += g; };
        const t = ad => (S.takim[ad] = S.takim[ad] || {});
        const te = t(r.h), td = t(r.a);
        ek(te[ist + 'E'] = te[ist + 'E'] || bos(), r[h], r[a]);
        ek(td[ist + 'D'] = td[ist + 'D'] || bos(), r[a], r[h]);
        ek(S.lig[ist] = S.lig[ist] || bos(), r[h], r[a]);
        const p = S.top[ist] = S.top[ist] || { n: 0, s: 0, s2: 0 }, v = r[h] + r[a]; p.n++; p.s += v; p.s2 += v * v;
    }
}
const BUZ = 6;
function beklenen(S, ist, ev, dep) {
    const L = S.lig[ist]; if (!L || L.n < 20) return null;
    const lh = L.f / L.n, la = L.a / L.n;
    const e = S.takim[ev]?.[ist + 'E'] || bos(), d = S.takim[dep]?.[ist + 'D'] || bos();
    const oran = (top, n, ort) => (top + BUZ * ort) / (n + BUZ) / ort;
    const p = S.top[ist], m = p.s / p.n;
    return { ev: lh * oran(e.f, e.n, lh) * oran(d.a, d.n, lh), dep: la * oran(d.f, d.n, la) * oran(e.a, e.n, la), phi: Math.max(1.02, Math.min(3, (p.s2 / p.n - m * m) / m)) };
}

// ---------- Bir maçın tüm olasılıkları (ham) ----------
function hamOlasilik(m, S, ev, dep) {
    const [a, b, c, d] = [m.l1e, m.l1d, m.l2e, m.l2d].map(l => T.pois(l, G - 1));
    const P = new Float64Array(N); let s = 0;
    for (let i = 0; i < N; i++) { P[i] = a[H1[i]] * b[A1[i]] * c[H2[i]] * d[A2[i]]; s += P[i]; }
    const veri = {};
    if (!m.sadeceMS) {
        veri.korner = m.ce > 0 && m.cd > 0 ? { ev: m.ce, dep: m.cd, phi: m.phiC } : null;
        veri.kart = m.ye > 0 && m.yd > 0 ? { ev: m.ye, dep: m.yd, phi: m.phiY } : null;
        for (const ist of ['sut', 'isabet', 'faul']) veri[ist] = beklenen(S, ist, ev, dep);
    }
    const dag = {};
    const dagilim = (ist, kim) => {
        const k = ist + kim; if (dag[k]) return dag[k];
        const v = veri[ist], mu = kim === 'top' ? v.ev + v.dep : v[kim];
        return dag[k] = T.negbin(mu, v.phi, Math.ceil(mu * 3) + 12);
    };
    const out = new Float32Array(KAT.length).fill(NaN);
    KAT.forEach((k, i) => {
        if (k.tur === 'gol') {
            if (k.yari && m.sadeceMS) return;
            let p = 0; for (const h of k.hucre) p += P[h]; out[i] = p / s; return;
        }
        if (!veri[k.ist]) return;
        if (k.tur === 'sayi') { const u = T.ust(dagilim(k.ist, k.kim), k.cizgi); out[i] = k.ust ? u : 1 - u; return; }
        const e = dagilim(k.ist, 'ev'), f = dagilim(k.ist, 'dep'); let p = 0;
        for (let x = 0; x < e.length; x++) for (let y = 0; y < f.length; y++) if (Math.sign(x - y) === k.taraf) p += e[x] * f[y];
        out[i] = p;
    });
    return out;
}
function sonuc(k, r) {                          // 1 tuttu, 0 tutmadı, -1 veri yok
    if (k.tur === 'gol') {
        if (!k.yari) return k.f(r.fh, r.fa, 0, 0) ? 1 : 0;
        if (r.hh == null || r.ha == null) return -1;
        return k.f(r.hh, r.ha, r.fh - r.hh, r.fa - r.ha) ? 1 : 0;
    }
    const [h, a] = IST[k.ist]; if (r[h] == null || r[a] == null) return -1;
    if (k.tur === 'fark') return Math.sign(r[h] - r[a]) === k.taraf ? 1 : 0;
    const v = k.kim === 'top' ? r[h] + r[a] : k.kim === 'ev' ? r[h] : r[a];
    return (k.ust ? v > k.cizgi : v < k.cizgi) ? 1 : 0;
}

// ---------- Kendi kendini test + düzeltme ----------
const logit = p => { p = Math.min(0.995, Math.max(0.005, p)); return Math.log(p / (1 - p)); };
const sig = x => 1 / (1 + Math.exp(-x));
const yeniKal = () => KAT.map(() => ({ n: 0, p: 0, t: 0 }));
function duzelt(kal, ham) {
    const out = new Float32Array(ham.length);
    for (let i = 0; i < ham.length; i++) {
        const p = ham[i], c = kal[i];
        out[i] = Number.isNaN(p) || c.n < 50 ? p : sig(logit(p) + c.n / (c.n + 300) * (logit((c.t + 0.5) / (c.n + 1)) - logit(c.p / c.n)));
    }
    return out;
}
const D = { son: 0, mac: [], kal: yeniKal(), sayac: {}, calisiyor: false };
const bekle = () => new Promise(r => setImmediate(r));

async function testEt() {
    if (D.calisiyor || !T.D.son || D.son === T.D.son) return;
    D.calisiyor = true;
    try {
        const veriZamani = T.D.son, tum = [];
        for (const [kod, rows] of Object.entries(T.D.maclar)) rows.forEach(r => tum.push({ ...r, kod }));
        tum.sort((a, b) => a.t - b.t);
        const model = {}, sayac = {}, kal = yeniKal(), mac = [];
        for (let i = 0; i < tum.length;) {
            let j = i; while (j < tum.length && tum[j].t === tum[i].t) j++;
            const gun = tum.slice(i, j), eklenecek = [];        // aynı günün maçları birbirini görmez
            for (const r of gun) {
                const M = model[r.kod] = model[r.kod] || T.ligModeli([]), S = sayac[r.kod] = sayac[r.kod] || yeniSayac();
                if ((M.takim[r.h]?.mac || 0) < 5 || (M.takim[r.a]?.mac || 0) < 5) continue;
                const m = T.tahminModel(M, r.h, r.a, r.t); if (!m) continue;
                const ham = hamOlasilik(m, S, r.h, r.a), o = Int8Array.from(KAT, k => sonuc(k, r));
                mac.push({ r, p: duzelt(kal, ham), o }); eklenecek.push({ ham, o });
                if (mac.length % 40 === 0) await bekle();
            }
            for (const { ham, o } of eklenecek) for (let k = 0; k < KAT.length; k++) if (!Number.isNaN(ham[k]) && o[k] >= 0) { kal[k].n++; kal[k].p += ham[k]; kal[k].t += o[k]; }
            for (const r of gun) { T.islemeEkle(model[r.kod] = model[r.kod] || T.ligModeli([]), r); sayacEkle(sayac[r.kod] = sayac[r.kod] || yeniSayac(), r); }
            i = j;
        }
        mac.reverse();
        Object.assign(D, { mac, kal, sayac, son: veriZamani });
        console.log(`🎯 Pazar testi: ${mac.length} maç, ${KAT.length} bahis türü`);
    } catch (e) { console.log('Pazar testi hatası:', e.message); }
    finally { D.calisiyor = false; }
}

// ---------- Seçim: her kategoride, oran sınırının altında kalmayan en olası bahis ----------
const tavanBul = q => 1 / Math.min(3, Math.max(1.05, parseFloat(q) || 1.2));
function sec(p, tavan) {
    const en = {};
    for (let i = 0; i < KAT.length; i++) {
        const v = p[i]; if (Number.isNaN(v) || v > tavan || v < 0.5) continue;
        const k = KAT[i].kat; if (en[k] == null || v > p[en[k]]) en[k] = i;
    }
    return KATLAR.filter(k => en[k] != null).map(k => en[k]);
}
const ad = (i, ev, dep) => KAT[i].ad.replace('{ev}', ev).replace('{dep}', dep);
const bahis = (i, p, ev, dep, o) => ({ kat: KAT[i].kat, ad: ad(i, ev, dep), p: Math.round(p[i] * 1000) / 10, oran: Math.round(100 / p[i]) / 100, ...(o ? { tuttu: o[i] < 0 ? null : o[i] === 1 } : {}) });
const banko = l => l.slice().sort((a, b) => b.p - a.p).slice(0, 3);

// Gol atar (0.5 Üst): oran sınırına bakılmadan her maçta gösterilir
const ATAR = ['{ev} 0.5 Üst', '{dep} 0.5 Üst', 'Maç 0.5 Üst'].map(a => KAT.findIndex(k => k.ad === a));
const atar = (p, ev, dep, o) => ATAR.filter(i => !Number.isNaN(p[i])).map(i => bahis(i, p, ev, dep, o));
function atarKarne() {
    const bant = [['Takım gol atar, bot %90+ dedi', 0.9, 2], ['Takım gol atar, %80-90', 0.8, 0.9], ['Takım gol atar, %70-80', 0.7, 0.8], ['Takım gol atar, %70 altı', 0, 0.7]].map(([ad, a, b]) => ({ ad, a, b, n: 0, p: 0, t: 0 }));
    for (const m of D.mac) for (const i of ATAR.slice(0, 2)) {
        const x = bant.find(x => m.p[i] >= x.a && m.p[i] < x.b); if (x && m.o[i] >= 0) { x.n++; x.p += m.p[i]; x.t += m.o[i]; }
    }
    return bant.filter(x => x.n).map(x => ({ ad: x.ad, n: x.n, tahmin: Math.round(x.p / x.n * 1000) / 10, gercek: Math.round(x.t / x.n * 1000) / 10 }));
}

function karne(tavan) {
    const kat = {}, tur = {}, bk = { n: 0, p: 0, t: 0 };
    const ek = (o, p, t) => { o.n++; o.p += p; o.t += t; };
    for (const m of D.mac) {
        const s = sec(m.p, tavan).filter(i => m.o[i] >= 0);
        for (const i of s) { ek(kat[KAT[i].kat] = kat[KAT[i].kat] || { n: 0, p: 0, t: 0 }, m.p[i], m.o[i]); ek(tur[KAT[i].ad] = tur[KAT[i].ad] || { n: 0, p: 0, t: 0 }, m.p[i], m.o[i]); }
        for (const i of s.sort((a, b) => m.p[b] - m.p[a]).slice(0, 3)) ek(bk, m.p[i], m.o[i]);
    }
    const oz = (ad, x) => ({ ad, n: x.n, tahmin: x.n ? Math.round(x.p / x.n * 1000) / 10 : null, gercek: x.n ? Math.round(x.t / x.n * 1000) / 10 : null });
    return {
        banko: oz('En güvenli 3', bk), kategoriler: KATLAR.filter(k => kat[k]).map(k => oz(k, kat[k])),
        turler: Object.entries(tur).filter(([, x]) => x.n >= 30).map(([k, x]) => oz(k.replace('{ev}', 'Ev sahibi').replace('{dep}', 'Deplasman'), x)).sort((a, b) => b.n - a.n).slice(0, 30),
    };
}

// ---------- Yaklaşan maçlar ----------
function yaklasan(gun) {
    const tahmin = require('./tahmin'), simdi = Date.now(), son = simdi + gun * 864e5, out = [], gor = new Set();
    for (const { g, c } of require('./fikstur').tumMaclar()) {
        const t = g.start_ts * 1000; if (t < simdi || t > son || gor.has(g.id)) continue;
        const mm = tahmin.macModeli({ ligId: c.id, ligAd: c.name, ev: g.team1_name, dep: g.team2_name, zaman: t });
        if (!mm || mm.m.macE < 5 || mm.m.macD < 5) continue;
        gor.add(g.id);
        out.push({ id: String(g.id), t, lig: mm.lig, kod: mm.kod, mev: mm.ev, mdep: mm.dep, ev: g.team1_name.trim(), dep: g.team2_name.trim(), p: duzelt(D.kal, hamOlasilik(mm.m, D.sayac[mm.kod] || yeniSayac(), mm.ev, mm.dep)) });
    }
    return out.sort((a, b) => a.t - b.t);
}

module.exports = function pazarModul(app) {
    app.get('/pazar-ui.js', (req, res) => res.sendFile(path.join(__dirname, 'pazar-ui.js')));
    const hazir = res => { if (D.son) return true; testEt(); res.json({ hazirlaniyor: true }); return false; };
    app.get('/api/pazar/yaklasan', async (req, res) => {
        try {
            await require('./fikstur').hazir(); if (!hazir(res)) return;
            const tavan = tavanBul(req.query.oran), gun = Math.min(7, Math.max(1, +req.query.gun || 3));
            const maclar = yaklasan(gun).map(({ p, ...m }) => { const s = sec(p, tavan).map(i => bahis(i, p, m.ev, m.dep)); return { ...m, atar: atar(p, m.ev, m.dep), banko: banko(s), secim: s }; });
            res.json({ test: D.mac.length, guncel: D.son, maclar });
        } catch (e) { res.status(500).json({ hata: e.message }); }
    });
    // Bir maçın bütün bahisleri
    app.get('/api/pazar/mac/:id', (req, res) => {
        if (!hazir(res)) return;
        const m = yaklasan(7).find(x => x.id === req.params.id);
        if (!m) return res.status(404).json({ hata: 'Maç bulunamadı' });
        const hepsi = []; for (let i = 0; i < KAT.length; i++) if (!Number.isNaN(m.p[i]) && m.p[i] >= 0.02) hepsi.push(bahis(i, m.p, m.ev, m.dep));
        res.json({ id: m.id, ev: m.ev, dep: m.dep, lig: m.lig, t: m.t, bahisler: hepsi });
    });
    app.get('/api/pazar/sonuclar', (req, res) => {
        if (!hazir(res)) return;
        const tavan = tavanBul(req.query.oran), lig = String(req.query.lig || ''), bas = Math.max(0, +req.query.bas || 0);
        const liste = lig ? D.mac.filter(m => T.LIG_AD[m.r.kod] === lig) : D.mac;
        const top = (r, a, b) => r[a] == null || r[b] == null ? null : `${r[a]}-${r[b]}`;
        res.json({
            toplam: liste.length, ligler: [...new Set(D.mac.map(m => T.LIG_AD[m.r.kod]))].sort(),
            maclar: liste.slice(bas, bas + 40).map(({ r, p, o }) => { const s = sec(p, tavan).map(i => bahis(i, p, r.h, r.a, o));
                return { t: r.t, lig: T.LIG_AD[r.kod], ev: r.h, dep: r.a, skor: `${r.fh}-${r.fa}`, iy: top(r, 'hh', 'ha'), korner: top(r, 'ch', 'ca'), kart: top(r, 'yh', 'ya'), atar: atar(p, r.h, r.a, o), banko: banko(s), secim: s }; }),
        });
    });
    app.get('/api/pazar/karne', (req, res) => { if (hazir(res)) res.json({ mac: D.mac.length, guncel: D.son, ...karne(tavanBul(req.query.oran)), atar: atarKarne() }); });
    setInterval(testEt, 60e3).unref();
    setTimeout(testEt, 15e3).unref();
};
module.exports._test = { atarKarne, testEt, D, karne, tavanBul, KAT, yaklasan, sec, sonuc, ad };
