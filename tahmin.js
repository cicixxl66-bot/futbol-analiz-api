// =====================================================================
//  MAÇ TAHMİNİ — sadece geçmiş maç verisinden (bahis oranı KULLANMAZ)
//
//  Kaynak: football-data.co.uk sezon dosyaları (İY/MS gol, sarı kart,
//  korner). Her takım için evde/deplasmanda ilk yarı ve ikinci yarı
//  ayrı ayrı: attığı/yediği gol, gördüğü/gördürdüğü sarı kart,
//  kazandığı/verdiği korner. Yakın maçlar daha ağır sayılır.
//  Gol: yarı bazlı Poisson. Kart ve korner: negatif binom (dağınıklık
//  ligden ölçülür).
// =====================================================================
const fs = require('fs');
const path = require('path');

// Ayarlar (tahmin_backtest.js ile 7.000+ maçta seçildi)
const AY = {
    yariOmur: 250,   // gün: bu kadar önceki maç yarı ağırlıkta
    buz: 4,          // az maçlı takım lig ortalamasına bu kadar maç ağırlığıyla çekilir
    karisim: 0.6,    // mekâna özel (ev/dep) güç ile genel güç karışımı
    sut: 0.8,        // gol gücünde isabetli şutun payı (kalanı gerçek gol)
    cek: 1.0,        // gol beklentisini lig ortalamasına çekme (1 = çekme yok)
    buzPay: 1000,     // ilk yarı payı: testte takım eğilimi gürültü çıktı → lig payı kullanılır
    olcek: 1.04,     // gol beklentisi genel düzeltmesi
    kornerCek: 0.6,  // korner beklentisini lig ortalamasına çekme (testte uçlar fazla iddialıydı)
};
const MAXG = 8;

// Betnano yarışma kimliği → football-data lig kodu
const LIG_KOD = {
    3013: 'T1', 538: 'E0', 539: 'E1', 545: 'SP1', 553: 'SP2', 541: 'D1', 542: 'D2', 543: 'I1', 544: 'I2',
    548: 'F1', 549: 'F2', 1957: 'N1', 560: 'P1', 555: 'SC0', 557: 'B1', 1884: 'G1', 551: 'SC3',
    // yalnızca maç sonu skoru olan ek ligler (football-data 'new' dosyaları)
    556: 'AUT', 1833: 'DNK', 562: 'NOR', 1978: 'POL',
};
const LIG_AD = { T1: 'Süper Lig', E0: 'Premier Lig', E1: 'Championship', SP1: 'La Liga', SP2: 'La Liga 2', D1: 'Bundesliga', D2: '2. Bundesliga', I1: 'Serie A', I2: 'Serie B', F1: 'Ligue 1', F2: 'Ligue 2', N1: 'Eredivisie', P1: 'Liga Portugal', SC0: 'İskoç Premiership', SC1: 'İskoç Championship', B1: 'Belçika Pro Lig', G1: 'Yunanistan Süper Lig', SC3: 'İskoç League Two' };
const KODLAR = Object.keys(LIG_AD);
// Ek ligler: sadece maç sonu skoru var (ilk yarı, kart, korner, şut yok) → yalnızca maç sonucu / gol tahmini
const EK_LIG = { AUT: 'Avusturya Bundesliga', DNK: 'Danimarka Superliga', NOR: 'Norveç Eliteserien', POL: 'Polonya Ekstraklasa' };
Object.assign(LIG_AD, EK_LIG);

// ---------- Veri yükleme ----------
// Kullanıcı isteği: sadece bu sezon (kadrolar değişti). TAHMIN_SEZON=2 ya da 3 ile geçmiş sezon eklenebilir.
const SEZON_SAYISI = Math.max(1, parseInt(process.env.TAHMIN_SEZON, 10) || 1);
function sezonlar(t = new Date()) {
    const y = t.getMonth() >= 6 ? t.getFullYear() : t.getFullYear() - 1;
    const s = a => String(a % 100).padStart(2, '0') + String((a + 1) % 100).padStart(2, '0');
    const out = []; for (let k = SEZON_SAYISI - 1; k >= 0; k--) out.push(s(y - k));
    return out;
}
// İngiltere saatini UTC'ye çevir: yaz saati mart ve ekimin son pazarı 01:00 UTC'de değişir
function ingSaatUtc(y, ay, g, ss, dd) {
    const sonPazar = m => { const d = new Date(Date.UTC(y, m, 31, 1)); return d.getTime() - d.getUTCDay() * 864e5; };
    const t = Date.UTC(y, ay - 1, g, ss, dd);
    return t >= sonPazar(2) && t < sonPazar(9) ? t - 3600e3 : t;
}
function csvOku(metin, kod) {
    const satir = metin.replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
    if (satir.length < 2) return [];
    const b = satir[0].split(','), ix = k => b.indexOf(k);
    const I = { d: ix('Date'), h: ix('HomeTeam'), a: ix('AwayTeam'), fh: ix('FTHG'), fa: ix('FTAG'), hh: ix('HTHG'), ha: ix('HTAG'), yh: ix('HY'), ya: ix('AY'), ch: ix('HC'), ca: ix('AC'), rh: ix('HR'), ra: ix('AR'), sh: ix('HST'), sa: ix('AST'), th: ix('HS'), ta: ix('AS'), kh: ix('HF'), ka: ix('AF') };
    // Başlama saati (İngiltere saati) ve maç öncesi ortalama oranlar: yalnız 1000 oran merdiveninin geçmiş testinde kullanılır
    const iS = ix('Time'), iO = ['AvgH', 'AvgD', 'AvgA', 'Avg>2.5', 'Avg<2.5'].map(ix), iB = ['B365H', 'B365D', 'B365A', 'B365>2.5', 'B365<2.5'].map(ix);
    if (I.d < 0 || I.h < 0 || I.fh < 0) return [];
    const out = [];
    for (let i = 1; i < satir.length; i++) {
        const c = satir[i].split(','), n = k => (I[k] >= 0 && c[I[k]] !== '' && c[I[k]] != null) ? +c[I[k]] : null;
        const [g, a, y] = (c[I.d] || '').split('/'); if (!y) continue;
        const yil = y.length === 2 ? 2000 + +y : +y;
        const fh = n('fh'), fa = n('fa'); if (fh == null || fa == null || isNaN(fh)) continue;
        const [ss, dd] = iS >= 0 ? (c[iS] || '').split(':').map(Number) : [];
        const od = iO.map((j, k) => { const v = +(c[j] || c[iB[k]]); return v > 1 ? v : null; });
        out.push({ kod, t: Date.UTC(yil, +a - 1, +g, 12), ko: ss >= 0 && ss < 24 ? ingSaatUtc(yil, +a, +g, ss, dd || 0) : null, od: od[0] && od[1] && od[2] ? { h: od[0], d: od[1], a: od[2], o25: od[3], u25: od[4] } : null,
            h: c[I.h].trim(), a: c[I.a].trim(), fh, fa, hh: n('hh'), ha: n('ha'), yh: n('yh'), ya: n('ya'), ch: n('ch'), ca: n('ca'), sh: n('sh'), sa: n('sa'), th: n('th'), ta: n('ta'), kh: n('kh'), ka: n('ka') });
    }
    return out;
}

const D = { maclar: {}, model: {}, son: 0, hata: '' };

async function indir() {
    const yeni = {};
    let agYok = false;   // football-data bir kez erişilemezse (ör. bilgisayardan engelli) kalan ligler için beklemeden veri/ klasörü
    for (const kod of KODLAR) {
        let rows = [];
        for (const s of sezonlar()) {
            const yerel = path.join(__dirname, 'veri', `${s}_${kod}.csv`);
            let metin = null;
            if (!agYok) try {
                const r = await fetch(`https://football-data.co.uk/mmz4281/${s}/${kod}.csv`, { signal: AbortSignal.timeout(30000) });
                if (r.ok) metin = Buffer.from(await r.arrayBuffer()).toString('latin1');
            } catch (e) { D.hata = 'indirme: ' + e.message; agYok = true; }
            if (!metin) try { metin = fs.readFileSync(yerel, 'latin1'); } catch (e) {}
            if (metin) rows = rows.concat(csvOku(metin, kod));
        }
        rows.sort((x, y) => x.t - y.t);
        if (rows.length) yeni[kod] = rows;
    }
    for (const kod of Object.keys(EK_LIG)) {
        const yerel = path.join(__dirname, 'veri', `ek_${kod}.csv`);
        let metin = null;
        if (!agYok) try {
            const r = await fetch(`https://www.football-data.co.uk/new/${kod}.csv`, { signal: AbortSignal.timeout(30000) });
            if (r.ok) metin = Buffer.from(await r.arrayBuffer()).toString('latin1');
        } catch (e) { agYok = true; }
        if (!metin) try { metin = fs.readFileSync(yerel, 'latin1'); } catch (e) {}
        const rows = metin ? csvOkuEk(metin, kod) : [];
        if (rows.length) yeni[kod] = rows;
    }
    if (Object.keys(yeni).length) { D.maclar = yeni; D.model = {}; D.son = Date.now(); }
}
// football-data 'new' biçimi: tüm sezonlar tek dosyada; yalnızca son sezonu al
function csvOkuEk(metin, kod) {
    const satir = metin.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
    if (satir.length < 2) return [];
    const b = satir[0].split(','), ix = k => b.indexOf(k);
    const I = { s: ix('Season'), d: ix('Date'), h: ix('Home'), a: ix('Away'), fh: ix('HG'), fa: ix('AG') };
    if (I.s < 0 || I.d < 0) return [];
    const hepsi = [];
    for (let i = 1; i < satir.length; i++) {
        const c = satir[i].split(','); const [g, a, y] = (c[I.d] || '').split('/'); if (!y) continue;
        const fh = +c[I.fh], fa = +c[I.fa]; if (c[I.fh] === '' || isNaN(fh) || isNaN(fa)) continue;
        hepsi.push({ sezon: c[I.s], kod, t: Date.UTC(y.length === 2 ? 2000 + +y : +y, +a - 1, +g, 12), h: c[I.h].trim(), a: c[I.a].trim(), fh, fa, hh: null, ha: null, yh: null, ya: null, ch: null, ca: null, sh: null, sa: null });
    }
    if (!hepsi.length) return [];
    const son = hepsi.reduce((m, r) => r.t > m.t ? r : m).sezon;
    return hepsi.filter(r => r.sezon === son).sort((x, y) => x.t - y.t);
}

// ---------- Ağırlıklı (zamanla sönen) birikimler ----------
let LAMBDA = Math.LN2 / (AY.yariOmur * 86400e3);
const ALAN = ['n', 'g1', 'g1a', 'g2', 'g2a', 'y', 'ya', 'c', 'ca', 'yn', 'cn', 'gn', 'st', 'sta', 'sn', 'g', 'ga'];
const yeniAcc = () => { const o = { t: 0 }; for (const k of ALAN) o[k] = 0; return o; };
function sondur(acc, t) { if (acc.t && t > acc.t) { const f = Math.exp(-LAMBDA * (t - acc.t)); for (const k of ALAN) acc[k] *= f; } acc.t = t; }
function ekle(acc, t, v) {
    sondur(acc, t); acc.n += 1;
    acc.g += v.g; acc.ga += v.gA;
    if (v.g1 != null) { acc.g1 += v.g1; acc.g1a += v.g1a; acc.g2 += v.g2; acc.g2a += v.g2a; acc.gn += 1; }
    if (v.st != null) { acc.st += v.st; acc.sta += v.sta; acc.sn += 1; }
    if (v.y != null) { acc.y += v.y; acc.ya += v.ya; acc.yn += 1; }
    if (v.c != null) { acc.c += v.c; acc.ca += v.ca; acc.cn += 1; }
}
function kopyaSondur(acc, t) { const o = { ...acc }; sondur(o, t); return o; }

// Lig modeli: maçlar kronolojik işlenir; tahmin(t) o ana kadarki veriyi kullanır
function ligModeli(rows) {
    const M = { takim: {}, lig: { ev: yeniAcc(), dep: yeniAcc() }, kart: { s: 0, s2: 0, n: 0 }, korner: { s: 0, s2: 0, n: 0 }, son: 0 };
    for (const r of rows) islemeEkle(M, r);
    return M;
}
function islemeEkle(M, r) {
    const T = ad => (M.takim[ad] = M.takim[ad] || { ev: yeniAcc(), dep: yeniAcc(), mac: 0 });
    const ht = r.hh != null && r.ha != null;
    const sut = r.sh != null && r.sa != null && !isNaN(r.sh) && !isNaN(r.sa);
    const ev = { g: r.fh, gA: r.fa, st: sut ? r.sh : null, sta: sut ? r.sa : null, g1: ht ? r.hh : null, g1a: ht ? r.ha : null, g2: ht ? r.fh - r.hh : null, g2a: ht ? r.fa - r.ha : null, y: r.yh, ya: r.ya, c: r.ch, ca: r.ca };
    const dep = { g: r.fa, gA: r.fh, st: sut ? r.sa : null, sta: sut ? r.sh : null, g1: ht ? r.ha : null, g1a: ht ? r.hh : null, g2: ht ? r.fa - r.ha : null, g2a: ht ? r.fh - r.hh : null, y: r.ya, ya: r.yh, c: r.ca, ca: r.ch };
    if (ev.y == null || ev.ya == null) { ev.y = ev.ya = dep.y = dep.ya = null; }
    if (ev.c == null || ev.ca == null) { ev.c = ev.ca = dep.c = dep.ca = null; }
    ekle(T(r.h).ev, r.t, ev); ekle(T(r.a).dep, r.t, dep); T(r.h).mac++; T(r.a).mac++;
    ekle(M.lig.ev, r.t, ev); ekle(M.lig.dep, r.t, dep);
    const dek = x => Math.exp(-LAMBDA * (r.t - (x.t || r.t)));
    if (r.yh != null && r.ya != null) { const k = M.kart, f = dek(k); k.s = k.s * f + r.yh + r.ya; k.s2 = k.s2 * f + (r.yh + r.ya) ** 2; k.n = k.n * f + 1; k.t = r.t; }
    if (r.ch != null && r.ca != null) { const k = M.korner, f = dek(k); k.s = k.s * f + r.ch + r.ca; k.s2 = k.s2 * f + (r.ch + r.ca) ** 2; k.n = k.n * f + 1; k.t = r.t; }
    M.son = r.t;
}

// ---------- Olasılık yardımcıları ----------
const pois = (l, n = MAXG) => { const a = []; let p = Math.exp(-l); for (let k = 0; k <= n; k++) { a.push(p); p = p * l / (k + 1); } return a; };
function negbin(m, phi, n = 25) {           // ortalama m, varyans phi*m
    if (phi <= 1.02) return pois(m, n);
    const r = m / (phi - 1), p = r / (r + m), a = [];
    let v = Math.pow(p, r);
    for (let k = 0; k <= n; k++) { a.push(v); v = v * (k + r) / (k + 1) * (1 - p); }
    return a;
}
const ust = (dag, cizgi) => dag.reduce((s, p, k) => s + (k > cizgi ? p : 0), 0);
const evr = (a, b) => { const o = new Array(a.length + b.length - 1).fill(0); a.forEach((x, i) => b.forEach((y, j) => o[i + j] += x * y)); return o; };
const yuzde = p => Math.round(p * 1000) / 10;

// ---------- Tahmin ----------
function guc(acc, accDiger, ligV, ligD, alan, alanN = 'n') {
    const BUZ = AY.buz, KARISIM = AY.karisim;
    // mekâna özel oran (ev ya da dep), diğer mekânla karıştırılır; lig ortalamasına çekilir
    const ort = ligV[alan] / Math.max(ligV[alanN], 1e-9), ortD = ligD[alan] / Math.max(ligD[alanN], 1e-9);
    const oran = (a, o) => o > 0 ? (a[alan] + BUZ * o) / (a[alanN] + BUZ) / o : 1;
    const v = oran(acc, ort), d = oran(accDiger, ortD);
    return Math.exp(KARISIM * Math.log(v) + (1 - KARISIM) * Math.log(d));
}
function tahminModel(M, ev, dep, t) {
    const E = M.takim[ev], A = M.takim[dep];
    if (!E || !A) return null;
    const Le = kopyaSondur(M.lig.ev, t), Ld = kopyaSondur(M.lig.dep, t);
    const Ee = kopyaSondur(E.ev, t), Ed = kopyaSondur(E.dep, t), Ae = kopyaSondur(A.ev, t), Ad = kopyaSondur(A.dep, t);
    const ort = (L, k, n = 'n') => L[k] / Math.max(L[n], 1e-9);
    // Gol: önce maç toplamı. Takım gücü = gerçek gol ile isabetli şut gücünün karışımı
    const gk = (a, b, La, Lb, alan, salan) => {
        const g = guc(a, b, La, Lb, alan), sSut = (a.sn + b.sn) > 0 ? guc(a, b, La, Lb, salan, 'sn') : g;
        return Math.exp((1 - AY.sut) * Math.log(g) + AY.sut * Math.log(sSut));
    };
    const cekk = (x, o) => Math.exp(AY.cek * Math.log(x) + (1 - AY.cek) * Math.log(o));
    const ortE = ort(Le, 'g'), ortD = ort(Ld, 'g');
    const le = cekk(ortE * gk(Ee, Ed, Le, Ld, 'g', 'st') * gk(Ad, Ae, Ld, Le, 'ga', 'sta'), ortE);
    const ld = cekk(ortD * gk(Ad, Ae, Ld, Le, 'g', 'st') * gk(Ee, Ed, Le, Ld, 'ga', 'sta'), ortD);
    // İlk yarı payı: lig payı, takımın İY atma payı ve rakibin İY yeme payıyla ayarlanır
    const pay = (L, k1, k2) => (L[k1] + L[k2]) > 0 ? L[k1] / (L[k1] + L[k2]) : 0.44;   // İY verisi yoksa ortalama pay
    const payT = (a, k1, k2, lp) => (a[k1] + AY.buzPay * lp) / Math.max(a[k1] + a[k2] + AY.buzPay, 1e-9);
    const lpE = pay(Le, 'g1', 'g2'), lpD = pay(Ld, 'g1', 'g2');
    const sE = Math.min(0.75, Math.max(0.25, lpE * (payT(Ee, 'g1', 'g2', lpE) / lpE) * (payT(Ad, 'g1a', 'g2a', lpE) / lpE)));
    const sD = Math.min(0.75, Math.max(0.25, lpD * (payT(Ad, 'g1', 'g2', lpD) / lpD) * (payT(Ee, 'g1a', 'g2a', lpD) / lpD)));
    const l1e = AY.olcek * le * sE, l2e = AY.olcek * le * (1 - sE), l1d = AY.olcek * ld * sD, l2d = AY.olcek * ld * (1 - sD);
    // Kart ve korner
    const ye = ort(Le, 'y', 'yn') * guc(Ee, Ed, Le, Ld, 'y', 'yn') * guc(Ad, Ae, Ld, Le, 'ya', 'yn');
    const yd = ort(Ld, 'y', 'yn') * guc(Ad, Ae, Ld, Le, 'y', 'yn') * guc(Ee, Ed, Le, Ld, 'ya', 'yn');
    const ce = ort(Le, 'c', 'cn') * guc(Ee, Ed, Le, Ld, 'c', 'cn') * guc(Ad, Ae, Ld, Le, 'ca', 'cn');
    const cd = ort(Ld, 'c', 'cn') * guc(Ad, Ae, Ld, Le, 'c', 'cn') * guc(Ee, Ed, Le, Ld, 'ca', 'cn');
    const kc = (x, o) => Math.exp(AY.kornerCek * Math.log(x) + (1 - AY.kornerCek) * Math.log(o));
    const ceC = kc(ce, ort(Le, 'c', 'cn')), cdC = kc(cd, ort(Ld, 'c', 'cn'));
    const phi = k => { if (!k.n) return 1.3; const m = k.s / k.n, v = k.s2 / k.n - m * m; return Math.max(1.05, Math.min(2.5, v / m)); };
    return { l1e, l1d, l2e, l2d, ye, yd, ce: ceC, cd: cdC, phiY: phi(M.kart), phiC: phi(M.korner), macE: E.mac, macD: A.mac, sadeceMS: !(Le.gn >= 1) };
}

function olasiliklar(m) {
    const p1e = pois(m.l1e), p1d = pois(m.l1d), p2e = pois(m.l2e), p2d = pois(m.l2d);
    const iy = evr(p1e, p1d), ikiy = evr(p2e, p2d), eG = evr(p1e, p2e), dG = evr(p1d, p2d), top = evr(iy, ikiy);
    // Skor matrisi (MS) ve İY skor matrisi
    const skor = [], iySkor = [];
    for (let i = 0; i < eG.length; i++) for (let j = 0; j < dG.length; j++) skor.push({ s: `${i}-${j}`, i, j, p: eG[i] * dG[j] });
    for (let i = 0; i <= MAXG; i++) for (let j = 0; j <= MAXG; j++) iySkor.push({ s: `${i}-${j}`, i, j, p: p1e[i] * p1d[j] });
    const sum = (arr, f) => arr.reduce((s, x) => s + (f(x) ? x.p : 0), 0);
    let iyFazla = 0, esit = 0, ikiyFazla = 0;
    iy.forEach((a, i) => ikiy.forEach((b, j) => { if (i > j) iyFazla += a * b; else if (i === j) esit += a * b; else ikiyFazla += a * b; }));
    const kE = negbin(m.ye, m.phiY), kD = negbin(m.yd, m.phiY), kT = negbin(m.ye + m.yd, m.phiY, 30);
    const cT = negbin(m.ce + m.cd, m.phiC, 40), cE = negbin(m.ce, m.phiC, 30), cD = negbin(m.cd, m.phiC, 30);
    const enOlasi = (d, n = 3) => d.map((p, k) => ({ k, p })).sort((a, b) => b.p - a.p).slice(0, n).map(x => ({ deger: x.k, olasilik: yuzde(x.p) }));
    const r2 = x => Math.round(x * 100) / 100;
    return {
        gol: {
            beklenen: { ev: r2(m.l1e + m.l2e), dep: r2(m.l1d + m.l2d), toplam: r2(m.l1e + m.l2e + m.l1d + m.l2d) },
            enOlasiSkor: skor.sort((a, b) => b.p - a.p).slice(0, 5).map(x => ({ skor: x.s, olasilik: yuzde(x.p) })),
            ms: { ev: yuzde(sum(skor, x => x.i > x.j)), beraberlik: yuzde(sum(skor, x => x.i === x.j)), dep: yuzde(sum(skor, x => x.i < x.j)) },
            ust: Object.fromEntries([0.5, 1.5, 2.5, 3.5, 4.5].map(c => [c, yuzde(ust(top, c))])),
            kgVar: yuzde((1 - eG[0]) * (1 - dG[0])),
            evAtar: yuzde(1 - eG[0]), depAtar: yuzde(1 - dG[0]),
            dagilim: top.slice(0, 7).map((p, k) => ({ gol: k === 6 ? '6+' : String(k), olasilik: yuzde(k === 6 ? top.slice(6).reduce((s, x) => s + x, 0) : p) })),
        },
        ilkYari: {
            beklenen: { ev: r2(m.l1e), dep: r2(m.l1d), toplam: r2(m.l1e + m.l1d) },
            ust: Object.fromEntries([0.5, 1.5, 2.5].map(c => [c, yuzde(ust(iy, c))])),
            sonuc: { ev: yuzde(sum(iySkor, x => x.i > x.j)), beraberlik: yuzde(sum(iySkor, x => x.i === x.j)), dep: yuzde(sum(iySkor, x => x.i < x.j)) },
            enOlasiSkor: iySkor.sort((a, b) => b.p - a.p).slice(0, 3).map(x => ({ skor: x.s, olasilik: yuzde(x.p) })),
            kgVar: yuzde((1 - p1e[0]) * (1 - p1d[0])),
        },
        ikinciYari: {
            beklenen: { ev: r2(m.l2e), dep: r2(m.l2d), toplam: r2(m.l2e + m.l2d) },
            ust: Object.fromEntries([0.5, 1.5, 2.5].map(c => [c, yuzde(ust(ikiy, c))])),
            kgVar: yuzde((1 - p2e[0]) * (1 - p2d[0])),
        },
        enGolluYari: { ilkYari: yuzde(iyFazla), esit: yuzde(esit), ikinciYari: yuzde(ikiyFazla) },
        sariKart: {
            beklenen: { ev: r2(m.ye), dep: r2(m.yd), toplam: r2(m.ye + m.yd) },
            ust: Object.fromEntries([1.5, 2.5, 3.5, 4.5, 5.5, 6.5].map(c => [c, yuzde(ust(kT, c))])),
            evUst: Object.fromEntries([0.5, 1.5, 2.5].map(c => [c, yuzde(ust(kE, c))])),
            depUst: Object.fromEntries([0.5, 1.5, 2.5].map(c => [c, yuzde(ust(kD, c))])),
            enOlasi: enOlasi(kT),
        },
        korner: {
            beklenen: { ev: r2(m.ce), dep: r2(m.cd), toplam: r2(m.ce + m.cd) },
            ust: Object.fromEntries([7.5, 8.5, 9.5, 10.5, 11.5].map(c => [c, yuzde(ust(cT, c))])),
            evUst: Object.fromEntries([3.5, 4.5, 5.5].map(c => [c, yuzde(ust(cE, c))])),
            depUst: Object.fromEntries([3.5, 4.5, 5.5].map(c => [c, yuzde(ust(cD, c))])),
        },
    };
}

// ---------- Takım adı eşleştirme ----------
const TAKMA = {   // football-data adı ↔ yaygın ad
    'man united': 'manchester united', 'man city': 'manchester city', "nott'm forest": 'nottingham forest', 'sheffield weds': 'sheffield wednesday', 'sheffield united': 'sheffield utd',
    'wolves': 'wolverhampton', 'spurs': 'tottenham', 'west brom': 'west bromwich', 'qpr': 'queens park rangers', 'ath madrid': 'atletico madrid', 'ath bilbao': 'athletic bilbao',
    'sociedad': 'real sociedad', 'espanol': 'espanyol', 'betis': 'real betis', 'celta': 'celta vigo', 'vallecano': 'rayo vallecano', 'm\'gladbach': 'monchengladbach', 'ein frankfurt': 'eintracht frankfurt',
    'fc koln': 'koln', 'leverkusen': 'bayer leverkusen', 'psv eindhoven': 'psv', 'paris sg': 'paris saint germain', 'st etienne': 'saint etienne', 'inter': 'inter milan', 'milan': 'ac milan',
    'sp lisbon': 'sporting', 'sporting cp': 'sporting', 'por tugal': 'portugal', 'buyuksehyr': 'basaksehir', 'ad. demirspor': 'adana demirspor', 'gaziantep': 'gaziantep fk', 'karagumruk': 'fatih karagumruk',
    'deportivo de a coruna': 'la coruna', 'deportivo la coruna': 'la coruna', 'stade rennais': 'rennes', 'royale union saint gilloise': 'st gilloise', 'union saint gilloise': 'st gilloise', 'marsilya': 'marseille', 'olympique marseille': 'marseille', 'olympique lyonnais': 'lyon',
    'paris': 'paris fc',
    'olympiakos': 'olympiacos', 'paok': 'paok', 'aek': 'aek athens', 'club brugge': 'club brugge', 'st. gilloise': 'union saint gilloise', 'st truiden': 'sint truiden',
};
const DUR = new Set(['fc', 'cf', 'afc', 'sc', 'ac', 'as', 'sk', 'fk', 'cd', 'ud', 'rc', 'rcd', 'ssc', 'sv', 'vfb', 'vfl', 'tsg', 'bk', 'if', 'jk', 'spor', 'kulubu', 'club', 'de', 'calcio', 'the', 'cp', 'sad', 'edinburgh', '1', 'fkm']);
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i').replace(/[^a-z0-9' ]/g, ' ').replace(/\s+/g, ' ').trim();
const tok = s => new Set(norm(TAKMA[norm(s)] || s).split(' ').filter(t => t && !DUR.has(t)));
function benzerlik(a, b) {
    const A = tok(a), B = tok(b); if (!A.size || !B.size) return 0;
    let ort = 0; for (const x of A) for (const y of B) if (x === y || (x.length >= 4 && y.length >= 4 && (x.startsWith(y) || y.startsWith(x)))) { ort++; break; }
    return ort / Math.min(A.size, B.size) - 0.01 * Math.abs(A.size - B.size);
}
function takimBul(M, ad) {
    let en = null, ep = 0;
    for (const t of Object.keys(M.takim)) { const p = benzerlik(ad, t); if (p > ep) { ep = p; en = t; } }
    return ep >= 0.5 ? en : null;
}

function model(kod) { if (!D.maclar[kod]) return null; return D.model[kod] = D.model[kod] || ligModeli(D.maclar[kod]); }

function macModeli({ ligId, ligAd, ev, dep, zaman }) {
    let kod = LIG_KOD[ligId] || (LIG_AD[ligId] ? ligId : null);
    if (!kod && ligAd) { const n = norm(ligAd); kod = Object.keys(LIG_AD).find(k => norm(LIG_AD[k]) === n) || null; }
    if (!kod) return null;
    const M = model(kod); if (!M) return null;
    const e = takimBul(M, ev), d = takimBul(M, dep); if (!e || !d) return null;
    const m = tahminModel(M, e, d, Math.min(zaman || Date.now(), Date.now() + 14 * 86400e3));
    if (!m) return null;
    // Takımların bu sezonki ortalamaları (yorum için)
    const ort = ad => { const r = D.maclar[kod].filter(x => x.h === ad || x.a === ad); const n = r.length || 1;
        const s = (f) => r.reduce((t, x) => t + (f(x) ?? 0), 0) / n;
        return { mac: r.length, golAtti: s(x => x.h === ad ? x.fh : x.fa), golYedi: s(x => x.h === ad ? x.fa : x.fh),
            iyGol: s(x => (x.hh ?? 0) + (x.ha ?? 0)), macGol: s(x => x.fh + x.fa), kart: s(x => x.h === ad ? x.yh : x.ya), ustu25: r.filter(x => x.fh + x.fa > 2.5).length / n }; };
    return { kod, lig: LIG_AD[kod], ev: e, dep: d, m, ortEv: ort(e), ortDep: ort(d) };
}
function macTahmini({ ligId, ligAd, ev, dep, zaman }) {
    let kod = LIG_KOD[ligId] || (LIG_AD[ligId] ? ligId : null);
    if (!kod && ligAd) { const n = norm(ligAd); kod = Object.keys(LIG_AD).find(k => norm(LIG_AD[k]) === n) || null; }
    if (!kod) return { yok: 'Bu lig için geçmiş veri yok (şimdilik 17 ana lig destekleniyor; Avrupa kupaları ve bazı alt ligler hariç).' };
    const M = model(kod); if (!M) return { yok: 'Lig verisi henüz yüklenmedi, biraz sonra tekrar dene.' };
    const e = takimBul(M, ev), d = takimBul(M, dep);
    if (!e || !d) return { yok: `Takım eşleşmedi: ${!e ? ev : ''}${!e && !d ? ', ' : ''}${!d ? dep : ''}` };
    const m = tahminModel(M, e, d, Math.min(zaman || Date.now(), Date.now() + 14 * 86400e3));
    if (!m) return { yok: 'Takım verisi yetersiz.' };
    const son5 = ad => D.maclar[kod].filter(r => r.h === ad || r.a === ad).slice(-5).reverse().map(r => ({
        tarih: new Date(r.t).toISOString().slice(0, 10), rakip: r.h === ad ? r.a : r.h, yer: r.h === ad ? 'ev' : 'dep',
        skor: r.h === ad ? `${r.fh}-${r.fa}` : `${r.fa}-${r.fh}`, iy: r.hh != null ? (r.h === ad ? `${r.hh}-${r.ha}` : `${r.ha}-${r.hh}`) : null,
        kart: r.yh != null ? (r.h === ad ? r.yh : r.ya) : null,
    }));
    let seri = null; try { const sn = require('./takip').seriNotlari; seri = { ev: sn(kod, e), dep: sn(kod, d) }; } catch (x) {}
const o = olasiliklar(m);
    if (m.sadeceMS) { delete o.ilkYari; delete o.ikinciYari; delete o.enGolluYari; delete o.sariKart; delete o.korner; }
    return { lig: LIG_AD[kod], ligKod: kod, veriTakim: { ev: e, dep: d }, macSayisi: { ev: m.macE, dep: m.macD }, ...o, son5: { ev: son5(e), dep: son5(d) }, seri,
        ...(m.sadeceMS ? { sadeceMS: true, not: 'Bu ligde yalnızca maç sonu skorları var; ilk yarı, kart ve korner tahmini yapılmıyor. Son 3 sezon testinde maç sonucu tahmini lig ortalamasından iyi çıktı; gol üst/alt ve KG tahmini lig ortalamasından belirgin şekilde iyi değil.' } : {}) };
}

// ---------- Express ----------
module.exports = function tahminModul(app) {
    const IC = require('./fikstur');
    app.get('/api/tahmin/durum', (req, res) => res.json({ son: D.son, hata: D.hata, ligler: Object.fromEntries(Object.entries(D.maclar).map(([k, v]) => [k, v.length])) }));
    app.get('/api/tahmin/:macId', async (req, res) => {
        await IC.hazir();
        const x = IC.tumMaclar().find(x => String(x.g.id) === String(req.params.macId));
        if (!x) return res.status(404).json({ yok: 'Maç bulunamadı.' });
        res.json(macTahmini({ ligId: x.c.id, ligAd: x.c.name, ev: x.g.team1_name, dep: x.g.team2_name, zaman: x.g.start_ts * 1000 }));
    });
    // Dış botlar için (Tüm Maçlar Canlı / Betnano): lig kimliği + takım adlarıyla tahmin
    app.get('/api/tahmin-mac', (req, res) => {
        const q = req.query;
        res.json(macTahmini({ ligId: q.lig, ligAd: q.ligAd, ev: q.ev, dep: q.dep, zaman: +q.t || Date.now() }));
    });
    // Toplu kısa özet: [{id, lig, ligAd, ev, dep, t}] → { id: {ms, ust25, kg, beklenen} | null }
    app.post('/api/tahmin-ozet', (req, res) => {
        const out = {};
        for (const x of (Array.isArray(req.body) ? req.body : []).slice(0, 600)) {
            try {
                const t = macTahmini({ ligId: x.lig, ligAd: x.ligAd, ev: x.ev, dep: x.dep, zaman: +x.t || Date.now() });
                out[x.id] = t.yok ? null : { lig: t.lig, ms: t.gol.ms, ust25: t.gol.ust['2.5'], kg: t.gol.kgVar, beklenen: t.gol.beklenen.toplam };
            } catch (e) { out[x.id] = null; }
        }
        res.json(out);
    });
    indir().catch(e => { D.hata = e.message; });
    setInterval(() => indir().catch(e => { D.hata = e.message; }), 12 * 3600e3);
};
module.exports.macModeli = macModeli;
module.exports.olasiliklar = olasiliklar;
module.exports._test = { LIG_KOD, EK_LIG, csvOkuEk, AY, ayarla: o => { Object.assign(AY, o); LAMBDA = Math.LN2 / (AY.yariOmur * 86400e3); }, D, csvOku, ligModeli, islemeEkle, tahminModel, olasiliklar, takimBul, benzerlik, macTahmini, sezonlar, KODLAR, LIG_AD, pois, negbin, ust, evr };
