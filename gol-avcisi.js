// =====================================================================
//  GLOBAL GOL AVCISI — sunucu modülü (/api/gol/...)
//  Ağır iş (bütün liglerin taranması, geçmişe dönük test) GitHub Actions'ta
//  gol-tara.js ile yapılır ve deponun "gol-veri" dalına yazılır. Sunucu o dosyayı
//  okur, istatistik ve tahminleri hesaplar, biten maçların sonucunu kendisi tazeler.
//  Kaynak erişilemezse depodaki son kopya (gol-tohum.json.gz) kullanılır; hata olursa
//  eldeki veriyle devam edilir, site durmaz.
// =====================================================================
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const M = require('./gol-motor'), V = require('./gol-veri'), AV = require('./gol-av'), C = require('./canavar');
const URL_ = process.env.GOL_VERI_URL || 'https://raw.githubusercontent.com/cicixxl66-bot/futbol-analiz-api/gol-veri/gol-veri.json.gz';
const TOHUM = path.join(__dirname, 'gol-tohum.json.gz'), GUN = 864e5, SAAT = 3600e3;
const S = { D: null, H: null, hT: 0, kaynak: '', uzak: 0, etag: '', hata: '', yukleniyor: null, hesap: null, tarama: { calisiyor: false, yapilan: 0, toplam: 0, lig: '', bitti: 0, sonuc: null }, sonIstek: 0, surum: 0 };
const bekle = () => new Promise(r => setImmediate(r));
const coz = b => JSON.parse(zlib.gunzipSync(b).toString('utf8'));

async function uzaktan() {
    const r = await fetch(URL_, { headers: S.etag ? { 'If-None-Match': S.etag } : {}, signal: AbortSignal.timeout(60000) }); S.uzak = Date.now();
    if (r.status === 304) return; if (!r.ok) throw new Error('veri dosyası HTTP ' + r.status);
    const D = coz(Buffer.from(await r.arrayBuffer())); S.etag = r.headers.get('etag') || '';
    if (D && D.ligler && (!S.D || D.alindi > S.D.alindi)) { S.D = D; S.H = null; S.kaynak = 'otomatik tarama'; }
}
async function yukle() {
    if (!S.D) try { S.D = coz(fs.readFileSync(TOHUM)); S.kaynak = 'depodaki kopya'; } catch (e) { S.hata = 'kopya okunamadı: ' + e.message; }
    if (Date.now() - S.uzak > SAAT) try { await uzaktan(); S.hata = ''; } catch (e) { S.uzak = Date.now() - 50 * 6e4; S.hata = e.message; }
    if (!S.D) throw new Error('Gol verisi henüz yok. ' + S.hata);
}
// Bütün liglerin hesabı; lig lig ara verir ki site bu sırada yanıt versin
async function hesapla(D, simdi = Date.now()) {
    const H = { t: simdi, ligler: [], takimlar: [], maclar: [], lig: {} };
    for (const L of Object.values(D.ligler)) {
        try { const r = M.ligHesap(L, simdi, D.test && D.test.kalib); H.ligler.push(r.ozet); H.lig[L.k] = r.ozet; for (const t of r.takimlar) H.takimlar.push(t); for (const m of r.maclar) H.maclar.push(m); } catch (e) { H.hata = `${L.k}: ${e.message}`; }
        await bekle();
    }
    H.takim = new Map(H.takimlar.map(t => [t.id, t])); H.maclar.sort((a, b) => a.t - b.t); return H;
}
async function hazir() {
    if (!S.yukleniyor) S.yukleniyor = yukle().finally(() => { S.yukleniyor = null; });
    if (!S.D) await S.yukleniyor; else S.yukleniyor.catch(() => {});
    if (!S.H || Date.now() - S.hT > 30 * 6e4) {
        if (!S.hesap) { const D = S.D; S.hesap = hesapla(D).then(h => { S.H = h; S.hT = S.D === D ? Date.now() : 0; S.surum++; }).finally(() => { S.hesap = null; }); }
        if (!S.H) await S.hesap; else S.hesap.catch(() => {});
    }
    return S.H;
}
async function yenile(hepsi) {
    const T = S.tarama; if (T.calisiyor || !S.D) return; Object.assign(T, { calisiyor: true, yapilan: 0, toplam: 0, lig: '', basladi: Date.now() });
    try { if (hepsi) try { S.uzak = 0; await yukle(); } catch (e) {}
        const D = S.D, r = await V.hizli(D, { hepsi, tsButce: hepsi ? 30 : 15, ilerle: (n, t, lig) => Object.assign(T, { yapilan: n, toplam: t, lig }) });
        if (S.D === D && r.degisen.length) { D.alindi = Date.now(); S.hT = 0; if (S.hesap) await S.hesap; S.H = null; await hazir(); } T.sonuc = { bakilan: r.bakilan, yenilenen: r.degisen.length, hata: Object.keys(r.hata).length }; }
    catch (e) { T.sonuc = { hataMetni: e.message }; } finally { T.calisiyor = false; T.bitti = Date.now(); T.lig = ''; }
}

// ---------- Listeler ----------
const OYNANAN = new Set(['aktif', 'ara', 'donuyor', 'belirsiz']);
const LISTE = {
    canavar: [C.uygun, t => t.ort + t.av / t.n / 100],
    dunya: [t => t.puan != null, t => t.puan], lider: [t => t.lider, t => t.ort, 'guncel'], alt: [(t, L) => (!L.populer) && t.n >= 8, t => t.ort], son5: [t => t.s5.n === 5, t => t.s5.ort + t.s10.ort / 1000], son10: [t => t.s10.n === 10, t => t.s10.ort + t.ort / 1000],
    ev: [t => t.ic.n >= 4, t => t.ic.ort + t.ort / 1000], dep: [t => t.dis.n >= 4, t => t.dis.ort + t.ort / 1000], yeni: [t => t.yeni, t => t.puan], dusen: [t => t.dususte, t => t.once - t.s5.ort],
};
const SIRA = { puan: t => t.puan ?? -1, ort: t => t.ort, ag: t => t.ag, son5: t => t.s5.ort ?? -1, son10: t => t.s10.ort ?? -1, ev: t => t.ic.ort ?? -1, dep: t => t.dis.ort ?? -1, u25: t => t.u25, kg: t => t.kg };
const sayi = v => v === undefined || v === '' ? null : Number.isFinite(+v) ? +v : null;
function ligUyar(L, q, vars) {
    const d = q.durum || vars || 'oynanan';
    if (d === 'guncel') { if (L.durum.kod === 'bitti' && Date.now() - L.durum.sonMac > 60 * GUN) return false; }     // geçen sezondan kalan lig
    else if (d === 'oynanan' ? !OYNANAN.has(L.durum.kod) : d !== 'hepsi' && L.durum.kod !== d) return false;
    if (q.ulke && L.ulke !== q.ulke) return false; if (q.lig && L.k !== q.lig) return false;
    if (q.kademe && (q.kademe === '4' ? L.kademe < 4 : L.kademe !== +q.kademe)) return false; return true;
}
function puanli(H, q) {
    const ag = q.w ? M.agirlikOku(q.w) : null, mk = S.D.makine || {}, bas = S.D.makineBas || 0;
    return H.takimlar.map(t => { const p = M.puanla(t.bl, t.n, ag || undefined), y = mk[t.id]; return { ...t, puan: p, sinif: M.sinif(p), yeni: !!y && y > bas + 6 * SAAT && y > H.t - 7 * GUN }; });
}
const ligKisa = L => ({ k: L.k, ad: L.ad, ulke: L.ulke, kademe: L.kademe, sezon: L.sezonAd, durum: L.durum.kod, durumAd: L.durum.ad, kalite: L.kalite.seviye });
const satir = (t, H) => ({ ...t, lig: ligKisa(H.lig[t.lig]) });
function takimListe(H, q) {
    const [sec, sira, vars] = LISTE[q.liste] || LISTE.dunya, ara = String(q.q || '').toLocaleLowerCase('tr').trim(), prof = String(q.profil || '').split('').filter(x => M.PROFIL[x]);
    const e = { ort: sayi(q.minOrt), s5: sayi(q.min5), s10: sayi(q.min10), ev: sayi(q.minEv), dep: sayi(q.minDep), p: sayi(q.minPuan) };
    let l = puanli(H, q).filter(t => { const L = H.lig[t.lig]; return ligUyar(L, q, vars) && sec(t, L) && (e.ort == null || t.ort >= e.ort) && (e.s5 == null || t.s5.ort >= e.s5) && (e.s10 == null || t.s10.ort >= e.s10) && (e.ev == null || (t.ic.ort ?? -1) >= e.ev) && (e.dep == null || (t.dis.ort ?? -1) >= e.dep) && (e.p == null || (t.puan ?? -1) >= e.p) && prof.every(x => t.profil.includes(x)) && (!ara || `${t.ad} ${L.ad} ${L.ulke}`.toLocaleLowerCase('tr').includes(ara)); });
    if (q.sirala === 'ulke') l.sort((a, b) => { const x = H.lig[a.lig], y = H.lig[b.lig]; return x.ulke.localeCompare(y.ulke, 'tr') || x.kademe - y.kademe || x.ad.localeCompare(y.ad, 'tr'); });
    else { const f = SIRA[q.sirala] || sira; l.sort((a, b) => f(b) - f(a) || (b.puan ?? -1) - (a.puan ?? -1)); }
    return l;
}
function macListe(H, q) {
    const simdi = Date.now(), bas = q.bas ? Date.parse(q.bas + 'T00:00:00+03:00') : simdi - 10 * 6e4, bit = q.bit ? Date.parse(q.bit + 'T23:59:59+03:00') : simdi + Math.min(14, sayi(q.gun) || 7) * GUN, ag = q.w ? M.agirlikOku(q.w) : null, esik = sayi(q.minPuan) ?? M.AY.makine;
    const P = new Map(puanli(H, q).map(t => [t.id, t])), ara = String(q.q || '').toLocaleLowerCase('tr').trim();
    let l = H.maclar.filter(m => m.t >= Math.max(bas, simdi - 10 * 6e4) && m.t <= bit && ligUyar(H.lig[m.lig], q, 'hepsi') && (!ara || `${m.ev.ad} ${m.dep.ad} ${H.lig[m.lig].ad} ${H.lig[m.lig].ulke}`.toLocaleLowerCase('tr').includes(ara)));
    const oz = (x) => { const t = P.get(x.id), s5 = w => ({ n: w.n, ag: w.ag, yg: w.yg, ort: w.ort, yort: w.yort, form: w.form, dizi: w.dizi }); return { ...x, puan: ag && t ? t.puan : x.puan, genel: t ? t.puan : null, s5: t && s5(t.s5), s10: t && s5(t.s10), ic: t && t.ic, dis: t && t.dis, ort: t ? t.ort : null, yort: t ? t.yort : null, gy: t ? t.gy : null, n: t ? t.n : 0, arma: t ? t.arma : null, sira: t ? t.sira : null }; };
    l = l.map(m => ({ ...m, ev: oz(m.ev), dep: oz(m.dep), lig: ligKisa(H.lig[m.lig]) }));
    const mak = x => (x.genel ?? -1) >= esik || (x.puan ?? -1) >= esik;
    if (q.tur === 'potansiyel') return l.filter(m => m.tahmin).sort((a, b) => b.tahmin.golTop - a.tahmin.golTop);
    if (q.tur === 'uzunara') return l.filter(m => m.uzunAra);
    return l.filter(m => mak(m.ev) || mak(m.dep));
}
function takvim(H) {
    const g = k => H.ligler.filter(L => L.durum.kod === k).sort((a, b) => (a.durum.ilkMac || 9e15) - (b.durum.ilkMac || 9e15)), simdi = Date.now();
    return { ara: g('ara'), donuyor: g('donuyor'), yeni: g('yeni'), bekliyor: g('bekliyor'), hafta: g('aktif').filter(L => L.durum.haftaMac), bitti: g('bitti').length, belirsiz: g('belirsiz') };
}
function canliKarne(D) {
    const l = Object.values(D.kayit || {}).filter(x => x[6] != null), n = l.length, o = f => Math.round(1000 * l.reduce((s, x) => s + f(x), 0) / n) / 10, bek = Object.values(D.kayit || {}).length - n;
    if (n < 30) return { n, bekleyen: bek, yeterli: false };
    const pz = (i, y) => ({ tahmin: o(x => x[i] / 100), gercek: o(x => y(x) ? 1 : 0), isabet: o(x => (x[i] >= 50) === y(x) ? 1 : 0) });
    return { n, bekleyen: bek, yeterli: true, ilk: Math.min(...l.map(x => x[0])), u25: pz(1, x => x[6] + x[7] > 2), u35: pz(2, x => x[6] + x[7] > 3), kg: pz(3, x => x[6] > 0 && x[7] > 0) };
}
function ozet(H) {
    const D = S.D, say = {}; for (const L of H.ligler) say[L.durum.kod] = (say[L.durum.kod] || 0) + 1; const kay = {}; for (const L of H.ligler) kay[L.kaynak] = (kay[L.kaynak] || 0) + 1; const kal = {}; for (const L of H.ligler) kal[L.kalite.seviye] = (kal[L.kalite.seviye] || 0) + 1;
    return { ligSayisi: H.ligler.length, takimSayisi: H.takimlar.length, macSayisi: H.ligler.reduce((s, L) => s + L.mac, 0), ulkeSayisi: new Set(H.ligler.map(L => L.ulke)).size, durum: say, kaynaklar: kay, kalite: kal, guncel: D.alindi, tamTarama: D.tamTarama || D.alindi, veriKaynagi: S.kaynak, hata: S.hata, tarama: S.tarama, agirlik: M.AY.agirlik, profil: M.PROFIL,
        ulkeler: [...new Set(H.ligler.map(L => L.ulke))].sort((a, b) => a.localeCompare(b, 'tr')), ligler: H.ligler.map(L => ({ k: L.k, ad: L.ad, ulke: L.ulke, kademe: L.kademe })).sort((a, b) => a.ulke.localeCompare(b.ulke, 'tr') || a.kademe - b.kademe) };
}
// Takım ayrıntısı: bütün sezon maçları, bileşenler, yaklaşan maçlar
function ayrinti(H, id, q) {
    const t = puanli(H, q).find(x => x.id === id); if (!t) return null; const L = S.D.ligler[t.lig], r = M.ligHesap(L, Date.now(), S.D.test && S.D.test.kalib), k = id.slice(t.lig.length + 1);
    const lig = puanli(H, q).filter(x => x.lig === t.lig), kac = f => lig.filter(x => f(x) > f(t)).length + 1;
    return { ...satir(t, H), ligOzet: H.lig[t.lig], ligIci: { n: lig.length, gol: kac(x => x.ag), ort: kac(x => x.ort), son5: kac(x => x.s5.ort), puan: kac(x => x.puan ?? -1) }, maclar: (r.lst[k] || []).slice().reverse().map(m => ({ t: m.t, ev: m.ev, rakip: L.takim[m.rk], g: m.g, y: m.y, hg: m.hg, hy: m.hy })), yaklasan: macListeHepsi(H, id) };
}
function gunlukKupon() { hafta.tohum(); const G = structuredClone({ ...(avTohum.gunKupon || {}), ...(S.D.gunKupon || {}) }); return { guncel: S.D.alindi, ...AV.gunluk(AV.gunlukSonuc(G, S.D.ligler, Date.now()), Date.now()) }; }
// İnsan Bota Karşı: bir günün bütün maçları (kullanıcı kuponunu buradan yapar) ve seçimlerinin skoru
function secenek(H, gun) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(gun || '')) return []; const bas = Date.parse(gun + 'T00:00:00+03:00'), kal = (S.D.avTest || (hafta.tohum(), avTohum.test) || {}).kalib;
    return H.maclar.filter(m => m.tahmin && m.t > Date.now() && m.t >= bas && m.t < bas + 864e5).sort((a, b) => a.t - b.t).map(m => ({ id: m.id, t: m.t, lig: `${H.lig[m.lig].ulke} · ${H.lig[m.lig].ad}`, ev: m.ev.ad, dep: m.dep.ad, p: [m.tahmin.golEv, m.tahmin.golDep].map(l => +AV.olasilik(kal, l).toFixed(3)) }));
}
function skorlar(k) {
    const o = {}, bak = Object.create(null); for (const x of String(k || '').split(',').slice(0, 80)) { const i = x.indexOf(':'); if (i > 0) (bak[x.slice(0, i)] = bak[x.slice(0, i)] || new Set()).add(x.slice(i + 1)); }
    for (const lig in bak) if (Object.hasOwn(S.D.ligler, lig)) for (const m of S.D.ligler[lig].mac) if (bak[lig].has(String(m[0]))) o[`${lig}:${m[0]}`] = [m[4], m[5]]; return o;
}
// Haftanın Avı. Test ve karne tarama dosyasından gelir; ilk taramaya kadar depodaki kopya kullanılır.
let avTohum = null;
function hafta(H) {
    hafta.tohum();
    const D = S.D, simdi = Date.now(), T = D.avTest || avTohum.test || null, kayit = structuredClone(D.avKayit || avTohum.kayit || {}), ad = l => l.map(x => ({ ...x, ligAd: H.lig[x.lig] ? `${H.lig[x.lig].ulke} · ${H.lig[x.lig].ad}` : x.lig }));
    const k = AV.karne(AV.sonuclandir(kayit, D.ligler, simdi), simdi), t = T && T.yeterli ? { ...T, kalib: undefined, son: ad(T.son.slice().sort((a, b) => b.t - a.t)) } : null;
    return { guncel: D.alindi, ligSayisi: H.ligler.length, liste: T && T.yeterli ? AV.liste(H, T.kalib, simdi) : [], bekleyen: AV.bekleyen(H), test: t, karne: { ...k, son: ad(k.son) }, ay: AV.AY };
}
hafta.tohum = () => { if (!avTohum) try { avTohum = JSON.parse(fs.readFileSync(path.join(__dirname, 'gol-av-tohum.json'), 'utf8')); } catch (e) { avTohum = {}; } };
const macListeHepsi = (H, id) => H.maclar.filter(m => (m.ev.id === id || m.dep.id === id) && m.t > Date.now() - 10 * 6e4).slice(0, 4);

module.exports = function golAvcisi(app) {
    setTimeout(() => hazir().then(() => yenile(false)).catch(e => { S.hata = e.message; }), 45e3).unref();
    setInterval(() => hazir().then(() => yenile(false)).catch(e => { S.hata = e.message; }), 2 * SAAT).unref();
    app.get('/gol-ui.js', (req, res) => res.sendFile(path.join(__dirname, 'gol-ui.js')));
    const uc = (yol, f) => app.get(yol, async (req, res) => { try { res.json(await f(await hazir(), req.query, req)); } catch (e) { res.status(503).json({ hata: e.message }); } });
    uc('/api/gol/ozet', H => ozet(H));
    uc('/api/gol/takimlar', (H, q) => { const l = takimListe(H, q), b = Math.max(0, sayi(q.bas_) || 0), n = Math.min(200, Math.max(1, sayi(q.n) || 50)); return { toplam: l.length, bas: b, satirlar: l.slice(b, b + n).map(t => ({ ...satir(t, H), ...(q.liste === 'canavar' ? { hucum: C.hucum(t, S.D.ligler[t.lig]) } : {}) })) }; });
    uc('/api/gol/maclar', (H, q) => { const l = macListe(H, q), b = Math.max(0, sayi(q.bas_) || 0), n = Math.min(150, Math.max(1, sayi(q.n) || 40)); return { toplam: l.length, bas: b, satirlar: l.slice(b, b + n) }; });
    uc('/api/gol/ligler', (H, q) => H.ligler.filter(L => ligUyar(L, q, 'hepsi')).map(L => ({ ...L, liderler: L.liderler.map(x => ({ id: x.id, grup: x.grup, ad: H.takim.get(x.id)?.ad || '?' })) })).sort((a, b) => a.ulke.localeCompare(b.ulke, 'tr') || a.kademe - b.kademe));
    uc('/api/gol/av', H => hafta(H));
    uc('/api/gol/gunluk', () => gunlukKupon());
    uc('/api/gol/secenek', (H, q) => secenek(H, q.gun));
    uc('/api/gol/skor', (H, q) => skorlar(q.k));
    uc('/api/gol/takvim', H => ({ ...takvim(H), ilkMaclar: macListe(H, { tur: 'uzunara', gun: 7 }).slice(0, 80) }));
    uc('/api/gol/vitrin', (H, q) => { const g = (liste, n = 3) => { const l = takimListe(H, { ...q, liste }); return { toplam: l.length, ilk: l.slice(0, n).map(t => ({ id: t.id, ad: t.ad, arma: t.arma, lig: H.lig[t.lig].ad, ulke: H.lig[t.lig].ulke, puan: t.puan, ort: t.ort, s5: t.s5.ort, s10: t.s10.ort, ic: t.ic.ort, dis: t.dis.ort, ag: t.ag })) }; }, m = tur => { const l = macListe(H, { ...q, tur }); return { toplam: l.length, ilk: l.slice(0, 3).map(x => ({ id: x.id, t: x.t, ev: x.ev.ad, dep: x.dep.ad, lig: x.lig.ad, ulke: x.lig.ulke, gol: x.tahmin && x.tahmin.golTop })) }; }, T = takvim(H), d = [...T.donuyor, ...T.yeni];
        return { guncel: S.D.alindi, ligSayisi: H.ligler.length, takimSayisi: H.takimlar.length, dunya: { ...g('dunya'), makine: puanli(H, q).filter(t => OYNANAN.has(H.lig[t.lig].durum.kod) && t.puan >= M.AY.makine).length }, lider: g('lider'), alt: g('alt'), son5: g('son5'), son10: g('son10'), ev: g('ev'), dep: g('dep'), hafta: m('makine'), donen: { toplam: d.length, ara: T.ara.length, ilk: d.slice(0, 3).map(L => ({ k: L.k, ad: L.ad, ulke: L.ulke, t: L.durum.ilkMac })) }, potansiyel: m('potansiyel') }; });
    uc('/api/gol/test', H => ({ test: S.D.test ? { ...S.D.test, ligler: (S.D.test.ligler || []).map(x => ({ ...x, ad: H.lig[x.k]?.ad || x.k, ulke: H.lig[x.k]?.ulke || '' })) } : null, canli: canliKarne(S.D) }));
    app.get('/api/gol/takim/:id', async (req, res) => { try { const t = ayrinti(await hazir(), req.params.id, req.query); t ? res.json(t) : res.status(404).json({ hata: 'Takım bulunamadı' }); } catch (e) { res.status(503).json({ hata: e.message }); } });
    app.get('/api/gol/tara', (req, res) => res.json({ ...S.tarama, guncel: S.D && S.D.alindi }));
    app.post('/api/gol/tara', async (req, res) => {       // herkese açık site: en sık 10 dakikada bir
        if (S.tarama.calisiyor) return res.json({ basladi: false, neden: 'Tarama zaten sürüyor.' }); const k = 10 * 6e4 - (Date.now() - S.sonIstek);
        if (k > 0) return res.json({ basladi: false, neden: `Az önce tarandı. ${Math.ceil(k / 6e4)} dakika sonra yeniden taranabilir.` });
        try { await hazir(); } catch (e) { return res.status(503).json({ hata: e.message }); } S.sonIstek = Date.now(); yenile(true); res.json({ basladi: true });
    });
};
Object.assign(module.exports, { hesapla, canliKarne, S, hazir, _test: { takimListe, macListe, takvim, puanli } });
