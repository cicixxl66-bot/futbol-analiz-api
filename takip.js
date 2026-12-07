// =====================================================================
//  TAKİP — botun olasılıkları ne kadar tuttu? + seri bozulması notları
//  1) Tutma oranları: bu sezonun her maçı için, yalnızca o maçtan ÖNCEKİ
//     verilerle modeli yeniden kurar (ileriye dönük test), botun verdiği
//     olasılıkları gerçek sonuçla karşılaştırır. Kayıt dosyası gerekmez;
//     yeni sonuçlar geldikçe (12 saatte bir) kendiliğinden güncellenir.
//  2) Seri notları: galibiyet / gol / üst / yenilmezlik serisi yeni bozulan
//     takımlar için, geçmiş 3 sezonda benzer durumlarda ne olduğunu söyler.
// =====================================================================
const T = require('./tahmin')._test;
const HK = () => require('./hazirkupon')._test;

// ---------- Seri bozulması: 3 sezonluk inceleme (24/25, 25/26, 26/27; 17 lig) ----------
// model = botun o maç için verdiği ortalama olasılık, gercek = gerçekleşen, eski = takımın o ana kadarki sezon oranı
const SERI_STAT = {
    galibiyet: { 1: { n: 317, model: 48.0, gercek: 53.3, eski: 61.7 }, 2: { n: 143, model: 45.3, gercek: 49.0, eski: 55.9 } },
    yenilmezlik: { 1: { n: 512, model: 44.8, gercek: 47.1, eski: 48.6 }, 2: { n: 144, model: 40.0, gercek: 35.4, eski: 41.5 } },
    gol: { 1: { n: 1095, model: 75.9, gercek: 77.4, eski: 77.8 }, 2: { n: 237, model: 73.1, gercek: 71.7, eski: 71.8 } },
    ust: { 1: { n: 773, model: 56.7, gercek: 53.4, eski: 63.0 }, 2: { n: 362, model: 55.3, gercek: 51.4, eski: 58.8 } },
};
const SERI_TANIM = {
    galibiyet: { min: 4, f: x => x.gf > x.ga, ad: 'galibiyet', bozuk: 'kazanamadı', olay: 'kazanma' },
    yenilmezlik: { min: 6, f: x => x.gf >= x.ga, ad: 'yenilmezlik', bozuk: 'kaybetti', olay: 'kazanma' },
    gol: { min: 5, f: x => x.gf > 0, ad: 'gol atma', bozuk: 'gol atamadı', olay: 'gol atma' },
    ust: { min: 4, f: x => x.gf + x.ga > 2.5, ad: '2.5 üst', bozuk: 'maçı 2.5 altında bitti', olay: '2.5 üst' },
};

function takimGecmisi(kod, ad) {
    return (T.D.maclar[kod] || []).filter(r => r.h === ad || r.a === ad)
        .map(r => ({ t: r.t, gf: r.h === ad ? r.fh : r.fa, ga: r.h === ad ? r.fa : r.fh }));
}
// Son k maçta seri bozulmuş mu, öncesinde seri kaç maçtı?
function seriBul(H, f, k) {
    if (H.length < k + 1) return 0;
    for (let i = H.length - k; i < H.length; i++) if (f(H[i])) return 0;
    let n = 0; for (let i = H.length - k - 1; i >= 0 && f(H[i]); i--) n++;
    return n;
}
function seriNotlari(kod, ad) {
    const H = takimGecmisi(kod, ad), out = [];
    for (const [tip, d] of Object.entries(SERI_TANIM)) {
        for (const k of [1, 2]) {
            const n = seriBul(H, d.f, k);
            if (n < d.min) continue;
            // yenilmezlik serisi galibiyet serisini de içerir; aynı şeyi iki kez söyleme
            if (tip === 'yenilmezlik' && out.some(o => o.tip === 'galibiyet')) continue;
            const s = SERI_STAT[tip][k], fark = s.gercek - s.model;
            const destek = fark >= 2.5 ? 'var' : fark <= -2.5 ? 'ters' : 'yok';
            const baslik = `${n} maçlık ${d.ad} serisi, son ${k === 1 ? 'maçta' : '2 maçta'} ${d.bozuk}`;
            let metin;
            if (destek === 'var') metin = `Geçmiş 3 sezonda bu durumdaki takımlar sonraki maçta %${s.gercek} ${d.olay} gösterdi; botun tahmini ortalama %${s.model} idi. Yani toparlanma modelin beklediğinden biraz daha sık oluyor, ama eski seviyelerine (%${s.eski}) tam dönmüyorlar.`;
            else if (destek === 'ters') metin = `Geçmiş 3 sezonda bu durumdaki takımlarda sonraki maç %${s.gercek} ${d.olay} oldu; botun tahmini %${s.model} idi. Eski haline dönme beklentisi veriyle desteklenmiyor, tersine biraz daha düşük kalıyor.`;
            else metin = `Geçmiş 3 sezonda bu durumdaki takımlarda sonraki maç %${s.gercek} ${d.olay} oldu, botun tahmini %${s.model} ile hemen hemen aynı. Seri bozulması ek bir avantaj ya da risk göstermiyor.`;
            out.push({ tip, seri: n, bozan: k, baslik, metin, destek, ornek: s.n, gercek: s.gercek, model: s.model, eski: s.eski });
            break;
        }
    }
    return out;
}

// ---------- Tutma oranları (ileriye dönük test) ----------
const G = 8;
const K = { sonuc: null, hesaplanan: 0, calisiyor: false };
const KOVA = [[50, 60], [60, 70], [70, 80], [80, 90], [90, 99]];
const genelAd = ad => ad.replace(/^Ev /, 'Ev sahibi ').replace(/^Dep /, 'Deplasman ').replace('MS 1 (Ev)', 'MS 1').replace('MS 2 (Dep)', 'MS 2');
function bacakTuttu(l, r) {
    if (l.tur === 'gol') {
        if (r.hh == null || r.ha == null) return null;
        const c = v => Math.min(G - 1, Math.max(0, v));
        const idx = c(r.hh) * G ** 3 + c(r.ha) * G ** 2 + c(r.fh - r.hh) * G + c(r.fa - r.ha);
        return !!l.mk[idx];
    }
    const m = l.ad.match(/^(Sarı Kart|Korner) ([\d.]+) (Üst|Alt)$/); if (!m) return null;
    const top = m[1] === 'Korner' ? (r.ch != null && r.ca != null ? r.ch + r.ca : null) : (r.yh != null && r.ya != null ? r.yh + r.ya : null);
    if (top == null) return null;
    return m[3] === 'Üst' ? top > +m[2] : top < +m[2];
}
const bekle = () => new Promise(r => setImmediate(r));

async function tutmaHesapla() {
    if (K.calisiyor) return; K.calisiyor = true;
    try {
        const { bacaklar, kombinAra } = HK();
        const kovalar = KOVA.map(([a, b]) => ({ aralik: `%${a}-${b === 99 ? 98 : b}`, n: 0, p: 0, tuttu: 0 }));
        const pazar = {}, kombin = [], ligOzet = {};
        for (const kod of Object.keys(T.D.maclar)) {
            if (T.EK_LIG[kod]) continue;   // yalnızca maç sonu verisi olan ek ligler bacak testine uygun değil
            const rows = T.D.maclar[kod];
            const M = T.ligModeli([]);
            for (const r of rows) {
                if ((M.takim[r.h]?.mac || 0) >= 6 && (M.takim[r.a]?.mac || 0) >= 6) {
                    const m = T.tahminModel(M, r.h, r.a, r.t);
                    if (m) {
                        const mm = { m, ev: 'Ev', dep: 'Dep' };
                        const B = bacaklar(mm, 0.5);
                        for (const l of B.hepsi) {
                            if (l.p < 0.5 || l.p >= 0.985) continue;
                            const ok = bacakTuttu(l, r); if (ok == null) continue;
                            const kv = kovalar[Math.min(4, Math.floor(l.p * 10) - 5)];
                            kv.n++; kv.p += l.p; kv.tuttu += ok ? 1 : 0;
                            if (l.p >= 0.7) { const a = genelAd(l.ad), z = pazar[a] || (pazar[a] = { ad: a, n: 0, p: 0, tuttu: 0 }); z.n++; z.p += l.p; z.tuttu += ok ? 1 : 0; }
                        }
                        const kb = kombinAra(mm, { hazir: B });
                        if (kb) {
                            const sonuc = kb.bacaklar.map(b => bacakTuttu(B.hepsi.find(l => l.ad === b.ad), r));
                            if (!sonuc.includes(null)) {
                                const ok = sonuc.every(Boolean);
                                kombin.push({ t: r.t, lig: T.LIG_AD[kod], ev: r.h, dep: r.a, skor: `${r.fh}-${r.fa}`, iy: `${r.hh}-${r.ha}`,
                                    bacaklar: kb.bacaklar.map((b, i) => ({ ad: genelAd(b.ad).replace('Ev sahibi', r.h).replace('Deplasman', r.a).replace('MS 1', `MS 1 (${r.h})`).replace('MS 2', `MS 2 (${r.a})`), p: Math.round(b.olasilik * 1000) / 10, tuttu: sonuc[i] })),
                                    p: Math.round(kb.olasilik * 1000) / 10, tuttu: ok });
                                const lo = ligOzet[kod] || (ligOzet[kod] = { lig: T.LIG_AD[kod], n: 0, p: 0, tuttu: 0 });
                                lo.n++; lo.p += kb.olasilik; lo.tuttu += ok ? 1 : 0;
                            }
                        }
                        await bekle();
                    }
                }
                T.islemeEkle(M, r);
            }
        }
        const oz = (n, p, t) => ({ n, tahmin: n ? Math.round(p / n * 1000) / 10 : null, gercek: n ? Math.round(t / n * 1000) / 10 : null });
        const kOzet = l => oz(l.length, l.reduce((s, x) => s + x.p / 100, 0), l.filter(x => x.tuttu).length);
        const otuzGun = Date.now() - 30 * 864e5;
        kombin.sort((a, b) => b.t - a.t);
        K.sonuc = {
            guncel: Date.now(), veriTarihi: T.D.son,
            kombin: { sezon: kOzet(kombin), son30: kOzet(kombin.filter(x => x.t >= otuzGun)),
                kovalar: [[65, 70], [70, 75], [75, 80], [80, 101]].map(([a, b]) => ({ aralik: b > 100 ? `%${a}+` : `%${a}-${b}`, ...kOzet(kombin.filter(x => x.p >= a && x.p < b)) })).filter(x => x.n) },
            bacakKovalari: kovalar.map(k => ({ aralik: k.aralik, ...oz(k.n, k.p, k.tuttu) })),
            pazarlar: Object.values(pazar).filter(z => z.n >= 25).map(z => ({ ad: z.ad, ...oz(z.n, z.p, z.tuttu) })).sort((a, b) => b.n - a.n).slice(0, 24),
            ligler: Object.values(ligOzet).map(z => ({ lig: z.lig, ...oz(z.n, z.p, z.tuttu) })).sort((a, b) => b.n - a.n),
            sonKuponlar: kombin.slice(0, 40),
        };
        K.hesaplanan = T.D.son;
        console.log(`📊 Tutma oranları: ${kombin.length} tek maç kuponu, isabet %${K.sonuc.kombin.sezon.gercek} (bot tahmini %${K.sonuc.kombin.sezon.tahmin})`);
    } catch (e) { console.log('Tutma oranı hesaplanamadı:', e.message); }
    finally { K.calisiyor = false; }
}

module.exports = function takipModul(app) {
    const tahmin = require('./tahmin');
    const fikstur = require('./fikstur');
    app.get('/api/takip', (req, res) => {
        if (!K.sonuc) { if (T.D.son) tutmaHesapla(); return res.json({ hazirlaniyor: true }); }
        res.json(K.sonuc);
    });
    // Önümüzdeki günlerde oynayacak, serisi yeni bozulmuş takımlar
    app.get('/api/seriler', async (req, res) => {
        try {
            await fikstur.hazir();
            const bitis = Date.now() + (+req.query.saat || 72) * 3600e3, out = [];
            for (const x of fikstur.tumMaclar()) {
                const t = x.g.start_ts * 1000; if (t < Date.now() - 2 * 3600e3 || t > bitis) continue;
                const mm = tahmin.macModeli({ ligId: x.c.id, ligAd: x.c.name, ev: x.g.team1_name, dep: x.g.team2_name, zaman: t });
                if (!mm) continue;
                for (const [taraf, ad, gorunen] of [['ev', mm.ev, x.g.team1_name], ['dep', mm.dep, x.g.team2_name]]) {
                    const n = seriNotlari(mm.kod, ad);
                    if (n.length) out.push({ macId: String(x.g.id), baslama: t, lig: mm.lig, ligKod: mm.kod, takim: gorunen, taraf, rakip: taraf === 'ev' ? x.g.team2_name : x.g.team1_name, notlar: n });
                }
            }
            res.json(out.sort((a, b) => a.baslama - b.baslama));
        } catch (e) { res.status(500).json({ hata: e.message }); }
    });
    // Veri her yenilendiğinde yeniden hesapla
    setInterval(() => { if (T.D.son && T.D.son !== K.hesaplanan) tutmaHesapla(); }, 5 * 60e3);
    setTimeout(() => { if (T.D.son) tutmaHesapla(); }, 90e3);
};
module.exports.seriNotlari = seriNotlari;
module.exports._test = { tutmaHesapla, K, seriNotlari, bacakTuttu };
