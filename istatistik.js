// =====================================================================
//  MAÇ İSTATİSTİKLERİ (20 Aralık 2026) — kuponlardaki altın "📊 İstatistik" penceresi
//  Kullanıcı isteği: kuponda her maçın istatistiğini kendi gözüyle görmek
//  (kaç gol atmış, kaç gol yemiş). Yalnız bu sezonun bitmiş maçları.
//  Kaynak 1: football-data (tahmin.js; gol, ilk yarı, korner, kart).
//  Kaynak 2: ESPN dünya ligleri (garanti.js; yalnız maç sonu skoru).
//  Bahsin şartı da sayılır: ev sahibinin maçlarında (o takım ev sahibiymiş gibi)
//  ve deplasman takımının maçlarında (o takım deplasmandaymış gibi) kaç kez oldu.
// =====================================================================
const path = require('path');
const TH = () => require('./tahmin')._test;
const GR = () => require('./garanti');
const PZ = () => require('./pazar')._test;

const GUN = 864e5;
// Betnano sekmesi ve Betnano kuponundaki bahis kodları (pazar.js kataloğunda olmayanlar): (ev golü, dep golü) → tuttu mu
const BK = {
    ev: [(h, a) => h > 0, '{ev} gol atar'], dep: [(h, a) => a > 0, '{dep} gol atar'],
    ms1u: [(h, a) => h > a && h + a > 1.5, 'MS 1 ve 1,5 Üst'], ms2u: [(h, a) => a > h && h + a > 1.5, 'MS 2 ve 1,5 Üst'],
    ev05_o15: [(h, a) => h > 0 && h + a > 1.5, '{ev} gol atar + 1,5 Üst'], ev05_o25: [(h, a) => h > 0 && h + a > 2.5, '{ev} gol atar + 2,5 Üst'],
    dep05_o15: [(h, a) => a > 0 && h + a > 1.5, '{dep} gol atar + 1,5 Üst'], dep05_o25: [(h, a) => a > 0 && h + a > 2.5, '{dep} gol atar + 2,5 Üst'],
    ev15: [(h, a) => h > 1.5, '{ev} 1,5 Üst'], dep15: [(h, a) => a > 1.5, '{dep} 1,5 Üst'],
    ev15_o25: [(h, a) => h > 1.5 && h + a > 2.5, '{ev} 1,5 Üst + 2,5 Üst'], dep15_o25: [(h, a) => a > 1.5 && h + a > 2.5, '{dep} 1,5 Üst + 2,5 Üst'],
};
const CIFT = [['h', 'a'], ['fh', 'fa'], ['hh', 'ha'], ['yh', 'ya'], ['ch', 'ca'], ['sh', 'sa'], ['th', 'ta'], ['kh', 'ka']];
function cevir(r) { const o = { ...r }; for (const [x, y] of CIFT) { o[x] = r[y]; o[y] = r[x]; } return o; }   // ev ↔ deplasman
const r1 = x => Math.round(x * 100) / 100;

// ---------- Takım adı eşleştirme ----------
function benzer(a, b) {
    let s = 0;
    try { s = TH().benzerlik(a, b); } catch (e) {}
    try { const G = GR(); s = Math.max(s, G.benzer(G.adParca(a), G.adParca(b))); } catch (e) {}
    return s;
}
function enIyi(adlar, ad) {
    let en = null, ep = 0;
    for (const t of adlar) { if (t === ad) return { ad: t, s: 2 }; const p = benzer(ad, t); if (p > ep) { ep = p; en = t; } }
    return { ad: en, s: ep };
}
const sezonBasi = () => { const t = new Date(), y = t.getMonth() >= 6 ? t.getFullYear() : t.getFullYear() - 1; return Date.UTC(y, 6, 1); };
let TC = { son: -1, v: {} };
function fdTakimlar(kod) {   // football-data: ligin bu sezonki takımları
    const D = TH().D;
    if (TC.son !== D.son) TC = { son: D.son, v: {} };
    return TC.v[kod] = TC.v[kod] || [...new Set((D.maclar[kod] || []).filter(r => r.t >= sezonBasi()).flatMap(r => [r.h, r.a]))];
}
function kaynakBul(q) {
    const D = TH().D, ev = String(q.mev || q.ev || ''), dep = String(q.mdep || q.dep || '');
    if (!ev || !dep) return null;
    // 1) football-data: önce kupondaki lig kodu, sonra bütün ligler
    const kodlar = q.kod && D.maclar[q.kod] ? [q.kod, ...Object.keys(D.maclar).filter(k => k !== q.kod)] : Object.keys(D.maclar);
    let en = null;
    for (const kod of kodlar) {
        const tl = fdTakimlar(kod); if (!tl.length) continue;
        const e = enIyi(tl, ev), d = enIyi(tl, dep);
        if (e.s >= 0.5 && d.s >= 0.5 && e.ad !== d.ad) {
            const s = Math.min(e.s, d.s) + (kod === q.kod ? 0.3 : 0);
            if (!en || s > en.s) en = { s, kaynak: 'fd', kod, lig: TH().LIG_AD[kod] || kod, ev: e.ad, dep: d.ad, rows: D.maclar[kod].filter(r => r.t >= sezonBasi()) };
            if (s >= 2) break;
        }
    }
    if (en) return en;
    // 2) ESPN dünya ligleri (yalnız skor)
    let GD = null; try { GD = GR()._test.D; } catch (e) {}
    for (const L of Object.values((GD && GD.ligler) || {})) {
        const adlar = Object.values(L.takim || {}); if (!adlar.length) continue;
        const e = enIyi(adlar, String(q.ev || ev)), d = enIyi(adlar, String(q.dep || dep));
        if (e.s >= 0.5 && d.s >= 0.5 && e.ad !== d.ad) {
            const s = Math.min(e.s, d.s);
            if (!en || s > en.s) en = { s, kaynak: 'espn', lig: L.ad, ev: e.ad, dep: d.ad, L };
        }
    }
    if (en && en.L) {
        const L = en.L, bas = Math.max(L.sezonBas || 0, Date.now() - 330 * GUN);
        en.rows = L.bitti.filter(m => m.t >= bas).map(m => ({ t: m.t, h: L.takim[m.h] || '?', a: L.takim[m.a] || '?', fh: m.fh, fa: m.fa, hh: null, ha: null, yh: null, ya: null, ch: null, ca: null }));
        delete en.L;
    }
    return en;
}

// ---------- Takım özeti ----------
function puanTablosu(rows) {
    const T = new Map(), al = ad => { if (!T.has(ad)) T.set(ad, { ad, o: 0, p: 0, av: 0, ag: 0 }); return T.get(ad); };
    for (const r of rows) {
        const h = al(r.h), a = al(r.a); h.o++; a.o++; h.ag += r.fh; a.ag += r.fa; h.av += r.fh - r.fa; a.av += r.fa - r.fh;
        if (r.fh > r.fa) h.p += 3; else if (r.fh < r.fa) a.p += 3; else { h.p++; a.p++; }
    }
    return [...T.values()].sort((x, y) => y.p - x.p || y.av - x.av || y.ag - x.ag);
}
function ort(l, f) { const v = l.map(f).filter(x => x != null && !isNaN(x)); return v.length ? { ort: r1(v.reduce((t, x) => t + x, 0) / v.length), n: v.length } : null; }
function takimOzeti(rows, ad, yer, tablo) {
    const l = rows.filter(r => r.h === ad || r.a === ad).sort((x, y) => x.t - y.t);
    const kendi = r => r.h === ad ? r : cevir(r);      // takım hep "h" tarafında
    const k = l.map(kendi);
    const say = f => k.filter(f).length, top = f => k.reduce((t, r) => t + f(r), 0);
    const yerL = k.filter((r, i) => (l[i].h === ad) === (yer === 'ev'));
    const sonuc = r => r.fh > r.fa ? 'G' : r.fh < r.fa ? 'M' : 'B';
    const sira = tablo.findIndex(x => x.ad === ad);
    return {
        ad, mac: k.length, sira: sira >= 0 ? sira + 1 : null, puan: sira >= 0 ? tablo[sira].p : null, takimSay: tablo.length,
        g: say(r => r.fh > r.fa), b: say(r => r.fh === r.fa), m: say(r => r.fh < r.fa),
        atti: top(r => r.fh), yedi: top(r => r.fa),
        ust25: say(r => r.fh + r.fa > 2.5), ust15: say(r => r.fh + r.fa > 1.5), kg: say(r => r.fh > 0 && r.fa > 0),
        yemedi: say(r => r.fa === 0), atamadi: say(r => r.fh === 0),
        yer: { ad: yer === 'ev' ? 'İç saha' : 'Deplasman', mac: yerL.length, g: yerL.filter(r => r.fh > r.fa).length, b: yerL.filter(r => r.fh === r.fa).length,
            m: yerL.filter(r => r.fh < r.fa).length, atti: yerL.reduce((t, r) => t + r.fh, 0), yedi: yerL.reduce((t, r) => t + r.fa, 0) },
        iyAtti: ort(k, r => r.hh), iyYedi: ort(k, r => r.ha),
        kornerKendi: ort(k, r => r.ch), kornerRakip: ort(k, r => r.ca), kart: ort(k, r => r.yh),
        son5: l.slice(-5).reverse().map((r, i) => { const x = k[k.length - 1 - i]; return { t: r.t, rakip: r.h === ad ? r.a : r.h, yer: r.h === ad ? 'İ' : 'D', skor: `${x.fh}-${x.fa}`, iy: x.hh != null ? `${x.hh}-${x.ha}` : null, s: sonuc(x) }; }),
        form: l.slice(-5).map((r, i) => sonuc(k[k.length - Math.min(5, l.length) + i])).join(''),
    };
}
// Bahsin şartı: ev takımının maçlarında (ev sahibiymiş gibi), deplasman takımının maçlarında (deplasmandaymış gibi)
function bahisSarti(rows, ev, dep, q) {
    let f = null, ad = '';
    if (q.sab) {
        const P = PZ(), K = P.KAT.find(k => k.ad === q.sab); if (!K) return null;
        f = r => P.sonuc(K, r); ad = K.ad;
    } else if (q.bk && BK[q.bk]) { const [g, a] = BK[q.bk]; f = r => g(r.fh, r.fa) ? 1 : 0; ad = a; }
    else return null;
    const say = (takim, evMi) => {
        const l = rows.filter(r => r.h === takim || r.a === takim).map(r => ({ r: (r.h === takim) === evMi ? r : cevir(r), yerinde: (r.h === takim) === evMi }));
        const v = l.map(x => ({ s: f(x.r), y: x.yerinde })).filter(x => x.s >= 0);
        return { t: v.filter(x => x.s === 1).length, n: v.length, yt: v.filter(x => x.y && x.s === 1).length, yn: v.filter(x => x.y).length };
    };
    return { ad: ad.replace('{ev}', ev).replace('{dep}', dep), ev: say(ev, true), dep: say(dep, false) };
}

const CACHE = new Map();
function istatistik(q) {
    const D = TH().D;
    if (!D.son && !Object.keys(D.maclar).length) return { hazirlaniyor: true };
    const key = JSON.stringify([q.kod, q.mev, q.mdep, q.ev, q.dep, q.sab, q.bk, D.son]);
    const c = CACHE.get(key); if (c && Date.now() - c.t < 10 * 60e3) return c.v;
    const k = kaynakBul(q);
    let v;
    if (!k || !k.rows || !k.rows.length) v = { yok: 'Bu maçın takımları için bu sezonun istatistiği bulunamadı.' };
    else {
        const tablo = puanTablosu(k.rows);
        const h2h = k.rows.filter(r => (r.h === k.ev && r.a === k.dep) || (r.h === k.dep && r.a === k.ev)).sort((x, y) => y.t - x.t)
            .map(r => ({ t: r.t, ev: r.h, dep: r.a, skor: `${r.fh}-${r.fa}`, iy: r.hh != null ? `${r.hh}-${r.ha}` : null }));
        v = { kaynak: k.kaynak === 'fd' ? 'football-data' : 'ESPN', ayrinti: k.kaynak === 'fd' && k.rows.some(r => r.ch != null), lig: k.lig,
            ev: takimOzeti(k.rows, k.ev, 'ev', tablo), dep: takimOzeti(k.rows, k.dep, 'dep', tablo), h2h, bahis: bahisSarti(k.rows, k.ev, k.dep, q),
            sonMac: Math.max(...k.rows.map(r => r.t)) };
    }
    if (CACHE.size > 3000) CACHE.clear();
    CACHE.set(key, { t: Date.now(), v });
    return v;
}

module.exports = function istatistikModul(app) {
    app.get('/istatistik-ui.js', (req, res) => res.sendFile(path.join(__dirname, 'istatistik-ui.js')));
    app.get('/api/istatistik', (req, res) => {
        try { res.json(istatistik(req.query)); } catch (e) { res.status(500).json({ hata: e.message }); }
    });
};
module.exports._test = { istatistik, kaynakBul, takimOzeti, bahisSarti, puanTablosu, cevir, BK };
