// =====================================================================
//  HAFTANIN AVI — "takım gol atar" (0,5 Üst) seçici
//  Süzgeç: bu sezon oynadığı HER maçta gol atmış (en az 8 maç) VE bot olasılığı %85+.
//  Eşikler testten geldi (25 Aralık 2026, son 90 gün): ikisi birlikte %92,6; tek başına seri %83,6.
//  test()  : her maç yalnız önceki maçlarla sınanır. Ağır iş; yalnız gol-tara.js'te (GitHub) çalışır.
//  liste() : önümüzdeki günlerin seçimleri. kaydet()/sonuclandir(): maçtan önce yazılan karne.
// =====================================================================
const M = require('./gol-motor'), G = require('./garanti')._test;
const DK = 6e4, GUN = 864e5;
const AY = { minMac: 8, esik: 0.85, tavan: 0.93, testGun: 90 };      // tavan: %95+ dediği yerde testte fazla iyimser çıktı
const lojit = p => { p = Math.min(0.995, Math.max(0.005, p)); return Math.log(p / (1 - p)); };
const golAtar = l => 1 - Math.exp(-l), y1 = (a, n) => n ? Math.round(1000 * a / n) / 10 : null;

function gecmis(ligler, simdi) {
    const K = [];
    for (const L of ligler) for (const sz of new Set(L.mac.map(m => m[8]))) {
        const mac = L.mac.filter(m => m[8] === sz && m[1] * DK < simdi).sort((a, b) => a[1] - b[1]); if (mac.length < 25) continue;
        const fin = mac.map(m => ({ t: m[1] * DK, h: m[2], a: m[3], fh: m[4], fa: m[5], sh: null, sa: null })), say = {};
        let mod = null, hafta = -1, n = 0;
        for (const m of fin) {
            const w = Math.floor(m.t / (7 * GUN));
            if (w !== hafta) {      // model ve seriler haftada bir, yalnız o haftadan önceki maçlarla
                hafta = w; const bas = w * 7 * GUN;
                for (; n < fin.length && fin[n].t < bas; n++) for (const [id, g] of [[fin[n].h, fin[n].fh], [fin[n].a, fin[n].fa]]) { const o = say[id] = say[id] || { n: 0, s: 0 }; o.n++; if (g > 0) o.s++; }
                mod = n >= 20 ? G.kur(fin, n, bas, mod, M.MODEL) : null;
            }
            const l = mod && M.lambda(mod, m.h, m.a); if (!l) continue;
            for (const [id, rk, la, g, y, ev] of [[m.h, m.a, l.lh, m.fh, m.fa, 1], [m.a, m.h, l.la, m.fa, m.fh, 0]]) { const o = say[id]; K.push({ t: m.t, lig: L.k, ad: L.takim[id] || '?', rk: L.takim[rk] || '?', ev, p: golAtar(la), g, y, n: o.n, seri: o.n >= AY.minMac && o.s === o.n }); }
        }
    }
    return K.sort((a, b) => a.t - b.t);
}
const platt = l => l.length >= 400 ? G.platt(l.map(x => lojit(x.p)), l.map(x => x.g > 0 ? 1 : 0)) : null;
const duz = (K, p) => Math.min(AY.tavan, K ? G.kal(K, p) : p);
function test(ligler, simdi) {
    const K = gecmis(ligler, simdi), sinir = simdi - AY.testGun * GUN, eski = K.filter(x => x.t < sinir), yeni = K.filter(x => x.t >= sinir), kal = platt(eski);
    const o = { uretildi: simdi, gun: AY.testGun, kalib: platt(K), yeterli: !!kal && yeni.length >= 1000 }; if (!o.yeterli) return o;
    for (const x of yeni) x.q = duz(kal, x.p);
    const ozet = l => ({ n: l.length, dedi: y1(l.reduce((s, x) => s + x.q, 0), l.length), tuttu: y1(l.filter(x => x.g > 0).length, l.length) });
    const av = yeni.filter(x => x.seri && x.q >= AY.esik);
    return { ...o, hepsi: ozet(yeni), seri: ozet(yeni.filter(x => x.seri)), bot: ozet(yeni.filter(x => x.q >= AY.esik)), av: ozet(av),
        son: av.filter(x => x.t >= simdi - 7 * GUN).map(x => ({ t: x.t, lig: x.lig, ad: x.ad, rk: x.rk, ev: x.ev, p: Math.round(100 * x.q), g: x.g, y: x.y })) };
}

// İsabetli şut payı (son 12 maç, yalnız ESPN ligleri). Bilgi içindir; testte seçimi iyileştirmedi.
function sutPayi(lig, id) {
    const onb = G.D.onb; if (!onb) return null; const o = new Map();
    for (const k in onb) if (k.startsWith(lig + '|')) for (const e of onb[k].olaylar || []) if (e[4] >= 0 && e[6] >= 0 && e[7] >= 0 && e[6] + e[7] > 0 && (String(e[2]) === id || String(e[3]) === id)) o.set(e[0], e);
    const l = [...o.values()].sort((a, b) => b[1] - a[1]).slice(0, 12); if (l.length < 8) return null;
    let a = 0, b = 0; for (const e of l) { const ev = String(e[2]) === id; a += ev ? e[6] : e[7]; b += ev ? e[7] : e[6]; } return Math.round(100 * a / (a + b));
}
function liste(H, kalib, simdi, gun = 7) {
    const T = H.takim || new Map(H.takimlar.map(t => [t.id, t])), out = [];
    for (const m of H.maclar) {
        const L = H.lig[m.lig]; if (!m.tahmin || m.t <= simdi || m.t > simdi + gun * GUN || L.kalite.seviye === 'Düşük') continue;
        for (const [x, r, l, ev] of [[m.ev, m.dep, m.tahmin.golEv, true], [m.dep, m.ev, m.tahmin.golDep, false]]) {
            const s = T.get(x.id), z = T.get(r.id); if (!s || !z || s.n < AY.minMac || s.golsuz) continue;
            const p = duz(kalib, golAtar(l)); if (p < AY.esik) continue;
            out.push({ key: `${m.id}|${ev ? 1 : 2}`, mac: m.id, t: m.t, ev, lig: { k: L.k, ad: L.ad, ulke: L.ulke, kademe: L.kademe }, p: Math.round(1000 * p) / 10, uzunAra: m.uzunAra,
                takim: { id: s.id, ad: s.ad, arma: s.arma, n: s.n, sira: s.sira, siraN: s.siraN, grup: s.grup, ort: s.ort, dizi: s.s5.dizi, form: s.s5.form, saha: ev ? s.ic : s.dis, sut: sutPayi(L.k, s.id.slice(L.k.length + 1)) },
                rakip: { id: z.id, ad: z.ad, n: z.n, sira: z.sira, siraN: z.siraN, yort: z.yort, gy: z.gy } });
        }
    }
    return out.sort((a, b) => b.p - a.p || b.takim.n - a.takim.n || a.t - b.t);
}
// Şu an maçı olmayan (arada) liglerde hiç boş geçmemiş takımlar
const bekleyen = H => H.takimlar.filter(t => t.n >= 12 && !t.golsuz && ['ara', 'donuyor'].includes(H.lig[t.lig].durum.kod)).map(t => ({ id: t.id, ad: t.ad, arma: t.arma, n: t.n, ort: t.ort, sira: t.sira, lig: { k: t.lig, ad: H.lig[t.lig].ad, ulke: H.lig[t.lig].ulke }, donus: H.lig[t.lig].durum.ilkMac })).sort((a, b) => b.n - a.n || b.ort - a.ort).slice(0, 12);

// Karne: key → {t, lig, ad, rk, ev, p, yaz, g?, y?}. Maçtan önce yazılır; ilk yazılan yüzde değişmez, listeden sonradan düşse de silinmez.
function kaydet(kayit, l, simdi) { let n = 0; for (const x of l) if (!kayit[x.key] && x.t > simdi) { kayit[x.key] = { t: x.t, lig: x.lig.k, ad: x.takim.ad, rk: x.rakip.ad, ev: x.ev ? 1 : 0, p: x.p, yaz: simdi }; n++; } return n; }
function sonuclandir(kayit, ligler, simdi) {
    const bak = {}; for (const [k, x] of Object.entries(kayit)) if (x.g == null && x.t < simdi) (bak[x.lig] = bak[x.lig] || []).push([k, x]);
    for (const lig in bak) { const L = ligler[lig], b = new Map((L ? L.mac : []).map(m => [String(m[0]), m])); for (const [k, x] of bak[lig]) { const m = b.get(k.slice(lig.length + 1, k.lastIndexOf('|'))); if (m) { x.g = x.ev ? m[4] : m[5]; x.y = x.ev ? m[5] : m[4]; } else if (x.t < simdi - 14 * GUN) delete kayit[k]; } }
    for (const k in kayit) if (kayit[k].t < simdi - 200 * GUN) delete kayit[k];
    return kayit;
}
function karne(kayit, simdi) {
    const l = Object.values(kayit), b = l.filter(x => x.g != null), s = b.filter(x => x.t >= simdi - 7 * GUN).sort((x, y) => y.t - x.t);
    return { n: b.length, tuttu: b.filter(x => x.g > 0).length, dedi: b.length ? y1(b.reduce((t, x) => t + x.p / 100, 0), b.length) : null, bekleyen: l.length - b.length, ilk: l.length ? Math.min(...l.map(x => x.yaz)) : null, son: s };
}
// ---------- Günlük 3'lü kuponlar ----------
// Bir günün kuponları BİR kez yazılır (bir gün önce 12:00'den sonraki ilk taramada) ve bir daha değişmez.
// Her maç tek kuponda: önce Haftanın Avı süzgecinden geçenler, sonra bot %85+ olanlar. En fazla 10 kupon.
const TR = 3 * 3600e3, KUPON = { bacak: 3, enCok: 10, saat: 12 };
const gunAd = t => new Date(t + TR).toISOString().slice(0, 10), gunBas = g => Date.parse(g + 'T00:00:00+03:00');
function adaylar(H, kalib, bas, bit) {
    const T = H.takim || new Map(H.takimlar.map(t => [t.id, t])), out = [];
    for (const m of H.maclar) {
        const L = H.lig[m.lig]; if (!m.tahmin || m.t < bas || m.t >= bit || L.kalite.seviye === 'Düşük') continue;
        const c = [[m.ev, m.tahmin.golEv, 1], [m.dep, m.tahmin.golDep, 2]].map(([x, l, yan]) => { const s = T.get(x.id); return s && { key: `${m.id}|${yan}`, t: m.t, lig: m.lig, ligAd: `${L.ulke} · ${L.ad}`, ev: m.ev.ad, dep: m.dep.ad, takim: x.ad, p: +duz(kalib, golAtar(l)).toFixed(4), seri: `${s.n - s.golsuz}/${s.n}`, av: s.n >= AY.minMac && !s.golsuz }; }).filter(x => x && x.p >= AY.esik).sort((a, b) => b.av - a.av || b.p - a.p);
        if (c[0]) out.push(c[0]);
    }
    return out.sort((a, b) => b.p - a.p || a.t - b.t);
}
function kuponKur(l) {
    const n = KUPON.bacak, av = l.filter(x => x.av), k = av.slice(0, av.length - av.length % n), s = new Set(k), sira = [...k, ...l.filter(x => !s.has(x))], out = [];
    for (let i = 0; i + n <= sira.length && out.length < KUPON.enCok; i += n) { const b = sira.slice(i, i + n); out.push({ no: out.length + 1, yontem: b.every(x => x.av) ? 'av' : 'bot', p: +b.reduce((c, x) => c * x.p, 1).toFixed(4), bacaklar: b.sort((x, y) => x.t - y.t) }); }
    return out;
}
function gunlukYaz(G, H, kalib, simdi) {
    const yeni = [];
    for (const t of [simdi, simdi + GUN]) { const g = gunAd(t), bas = gunBas(g); if (G[g] || simdi < bas - (24 - KUPON.saat) * 3600e3) continue; const k = kuponKur(adaylar(H, kalib, Math.max(bas, simdi + 30 * DK), bas + GUN)); if (k.length) { G[g] = { yazildi: simdi, kuponlar: k }; yeni.push(`${g}: ${k.length} kupon`); } }
    return yeni;
}
function gunlukSonuc(G, ligler, simdi) {
    const bak = {}; for (const g in G) for (const k of G[g].kuponlar) for (const b of k.bacaklar) if (b.g == null && !b.iptal && b.t < simdi) (bak[b.lig] = bak[b.lig] || []).push(b);
    for (const lig in bak) {
        const mac = new Map((ligler[lig]?.mac || []).map(m => [`${lig}:${m[0]}`, m]));
        for (const b of bak[lig]) { const m = mac.get(b.key.slice(0, b.key.lastIndexOf('|'))), ev = b.key.endsWith('|1'); if (m) { b.g = ev ? m[4] : m[5]; b.y = ev ? m[5] : m[4]; } else if (b.t < simdi - 5 * GUN) b.iptal = true; }      // 5 günde sonuç yoksa oynanmadı sayılır
    }
    for (const g in G) if (gunBas(g) < simdi - 400 * GUN) delete G[g];
    return G;
}
const bacakDurum = b => b.g != null ? (b.g > 0 ? 'tuttu' : 'yatti') : b.iptal ? 'iptal' : 'bekliyor';
function kuponDurum(k) { const d = k.bacaklar.map(bacakDurum); return d.includes('yatti') ? 'yatti' : d.includes('bekliyor') ? 'bekliyor' : d.includes('iptal') ? 'iptal' : 'tuttu'; }
// Kupon oranına yalnız üç maçı da biten kuponlar girer (erken yatanlar tek başına sayılıp oranı bozmasın)
function puan(gunler) {
    const s = () => ({ biten: 0, tuttu: 0, dedi: 0 }), o = { kupon: s(), mac: s(), av: s(), bot: s(), bekleyen: 0, iptal: 0 }, ek = (x, p, ok) => { x.biten++; x.dedi += p; if (ok) x.tuttu++; };
    for (const g of gunler) for (const k of g.kuponlar) { const d = k.bacaklar.map(bacakDurum); k.bacaklar.forEach((b, i) => { if (d[i] === 'tuttu' || d[i] === 'yatti') { ek(o.mac, b.p, d[i] === 'tuttu'); ek(b.av ? o.av : o.bot, b.p, d[i] === 'tuttu'); } }); if (d.includes('bekliyor')) o.bekleyen++; else if (d.includes('iptal')) o.iptal++; else ek(o.kupon, k.p, d.every(x => x === 'tuttu')); }
    for (const x of [o.kupon, o.mac, o.av, o.bot]) { x.yuzde = y1(x.tuttu, x.biten); x.dediYuzde = y1(x.dedi, x.biten); x.beklenen = Math.round(10 * x.dedi) / 10; delete x.dedi; } return o;
}
function gunluk(G, simdi) {
    const gunler = Object.keys(G).sort().map(g => ({ gun: g, ...G[g], kuponlar: G[g].kuponlar.map(k => ({ ...k, durum: kuponDurum(k), bacaklar: k.bacaklar.map(b => ({ ...b, durum: bacakDurum(b) })) })) })), ilk = gunler[0]?.gun || null;
    const ay = ilk ? gunler.filter(g => gunBas(g.gun) < gunBas(ilk) + 30 * GUN) : [];
    return { bugun: gunAd(simdi), ilk, bitis: ilk ? gunAd(gunBas(ilk) + 29 * GUN) : null, kacinci: ilk ? Math.max(0, Math.round((gunBas(gunAd(simdi)) - gunBas(ilk)) / GUN) + 1) : 0, ay: puan(ay), hepsi: puan(gunler), gunler: gunler.reverse().map(g => ({ ...g, puan: puan([g]) })) };
}
module.exports = { olasilik: (kalib, l) => duz(kalib, golAtar(l)), gunlukYaz, gunlukSonuc, gunluk, adaylar, kuponKur, AY, test, liste, bekleyen, kaydet, sonuclandir, karne };
