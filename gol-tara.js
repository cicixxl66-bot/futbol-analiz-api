// Tam tarama (komut satırı): node gol-tara.js <depo dosyası> [TheSportsDB istek bütçesi] [TheSportsDB süre sınırı, dakika]
// GitHub Actions her 6 saatte bir çalıştırır (.github/workflows/gol-tara.yml); bilgisayarda da çalışır.
// Sırası: ligleri topla → biten maçlarla canlı tahmin kaydını sonuçlandır → geçmişe dönük test → yeni tahminleri kaydet → yaz.
const fs = require('fs'), zlib = require('zlib'), M = require('./gol-motor'), V = require('./gol-veri'), A = require('./gol-avcisi'), AV = require('./gol-av');
const GUN = 864e5, dosya = process.argv[2] || 'gol-veri.json.gz', butce = process.argv[3] !== undefined ? +process.argv[3] : 700, dakika = +process.argv[4] || 90;
const oku = f => { try { return JSON.parse(zlib.gunzipSync(fs.readFileSync(f)).toString('utf8')); } catch (e) { return null; } };
const yaz = (f, d) => { fs.writeFileSync(f + '.yeni', zlib.gzipSync(JSON.stringify(d), { level: 9 })); fs.renameSync(f + '.yeni', f); };
(async () => {
    const D = oku(dosya) || oku(__dirname + '/gol-tohum.json.gz') || {}, onceki = Object.keys(D.ligler || {}).length;
    await V.tara(D, { tsButce: butce, tsDakika: dakika, log: s => console.log(s) }); const simdi = D.tamTarama = Date.now(), n = Object.keys(D.ligler).length;
    if (!n || n < onceki * 0.7) throw new Error(`Lig sayısı ${onceki} → ${n}: kaynaklarda sorun var, eski dosya korunuyor`);
    // Canlı kayıt: [saat, 2,5Ü, 3,5Ü, KG, ev puanı, dep puanı, ev gol, dep gol]; olasılıklar maç başlamadan yazılır, sonuç sonra eklenir
    D.kayit = D.kayit || {}; const biten = new Map(); for (const L of Object.values(D.ligler)) for (const m of L.mac) biten.set(`${L.k}:${m[0]}`, m);
    for (const [id, x] of Object.entries(D.kayit)) { if (x[6] == null) { const m = biten.get(id); if (m) { x[6] = m[4]; x[7] = m[5]; } else if (x[0] < simdi - 14 * GUN) delete D.kayit[id]; } if (x[0] < simdi - 200 * GUN) delete D.kayit[id]; }
    const K = await M.gecmisKayit(Object.values(D.ligler), simdi); D.test = M.testRapor(K, simdi); console.log(`Test: ${K.length} maç kaydı, son 90 gün ${D.test.mac} maç`);
    const H = await A.hesapla(D, simdi); let yeni = 0;
    for (const m of H.maclar) if (m.tahmin && m.t > simdi && m.t < simdi + 3 * GUN) { D.kayit[m.id] = [m.t, m.tahmin.u25, m.tahmin.u35, m.tahmin.kg, m.ev.puan, m.dep.puan, null, null]; yeni++; }
    // Haftanın Avı: önce eski seçimlerin sonucu, sonra test, sonra yeni seçimler (maçtan önce)
    if (!D.avKayit) try { D.avKayit = JSON.parse(fs.readFileSync(__dirname + '/gol-av-tohum.json', 'utf8')).kayit; } catch (e) { D.avKayit = {}; }
    AV.sonuclandir(D.avKayit, D.ligler, simdi); const avT = AV.test(Object.values(D.ligler), simdi); if (avT.yeterli) D.avTest = avT;
    if (D.avTest) console.log(`Haftanın Avı: ${AV.kaydet(D.avKayit, AV.liste(H, D.avTest.kalib, simdi), simdi)} yeni seçim, test ${JSON.stringify(D.avTest.av)}`);
    // Günlük 3'lü kuponlar: önce sonuçlar, sonra yeni günün kuponları (yazılan gün bir daha değişmez)
    let ilkKupon = {}; try { ilkKupon = JSON.parse(fs.readFileSync(__dirname + '/gol-av-tohum.json', 'utf8')).gunKupon || {}; } catch (e) {}
    D.gunKupon = { ...ilkKupon, ...(D.gunKupon || {}) }; AV.gunlukSonuc(D.gunKupon, D.ligler, simdi);
    if (D.avTest) console.log(`Günlük kupon: ${AV.gunlukYaz(D.gunKupon, H, D.avTest.kalib, simdi).join(', ') || 'yeni gün yok'}; puan ${JSON.stringify(AV.gunluk(D.gunKupon, simdi).ay)}`);
    // Gol makineleri: ilk görülme tarihi. 75'in altına düşen listeden çıkar, tekrar girerse yeniden "yeni" sayılır
    const ilk = !D.makine, mk = D.makine = D.makine || {}; if (ilk) D.makineBas = simdi;
    const gorulen = new Set(); for (const t of H.takimlar) { const p = M.puanla(t.bl, t.n); gorulen.add(t.id); if (p >= M.AY.makine) mk[t.id] = mk[t.id] || simdi; else if (p == null || p < 75) delete mk[t.id]; } for (const id in mk) if (!gorulen.has(id)) delete mk[id];
    // Son iki sezon yeter; eski kayıtlar atılır
    for (const L of Object.values(D.ligler)) { const s = M.sezonBul(L).guncel; L.mac = L.mac.filter(m => m[8] === s || m[1] * 6e4 > simdi - 400 * GUN); if (L._tur) { const v = new Set([...L.mac, ...L.fik].map(m => m[0])); for (const k in L._tur) if (!v.has(k)) delete L._tur[k]; } }
    yaz(dosya, D); console.log(`Bitti: ${n} lig, ${H.takimlar.length} takım, ${Object.keys(mk).length} gol makinesi, ${yeni} maç tahmini kaydedildi, ${Math.round(fs.statSync(dosya).size / 1024)} KB, ${D.sure} sn. Hatalı kaynak: ${JSON.stringify(D.hata)}`);
    process.exit(0);
})().catch(e => { console.error('HATA', e); process.exit(1); });
