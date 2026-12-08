// =====================================================================
//  AVRUPA KUPALARI — Şampiyonlar Ligi, Avrupa Ligi, Konferans Ligi
//  Takımlar farklı liglerden geldiği için lig içi model kullanılamaz.
//  Burada tek bir ortak model kurulur: iç lig + Avrupa maçları birlikte;
//  her takımın hücum/savunma gücü + ligin gücü (ligler arası fark Avrupa
//  maçlarından ölçülür). Kaynak: ESPN (takım kimliği her turnuvada aynı).
//  Yalnızca gol bahisleri üretilir (kart/korner için veri yok/yetersiz).
// =====================================================================
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const KUPA = { 'uefa.champions': 'Şampiyonlar Ligi', 'uefa.europa': 'Avrupa Ligi', 'uefa.europa.conf': 'Konferans Ligi' };
const ELEME = ['uefa.champions_qual', 'uefa.europa_qual', 'uefa.europa.conf_qual'];
const LIGLER = ['eng.1', 'eng.2', 'esp.1', 'esp.2', 'ger.1', 'ger.2', 'ita.1', 'ita.2', 'fra.1', 'fra.2', 'ned.1', 'por.1', 'bel.1', 'tur.1', 'sco.1', 'gre.1', 'aut.1', 'den.1', 'nor.1', 'swe.1', 'sui.1', 'cyp.1', 'isr.1', 'rou.1', 'rus.1'];
const AY = {
    yariOmur: 270,   // gün: bu kadar önceki maç yarı ağırlıkta
    buzTakim: 4,     // az maçlı takım lig seviyesine çekilir
    buzLig: 2,       // lig gücü ortalamaya çekilir
    sut: 0.5,        // gol gücünde isabetli şutun payı
    olcek: 1.0,      // gol beklentisi genel düzeltmesi
    minMac: 15,      // takımın modelde en az bu kadar maçı olmalı
    iyPay: 0.44,     // gollerin ilk yarıya düşen payı
};
const ONBELLEK = path.join(__dirname, 'veri', 'avrupa-onbellek.json');
const D = { maclar: [], fikstur: [], son: 0, hata: '', yukleniyor: null };

function olayOku(e, lig) {
    const c = e.competitions?.[0]; if (!c) return null;
    const H = c.competitors.find(x => x.homeAway === 'home'), A = c.competitors.find(x => x.homeAway === 'away');
    if (!H?.team?.id || !A?.team?.id) return null;
    const st = e.status?.type || {};
    const sut = x => { const s = (x.statistics || []).find(s => s.name === 'shotsOnTarget'); return s ? +s.displayValue : null; };
    const sh = sut(H), sa = sut(A);
    return {
        id: 'u' + e.id, lig, t: new Date(e.date).getTime(), h: String(H.team.id), a: String(A.team.id), hAd: H.team.displayName, aAd: A.team.displayName,
        // uzatma/penaltıya giden maçların skoru 90 dakikayı göstermez → modele ve teste alınmaz
        bitti: st.name === 'STATUS_FULL_TIME', basladi: st.state !== 'pre',
        fh: +H.score, fa: +A.score, sh: sh || sa ? sh : null, sa: sh || sa ? sa : null,
    };
}
async function cek(lig, tarih) {
    const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/soccer/${lig}/scoreboard?dates=${tarih}&limit=1000`, { signal: AbortSignal.timeout(30000) });
    if (r.status === 400 || r.status === 404) return [];     // ESPN'de olmayan lig
    if (!r.ok) throw new Error(`${lig} HTTP ${r.status}`);
    return ((await r.json()).events || []).map(e => olayOku(e, lig)).filter(Boolean);
}
async function yukle() {
    const yil = new Date().getUTCFullYear();
    let onb = {};
    try { onb = JSON.parse(fs.readFileSync(ONBELLEK, 'utf8')); } catch (e) {}
    // Yerel önbellek yoksa (ör. Render'da ilk açılış) depodaki tohum veriyle başla; ESPN erişilebilirse güncellenir
    if (!Object.keys(onb).length) try { onb = JSON.parse(zlib.gunzipSync(fs.readFileSync(TOHUM)).toString('utf8')); } catch (e) {}
    const isler = [];
    for (const lig of [...LIGLER, ...Object.keys(KUPA), ...ELEME]) for (const y of [yil - 2, yil - 1, yil]) isler.push({ lig, y, k: `${lig}|${y}` });
    let hata = 0;
    for (let i = 0; i < isler.length; i += 6) {
        await Promise.all(isler.slice(i, i + 6).map(async ({ lig, y, k }) => {
            if (y < yil && onb[k]?.length) return;           // bitmiş yıl değişmez
            try { onb[k] = (await cek(lig, y)).filter(m => m.bitti); } catch (e) { hata++; }
        }));
    }
    const maclar = isler.flatMap(x => onb[x.k] || []).sort((a, b) => a.t - b.t);
    // Fikstür: kupaların bu ayı ve gelecek ayı
    const ay = t => { const d = new Date(t); return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };
    const aylar = [...new Set([ay(Date.now()), ay(Date.now() + 14 * 864e5)])];
    const fikstur = [];
    for (const lig of Object.keys(KUPA)) for (const a of aylar) {
        try { fikstur.push(...(await cek(lig, a)).filter(m => !m.basladi)); } catch (e) { hata++; }
    }
    // ESPN'e ulaşılamazsa fikstürü kendi "Tüm Maçlar Canlı" (Betnano) servisimizden al
    if (!fikstur.length) try { fikstur.push(...await betnanoFikstur(onb)); D.kaynak = 'Betnano'; } catch (e) { hata++; D.betnanoHata = e.message; }
    else D.kaynak = 'ESPN';
    if (maclar.length) {
        D.maclar = maclar; D.fikstur = fikstur; D.son = Date.now(); D.model = null;
        try { fs.mkdirSync(path.dirname(ONBELLEK), { recursive: true }); fs.writeFileSync(ONBELLEK, JSON.stringify(onb)); } catch (e) {}
    }
    D.hata = hata ? `${hata} istek başarısız` : '';
}
// ---------- Betnano fikstürü → ESPN takım kimliği (yalnızca aynı kupadaki bu sezonun takımları arasında eşleştirilir) ----------
const TOHUM = path.join(__dirname, 'avrupa-tohum.json.gz');
const CANLI_SITE = (process.env.TUM_MACLAR_SITE || 'https://tum-maclar-canli.onrender.com/').replace(/\/?$/, '/');
const BETNANO_KUPA = { 566: 'uefa.champions', 1861: 'uefa.europa', 18278410: 'uefa.europa.conf' };
const GENEL = new Set(['fc', 'cf', 'sc', 'ac', 'afc', 'sk', 'fk', 'club', 'de', 'the', 'cd', 'sv', 'as', 'ssc', 'rc', 'bk', 'if', 'nk', 'kv', 'krc', 'calcio', 'pfk', 'kf', 'gnk', 'rsc', 'sl', 'scu', 'osc', 'tc', 'royale', 'f', 'c']);
const TURKCE_AD = { marsilya: 'marseille', kopenhag: 'copenhagen', sofya: 'sofia', prag: 'prague', tiflis: 'tbilisi', 'inter milan': 'internazionale',
    'crvena zvezda': 'red star belgrade', 'olympique lyonnais': 'lyon', ferencvarosi: 'ferencvaros', 'red bull salzburg': 'salzburg', aarhus: 'agf', atina: 'athens', belgrad: 'belgrade', varsova: 'warsaw' };
function adParca(s) {
    s = String(s).toLowerCase().replace(/æ/g, 'ae').replace(/ø/g, 'o').replace(/å/g, 'a').replace(/ı/g, 'i').replace(/'/g, '');
    s = s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
    for (const [a, b] of Object.entries(TURKCE_AD)) s = s.replace(new RegExp('\\b' + a + '\\b', 'g'), b);
    return new Set(s.split(/[^a-z0-9]+/).filter(t => t && !GENEL.has(t) && !/^\d+$/.test(t)));
}
async function betnanoFikstur(onb) {
    const r = await fetch(`${CANLI_SITE}api/canli/maclar?mod=hepsi&bitis=${Date.now() + 14 * 864e5}`, { signal: AbortSignal.timeout(70000) });
    if (!r.ok) throw new Error('Betnano servisi HTTP ' + r.status);
    const liste = await r.json(), out = [];
    const sezonBas = Date.UTC(new Date().getUTCFullYear() - (new Date().getUTCMonth() < 6 ? 1 : 0), 6, 1);
    const adaylar = {};
    for (const kupa of Object.keys(KUPA)) {
        const ad = new Map();
        for (const [k, l] of Object.entries(onb)) if (k.startsWith(kupa + '|')) for (const m of l) if (m.t >= sezonBas) { ad.set(m.h, m.hAd); ad.set(m.a, m.aAd); }
        adaylar[kupa] = [...ad].map(([id, a]) => ({ id, a, p: adParca(a) }));
    }
    const bul = (kupa, ad) => {
        const t = adParca(ad); if (!t.size) return null;
        const sk = adaylar[kupa].map(x => ({ x, s: x.p.size ? [...t].filter(k => x.p.has(k)).length / Math.min(t.size, x.p.size) : 0 })).sort((a, b) => b.s - a.s);
        return sk[0] && sk[0].s >= 0.5 && !(sk[1] && sk[1].s === sk[0].s) ? sk[0].x : null;   // emin değilse eşleştirme yok
    };
    for (const m of Array.isArray(liste) ? liste : []) {
        const kupa = BETNANO_KUPA[m.ligId]; if (!kupa || m.canli || m.baslama < Date.now()) continue;
        const e = bul(kupa, m.ev), d = bul(kupa, m.dep); if (!e || !d || e.id === d.id) continue;
        out.push({ id: 'u' + m.id, lig: kupa, t: m.baslama, h: e.id, a: d.id, hAd: e.a, aAd: d.a, bitti: false, basladi: false });
    }
    if (!out.length) throw new Error('Betnano servisinden Avrupa maçı gelmedi');
    return out;
}
// ESPN'e ulaşılamadığında her istekte tekrar denemesin (30 dk bekle)
function hazir() {
    if (!D.son && D.denendi && Date.now() - D.denendi < 30 * 60e3) return Promise.resolve();
    if (!D.yukleniyor && !D.son) D.denendi = Date.now();
    if (!D.yukleniyor && Date.now() - D.son > 3 * 3600e3) D.yukleniyor = yukle().catch(e => { D.hata = e.message; }).finally(() => { D.yukleniyor = null; });
    return D.son ? Promise.resolve() : D.yukleniyor || Promise.resolve();
}

// ---------- Ortak güç modeli (zaman ağırlıklı, cezalı Poisson) ----------
function kur(maclar, t, ayar = AY) {
    const L = Math.LN2 / (ayar.yariOmur * 864e5);
    const veri = maclar.filter(m => m.t < t && t - m.t < 900 * 864e5);
    // takımın ligi: en son oynadığı iç lig
    const ligi = new Map();
    const icLig = new Set(LIGLER);
    for (const m of veri) if (icLig.has(m.lig)) { const l = m.lig.replace(/\.2$/, '.1_2'); ligi.set(m.h, l); ligi.set(m.a, l); }
    const tId = new Map(), lId = new Map(), cId = new Map();
    const no = (map, k) => { let v = map.get(k); if (v == null) map.set(k, v = map.size); return v; };
    const n = veri.length, H = new Int32Array(n), A = new Int32Array(n), C = new Int32Array(n);
    const W = new Float64Array(n), YH = new Float64Array(n), YA = new Float64Array(n);
    let gol = 0, sut = 0;
    for (const m of veri) if (m.sh != null) { gol += m.fh + m.fa; sut += m.sh + m.sa; }
    const cevir = sut ? gol / sut : 0.31;
    const takimLig = [], say = [];
    veri.forEach((m, i) => {
        H[i] = no(tId, m.h); A[i] = no(tId, m.a); C[i] = no(cId, m.lig); W[i] = Math.exp(-L * (t - m.t));
        for (const [id, k] of [[m.h, H[i]], [m.a, A[i]]]) { takimLig[k] = no(lId, ligi.get(id) || 'diger'); say[k] = (say[k] || 0) + 1; }
        const s = m.sh != null ? ayar.sut : 0;
        YH[i] = (1 - s) * m.fh + s * cevir * (m.sh || 0); YA[i] = (1 - s) * m.fa + s * cevir * (m.sa || 0);
    });
    const nt = tId.size, nl = lId.size, nc = cId.size;
    const atk = new Float64Array(nt), def = new Float64Array(nt), latk = new Float64Array(nl), ldef = new Float64Array(nl), mu = new Float64Array(nc).fill(0.2);
    let ev = 0.12;
    const lh = new Float64Array(n), la = new Float64Array(n);
    const hesapla = () => { for (let i = 0; i < n; i++) {
        const h = H[i], a = A[i];
        lh[i] = Math.exp(mu[C[i]] + ev + atk[h] + latk[takimLig[h]] - def[a] - ldef[takimLig[a]]);
        la[i] = Math.exp(mu[C[i]] + atk[a] + latk[takimLig[a]] - def[h] - ldef[takimLig[h]]);
    } };
    // her adımda bir parametre grubu için sönümlü Newton güncellemesi
    const adim = (P, buz, idxH, idxA, isaret) => {
        hesapla();
        const g = new Float64Array(P.length), q = new Float64Array(P.length);
        for (let i = 0; i < n; i++) {
            const kh = idxH(i), ka = idxA(i), w = W[i];
            if (kh != null) { g[kh] += isaret * w * (YH[i] - lh[i]); q[kh] += w * lh[i]; }
            if (ka != null) { g[ka] += isaret * w * (YA[i] - la[i]); q[ka] += w * la[i]; }
        }
        for (let k = 0; k < P.length; k++) P[k] += 0.7 * Math.max(-0.5, Math.min(0.5, (g[k] - buz * P[k]) / (q[k] + buz + 1e-9)));
    };
    for (let tur = 0; tur < 40; tur++) {
        adim(mu, 0.01, i => C[i], i => C[i], 1);
        adim(atk, ayar.buzTakim, i => H[i], i => A[i], 1);
        adim(def, ayar.buzTakim, i => A[i], i => H[i], -1);   // ev golü dep savunmasını, dep golü ev savunmasını ölçer
        // lig gücü yalnızca farklı liglerin karşılaştığı maçlardan ölçülebilir
        const farkli = i => takimLig[H[i]] !== takimLig[A[i]];
        adim(latk, ayar.buzLig, i => farkli(i) ? takimLig[H[i]] : null, i => farkli(i) ? takimLig[A[i]] : null, 1);
        adim(ldef, ayar.buzLig, i => farkli(i) ? takimLig[A[i]] : null, i => farkli(i) ? takimLig[H[i]] : null, -1);
        hesapla(); let gh = 0, qh = 0;
        for (let i = 0; i < n; i++) { gh += W[i] * (YH[i] - lh[i]); qh += W[i] * lh[i]; }
        ev += 0.7 * gh / (qh + 1e-9);
    }
    const ligAdi = [...lId.keys()];
    return {
        tahmin(h, a, kupa) {
            const i = tId.get(h), j = tId.get(a), c = cId.get(kupa);
            if (i == null || j == null || c == null || say[i] < ayar.minMac || say[j] < ayar.minMac) return null;
            // iç lig verisi olmayan takım yalnızca birkaç Avrupa maçından tahmin edilemez
            if (ligAdi[takimLig[i]] === 'diger' || ligAdi[takimLig[j]] === 'diger') return null;
            const x = ayar.olcek * Math.exp(mu[c] + ev + atk[i] + latk[takimLig[i]] - def[j] - ldef[takimLig[j]]);
            const y = ayar.olcek * Math.exp(mu[c] + atk[j] + latk[takimLig[j]] - def[i] - ldef[takimLig[i]]);
            return { l1e: x * ayar.iyPay, l2e: x * (1 - ayar.iyPay), l1d: y * ayar.iyPay, l2d: y * (1 - ayar.iyPay), ye: 2, yd: 2, ce: 5, cd: 4, phiY: 1.2, phiC: 1.2, macE: say[i], macD: say[j] };
        },
    };
}

// Önümüzdeki Avrupa kupası maçları: model yalnızca bir kez kurulur (veri yenilenene kadar)
function maclar(bitis) {
    if (!D.son) return [];
    const simdi = Date.now();
    D.model = D.model || kur(D.maclar, simdi);
    const out = [];
    for (const f of D.fikstur) {
        if (f.t < simdi + 10 * 60e3 || (bitis && f.t > bitis)) continue;
        const m = D.model.tahmin(f.h, f.a, f.lig);
        out.push({ id: f.id, ev: f.hAd, dep: f.aAd, kupa: f.lig, lig: KUPA[f.lig], baslama: f.t, m });
    }
    return out;
}

module.exports = { hazir, maclar, kur, KUPA, AY, _test: { D, yukle } };
