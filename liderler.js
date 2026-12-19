// =====================================================================
//  LİDERLER VE ANA TAKIMLAR (19 Aralık 2026)
//  10 ana lig: Premier Lig, La Liga, Serie A, Bundesliga, Ligue 1, Süper Lig, Eredivisie, Portekiz, Belçika, İskoçya.
//  Puan tablosu bu sezonun maçlarından (football-data); ana takım = her ligin ilk 3'ü.
//  Geçmiş: bu sezonun her haftası (Salı–Pazartesi) hafta başındaki liderin MS kazanır bacağı;
//  kuponlar: 10 lider, en sağlam 5, en sağlam 3 (olasılığa göre). Olasılık = %85 piyasa + %15 bot.
//  Bu sezon ilk 3 takımların kazanma oranı piyasanın dediğinden yüksek çıktı; ana takımların MS kazanır
//  bahsine bu farka göre (logit kaydırma, az örnekte yarım) düzeltme uygulanır. Her veri yenilenişinde yeniden hesaplanır.
// =====================================================================
const PZ = () => require('./pazar')._test, KA = () => require('./kuponanaliz'), TH = () => require('./tahmin')._test, MD = () => require('./merdiven')._test;
const LIGLER = ['E0', 'SP1', 'I1', 'D1', 'F1', 'T1', 'N1', 'P1', 'B1', 'SC0'], ANA_SAY = 3, GUN = 864e5, MAC_SURESI = 2 * 3600e3;
const TURLER = { en3: 'En sağlam 3 lider', en5: 'En sağlam 5 lider', hepsi: '10 lider' }, TUR_NO = { en3: 1, en5: 2, hepsi: 3 };
const logit = p => { p = Math.min(0.995, Math.max(0.005, p)); return Math.log(p / (1 - p)); }, sig = x => 1 / (1 + Math.exp(-x));
const ko = r => r.ko || r.t, r2 = x => Math.round(x * 100) / 100;
function sali(t) { const tr = new Date(t + 3 * 3600e3), f = (tr.getUTCDay() - 2 + 7) % 7; return Date.UTC(tr.getUTCFullYear(), tr.getUTCMonth(), tr.getUTCDate() - f) - 3 * 3600e3; }
function tablo(l, s = Infinity) {
    const T = {};
    for (const r of l) {
        if (ko(r) >= s) break;
        for (const [ad, g, y] of [[r.h, r.fh, r.fa], [r.a, r.fa, r.fh]]) { const x = T[ad] = T[ad] || { ad, o: 0, g: 0, b: 0, m: 0, p: 0, av: 0, ag: 0 }; x.o++; x.ag += g; x.av += g - y; if (g > y) { x.g++; x.p += 3; } else if (g === y) { x.b++; x.p++; } else x.m++; }
    }
    return Object.values(T).sort((a, b) => b.p - a.p || b.av - a.av || b.ag - a.ag);
}
function piyasaMS(od, ev) { if (!od) return null; const s = 1 / od.h + 1 / od.d + 1 / od.a, o = ev ? od.h : od.a; return { oran: o, p: (1 / o) / s }; }

// ---------- Tablolar, geçmiş haftalar, sezon düzeltmesi (veri sürümüne göre önbellek) ----------
let C = { key: '' };
function hazirla() {
    const key = TH().D.son + '|' + PZ().D.son; if (C.key === key) return C;
    const LA = TH().LIG_AD, K = PZ().KAT, I1 = K.findIndex(k => k.ad === 'MS 1 ({ev})'), I2 = K.findIndex(k => k.ad === 'MS 2 ({dep})');
    const mac = new Map(PZ().D.mac.map(m => [`${m.r.kod}|${m.r.h}|${m.r.a}|${m.r.t}`, m]));
    const satir = {}, tablolar = {}, ana = new Map();
    for (const k of LIGLER) { satir[k] = (TH().D.maclar[k] || []).slice().sort((a, b) => ko(a) - ko(b)); tablolar[k] = tablo(satir[k]); tablolar[k].slice(0, ANA_SAY).forEach((x, i) => ana.set(k + '|' + x.ad, i + 1)); }
    const tum = LIGLER.flatMap(k => satir[k]), bacaklar = [], haftalar = [];
    if (tum.length) {
        const ilk = Math.min(...tum.map(ko)), son = Math.max(...tum.map(ko));
        for (let s = sali(ilk) + 7 * GUN; s <= son; s += 7 * GUN) {
            const liderler = [];
            for (const k of LIGLER) {
                const T = tablo(satir[k], s); if (!T.length || T[0].o < 3) continue;
                T.slice(0, ANA_SAY).forEach((tk, i) => {
                    const r = satir[k].find(r => ko(r) >= s && ko(r) < s + 7 * GUN && (r.h === tk.ad || r.a === tk.ad)); if (!r) return;
                    const ev = r.h === tk.ad, pz = piyasaMS(r.od, ev), m = mac.get(`${r.kod}|${r.h}|${r.a}|${r.t}`), pb = m ? m.p[ev ? I1 : I2] : null;
                    if (!pz && pb == null) return;
                    const p = pz ? (pb != null ? 0.15 * pb + 0.85 * pz.p : pz.p) : pb;
                    const b = { t: ko(r), kod: k, lig: LA[k], sira: i + 1, takim: tk.ad, evAd: r.h, depAd: r.a, evde: ev, oran: pz ? pz.oran : r2(0.93 / pb), pPiyasa: pz ? pz.p : null, pBot: pb, p, kaz: ev ? r.fh > r.fa : r.fa > r.fh, skor: `${r.fh}-${r.fa}` };
                    bacaklar.push(b); if (i === 0) liderler.push(b);
                });
            }
            if (liderler.length >= 5) haftalar.push({ hafta: s, bacak: liderler });
        }
    }
    // Sezon düzeltmesi: ilk 3 takımların MS kazanır bacakları (piyasa olasılığı → gerçek)
    const l = bacaklar.filter(b => b.pPiyasa != null), n = l.length; let d = 0;
    if (n >= 60) {
        const hedef = (l.filter(b => b.kaz).length + 0.5) / (n + 1); let lo = -1, hi = 1;
        for (let k = 0; k < 40; k++) { const mid = (lo + hi) / 2, m = l.reduce((t, b) => t + sig(logit(b.pPiyasa) + mid), 0) / n; if (m > hedef) hi = mid; else lo = mid; }
        d = Math.max(-0.5, Math.min(0.5, (lo + hi) / 2 * n / (n + 200)));
    }
    const ort = (x, f) => x.length ? x.reduce((t, b) => t + f(b), 0) / x.length : null;
    C = { key, tablolar, ana, bacaklar, haftalar, duz: { d, n, piyasa: ort(l, b => b.pPiyasa), gercek: ort(l, b => b.kaz ? 1 : 0), bot: ort(l.filter(b => b.pBot != null), b => b.pBot) } };
    return C;
}
const hazirMi = () => !!(TH().D.son && PZ().D.son);
const anaSira = (kod, ad) => hazirMi() ? hazirla().ana.get(kod + '|' + ad) || 0 : 0;
const sezonP = p => hazirMi() ? sig(logit(p) + hazirla().duz.d) : p;
function kuponlar(legs) { const s = legs.slice().sort((a, b) => b.p - a.p); return { en3: s.slice(0, 3), en5: s.slice(0, 5), hepsi: legs.slice().sort((a, b) => a.t - b.t) }; }
const kuponOzet = l => ({ bacak: l.slice().sort((a, b) => a.t - b.t), oran: r2(l.reduce((t, b) => t * b.oran, 1)), p: l.reduce((t, b) => t * b.p, 1), bas: Math.min(...l.map(b => b.t)), bit: Math.max(...l.map(b => b.t)) + MAC_SURESI });

// ---------- Geçmiş özeti: kupon türlerinin bu sezonki tutma oranı ----------
function gecmisOzet() {
    const C = hazirla(), yz = (x, n) => n ? +(x / n * 100).toFixed(1) : null;
    const turler = Object.keys(TURLER).map(tur => {
        const l = C.haftalar.map(h => kuponOzet(kuponlar(h.bacak)[tur]).bacak).map(b => ({ n: b.length, oran: b.reduce((t, x) => t * x.oran, 1), p: b.reduce((t, x) => t * x.p, 1), tut: b.every(x => x.kaz) }));
        const s = l.map(x => x.oran).sort((a, b) => a - b);
        return { tur, ad: TURLER[tur], hafta: l.length, ortMac: l.length ? +(l.reduce((t, x) => t + x.n, 0) / l.length).toFixed(1) : null, medyanOran: s.length ? r2(s[s.length >> 1]) : null,
            tahmin: yz(l.reduce((t, x) => t + x.p, 0), l.length), tuttu: l.filter(x => x.tut).length, gercek: yz(l.filter(x => x.tut).length, l.length) };
    });
    const sira = [1, 2, 3].map(sr => { const l = C.bacaklar.filter(b => b.sira === sr), lb = l.filter(b => b.pBot != null), lp = l.filter(b => b.pPiyasa != null);
        return { sira: sr, n: l.length, ortOran: l.length ? r2(l.reduce((t, b) => t + b.oran, 0) / l.length) : null, piyasa: yz(lp.reduce((t, b) => t + b.pPiyasa, 0), lp.length), bot: yz(lb.reduce((t, b) => t + b.pBot, 0), lb.length), gercek: yz(l.filter(b => b.kaz).length, l.length) }; });
    return { turler, sira, duz: { ...C.duz, piyasa: C.duz.piyasa != null ? +(C.duz.piyasa * 100).toFixed(1) : null, gercek: C.duz.gercek != null ? +(C.duz.gercek * 100).toFixed(1) : null, bot: C.duz.bot != null ? +(C.duz.bot * 100).toFixed(1) : null, d: +C.duz.d.toFixed(3) },
        haftalar: C.haftalar.slice().reverse().map(h => ({ hafta: h.hafta, kuponlar: Object.fromEntries(Object.entries(kuponlar(h.bacak)).map(([k, l]) => [k, { ...kuponOzet(l), tuttu: l.every(b => b.kaz) }])) })) };
}

// ---------- Bu hafta: liderlerin MS kazanır bacakları (Betnano oranı) ----------
let BH = { t: 0, v: null };
async function buHafta(zorla) {
    if (!hazirMi()) { PZ().testEt(); return null; }
    if (!zorla && BH.v && Date.now() - BH.t < 10 * 60e3) return BH.v;
    const C = hazirla(), K = PZ().KAT, I1 = K.findIndex(k => k.ad === 'MS 1 ({ev})'), I2 = K.findIndex(k => k.ad === 'MS 2 ({dep})');
    await require('./fikstur').hazir();
    let bn = []; try { bn = await KA().betnanoListe(25000); } catch (e) {}
    const simdi = Date.now(), bitis = MD().haftaSonu(), Y = PZ().yaklasan(Math.min(7, Math.max(1, Math.ceil((bitis - simdi) / GUN)))), legs = [];
    for (const k of LIGLER) {
        const lider = C.tablolar[k][0]; if (!lider) continue;
        const m = Y.filter(x => x.kod === k && (x.mev === lider.ad || x.mdep === lider.ad) && x.t > simdi + 10 * 60e3 && x.t <= bitis).sort((a, b) => a.t - b.t)[0]; if (!m) continue;
        const ev = m.mev === lider.ad, b = bn.length ? KA().bnBul({ ev: m.ev, dep: m.dep, t: m.t }) : null, pb = m.p[ev ? I1 : I2];
        let oran = null, pm = null;
        if (b && b.ms && +b.ms['1'] > 1 && +b.ms.X > 1 && +b.ms['2'] > 1) { const s = 1 / b.ms['1'] + 1 / b.ms.X + 1 / b.ms['2']; oran = +(ev ? b.ms['1'] : b.ms['2']); pm = (1 / oran) / s; }
        const p0 = pm != null ? 0.15 * pb + 0.85 * pm : pb;
        legs.push({ id: m.id, t: m.t, kod: k, lig: m.lig, ev: m.ev, dep: m.dep, mev: m.mev, mdep: m.mdep, takim: ev ? m.ev : m.dep, puan: lider.p, oynanan: lider.o, evde: ev,
            sab: ev ? 'MS 1 ({ev})' : 'MS 2 ({dep})', bahis: `MS ${ev ? 1 : 2} (${ev ? m.ev : m.dep} kazanır)`, oran: oran || r2(0.93 / p0), kaynak: oran ? 'betnano' : 'tahmini', p: sezonP(p0), pBot: pb, pPiyasa: pm });
    }
    const K3 = kuponlar(legs);
    BH = { t: Date.now(), v: { guncel: Date.now(), bitis, bacak: legs.sort((a, b) => a.t - b.t), kuponlar: Object.fromEntries(Object.entries(K3).map(([k, l]) => [k, l.length ? kuponOzet(l) : null])) } };
    return BH.v;
}

// ---------- Kuponlarım için kayıtlı kupon biçimi ----------
function kayitBicim(hafta, tur, l, durumFn) {
    const k = kuponOzet(l);
    return { id: Math.floor(hafta / 1000) * 10 + TUR_NO[tur], bot: 'liderler', baslik: `👑 ${TURLER[tur]}`, savedAt: new Date(k.bas).toISOString(), totalOdd: k.oran, totalProb: k.p * 100, status: 'pending', stake: 0,
        matches: k.bacak.map(b => ({ matchId: `ld-${b.kod}-${b.t}`, matchName: `${b.evAd || b.ev} - ${b.depAd || b.dep}`, betType: 'bot', betLabel: `Maç Sonucu · ${b.lig}`, pickName: `${b.takim} kazanır`, probability: b.p, realProbability: b.p, odd: r2(b.oran), leagueName: b.lig, resultStatus: durumFn(b) })) };
}
async function kayitliKuponlar() {
    if (!hazirMi()) return [];
    const C = hazirla(), out = [];
    for (const h of C.haftalar) for (const [tur, l] of Object.entries(kuponlar(h.bacak))) out.push(kayitBicim(h.hafta, tur, l, b => b.kaz ? 'won' : 'lost'));
    const B = await buHafta();
    if (B && B.bacak.length) {
        const durum = b => { const d = MD().sonucBul(b); return d === 'tuttu' ? 'won' : d === 'yatti' ? 'lost' : 'pending'; };
        for (const [tur, l] of Object.entries(kuponlar(B.bacak))) if (l.length) out.push(kayitBicim(sali(Date.now()), tur, l, durum));
    }
    return out.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

module.exports = function liderlerModul(app) {
    const sar = f => async (req, res) => { try { res.json(await f(req)); } catch (e) { console.log('Liderler:', e.stack || e.message); res.status(500).json({ hata: e.message }); } };
    app.get('/api/liderler', sar(async req => {
        if (!hazirMi()) { PZ().testEt(); return { hazirlaniyor: true }; }
        const C = hazirla();
        return { guncel: Date.now(), anaSay: ANA_SAY, tablolar: LIGLER.map(k => ({ kod: k, lig: TH().LIG_AD[k], ilk: C.tablolar[k].slice(0, 5) })), buHafta: await buHafta(req.query.yeni === '1'), gecmis: gecmisOzet() };
    }));
    app.get('/api/liderler/kuponlar', sar(() => kayitliKuponlar()));
};
module.exports._test = { hazirla, anaSira, sezonP, buHafta, kuponlar, kuponOzet, gecmisOzet, kayitliKuponlar, LIGLER, TURLER };
