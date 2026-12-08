// Avrupa modelini geçmiş maçlarda sınar: her maç yalnızca o günden önceki veriyle tahmin edilir.
// Çalıştırma: node avrupa-test.js
const AV = require('./avrupa');
const HK = require('./hazirkupon')._test;
const T = require('./takip')._test;

async function calistir(ayar, bas, son) {
    const D = AV._test.D;
    const hedef = D.maclar.filter(m => AV.KUPA[m.lig] && m.t >= bas && m.t < son);
    const gunler = new Map();
    for (const m of hedef) { const g = Math.floor(m.t / (7 * 864e5)); if (!gunler.has(g)) gunler.set(g, []); gunler.get(g).push(m); }
    const R = { toplam: hedef.length, n: 0, ll: 0, ll25: 0, kombin: [], gol: 0, golT: 0 };
    for (const liste of gunler.values()) {
        const model = AV.kur(D.maclar, Math.min(...liste.map(m => m.t)) - 3600e3, ayar);
        for (const r of liste) {
            const m = model.tahmin(r.h, r.a, r.lig); if (!m) continue;
            const mm = { m, ev: 'Ev', dep: 'Dep' };
            const B = HK.bacaklar(mm, 0.5);
            const p = ad => B.hepsi.find(l => l.ad === ad).p;
            const ms = r.fh > r.fa ? 'MS 1 (Ev)' : r.fh < r.fa ? 'MS 2 (Dep)' : 'MS Beraberlik';
            R.n++; R.ll -= Math.log(p(ms)); R.ll25 -= Math.log(r.fh + r.fa > 2.5 ? p('Maç 2.5 Üst') : p('Maç 2.5 Alt'));
            R.gol += r.fh + r.fa; R.golT += m.l1e + m.l2e + m.l1d + m.l2d;
            // maç sonu skoruyla ölçülebilen bacaklar (ilk/ikinci yarı hariç)
            const k = HK.kombinAra(mm, { hazir: B, filtre: l => l.tur === 'gol' && !['iy', '2y', 'iykg'].includes(l.grup) });
            if (k) {
                const ok = k.bacaklar.every(b => T.bacakTuttu(B.hepsi.find(l => l.ad === b.ad), { fh: r.fh, fa: r.fa, hh: 0, ha: 0 }));
                R.kombin.push({ p: k.olasilik, ok, kupa: r.lig });
            }
        }
    }
    return R;
}
function ozet(ad, R) {
    const y = x => (100 * x).toFixed(1);
    const k = l => l.length ? `${l.length} maç, bot %${y(l.reduce((s, x) => s + x.p, 0) / l.length)} dedi, tuttu %${y(l.filter(x => x.ok).length / l.length)}` : 'yok';
    console.log(`${ad}: tahmin edilen ${R.n}/${R.toplam} | MS hata ${(R.ll / R.n).toFixed(4)} | 2.5 hata ${(R.ll25 / R.n).toFixed(4)} | gol bekl. ${(R.golT / R.n).toFixed(2)} gerçek ${(R.gol / R.n).toFixed(2)}`);
    console.log(`   tek maç kombini: ${k(R.kombin)}`);
    for (const [kod, adi] of Object.entries(AV.KUPA)) console.log(`     ${adi}: ${k(R.kombin.filter(x => x.kupa === kod))}`);
}
const AYAR_DONEMI = [Date.UTC(2025, 8, 1), Date.UTC(2026, 6, 1)], KONTROL = [Date.UTC(2026, 8, 1), Date.now()];
module.exports = { calistir, ozet, AYAR_DONEMI, KONTROL };
if (require.main === module) (async () => {
    await AV._test.yukle();
    console.log('Maç verisi:', AV._test.D.maclar.length, AV._test.D.hata);
    ozet('2025/26', await calistir(AV.AY, ...AYAR_DONEMI));
    ozet('2026/27', await calistir(AV.AY, ...KONTROL));
    process.exit(0);
})();
