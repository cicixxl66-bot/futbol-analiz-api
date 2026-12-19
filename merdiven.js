// =====================================================================
//  HAZIR KUPON YAZICISI + 1000 ORAN MERDİVENİ (19 Aralık 2026)
//  Bahisler: Bot Tahmin (pazar.js): gol, korner, kart. Oran önce Betnano'dan
//  ("Tüm Maçlar Canlı" servisi); yoksa tahmini (botun adil oranının %7 altı).
//  Yazıcı: hedef orana (2, 3, 5 …) ulaşan, birlikte tutma olasılığı en yüksek kupon.
//  Merdiven: haftanın maçları saat sırasına dizilir, her basamak 2–5 oranlık bir
//  kupon; bir basamağın maçları bitmeden sonrakinin ilk maçı başlamaz (kazanç
//  sonraki basamağa geçer). Bot, hedefe (1000) ulaşma olasılığı en yüksek
//  basamakları seçer (her maçtan en çok bir bahis).
//  Geçmiş test: aynı merdiven bu sezonun her hafta sonuna (Cuma–Pazartesi),
//  yalnız önceki maçlarla bulunmuş olasılıklarla uygulanır. Botun seçtiği
//  bahislerdeki yanılgısı ölçülür; canlı olasılıklar buna göre düzeltilir.
//  Her haftanın ilk merdiveni kaydedilir, maçlar bitince ✅/❌ işaretlenir.
// =====================================================================
const fs = require('fs');
const path = require('path');
const express = require('express');
const PZ = () => require('./pazar')._test;
const KA = () => require('./kuponanaliz');
const TH = () => require('./tahmin')._test;
const FK = () => require('./fikstur');
const LD = () => require('./liderler')._test;
// Ana takımın lehine bahisler (banko modunda yalnız bunlar; ana takım = 10 ana ligin ilk 3'ü, liderler.js)
const LEHINE = { ev: new Set(['MS 1 ({ev})', 'Çifte şans 1X', '{ev} 0.5 Üst', '{ev} 1.5 Üst', '{ev} 2.5 Üst', '{ev} (-1.5)', '{ev} (+1.5)', '{ev} (-2.5)', '{ev} (+2.5)']),
    dep: new Set(['MS 2 ({dep})', 'Çifte şans X2', '{dep} 0.5 Üst', '{dep} 1.5 Üst', '{dep} 2.5 Üst', '{dep} (-1.5)', '{dep} (+1.5)', '{dep} (-2.5)', '{dep} (+2.5)']) };

const GUN = 864e5, DK = 60e3;
const MAC_SURESI = 120 * DK;     // bahis maç sonunda biter: başlama + 2 saat
const ARA = 5 * DK;              // sonraki basamağı yatırmak için pay
const ADIM = 0.01;               // oranlar log ölçeğinde %1'lik dilimlere bölünür (aşağı yuvarlanır: gerçek oran hep ≥ hesap)
const SPAN = 30 * 3600e3;        // bir basamak en fazla 30 saate yayılır
const MAX_BACAK = 8;             // bir basamakta en fazla maç
const IZINLI = new Set(['Maç sonucu', 'Toplam gol', 'Takım golü', 'Handikap', 'Yarılar', 'Kombo', 'Korner', 'Sarı kart']);
const BANT = [1.0, 1.3, 1.5, 1.8, 2.4, 4.01];   // her maçtan, her oran bandında en verimli bir bahis aday olur
// Banko modu (yazıcı): maç başı 1,03'ten başlayan, botun en az %85 dediği bahisler; ince oran bantları ve ince dilim
// (1,04'lük oranlar %1'lik dilimle yuvarlanınca çok kayıp olur), kuponda en fazla 40 maç.
const BANT_BANKO = [1.0, 1.05, 1.08, 1.12, 1.2, 1.3], ADIM_BANKO = 0.004;
const STIL = {
    karisik: { ad: 'Bot seçsin (2–5 oran)', lo: 2, hi: 5 },
    iki: { ad: 'Hep 2 oran', lo: 2, hi: 2.5 },
    uc: { ad: 'Hep 3 oran', lo: 3, hi: 3.6 },
    bes: { ad: 'Hep 5 oran', lo: 4.4, hi: 5 },
};
const KAYIT = path.join(__dirname, 'veri', 'merdiven-kayit.json');
// Güven eşiği: maç başına botun en az bu kadar "tutar" dediği bahisler. Geçmiş testte bot, söylediği ile tutanın
// arasındaki fark en fazla 2 puan olan en düşük eşiği kendisi seçer (19 Aralık testi: %70'te 8 puan fazla iyimser, %78'de 1 puan).
const ESIKLER = [0.70, 0.72, 0.75, 0.78, 0.80], ESIK = { secili: 0.78, oto: false, tablo: [] };
const kova = o => Math.floor(Math.log(o) / ADIM + 1e-9);
const kovaUst = o => Math.ceil(Math.log(o) / ADIM - 1e-9);
const r2 = x => Math.round(x * 100) / 100;
const logit = p => { p = Math.min(0.995, Math.max(0.005, p)); return Math.log(p / (1 - p)); };
const sig = x => 1 / (1 + Math.exp(-x));
const bekle = () => new Promise(r => setImmediate(r));

// ---------- Hafta ve gün pencereleri (Türkiye saati) ----------
function haftaSonu() {   // önümüzdeki salı 00:00 (Betnano kuponuyla aynı "bu hafta")
    const tr = new Date(Date.now() + 3 * 3600e3), g = tr.getUTCDay();
    const kalan = ((2 - g + 7) % 7) || 7;
    return Date.UTC(tr.getUTCFullYear(), tr.getUTCMonth(), tr.getUTCDate() + kalan) - 3 * 3600e3;
}
function gunSonu(ek) { const tr = new Date(Date.now() + 3 * 3600e3); return Date.UTC(tr.getUTCFullYear(), tr.getUTCMonth(), tr.getUTCDate() + 1 + ek) - 3 * 3600e3; }
function bitisAl(gun) {
    if (gun === 'bugun') return gunSonu(0);
    if (gun === 'yarin') return gunSonu(1);
    if (gun === '7') return Date.now() + 7 * GUN;
    return haftaSonu();
}
function cumaBaslangic(t) {   // geçmiş test: maçın ait olduğu Cuma 00:00 (TR)
    const tr = new Date(t + 3 * 3600e3), fark = (tr.getUTCDay() - 5 + 7) % 7;
    return Date.UTC(tr.getUTCFullYear(), tr.getUTCMonth(), tr.getUTCDate() - fark) - 3 * 3600e3;
}

// ---------- Oran: Betnano ya da tahmini ----------
const dcOran = (a, b) => r2(0.98 / (1 / a + 1 / b));   // çifte şans: maç sonucu oranlarından, biraz aşağı yuvarlanmış
function piyasa(sab, bn) {   // sab: Bot Tahmin bahis şablonu ('MS 1 ({ev})', 'Maç 2.5 Üst' …)
    if (!bn) return null;
    const ms = bn.ms || {}, o1 = +ms['1'], ox = +ms.X, o2 = +ms['2'];
    if (o1 > 1 && ox > 1 && o2 > 1) {
        const s = 1 / o1 + 1 / ox + 1 / o2, q = o => (1 / o) / s;
        const t = { 'MS 1 ({ev})': [o1, q(o1)], 'Beraberlik': [ox, q(ox)], 'MS 2 ({dep})': [o2, q(o2)] }[sab];
        if (t) return { oran: t[0], pp: t[1] };
        const d = { 'Çifte şans 1X': [o1, ox], 'Çifte şans X2': [ox, o2], 'Çifte şans 12': [o1, o2] }[sab];
        if (d) return { oran: dcOran(d[0], d[1]), pp: q(d[0]) + q(d[1]), yak: true };
    }
    const g = sab.match(/^Maç (\d\.5) (Üst|Alt)$/), au = bn.au;
    if (g && au && Math.abs(+au.cizgi - +g[1]) < 0.01 && +au.ust > 1 && +au.alt > 1) {
        const pu = (1 / au.ust) / (1 / au.ust + 1 / au.alt);
        return g[2] === 'Üst' ? { oran: +au.ust, pp: pu } : { oran: +au.alt, pp: 1 - pu };
    }
    const b4 = bn.b4 || {}, tg = { '{ev} 0.5 Üst': ['ev', 'evH'], '{ev} 0.5 Alt': ['evH', 'ev'], '{dep} 0.5 Üst': ['dep', 'depH'], '{dep} 0.5 Alt': ['depH', 'dep'] }[sab];
    if (tg && +b4[tg[0]] > 1) { const a = +b4[tg[0]], b = +b4[tg[1]]; return { oran: a, pp: b > 1 ? (1 / a) / (1 / a + 1 / b) : Math.min(0.97, 1 / a / 1.07) }; }
    return null;
}
// Geçmiş test: football-data maç öncesi ortalama oranları (maç sonucu, 2,5 alt/üst)
const gecmisPiyasa = (sab, od) => od ? piyasa(sab, { ms: { '1': od.h, X: od.d, '2': od.a }, au: od.o25 && od.u25 ? { cizgi: 2.5, ust: od.o25, alt: od.u25 } : null }) : null;

// ---------- Geçmiş teste göre düzeltme ----------
// Bot en "verimli" bahisleri seçtiği için kendi iyimserliğini de seçer; geçmiş testte seçtiği bahislerde
// söylediği ile tutan arasındaki fark ölçülür, canlı olasılıklar logit ölçeğinde bu kadar kaydırılır.
const DUZ = { d: 0, n: 0, tahmin: null, gercek: null };
const duz = p => DUZ.d ? sig(logit(p) + DUZ.d) : p;
function duzeltmeHesapla(ps, hits) {
    const n = ps.length; if (n < 150) return;
    const hedef = (hits + 0.5) / (n + 1);
    let lo = -1.5, hi = 0.5;
    for (let k = 0; k < 40; k++) { const mid = (lo + hi) / 2, m = ps.reduce((t, p) => t + sig(logit(p) + mid), 0) / n; if (m > hedef) hi = mid; else lo = mid; }
    Object.assign(DUZ, { d: Math.max(-1, Math.min(0.3, (lo + hi) / 2 * n / (n + 300))), n, tahmin: ps.reduce((a, b) => a + b, 0) / n, gercek: hits / n });
}
const duzBilgi = () => DUZ.n ? { n: DUZ.n, tahmin: +(DUZ.tahmin * 100).toFixed(1), gercek: +(DUZ.gercek * 100).toFixed(1), kaydirma: +DUZ.d.toFixed(3) } : null;
const esikBilgi = () => ({ secili: ESIK.secili, oto: ESIK.oto, tablo: ESIK.tablo });

// ---------- Bir maçın aday bahisleri ----------
function adaySec(p, piyFn, ayar, sonuc, mac) {
    const K = PZ().KAT, BN = ayar.bant || BANT, en = new Array(BN.length - 1).fill(null);
    for (let i = 0; i < K.length; i++) {
        if (!IZINLI.has(K[i].kat)) continue;
        if (ayar.anaFiltre && !((mac?.anaEv && LEHINE.ev.has(K[i].ad)) || (mac?.anaDep && LEHINE.dep.has(K[i].ad)))) continue;
        const pb = p[i]; if (Number.isNaN(pb) || pb < 0.5 || pb > 0.985) continue;
        if (sonuc && sonuc[i] < 0) continue;
        const pz = piyFn(K[i].ad);
        let oran, pp, kaynak;
        // Oranı olan bahiste olasılık %85 piyasa + %15 bot: geçmiş testte bot piyasadan ayrıştığında hep piyasa haklı çıktı
        // (bot 15+ puan fazla dediğinde: bot %75, piyasa %56, gerçek %48). En garanti bölümünün karışımıyla aynı.
        if (pz && pz.oran > 1) { oran = pz.oran; pp = 0.15 * pb + 0.85 * pz.pp; kaynak = pz.yak ? 'yaklasik' : 'betnano'; }
        else { if (ayar.yalnizBn) continue; oran = r2(0.93 / pb); pp = pb; kaynak = 'tahmini'; }
        // Bu sezon ana takımlar (ilk 3) piyasanın dediğinden sık kazandı: MS kazanır bahislerine sezon düzeltmesi
        if ((mac?.anaEv && K[i].ad === 'MS 1 ({ev})') || (mac?.anaDep && K[i].ad === 'MS 2 ({dep})')) pp = LD().sezonP(pp);
        if (pp < (ayar.minP ?? ESIK.secili)) continue;   // güven eşiği son olasılığa uygulanır
        if (ayar.duz) pp = duz(pp);
        if (oran < ayar.minOran || oran >= BN[BN.length - 1]) continue;
        const b = BN.findIndex((x, j) => oran >= x && oran < BN[j + 1]); if (b < 0) continue;
        const ver = Math.log(pp) / Math.log(oran);   // oran başına olasılık kaybı: 0'a yakın = verimli
        if (!en[b] || ver > en[b].ver) en[b] = { i, oran, p: pp, pBot: pb, kaynak, ver, ...(sonuc ? { o: sonuc[i] } : {}) };
    }
    return en.filter(Boolean);
}

// ---------- En iyi bahis seti (çok seçenekli sırt çantası) ----------
const hazirla = (maclar, adim = ADIM) => maclar.map(m => ({ ...m, aday: m.aday.map(a => ({ ...a, kb: Math.floor(Math.log(a.oran) / adim + 1e-9), lp: Math.log(a.p) })).filter(a => a.kb > 0) }))
    .filter(m => m.aday.length).sort((a, b) => a.t - b.t);
function ekle(dp, m, W, maxB, bHi, iz) {   // dp[c*W+b]: c maç, b oran dilimiyle en yüksek Σ log p
    const yeni = dp.slice(), sec = iz ? new Int8Array(dp.length) : null;
    for (let c = 0; c < maxB; c++) for (let b = 0; b <= bHi; b++) {
        const v = dp[c * W + b]; if (v === -Infinity) continue;
        for (let k = 0; k < m.aday.length; k++) {
            const a = m.aday[k], nb = b + a.kb; if (nb > bHi) continue;
            const j = (c + 1) * W + nb, nv = v + a.lp;
            if (nv > yeni[j]) { yeni[j] = nv; if (sec) sec[j] = k + 1; }
        }
    }
    if (iz) iz.push(sec);
    return yeni;
}
function secimBul(ms, bHi, maxB, bLo, bTam) {   // ms içinden oran dilimi [bLo,bHi] (ya da tam bTam) olan en olası set
    const W = bHi + 1, iz = [];
    let dp = new Float64Array((maxB + 1) * W).fill(-Infinity); dp[0] = 0;
    for (const m of ms) dp = ekle(dp, m, W, maxB, bHi, iz);
    let en = -Infinity, ec = -1, eb = -1;
    for (let c = 1; c <= maxB; c++) for (let b = bTam ?? bLo; b <= (bTam ?? bHi); b++) { const v = dp[c * W + b]; if (v > en) { en = v; ec = c; eb = b; } }
    if (ec < 0) return null;
    const out = []; let c = ec, b = eb;
    for (let n = ms.length - 1; n >= 0 && c > 0; n--) { const k = iz[n][c * W + b]; if (k > 0) { const a = ms[n].aday[k - 1]; out.push({ m: ms[n], a }); c--; b -= a.kb; } }
    return out.reverse();
}

// ---------- Merdiven ----------
function pencereler(maclar, stilKey) {
    const st = STIL[stilKey] || STIL.karisik;
    const ctx = { bLo: kovaUst(st.lo), bHi: kova(st.hi), bSon: kova(1.25), M: hazirla(maclar) };
    ctx.zaman = [...new Set(ctx.M.map(m => m.t))].sort((a, b) => a - b);
    const K = ctx.K = ctx.zaman.length, W = ctx.bHi + 1, poz = new Map(ctx.zaman.map((t, i) => [t, i]));
    ctx.grup = ctx.zaman.map(() => []); for (const m of ctx.M) ctx.grup[poz.get(m.t)].push(m);
    ctx.sonraki = ctx.zaman.map(t => { const k = ctx.zaman.findIndex(x => x >= t + MAC_SURESI + ARA); return k < 0 ? K : k; });
    ctx.Wn = [];
    for (let i = 0; i < K; i++) {
        ctx.Wn[i] = [];
        let dp = new Float64Array((MAX_BACAK + 1) * W).fill(-Infinity); dp[0] = 0;
        for (let j = i; j < K && ctx.zaman[j] - ctx.zaman[i] <= SPAN; j++) {
            for (const m of ctx.grup[j]) dp = ekle(dp, m, W, MAX_BACAK, ctx.bHi, null);
            const w = new Float64Array(W).fill(-Infinity);
            for (let c = 1; c <= MAX_BACAK; c++) for (let b = 0; b < W; b++) { const v = dp[c * W + b]; if (v > w[b]) w[b] = v; }
            ctx.Wn[i][j] = w;
        }
    }
    return ctx;
}
function dis(ctx, hedef) {   // F[i][a]: i. saatten başlayıp, a dilim birikmişken hedefe ulaşmanın en yüksek Σ log p'si
    const { K, Wn, sonraki, bLo, bHi, bSon } = ctx; if (!K) return null;
    const A = kovaUst(hedef);
    const F = Array.from({ length: K + 1 }, () => new Float64Array(A + 1).fill(-Infinity)), SEC = Array.from({ length: K }, () => new Int32Array(A + 1).fill(-1));
    for (let i = 0; i <= K; i++) F[i][A] = 0;
    for (let i = K - 1; i >= 0; i--) {
        const Fi = F[i], Fn = F[i + 1], Wi = Wn[i];
        for (let a = 0; a < A; a++) {
            let en = Fn[a], es = -1;
            for (let j = i; j < Wi.length; j++) {
                const w = Wi[j], Fx = F[sonraki[j]];
                for (let b = bSon; b <= bHi; b++) {
                    const v = w[b]; if (v === -Infinity) continue;
                    const na = a + b; if (b < bLo && na < A) continue;
                    const f = Fx[na >= A ? A : na]; if (f === -Infinity) continue;
                    if (v + f > en) { en = v + f; es = j * 1000 + b; }
                }
            }
            Fi[a] = en; SEC[i][a] = es;
        }
    }
    if (F[0][0] === -Infinity) return null;
    const adim = []; let i = 0, a = 0;
    while (i < K && a < A) {
        const s = SEC[i][a]; if (s < 0) { i++; continue; }
        const j = Math.floor(s / 1000), b = s % 1000, ms = [];
        for (let x = i; x <= j; x++) ms.push(...ctx.grup[x]);
        const bl = secimBul(ms, bHi, MAX_BACAK, 0, b); if (!bl) return null;
        adim.push(bl); a = Math.min(A, a + b); i = sonraki[j];
    }
    return adim;
}
function bacakCikti({ m, a }) {
    const K = PZ().KAT[a.i];
    return { id: m.id, t: m.t, lig: m.lig, kod: m.kod, mev: m.mev, mdep: m.mdep, ev: m.ev, dep: m.dep, sab: K.ad, kat: K.kat, bahis: PZ().ad(a.i, m.ev, m.dep),
        oran: a.oran, p: +a.p.toFixed(4), pBot: +a.pBot.toFixed(4), kaynak: a.kaynak, ...(a.o != null ? { o: a.o } : {}), ...(m.skor ? { skor: m.skor } : {}) };
}
function cikti(adimlar, hedef) {
    let kO = 1, kP = 1, bacakSay = 0;
    const basamak = adimlar.map((bl, n) => {
        bl.sort((x, y) => x.m.t - y.m.t);
        const o = bl.reduce((t, x) => t * x.a.oran, 1), p = bl.reduce((t, x) => t * x.a.p, 1);
        kO *= o; kP *= p; bacakSay += bl.length;
        return { no: n + 1, oran: r2(o), p, kumOran: r2(kO), kumP: kP, bas: bl[0].m.t, bit: Math.max(...bl.map(x => x.m.t)) + MAC_SURESI, bacak: bl.map(bacakCikti) };
    });
    const kilometre = [...new Set([10, 30, 100, 300, 1000, hedef])].filter(x => x <= kO * 1.0001).sort((a, b) => a - b)
        .map(x => { const s = basamak.find(b => b.kumOran >= x - 1e-9); return { x, p: s ? s.kumP : 0, basamak: s ? s.no : null }; });
    return { basamak, toplamOran: r2(kO), p: kP, adilP: 1 / kO, bacakSay, kilometre };
}
function kur(maclar, hedef, stilKey) {
    const ctx = pencereler(maclar, stilKey);
    let ad = dis(ctx, hedef), ulasilan = hedef;
    if (!ad) for (const x of [500, 300, 200, 100, 50, 30, 10, 5, 3]) if (x < hedef && (ad = dis(ctx, x))) { ulasilan = x; break; }
    return ad ? { ...cikti(ad, hedef), tam: ulasilan === hedef, ulasilan } : null;
}
function tekKupon(maclar, hedef, banko) {   // yazıcı: tek kupon, oran [hedef, hedef×1,3] (bankoda ×1,15)
    const adim = banko ? ADIM_BANKO : ADIM, kv = o => Math.floor(Math.log(o) / adim + 1e-9), kvU = o => Math.ceil(Math.log(o) / adim - 1e-9);
    const maxB = banko ? Math.min(40, Math.ceil(Math.log(hedef) / Math.log(1.04)) + 4) : hedef <= 5 ? 8 : hedef <= 30 ? 15 : 30;
    const bl = secimBul(hazirla(maclar, adim), kv(hedef * (banko ? 1.15 : 1.3)), maxB, kvU(hedef));
    if (!bl) return null;
    const c = cikti([bl], hedef), s = c.basamak[0];
    return { bacak: s.bacak, oran: s.oran, p: s.p, adilP: 1 / s.oran, bas: s.bas, bit: s.bit };
}

// ---------- Canlı maç havuzu ----------
function ayarAl(q) {
    // banko: yalnız Betnano'da gerçekten olan bahisler (tahmini oranlı kart/korner değil)
    const mp = parseFloat(q.minP), banko = q.banko === '1';
    return { minOran: banko ? 1.03 : Math.min(1.6, Math.max(1.05, parseFloat(q.minOran) || 1.15)), minP: banko ? (mp >= 0.8 && mp <= 0.95 ? mp : 0.85) : mp >= 0.5 && mp <= 0.9 ? mp : ESIK.secili,
        bant: banko ? BANT_BANKO : BANT, banko, anaFiltre: banko, yalnizBn: banko || q.yalnizBn === '1', haric: new Set(String(q.haric || '').split(',').filter(Boolean)), duz: q.duz !== '0' };
}
async function canliHavuz(bitis, ayar) {
    const P = PZ(); if (!P.D.son) { P.testEt(); return null; }
    await FK().hazir();
    let bn = [];
    try { bn = await KA().betnanoListe(25000); } catch (e) {}
    const simdi = Date.now(), gun = Math.min(7, Math.max(1, Math.ceil((bitis - simdi) / GUN))), out = [];
    for (const m of P.yaklasan(gun)) {
        if (m.t < simdi + 10 * DK || m.t > bitis || ayar.haric.has(m.id)) continue;
        const ana = { anaEv: LD().anaSira(m.kod, m.mev), anaDep: LD().anaSira(m.kod, m.mdep) };
        if (ayar.anaFiltre && !ana.anaEv && !ana.anaDep) continue;   // banko: orta sıra takımları yok
        const b = bn.length ? KA().bnBul({ ev: m.ev, dep: m.dep, t: m.t }) : null;
        const aday = adaySec(m.p, sab => piyasa(sab, b), ayar, null, ana);
        if (aday.length) out.push({ id: m.id, t: m.t, lig: m.lig, kod: m.kod, mev: m.mev, mdep: m.mdep, ev: m.ev, dep: m.dep, bn: !!b, ...ana, aday });
    }
    return { maclar: out, bnSay: bn.length };
}

// ---------- Kayıt ve sonuç takibi ----------
function kayitOku() { try { return JSON.parse(fs.readFileSync(KAYIT, 'utf8')); } catch (e) { return []; } }
function kayitYaz(l) { try { fs.mkdirSync(path.dirname(KAYIT), { recursive: true }); fs.writeFileSync(KAYIT, JSON.stringify(l.slice(-80))); } catch (e) { console.log('Merdiven kaydı yazılamadı:', e.message); } }
function kaydet(v, tur) {
    const l = kayitOku();
    l.push({ id: Date.now(), hafta: v.bitis, tarih: Date.now(), tur, hedef: v.hedef, stil: v.stil, toplamOran: v.plan.toplamOran, p: v.plan.p, basamak: v.plan.basamak });
    kayitYaz(l);
}
function sonucBul(b) {
    const P = PZ(), i = P.KAT.findIndex(k => k.ad === b.sab); if (i < 0) return 'bilinmiyor';
    const K = P.KAT[i], simdi = Date.now();
    if (b.t > simdi) return 'bekliyor';
    const r = (TH().D.maclar[b.kod] || []).find(x => x.h === b.mev && x.a === b.mdep && Math.abs(x.t - b.t) < 1.6 * GUN);
    if (r) { const s = P.sonuc(K, r); if (s >= 0) return s ? 'tuttu' : 'yatti'; }
    if (b.t + MAC_SURESI > simdi) return 'oynaniyor';
    const f = FK().tumMaclar().find(x => String(x.g.id) === String(b.id));
    if (f && f.g.info?.current_game_state === 'finished' && K.tur === 'gol' && !K.yari) return P.sonuc(K, { fh: +f.g.info.score1, fa: +f.g.info.score2 }) ? 'tuttu' : 'yatti';
    return 'sonuc-bekleniyor';   // korner/kart: football-data dosyası güncellenince
}
function durumlu(k) {
    let devam = true, ulasilan = 1, kirildi = null;
    const basamak = k.basamak.map(s => {
        const bacak = s.bacak.map(b => ({ ...b, durum: sonucBul(b) }));
        const d = bacak.some(b => b.durum === 'yatti') ? 'yatti' : bacak.every(b => b.durum === 'tuttu') ? 'tuttu'
            : bacak.some(b => b.durum !== 'bekliyor') ? 'oynaniyor' : 'bekliyor';
        if (devam && d === 'tuttu') ulasilan *= s.oran; else devam = false;
        if (d === 'yatti' && !kirildi) kirildi = s.no;
        return { ...s, bacak, durum: d };
    });
    return { ...k, basamak, kirildi, ulasilan: r2(ulasilan) };
}
function buHaftaKayit() {
    const h = haftaSonu(), l = kayitOku().filter(k => k.hafta === h);
    return l.length ? durumlu(l[l.length - 1]) : null;
}

// ---------- API: merdiven ----------
const PC = new Map();
async function merdiven(q) {
    const hedef = Math.min(100000, Math.max(5, parseFloat(q.hedef) || 1000)), stil = STIL[q.stil] ? q.stil : 'karisik', gun = ['hafta', '7'].includes(q.gun) ? q.gun : 'hafta';
    const ayar = ayarAl(q), bitis = bitisAl(gun), key = JSON.stringify([hedef, stil, gun, ayar.minOran, ayar.minP, ayar.yalnizBn]);
    const c = PC.get(key);
    if (c && q.yeni !== '1' && Date.now() - c.t < 10 * 60e3) return { ...c.v, kayit: buHaftaKayit() };
    const H = await canliHavuz(bitis, ayar); if (!H) return { hazirlaniyor: true };
    const plan = kur(H.maclar, hedef, stil);
    const v = { guncel: Date.now(), bitis, hedef, stil, stilAd: STIL[stil].ad, gun, minOran: ayar.minOran, minP: ayar.minP, esik: esikBilgi(), yalnizBn: ayar.yalnizBn, macSay: H.maclar.length,
        bnSay: H.maclar.filter(m => m.bn).length, betnanoAcik: H.bnSay > 0, duzeltme: duzBilgi(), plan };
    PC.set(key, { t: Date.now(), v, q: { ...q } });
    if (plan && plan.tam && hedef === 1000 && stil === 'karisik' && gun === 'hafta' && !q.minP && !kayitOku().some(k => k.hafta === haftaSonu())) kaydet(v, 'otomatik');
    return { ...v, kayit: buHaftaKayit() };
}

// ---------- API: yazıcı ----------
async function yazici(q) {
    if (q.mod === 'basamak') {
        let k = buHaftaKayit();
        if (!k) { const v = await merdiven({ hedef: 1000 }); if (v.hazirlaniyor) return v; k = buHaftaKayit(); if (!k && v.plan) k = durumlu({ hedef: 1000, basamak: v.plan.basamak, tur: 'plan' }); }
        if (!k) return { hata: 'Bu hafta 1000 oran merdiveni kurulamadı.' };
        if (k.kirildi) return { hata: `Bu haftanın merdiveni ${k.kirildi}. basamakta yattı. "1000 Merdiven" sekmesinden kalan maçlarla yenisini kurabilirsin.`, kayit: k };
        const s = k.basamak.find(s => s.durum === 'bekliyor' && s.bas > Date.now());
        if (!s) return { hata: 'Merdivende oynanacak basamak kalmadı.', kayit: k };
        const once = k.basamak.filter(x => x.no < s.no), kO = once.reduce((t, x) => t * x.oran, 1);
        return { guncel: Date.now(), mod: 'basamak', baslik: `1000 MERDİVEN · ${s.no}/${k.basamak.length}. BASAMAK`, hedefYazi: `Basamak ${s.no}: ${s.oran.toFixed(2)} oran · buraya kadar ${s.kumOran.toLocaleString('tr-TR')} oran`,
            kupon: { bacak: s.bacak, oran: s.oran, p: s.p, adilP: 1 / s.oran, bas: s.bas, bit: s.bit }, merdiven: { basamak: s.no, toplam: k.basamak.length, oncekiOran: r2(kO), kumOran: s.kumOran, kumP: s.kumP, hedef: k.hedef } };
    }
    if (q.mod === 'liderler') {
        const tur = LD().TURLER[q.tur] ? q.tur : 'en3', B = await LD().buHafta(); if (!B) return { hazirlaniyor: true };
        const k = B.kuponlar[tur]; if (!k) return { hata: 'Bu hafta (Salı\'ya kadar) 10 ana ligin liderlerinden oynanacak maç kalmadı.' };
        const oz = LD().gecmisOzet().turler.find(x => x.tur === tur);
        return { guncel: Date.now(), mod: 'liderler', baslik: `👑 LİDERLER · ${LD().TURLER[tur].toLocaleUpperCase('tr-TR')}`, kupon: { ...k, adilP: 1 / k.oran },
            sezon: oz ? { hafta: oz.hafta, tuttu: oz.tuttu, tahmin: oz.tahmin, gercek: oz.gercek, medyanOran: oz.medyanOran } : null };
    }
    const hedef = Math.min(1000, Math.max(1.3, parseFloat(q.hedef) || 3)), gun = ['bugun', 'yarin', 'hafta', '7'].includes(q.gun) ? q.gun : 'hafta';
    const ayar = ayarAl(q), H = await canliHavuz(bitisAl(gun), ayar); if (!H) return { hazirlaniyor: true };
    if (ayar.banko && !H.maclar.length && H.bnSay) return { hata: 'Banko modunda yalnız ana takımlar (10 ana ligin ilk 3\'ü) oynanıyor; bu aralıkta onların lehine %85+ Betnano bankosu yok. Günü "Bu hafta" yap.' };
    if (ayar.yalnizBn && !H.bnSay) return { hata: 'Betnano oranları henüz gelmedi (servis uyanıyor olabilir). 20-30 saniye sonra tekrar "Kupon ver"e bas.' };
    let kupon = tekKupon(H.maclar, hedef, ayar.banko), not = '';
    if (!kupon && ayar.banko) for (const h of [1.9, 1.8, 1.7, 1.6, 1.5, 1.45, 1.4, 1.35, 1.3, 1.25, 1.2, 1.15, 1.1]) if (h < hedef && (kupon = tekKupon(H.maclar, h, true))) { not = `Ana takımların bankolarıyla bu aralıkta ${hedef.toLocaleString('tr-TR')} oran çıkmıyor; en büyük banko kupon ${kupon.oran.toFixed(2).replace('.', ',')} oran.`; break; }
    if (!kupon) return { hata: !H.maclar.length ? (ayar.banko ? 'Bu zaman aralığında banko (bot %85+, oran 1,03+) bahis yok.' : 'Bu zaman aralığında botun analiz ettiği maç yok.')
        : ayar.banko ? `Banko modunda bu aralıkta ${hedef.toLocaleString('tr-TR')} orana yetecek kadar Betnano bankosu yok (en fazla 40 maç). Hedefi düşür ya da günü "Bu hafta" yap.`
        : `Bu zaman aralığında ${hedef.toLocaleString('tr-TR')} orana ulaşan kupon kurulamadı. Günü "Bu hafta" yap ya da oranı düşür.`, macSay: H.maclar.length };
    return { guncel: Date.now(), mod: 'hedef', banko: ayar.banko, not, baslik: ayar.banko ? `BANKO KUPON · ANA TAKIMLAR${not ? '' : ` · ${hedef.toLocaleString('tr-TR')} ORAN`}` : `HAZIR KUPON · ${hedef.toLocaleString('tr-TR')} ORAN HEDEF`, hedefYazi: `Hedef ${hedef.toLocaleString('tr-TR')} oran`, gun, macSay: H.maclar.length,
        bnSay: H.maclar.filter(m => m.bn).length, duzeltme: duzBilgi(), minP: ayar.minP, esik: esikBilgi(), kupon };
}

// ---------- Geçmiş test ----------
// Bu sezonun her hafta sonu (Cuma–Pazartesi): olasılıklar Bot Tahmin'in kendi kendini testinden (her maç yalnız önceki
// maçlarla tahmin edildi), oranlar football-data maç öncesi ortalaması ya da botun adil oranının %7 altı.
function haftaHavuzu(minP, banko) {
    const P = PZ(), ayar = { minOran: banko ? 1.03 : 1.15, minP, bant: banko ? BANT_BANKO : BANT, yalnizBn: !!banko, duz: false }, hafta = new Map(), LA = TH().LIG_AD;
    for (const m of P.D.mac) {
        const r = m.r, t = r.ko || r.t, k = cumaBaslangic(t);
        if (t >= k + 4 * GUN) continue;   // Salı–Perşembe maçları sayılmaz
        const aday = adaySec(m.p, sab => gecmisPiyasa(sab, r.od), ayar, m.o);
        if (!aday.length) continue;
        if (!hafta.has(k)) hafta.set(k, []);
        hafta.get(k).push({ id: `${r.kod}|${r.h}|${r.a}|${r.t}`, t, lig: LA[r.kod], kod: r.kod, mev: r.h, mdep: r.a, ev: r.h, dep: r.a, skor: `${r.fh}-${r.fa}`, aday });
    }
    return [...hafta.entries()].filter(([k, l]) => k + 4 * GUN < Date.now() && l.length >= 12).sort((a, b) => a[0] - b[0]);
}
const MIL = [10, 30, 100, 1000];
async function degerlendir(H, stil, detay) {
    const A = { hafta: 0, tam: 0, basamakT: 0, bacakT: 0, adim: { n: 0, p: 0, t: 0 }, bacak: { n: 0, p: 0, t: 0 }, kil: MIL.map(x => ({ x, beklenen: 0, gercek: 0 })), ulasilan: [], ps: [], hits: [], haftalar: [] };
    for (const [k, hv] of H) {
        const pl = kur(hv, 1000, stil); if (!pl) continue;
        A.hafta++; A.tam += pl.tam; A.basamakT += pl.basamak.length; A.bacakT += pl.bacakSay;
        let devam = true, ulas = 1, kopan = null;
        for (const st of pl.basamak) {
            const tut = st.bacak.every(b => b.o === 1);
            A.adim.n++; A.adim.p += st.p; A.adim.t += tut;
            for (const b of st.bacak) { A.bacak.n++; A.bacak.p += b.p; A.bacak.t += b.o; A.ps.push(b.p); A.hits.push(b.o); }
            if (devam && tut) ulas *= st.oran; else { if (devam) kopan = st.no; devam = false; }
        }
        A.ulasilan.push(ulas);
        for (const z of A.kil) { const st = pl.basamak.find(b => b.kumOran >= z.x - 1e-9); if (st) z.beklenen += st.kumP; if (ulas >= z.x - 1e-9) z.gercek++; }
        if (detay) A.haftalar.push({ hafta: k, mac: hv.length, basamak: pl.basamak.length, bacak: pl.bacakSay, toplamOran: pl.toplamOran, tam: pl.tam, p: pl.p, ulasilan: r2(ulas), kopan,
            adimlar: pl.basamak.map(b => ({ no: b.no, oran: b.oran, p: +b.p.toFixed(4), tuttu: b.bacak.every(x => x.o === 1), bacak: b.bacak.map(x => ({ t: x.t, lig: x.lig, ev: x.ev, dep: x.dep, bahis: x.bahis, oran: x.oran, p: x.p, kaynak: x.kaynak, o: x.o, skor: x.skor })) })) });
        await bekle();   // sunucu bu sırada başka isteklere cevap verebilsin
    }
    return A;
}
let TEST = { v: null, son: 0, calisiyor: false };
async function gecmisTest(zorla) {
    const P = PZ(); if (!P.D.son) { P.testEt(); return { hazirlaniyor: true }; }
    if (TEST.v && TEST.son === P.D.son && !zorla) return TEST.v;
    if (TEST.calisiyor) return { hazirlaniyor: true };
    TEST.calisiyor = true;
    const bas = Date.now();
    try {
        const yz = (x, n) => n ? +(x / n * 100).toFixed(1) : null, med = l => { const s = l.slice().sort((a, b) => a - b); return s.length ? r2(s[Math.floor(s.length / 2)]) : null; };
        // 1) Güven eşiği: her eşikte "Bot seçsin" merdiveni; söylediği ile tutan arasındaki fark ≤ 2 puan olan en düşük eşik
        const tablo = [];
        for (const e of ESIKLER) {
            const A = await degerlendir(haftaHavuzu(e), 'karisik');
            tablo.push({ minP: e, hafta: A.hafta, tam: A.tam, bacak: A.bacak.n, tahmin: yz(A.bacak.p, A.bacak.n), gercek: yz(A.bacak.t, A.bacak.n), adimTahmin: yz(A.adim.p, A.adim.n), adimGercek: yz(A.adim.t, A.adim.n), ortBacak: A.hafta ? +(A.bacakT / A.hafta).toFixed(1) : null });
        }
        const uygun = tablo.find(x => x.bacak >= 150 && x.tam >= x.hafta * 0.5 && x.tahmin - x.gercek <= 2);
        Object.assign(ESIK, { secili: uygun ? uygun.minP : 0.78, oto: !!uygun, tablo });
        // 2) Seçilen eşikte basamak tipleri ve yazıcı
        const H = haftaHavuzu(ESIK.secili), S = {};
        for (const s of Object.keys(STIL)) S[s] = await degerlendir(H, s, s === 'karisik');
        const YZ = [2, 3, 5].map(h => ({ hedef: h, n: 0, p: 0, t: 0, oran: 0, mac: 0 })), YB = [2, 3].map(h => ({ hedef: h, banko: true, n: 0, p: 0, t: 0, oran: 0, mac: 0 }));
        const yzEkle = (z, c) => { if (!c) return; z.n++; z.p += c.p; z.t += c.bacak.every(b => b.o === 1); z.oran += c.oran; z.mac += c.bacak.length; };
        for (const [, hv] of H) for (const z of YZ) yzEkle(z, tekKupon(hv, z.hedef));
        await bekle();
        for (const [, hv] of haftaHavuzu(0.85, true)) { for (const z of YB) yzEkle(z, tekKupon(hv, z.hedef, true)); await bekle(); }
        duzeltmeHesapla(S.karisik.ps, S.karisik.hits.reduce((a, b) => a + b, 0));
        TEST.v = {
            guncel: Date.now(), sure: Date.now() - bas, haftaSay: H.length, ilk: H.length ? H[0][0] : null, son: H.length ? H[H.length - 1][0] : null, esik: esikBilgi(),
            varsayim: 'Bahisler ve olasılıklar Bot Tahmin\'in kendi kendini testinden (her maç yalnız önceki maçlarla tahmin edildi). Oran: maç sonucu ve 2,5 alt/üst için football-data maç öncesi ortalama oranı, diğer bahisler için botun adil oranının %7 altı (geçmiş Betnano oranı yok). Hafta = Cuma–Pazartesi.',
            stiller: Object.entries(S).map(([s, A]) => ({ stil: s, ad: STIL[s].ad, hafta: A.hafta, tam: A.tam, ortBasamak: A.hafta ? +(A.basamakT / A.hafta).toFixed(1) : null, ortBacak: A.hafta ? +(A.bacakT / A.hafta).toFixed(1) : null,
                adim: { n: A.adim.n, tahmin: yz(A.adim.p, A.adim.n), gercek: yz(A.adim.t, A.adim.n) }, bacak: { n: A.bacak.n, tahmin: yz(A.bacak.p, A.bacak.n), gercek: yz(A.bacak.t, A.bacak.n) },
                kilometre: A.kil.map(z => ({ x: z.x, beklenen: +z.beklenen.toFixed(2), gercek: z.gercek })), medyanUlasilan: med(A.ulasilan) })),
            yazici: [...YZ, ...YB].map(z => ({ hedef: z.hedef, banko: !!z.banko, n: z.n, ortOran: z.n ? r2(z.oran / z.n) : null, ortMac: z.n ? +(z.mac / z.n).toFixed(1) : null, tahmin: yz(z.p, z.n), gercek: yz(z.t, z.n) })),
            duzeltme: duzBilgi(), haftalar: S.karisik.haftalar.reverse(),
        };
        TEST.son = P.D.son; PC.clear();
        console.log(`🪜 Merdiven testi: ${H.length} hafta, güven eşiği %${Math.round(ESIK.secili * 100)}${ESIK.oto ? ' (otomatik)' : ''}, ${((Date.now() - bas) / 1000).toFixed(1)} sn` + (DUZ.n ? `; seçilen bahislerde bot %${(DUZ.tahmin * 100).toFixed(1)} dedi, %${(DUZ.gercek * 100).toFixed(1)} tuttu` : ''));
        return TEST.v;
    } catch (e) { console.log('Merdiven testi hatası:', e.stack || e.message); return { hata: e.message }; }
    finally { TEST.calisiyor = false; }
}
function arkaPlan() { const P = PZ(); if (P.D.son && TEST.son !== P.D.son && !TEST.calisiyor) gecmisTest(false); }

// ---------- Express ----------
module.exports = function merdivenModul(app) {
    const sar = f => async (req, res) => { try { res.json(await f(req)); } catch (e) { console.log('Merdiven:', e.stack || e.message); res.status(500).json({ hata: e.message }); } };
    app.get('/yazici-ui.js', (req, res) => res.sendFile(path.join(__dirname, 'yazici-ui.js')));
    app.get('/api/yazici', sar(req => yazici(req.query)));
    app.get('/api/merdiven', sar(req => merdiven(req.query)));
    app.get('/api/merdiven/test', sar(req => gecmisTest(req.query.zorla === '1')));
    app.get('/api/merdiven/gecmis', sar(() => kayitOku().slice().reverse().map(durumlu)));
    app.post('/api/merdiven/kaydet', express.json({ limit: '50kb' }), sar(async req => {
        const v = await merdiven({ ...(req.body || {}) });
        if (!v.plan) return { hata: v.hazirlaniyor ? 'Bot hazırlanıyor, biraz sonra tekrar dene.' : 'Kaydedilecek merdiven yok.' };
        kaydet(v, 'kullanici'); return { tamam: true, kayit: buHaftaKayit() };
    }));
    setInterval(arkaPlan, 60e3).unref();
    setTimeout(arkaPlan, 20e3).unref();
};
module.exports._test = { kur, tekKupon, pencereler, dis, adaySec, piyasa, gecmisPiyasa, gecmisTest, haftaHavuzu, degerlendir, canliHavuz, yazici, merdiven, sonucBul, durumlu, STIL, DUZ, ESIK, haftaSonu, cumaBaslangic };
