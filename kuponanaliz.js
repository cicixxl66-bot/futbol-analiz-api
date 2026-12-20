// =====================================================================
//  KUPON ANALİZİ — kullanıcının kendi kuponu
//  Kupon ekran görüntüsünden (tarayıcıda metne çevrilir ya da .env'de
//  GEMINI_API_KEY varsa yapay zekâ okur), yapıştırılan metinden ya da elle
//  girilir. Her maç botun maç listesinde bulunur (lig modeli, Avrupa
//  kupaları, 63 dünya ligi), bahis türü botun pazar listesine çevrilir:
//  bacak bacak tutma olasılığı, adil oran, değer; kuponun toplam tutma
//  olasılığı ve daha güvenli hale getirme önerileri.
// =====================================================================
const T = require('./tahmin');
const IC = require('./fikstur');
const AV = require('./avrupa');
const GR = require('./garanti');
const HK = () => require('./hazirkupon')._test;
const TK = () => { try { return require('./takip')._test; } catch (e) { return null; } };

const GUN = 864e5, G = 8, N = G ** 4;
const hucre = c => [Math.floor(c / 512), Math.floor(c / 64) % 8, Math.floor(c / 8) % 8, c % 8];   // İY ev, İY dep, 2Y ev, 2Y dep
const sonucu = (a, b) => a > b ? '1' : a < b ? '2' : 'X';

// ---------- Betnano oranları ("Tüm Maçlar Canlı" servisi) ----------
const CANLI_SITE = (process.env.TUM_MACLAR_SITE || 'https://tum-maclar-canli.onrender.com/').replace(/\/?$/, '/');
let BN = { t: 0, v: [], yuk: null };
function betnano() {
    if (Date.now() - BN.t < 15 * 60e3 || BN.yuk) return BN.yuk || Promise.resolve(BN.v);
    BN.yuk = fetch(`${CANLI_SITE}api/canli/maclar?mod=hepsi&bitis=${Date.now() + 8 * GUN}`, { signal: AbortSignal.timeout(70000) }).then(r => r.json())
        .then(l => { BN.v = (Array.isArray(l) ? l : []).filter(m => !m.canli && m.ms && +m.ms['1'] > 1 && +m.ms.X > 1 && +m.ms['2'] > 1).map(m => ({ ...m, e: GR.adParca(m.ev), d: GR.adParca(m.dep) })); KC.clear(); })
        .catch(() => {}).finally(() => { BN.t = Date.now(); BN.yuk = null; });
    return BN.yuk;
}
function bnBul(x) {
    const e = GR.adParca(x.ev), d = GR.adParca(x.dep);
    const c = BN.v.filter(m => Math.abs(m.baslama - x.t) <= 3 * 3600e3).map(m => ({ m, s: Math.min(GR.benzer(e, m.e), GR.benzer(d, m.d)) })).filter(z => z.s >= 0.5).sort((a, b) => b.s - a.s);
    return c[0] && !(c[1] && c[1].s === c[0].s) ? c[0].m : null;
}

// ---------- Bütün kaynaklardan önümüzdeki maçlar ----------
let LC = { t: 0, v: [] };
async function liste() {
    betnano();
    if (Date.now() - LC.t < 3 * 60e3 && LC.v.length) return LC.v;
    await Promise.all([GR.hazir(), IC.hazir(), AV.hazir()].map(p => Promise.resolve(p).catch(() => {})));
    const simdi = Date.now(), bitis = simdi + 8 * GUN, out = new Map(), parca = new Map();
    const P = s => { if (!parca.has(s)) parca.set(s, GR.adParca(s)); return parca.get(s); };
    for (const g of GR.gelecekMaclar()) out.set('g' + g.espn, { id: 'g' + g.espn, espn: g.espn, slug: g.slug, ev: g.ev, dep: g.dep, lig: g.lig, t: g.t });
    for (const a of AV.maclar(bitis) || []) out.set(a.id, { id: a.id, espn: a.id.slice(1), ev: a.ev, dep: a.dep, lig: a.lig, t: a.baslama, a });
    const bul = (ev, dep, t) => { const e = P(ev), d = P(dep); for (const x of out.values()) if (Math.abs(x.t - t) <= 3 * 3600e3 && GR.benzer(e, P(x.ev)) >= 0.5 && GR.benzer(d, P(x.dep)) >= 0.5) return x; return null; };
    for (const { g, c } of IC.tumMaclar()) {
        const t = g.start_ts * 1000; if (t < simdi - 3 * 3600e3 || t > bitis) continue;
        const x = (String(g.id).startsWith('e') && out.get('g' + String(g.id).slice(1))) || bul(g.team1_name, g.team2_name, t);
        if (x) x.f = { g, c }; else out.set('f' + g.id, { id: 'f' + g.id, ev: g.team1_name.trim(), dep: g.team2_name.trim(), lig: c.name, t, f: { g, c } });
    }
    for (const x of out.values()) x.ara = [...P(x.ev), ...P(x.dep)].join(' ');
    LC = { t: Date.now(), v: [...out.values()].sort((a, b) => a.t - b.t) };
    return LC.v;
}

// ---------- Bir maçın bütün pazarları ----------
const genelAd = ad => ad.replace(/^Ev /, 'Ev sahibi ').replace(/^Dep /, 'Deplasman ').replace('MS 1 (Ev)', 'MS 1').replace('MS 2 (Dep)', 'MS 2');
const KC = new Map();
function katalog(x) {
    const c = KC.get(x.id); if (c && Date.now() - c.t < 10 * 60e3) return c.v;
    let m = null, kaynak = '', tam = false, mm = null;
    let gp = x.slug ? GR.macOlasilik(x.slug, x.espn) : null;
    const bn = gp?.o ? null : bnBul(x), GT = GR._test;
    if (x.f) {
        try { mm = T.macModeli({ ligId: x.f.c.id, ligAd: x.f.c.name, ev: x.f.g.team1_name, dep: x.f.g.team2_name, zaman: x.t }); } catch (e) { mm = null; }
        if (mm && mm.ortEv.mac >= 4 && mm.ortDep.mac >= 4 && !(mm.m.sadeceMS && gp)) { m = mm.m; tam = !m.sadeceMS; kaynak = tam ? 'lig modeli (gol, yarılar, kart, korner)' : 'lig modeli (yalnız maç sonucu)'; } else mm = null;
    }
    if (!m && x.a?.m) { m = x.a.m; kaynak = 'Avrupa kupaları modeli (gol)'; }
    if (!m && gp) { const { lh, la } = gp.p; m = { l1e: lh * 0.44, l2e: lh * 0.56, l1d: la * 0.44, l2d: la * 0.56, ye: 2, yd: 2, ce: 5, cd: 4, phiY: 1.2, phiC: 1.2 }; kaynak = 'dünya ligleri modeli (gol)'; }
    if (!m && bn) {   // botun verisi yok ama Betnano oranı var: yalnızca maç sonucu ve çifte şans, piyasa olasılığıyla
        const pv = GT.piyasaP([+bn.ms['1'], +bn.ms.X, +bn.ms['2']]), fav = pv[0] >= pv[2] ? 0 : 2, pazar = new Map();
        const ekle = (ad, grup, p) => pazar.set(ad, { ad, grup, tur: 'bag', p, ham: p });
        ekle('MS 1 (Ev)', 'ms1x2', fav === 0 ? GT.kal(GT.PIYASA_KAL.ms, pv[0]) : pv[0]); ekle('MS Beraberlik', 'ms1x2', pv[1]); ekle('MS 2 (Dep)', 'ms1x2', fav === 2 ? GT.kal(GT.PIYASA_KAL.ms, pv[2]) : pv[2]);
        ekle('Çifte Şans 1X', 'cs', fav === 0 ? GT.kal(GT.PIYASA_KAL.cs, pv[0] + pv[1]) : pv[0] + pv[1]); ekle('Çifte Şans X2', 'cs', fav === 2 ? GT.kal(GT.PIYASA_KAL.cs, pv[1] + pv[2]) : pv[1] + pv[2]); ekle('Çifte Şans 12', 'cs', pv[0] + pv[2]);
        const v = { pazar, P: null, kaynak: 'yalnızca Betnano oranı (botun bu takımlar için verisi yok)', tam: false, gp: { o: [+bn.ms['1'], +bn.ms.X, +bn.ms['2']], oKaynak: 'Betnano' }, m: null };
        KC.set(x.id, { t: Date.now(), v }); return v;
    }
    if (!m) { KC.set(x.id, { t: Date.now(), v: null }); return null; }
    // Dünya ligleri dışındaki maçta (lig modeli, Avrupa) Betnano oranı varsa maç sonucuna piyasa katılır
    if (!gp && bn) {
        const B0 = HK().bacaklar({ m, ev: 'Ev', dep: 'Dep' }, 0), pr = ad => B0.hepsi.find(l => l.ad === ad)?.p;
        const pm = [pr('MS 1 (Ev)'), pr('MS Beraberlik'), pr('MS 2 (Dep)')];
        if (pm.every(v => v > 0)) { const o = [+bn.ms['1'], +bn.ms.X, +bn.ms['2']], pv = GT.havuz(pm, GT.piyasaP(o), GT.AY.piyasaModel), fav = pv[0] >= pv[2] ? 0 : 2;
            gp = { pv, fav, o, oKaynak: 'Betnano', cal: { ms: GT.kal(GT.PIYASA_KAL.ms, pv[fav]), cs: GT.kal(GT.PIYASA_KAL.cs, pv[fav] + pv[1]), gol: null } }; }
    }
    const B = HK().bacaklar({ m, ev: 'Ev', dep: 'Dep' }, 0), P = B.P, pazar = new Map();
    for (const l of B.hepsi) if (tam || (l.grup !== 'kart' && l.grup !== 'korner')) pazar.set(l.ad, { ...l, ham: l.p });
    const ek = (ad, grup, f) => { const mk = new Uint8Array(N); let p = 0; for (let i = 0; i < N; i++) if (f(...hucre(i))) { mk[i] = 1; p += P[i]; } pazar.set(ad, { ad, grup, tur: 'gol', mk, p, ham: p }); };
    if (!m.sadeceMS) {
        for (const r of ['1', 'X', '2']) ek(`İY ${r}`, 'iysonuc', (h1, a1) => sonucu(h1, a1) === r);
        for (const r of ['1', 'X', '2']) for (const q of ['1', 'X', '2']) ek(`İY/MS ${r}/${q}`, 'iyms', (h1, a1, h2, a2) => sonucu(h1, a1) === r && sonucu(h1 + h2, a1 + a2) === q);
        ek('İY KG Var', 'iykg', (h1, a1) => h1 > 0 && a1 > 0);
        ek('2Y KG Var', '2ykg', (h1, a1, h2, a2) => h2 > 0 && a2 > 0); ek('2Y KG Yok', '2ykg', (h1, a1, h2, a2) => !(h2 > 0 && a2 > 0));
    }
    // Maç sonucu ve çifte şans: dünya ligleri modelinde piyasa oranı ve test düzeltmesi var → onu kullan
    if (gp) {
        const set = (ad, p) => { const l = pazar.get(ad); if (l) l.p = p; }, f = gp.fav, pv = gp.pv;
        set('MS 1 (Ev)', f === 0 ? gp.cal.ms : pv[0]); set('MS Beraberlik', pv[1]); set('MS 2 (Dep)', f === 2 ? gp.cal.ms : pv[2]);
        set('Çifte Şans 1X', f === 0 ? gp.cal.cs : pv[0] + pv[1]); set('Çifte Şans X2', f === 2 ? gp.cal.cs : pv[1] + pv[2]); set('Çifte Şans 12', pv[0] + pv[2]);
        if (gp.cal.gol != null) set(f === 0 ? 'Ev 0.5 Üst' : 'Dep 0.5 Üst', gp.cal.gol);
    }
    // Lig modelinde: "Tutma oranları" testinde bot o bahis türünde fazla iddialı çıktıysa olasılığı o oranda düşür (ör. kart alt)
    if (tam) {
        const tk = TK()?.K?.sonuc?.pazarlar || [];
        for (const l of pazar.values()) { if (l.p !== l.ham || l.ham < 0.7) continue; const z = tk.find(y => y.ad === genelAd(l.ad)); if (z && z.n >= 50 && z.tahmin > 0) l.p = Math.min(0.99, l.ham * Math.max(0.85, Math.min(1.1, z.gercek / z.tahmin))); }
    }
    const v = { pazar, P, kaynak, tam, gp, m };
    if (!x.f || T._test.D.son) KC.set(x.id, { t: Date.now(), v });   // lig verisi henüz yüklenmediyse önbelleğe alma
    return v;
}
// Katalogda olmayan gol çizgisi (ör. Maç 5.5 Alt) istenirse hesapla
function pazarAl(k, ad) {
    if (!ad) return null;
    if (k.pazar.has(ad)) return k.pazar.get(ad);
    if (!k.P) return null;
    const r = ad.match(/^(Maç|İY|2Y|Ev|Dep) (\d+)\.5 (Üst|Alt)$/); if (!r) return null;
    const c = +r[2] + 0.5, f = { 'Maç': (a, b, c2, d) => a + b + c2 + d, 'İY': (a, b) => a + b, '2Y': (a, b, c2, d) => c2 + d, 'Ev': (a, b, c2) => a + c2, 'Dep': (a, b, c2, d) => b + d }[r[1]];
    const mk = new Uint8Array(N); let p = 0; for (let i = 0; i < N; i++) { const h = hucre(i), v = f(...h); if (r[3] === 'Üst' ? v > c : v < c) { mk[i] = 1; p += k.P[i]; } }
    const l = { ad, grup: 'ek' + r[1], tur: 'gol', mk, p, ham: p }; k.pazar.set(ad, l); return l;
}
const SIRA = ad => ({ 'MS 1 (Ev)': 1, 'MS Beraberlik': 2, 'MS 2 (Dep)': 3 }[ad] || 0);
const gorunur = (ad, x) => ad.replace(/^Ev /, x.ev + ' ').replace(/^Dep /, x.dep + ' ').replace('(Ev)', `(${x.ev})`).replace('(Dep)', `(${x.dep})`);
const GRUP_AD = [['ms1x2', 'Maç sonucu'], ['cs', 'Çifte şans'], ['ms', 'Maç alt/üst'], ['kg', 'Karşılıklı gol'], ['evg', 'Ev sahibi golleri'], ['depg', 'Deplasman golleri'],
    ['iysonuc', 'İlk yarı sonucu'], ['iy', 'İlk yarı alt/üst'], ['iykg', 'İlk yarı karşılıklı gol'], ['2y', 'İkinci yarı alt/üst'], ['2ykg', 'İkinci yarı karşılıklı gol'], ['iyms', 'İlk yarı / maç sonu'], ['kart', 'Sarı kart'], ['korner', 'Korner']];

// ---------- Bahis yazısı → pazar ----------
const norm = s => String(s || '').toLocaleLowerCase('tr').replace(/,/g, '.').replace(/ı/g, 'i').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
const X = c => c === '0' || c === 'x' ? 'X' : c;
function pazarBul(ham, x) {
    let s = ' ' + norm(ham) + ' ';
    if (x) for (const [ad, k] of [[x.ev, ' §e '], [x.dep, ' §d ']]) for (const t of GR.adParca(ad)) if (t.length >= 3) s = s.replace(new RegExp(`\\b${t}\\w*`, 'g'), k);
    s = s.replace(/alt\s*\/\s*ust|ust\s*\/\s*alt|\ba\s*\/\s*u\b|\bu\s*\/\s*a\b/g, ' ');
    const cz = (s.match(/(\d{1,2})\.5/) || [])[1], cizgi = cz != null ? cz + '.5' : null;
    const yon = /(\bust\b|\bover\b|\d\.5\s*u\b|\bu\s*\d\.5|\+\s*\d\.5)/.test(s) ? 'Üst' : /(\balt\b|\bunder\b|\d\.5\s*a\b|\ba\s*\d\.5|-\s*\d\.5)/.test(s) ? 'Alt' : null;
    const iy = /(\biy\b|ilk ?yari|\b1\.? ?yari|\bdevre\b|\b1h\b)/.test(s), y2 = /(\b2y\b|ikinci ?yari|\b2\.? ?yari|\b2h\b)/.test(s);
    let m = s.match(/(?:iy\s*\/\s*ms|ilk ?yari\s*\/\s*mac ?sonu|\bht\s*\/\s*ft)\D*?([12x0])\s*[\/-]\s*([12x0])/);
    if (m) return `İY/MS ${X(m[1])}/${X(m[2])}`;
    if (/kart/.test(s) && cizgi && yon) return `Sarı Kart ${cizgi} ${yon}`;
    if (/(korner|kose)/.test(s) && cizgi && yon) return `Korner ${cizgi} ${yon}`;
    if (/(\bkg\b|karsilikli|iki takim(da)? gol|btts|\bkgv\b|\bkgy\b)/.test(s)) {
        const v = /(\bvar\b|\bevet\b|\byes\b|\bkgv\b)/.test(s) ? 'Var' : /(\byok\b|\bhayir\b|\bno\b|\bkgy\b)/.test(s) ? 'Yok' : null;
        if (v) return iy ? (v === 'Var' ? 'İY KG Var' : 'İY KG Yok') : y2 ? `2Y KG ${v}` : `KG ${v}`;
    }
    const cs = s.match(/(?<![\d.])(1\s*[-\/]?\s*x|x\s*[-\/]?\s*2|1\s*[-\/]\s*2|12)(?![\d.])/);
    if (cs && (/(cifte|\bcs\b|\bdc\b|double)/.test(s) || /x/.test(cs[1]))) { const k = cs[1].replace(/[\s\/-]/g, ''); return `Çifte Şans ${k === '1x' ? '1X' : k === 'x2' ? 'X2' : '12'}`; }
    if (cizgi && yon) {
        const takim = /§e/.test(s) || /(ev sahibi|\b1\.? takim|\bev\b)/.test(s) ? 'Ev' : /§d/.test(s) || /(deplasman|\b2\.? takim|\bdep\b)/.test(s) ? 'Dep' : null;
        if (iy) return `İY ${cizgi} ${yon}`;
        if (y2) return `2Y ${cizgi} ${yon}`;
        if (takim && !(/§e/.test(s) && /§d/.test(s)) && !/(toplam|\bmac\b)/.test(s)) return `${takim} ${cizgi} ${yon}`;
        return `Maç ${cizgi} ${yon}`;
    }
    if (/(gol atar|gol atacak|gol bulur|to score)/.test(s)) { if (/§e|\bev\b/.test(s) && !/§d/.test(s)) return 'Ev 0.5 Üst'; if (/§d|\bdep/.test(s) && !/§e/.test(s)) return 'Dep 0.5 Üst'; }
    const tek = s.match(/(?<![\d.\/])([12x0])(?![\d.\/])/);
    if (iy && !y2) { if (tek) return `İY ${X(tek[1])}`; if (/berabere/.test(s)) return 'İY X'; }
    if (/(berabere|beraberlik|\bdraw\b)/.test(s)) return 'MS Beraberlik';
    if (/(kazan|galib|\bwin\b)/.test(s)) { if (/§e/.test(s) && !/§d/.test(s)) return 'MS 1 (Ev)'; if (/§d/.test(s) && !/§e/.test(s)) return 'MS 2 (Dep)'; }
    const ms = s.match(/(?:\bms\b|mac sonucu|\bsonuc\b|\btaraf\b|1x2)\D{0,14}?(?<![\d.\/])([12x0])(?![\d.\/])/) || (s.trim().match(/^([12x0])$/));
    if (ms) return ms[1] === '1' ? 'MS 1 (Ev)' : ms[1] === '2' ? 'MS 2 (Dep)' : 'MS Beraberlik';
    return null;
}

// ---------- Metinden kupon (ekran görüntüsünden okunan ya da yapıştırılan) ----------
const ORAN_RE = /(?<![\d:\/.])(\d{1,2}[.,]\d{2})(?![\d:\/])/g;
const ATLA_SATIR = /(toplam|kazanc|tutar|miktar|yatir|bakiye|maks|misli|bonus|kupon no|olasi)/i;
async function metindenKupon(metin) {
    const L = await liste();
    const satir = String(metin || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean).slice(0, 200);
    const tok = satir.map(s => GR.adParca(s));
    const gecer = (tp, st) => { let n = 0, uz = 0; for (const t of tp) { if (t.length < 3) continue; uz++; for (const y of st) if (y === t || (t.length >= 4 && y.length >= 4 && (y.startsWith(t) || t.startsWith(y)))) { n++; break; } } return uz && n / uz >= 0.5 ? n / uz : 0; };
    const aday = [];
    for (const x of L) {
        const e = GR.adParca(x.ev), d = GR.adParca(x.dep); let en = null;
        for (let i = 0; i < satir.length; i++) {
            const se = gecer(e, tok[i]); if (!se) continue;
            for (let j = i; j <= Math.min(satir.length - 1, i + 2); j++) { const sd = gecer(d, tok[j]); if (sd && (!en || se + sd > en.s)) en = { x, i, j, s: se + sd }; }
            for (let j = Math.max(0, i - 2); j < i; j++) { const sd = gecer(d, tok[j]); if (sd && (!en || se + sd - 0.2 > en.s)) en = { x, i: j, j: i, s: se + sd - 0.2 }; }
        }
        if (en) aday.push(en);
    }
    aday.sort((a, b) => b.s - a.s || a.x.t - b.x.t);
    const tutulan = new Set(), bulunan = [];
    for (const a of aday) { if (tutulan.has(a.i) || tutulan.has(a.j)) continue; tutulan.add(a.i); tutulan.add(a.j); bulunan.push(a); }
    bulunan.sort((a, b) => a.i - b.i);
    const bacaklar = bulunan.map((a, n) => {
        const son = n + 1 < bulunan.length ? bulunan[n + 1].i - 1 : satir.length - 1;
        const seg = []; for (let k = a.i; k <= son; k++) seg.push(k);
        const pazarSatir = seg.filter(k => k !== a.i && k !== a.j && !ATLA_SATIR.test(satir[k]));
        let secim = null, ham = '', ms = -1;
        for (const k of pazarSatir) { const p = pazarBul(satir[k], a.x); if (p) { secim = p; ham = satir[k]; ms = k; break; } }
        if (!secim && pazarSatir.length) { const t = pazarSatir.map(k => satir[k]).join(' '); secim = pazarBul(t, a.x); if (secim) ham = t; }
        if (!secim) { const t = [...new Set([satir[a.i], satir[a.j]])].join(' '); const p = pazarBul(t, a.x); if (p) { secim = p; ham = t; } }
        const sayilar = k => [...satir[k].matchAll(ORAN_RE)].map(r => +r[1].replace(',', '.')).filter(v => v >= 1.01 && v <= 60);
        let oran = null;
        const sira = ms >= 0 ? [ms, ...seg.filter(k => k > ms), ...seg.filter(k => k < ms)] : seg.slice().reverse();
        for (const k of sira) { if (ATLA_SATIR.test(satir[k])) continue; const v = sayilar(k); if (v.length) { oran = ms >= 0 && k === ms ? v[v.length - 1] : v[0]; break; } }
        return { macId: a.x.id, ev: a.x.ev, dep: a.x.dep, lig: a.x.lig, t: a.x.t, secim, secimAd: secim ? gorunur(secim, a.x) : null, ham: ham || satir.slice(a.i, son + 1).join(' / '), oran };
    });
    const mk = String(metin || '').match(/(?:miktar|tutar|yatir\w*|bahis tutari|kupon bedeli)\D{0,12}(\d+(?:[.,]\d+)?)/i);
    const oranSayisi = satir.filter(s => !ATLA_SATIR.test(s)).reduce((n, s) => n + [...s.matchAll(ORAN_RE)].length, 0);
    return { bacaklar, miktar: mk ? +mk[1].replace(',', '.') : null, satir: satir.length, eksikOlabilir: oranSayisi > bacaklar.length };
}

// ---------- Analiz ----------
function sonucTuttu(ad, fh, fa) {   // yalnızca maç sonu skoruyla belli olan bahisler
    let r;
    if (ad === 'MS 1 (Ev)') return fh > fa; if (ad === 'MS 2 (Dep)') return fa > fh; if (ad === 'MS Beraberlik') return fh === fa;
    if (ad === 'Çifte Şans 1X') return fh >= fa; if (ad === 'Çifte Şans X2') return fa >= fh; if (ad === 'Çifte Şans 12') return fh !== fa;
    if (ad === 'KG Var') return fh > 0 && fa > 0; if (ad === 'KG Yok') return !(fh > 0 && fa > 0);
    if ((r = ad.match(/^(Maç|Ev|Dep) (\d+\.5) (Üst|Alt)$/))) { const v = r[1] === 'Maç' ? fh + fa : r[1] === 'Ev' ? fh : fa; return r[3] === 'Üst' ? v > +r[2] : v < +r[2]; }
    return null;
}
function guvenliler(k, l, x) {
    const out = [];
    if (l.tur === 'gol' && l.mk) {
        for (const a of k.pazar.values()) {
            if (a === l || a.tur !== 'gol' || !a.mk || a.p < Math.max(l.p + 0.08, 0.6) || a.p > 0.92) continue;
            let kapsar = true; for (let i = 0; i < N; i++) if (l.mk[i] && !a.mk[i] && k.P[i] > 1e-6) { kapsar = false; break; }
            if (kapsar) out.push(a);
        }
    } else {
        const r = l.ad.match(/^(Sarı Kart|Korner) (\d+\.5) (Üst|Alt)$/);
        if (r) for (const a of k.pazar.values()) { const q = a.ad.match(/^(Sarı Kart|Korner) (\d+\.5) (Üst|Alt)$/); if (q && q[1] === r[1] && q[3] === r[3] && (r[3] === 'Üst' ? +q[2] < +r[2] : +q[2] > +r[2]) && a.p >= l.p + 0.08 && a.p <= 0.92) out.push(a); }
    }
    return out.sort((a, b) => a.p - b.p).slice(0, 2).map(a => ({ secim: a.ad, secimAd: gorunur(a.ad, x), p: a.p, oran: tahminiOran(k, a.ad, a.p) }));
}
function tahminiOran(k, ad, p) {
    const o = k.gp?.o;
    if (o) { const i = { 'MS 1 (Ev)': [0], 'MS Beraberlik': [1], 'MS 2 (Dep)': [2], 'Çifte Şans 1X': [0, 1], 'Çifte Şans X2': [1, 2], 'Çifte Şans 12': [0, 2] }[ad];
        if (i) return { deger: +(1 / i.reduce((s, j) => s + 1 / o[j], 0)).toFixed(2), kaynak: k.gp.oKaynak + (i.length > 1 ? ' (yaklaşık)' : '') }; }
    return { deger: +Math.max(1.01, 0.93 / p).toFixed(2), kaynak: 'tahmini (adil oranın %7 altı)' };
}
async function analiz({ bacaklar = [], miktar = 100 } = {}) {
    await Promise.race([betnano(), new Promise(r => setTimeout(r, 8000))]);
    const L = await liste(), idx = new Map(L.map(x => [x.id, x])), out = [];
    for (const b of bacaklar.slice(0, 40)) {
        const x = idx.get(b.macId), r = { macId: b.macId, ev: x?.ev || b.ev, dep: x?.dep || b.dep, lig: x?.lig || b.lig, t: x?.t || b.t, secim: b.secim, secimAd: b.secimAd || b.secim, oran: +b.oran > 1 ? +b.oran : null };
        if (!b.macId) { r.durum = 'maç seçilmedi'; out.push(r); continue; }
        if (!x || x.t < Date.now() - 2.5 * 3600e3) {
            const espn = /^[gu]/.test(b.macId) ? b.macId.slice(1) : /^fe/.test(b.macId) ? b.macId.slice(2) : null, s = espn && GR.sonucBul(espn);
            if (s) { r.durum = 'bitti'; r.skor = `${s.fh}-${s.fa}`; r.tuttu = sonucTuttu(b.secim, s.fh, s.fa); } else r.durum = x ? 'oynanıyor' : 'bulunamadı';
            out.push(r); continue;
        }
        const k = katalog(x), l = k && pazarAl(k, b.secim);
        if (!l) { r.durum = !k ? 'model yok' : !b.secim ? 'bahis seçilmedi' : 'bahis hesaplanamadı'; if (k) r.not = k.kaynak; out.push(r); continue; }
        r.secimAd = gorunur(l.ad, x); r.p = l.p; r.adil = 1 / l.p; r.deger = r.oran ? r.oran * l.p - 1 : null;
        r.seviye = l.p >= 0.75 ? 'sağlam' : l.p >= 0.6 ? 'orta' : 'riskli'; r.kaynak = k.kaynak; r.durum = x.t < Date.now() ? 'başladı' : 'bekliyor';
        r.bilgi = { gol: k.m ? [+(k.m.l1e + k.m.l2e).toFixed(2), +(k.m.l1d + k.m.l2d).toFixed(2)] : null, sira: k.gp?.sira || null, ligTest: k.gp?.ligTest || null,
            piyasa: k.gp?.o ? { kaynak: k.gp.oKaynak, ms: k.gp.o } : null, kart: k.tam ? +(k.m.ye + k.m.yd).toFixed(1) : null, korner: k.tam ? +(k.m.ce + k.m.cd).toFixed(1) : null };
        r.alternatif = guvenliler(k, l, x);
        Object.defineProperty(r, '_', { value: { l, k }, enumerable: false });
        out.push(r);
    }
    // Aynı maçtaki bacaklar birbirine bağlı: ortak olasılık ızgaradan hesaplanır
    const gruplar = new Map(); for (const r of out) if (r.p != null) { if (!gruplar.has(r.macId)) gruplar.set(r.macId, []); gruplar.get(r.macId).push(r); }
    let p = 1, ayniMac = 0;
    for (const g of gruplar.values()) {
        if (g.length === 1) { p *= g[0].p; continue; }
        ayniMac++;
        if (!g[0]._.k.P || g.some(r => r._.l.tur === 'gol' && !r._.l.mk)) { p *= Math.min(...g.map(r => r.p)); continue; }   // bağımlılık hesaplanamıyorsa en zayıf bacak kadar
        const legs = g.map(r => r._.l), ham = HK().kombinP(g[0]._.k.P, legs), duz = legs.reduce((t, l) => t * (l.p / l.ham), 1);
        p *= Math.min(Math.min(...g.map(r => r.p)), ham * duz);
    }
    const hesaplanan = out.filter(r => r.p != null), bekleyen = out.filter(r => r.p == null && r.durum !== 'bitti');
    const tumOran = out.every(r => r.oran) ? out.reduce((t, r) => t * r.oran, 1) : null;
    const bitti = out.filter(r => r.durum === 'bitti'), kaybeden = bitti.filter(r => r.tuttu === false);
    const ozet = { bacak: out.length, hesaplanan: hesaplanan.length, eksik: out.length - hesaplanan.length - bitti.length, olasilik: hesaplanan.length ? p : null, adilOran: hesaplanan.length ? 1 / p : null, oran: tumOran, miktar: +miktar || 0,
        kazanc: tumOran && miktar ? tumOran * miktar : null, beklenen: tumOran && hesaplanan.length === out.length ? p * tumOran : null, ayniMac, kayip: kaybeden.length > 0, bitenTutan: bitti.filter(r => r.tuttu).length, biten: bitti.length };
    // Öneriler
    const oneri = [], tumu = out.map(r => ({ macId: r.macId, ev: r.ev, dep: r.dep, lig: r.lig, t: r.t, secim: r.secim, secimAd: r.secimAd, oran: r.oran }));
    if (hesaplanan.length >= 2) {
        const zayif = hesaplanan.filter(r => r.durum === 'bekliyor').sort((a, b) => a.p - b.p).slice(0, 2);
        for (const r of zayif) if (r.p < 0.72) oneri.push({ tur: 'çıkar', metin: `${r.ev} - ${r.dep} (${r.secimAd}) çıkarılırsa`, olasilik: p / r.p, oran: tumOran && r.oran ? tumOran / r.oran : null, bacaklar: tumu.filter(b => !(b.macId === r.macId && b.secim === r.secim)) });
    }
    const degisim = [];
    for (const r of hesaplanan) if (r.durum === 'bekliyor' && r.p < 0.75 && r.alternatif?.length) {
        const a = r.alternatif[0];   // en yakın güvenli seçenek (oranı en az düşen)
        degisim.push({ r, a });
        oneri.push({ tur: 'değiştir', metin: `${r.ev} - ${r.dep}: ${r.secimAd} yerine ${a.secimAd}`, olasilik: p / r.p * a.p, oran: tumOran && r.oran ? tumOran / r.oran * a.oran.deger : null, oranKaynak: a.oran.kaynak,
            bacaklar: tumu.map(b => b.macId === r.macId && b.secim === r.secim ? { ...b, secim: a.secim, secimAd: a.secimAd, oran: a.oran.deger } : b) });
    }
    if (degisim.length >= 2) {
        let np = p, no = tumOran; for (const { r, a } of degisim) { np = np / r.p * a.p; if (no && r.oran) no = no / r.oran * a.oran.deger; }
        oneri.push({ tur: 'güvenli', metin: `Riskli ${degisim.length} bahsin hepsini daha güvenli haline çevir`, olasilik: np, oran: no,
            bacaklar: tumu.map(b => { const d = degisim.find(z => z.r.macId === b.macId && z.r.secim === b.secim); return d ? { ...b, secim: d.a.secim, secimAd: d.a.secimAd, oran: d.a.oran.deger } : b; }) });
    }
    // Ekleme önerisi: En garanti maçlardan, kuponda olmayan en güçlü favoriler
    const kupondaki = new Set(out.map(r => r.macId)), canli = GR._test.D.canli || [], fav = [];
    for (const Lg of canli) for (const m of Lg.maclar) if (!kupondaki.has(m.id) && m.baslama > Date.now() + 10 * 60e3 && m.ms >= 0.78) fav.push({ Lg, m });
    fav.sort((a, b) => b.m.ms - a.m.ms);
    for (const { Lg, m } of fav.slice(0, 3)) {
        const sec = m.taraf === 'ev' ? 'MS 1 (Ev)' : 'MS 2 (Dep)', o = m.oran?.ms || +Math.max(1.01, 0.93 / m.ms).toFixed(2);
        oneri.push({ tur: 'ekle', metin: `${m.ev} - ${m.dep}: ${m.favori} kazanır (${Lg.lig})`, olasilik: hesaplanan.length ? p * m.ms : m.ms, oran: tumOran ? tumOran * o : null, oranKaynak: m.oran ? m.oran.kaynak : 'tahmini',
            bacaklar: [...tumu, { macId: m.id, ev: m.ev, dep: m.dep, lig: Lg.lig, t: m.baslama, secim: sec, secimAd: `MS ${m.taraf === 'ev' ? 1 : 2} (${m.favori})`, oran: o }] });
    }
    return { guncel: Date.now(), ozet, bacaklar: out, oneri, bekleyen: bekleyen.length };
}

// ---------- Yapay zekâ (isteğe bağlı: .env'de GEMINI_API_KEY) ----------
async function gemini(parts) {
    const key = process.env.GEMINI_API_KEY; if (!key) return null;
    const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(45000), body: JSON.stringify({ contents: [{ parts }] }) });
    const j = await r.json(); if (!r.ok) throw new Error(j?.error?.message || 'Gemini HTTP ' + r.status);
    return j?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('').trim() || '';
}

// ---------- Bot Betnano kuponu: 4 bahis (ev gol atar, deplasman gol atar, MS 1 / MS 2 ve 1,5 Üst) ----------
const B4_MIN = 1.20;
let B4C = { t: 0, bitis: 0, v: null };
function haftaSonu() {   // bu haftanın maçları: Türkiye saatiyle önümüzdeki salı 00:00'a kadar (Cuma–Pazartesi turu)
    const tr = new Date(Date.now() + 3 * 3600e3), g = tr.getUTCDay();   // 0 pazar … 6 cumartesi
    const kalan = ((2 - g + 7) % 7) || 7;
    return Date.UTC(tr.getUTCFullYear(), tr.getUTCMonth(), tr.getUTCDate() + kalan) - 3 * 3600e3;
}
function birlikte(k, adlar) {   // aynı maçtaki bahislerin birlikte tutma olasılığı (kupon analiziyle aynı hesap)
    const legs = adlar.map(a => pazarAl(k, a)); if (legs.some(l => !l)) return null;
    const enAz = Math.min(...legs.map(l => l.p));
    if (!k.P || legs.some(l => l.tur === 'gol' && !l.mk)) return enAz;
    const ham = HK().kombinP(k.P, legs), duz = legs.reduce((t, l) => t * (l.p / l.ham), 1);
    return Math.min(enAz, ham * duz);
}
async function betnanoKupon(bitis) {
    bitis = bitis || haftaSonu();
    if (B4C.v && B4C.bitis === bitis && Date.now() - B4C.t < 15 * 60e3) return B4C.v;
    await Promise.race([betnano(), new Promise(r => setTimeout(r, 20000))]);
    const L = (await liste()).filter(x => x.t > Date.now() + 10 * 60e3 && x.t <= bitis), out = [];
    for (const x of L) {
        const k = katalog(x); if (!k) continue;
        const b = bnBul(x), o = (b && b.b4) || {};
        const p1 = pazarAl(k, 'Ev 0.5 Üst'), p2 = pazarAl(k, 'Dep 0.5 Üst');
        const ad = [
            { kod: 'ev', ad: `${x.ev} gol atar (0,5 Üst)`, p: p1 && p1.p },
            { kod: 'dep', ad: `${x.dep} gol atar (0,5 Üst)`, p: p2 && p2.p },
            { kod: 'ms1u', ad: 'MS 1 ve 1,5 Üst', p: birlikte(k, ['MS 1 (Ev)', 'Maç 1.5 Üst']) },
            { kod: 'ms2u', ad: 'MS 2 ve 1,5 Üst', p: birlikte(k, ['MS 2 (Dep)', 'Maç 1.5 Üst']) },
        ].map(a => ({ ...a, oran: +o[a.kod] > 1 ? +o[a.kod] : null })).filter(a => a.p);
        const uygun = b ? ad.filter(a => a.oran && a.oran >= B4_MIN) : ad.filter(a => 1 / a.p >= B4_MIN);
        const sec = uygun.sort((a, c) => c.p - a.p)[0] || null;
        out.push({ id: x.id, t: x.t, lig: x.lig, ev: x.ev, dep: x.dep, betnano: !!b, secim: sec ? { kod: sec.kod, ad: sec.ad, p: +(sec.p * 100).toFixed(1), oran: sec.oran } : null,
            hepsi: ad.map(a => ({ ad: a.ad, p: +(a.p * 100).toFixed(1), oran: a.oran })) });
    }
    out.sort((a, c) => a.t - c.t);
    const oranli = out.filter(m => m.secim && m.secim.oran);
    const v = { guncel: Date.now(), bitis, minOran: B4_MIN, macSayisi: out.length, oranli: oranli.length,
        toplamOran: oranli.length ? oranli.reduce((t, m) => t * m.secim.oran, 1) : null, maclar: out };
    B4C = { t: Date.now(), bitis, v };
    return v;
}

// ---------- Betnano sekmesi: seçili liglerde 4 bahis, Betnano oranı + bot olasılığı (yoksa piyasa olasılığı) ----------
let BT = { t: 0, v: null };
const B4_AD = { ev: 'Gol Atar: Evet', dep: 'Gol Atar: Evet', ms1u: 'Maç Sonucu ve Toplam Gol 1.5: 1 ve Üst', ms2u: 'Maç Sonucu ve Toplam Gol 1.5: 2 ve Üst' };
function piyasaP(o, kod) {   // Betnano oranından site payı çıkarılmış olasılık
    const b = +o[kod]; if (!(b > 1)) return null;
    const h = +o[kod + 'H']; if (h > 1) return (1 / b) / (1 / b + 1 / h);
    return Math.min(0.97, 1 / b / 1.07);   // kombine bahiste karşı oran yok: ortalama site payı
}
async function betnanoTara(zorla, secim = {}) {
    if (!zorla && BT.v && Date.now() - BT.t < 5 * 60e3) return BT.v;
    if (zorla) { BN.t = 0; B4C = { t: 0, bitis: 0, v: null }; }
    const bitis = haftaSonu();
    const bot = await betnanoKupon(bitis);   // botun maçları (olasılıklar burada)
    const botBn = new Map();
    for (const m of bot.maclar) { const x = { ev: m.ev, dep: m.dep, t: m.t }, b = bnBul(x); if (b) botBn.set(b.id, m); }
    const out = [];
    for (const b of BN.v) {
        if (!(b.baslama > Date.now() + 10 * 60e3 && b.baslama <= bitis) || !b.b4) continue;
        const o = b.b4, m = botBn.get(b.id), botP = {};
        if (m) for (const h of m.hepsi) botP[h.ad.startsWith('MS 1') ? 'ms1u' : h.ad.startsWith('MS 2') ? 'ms2u' : h.ad.startsWith(m.ev) ? 'ev' : 'dep'] = h.p / 100;
        const ev = String(b.ev).trim(), dep = String(b.dep).trim();
        const bahis = ['ev', 'dep', 'ms1u', 'ms2u'].filter(k => +o[k] > 1).map(k => {
            const pb = botP[k] != null ? botP[k] : null, pp = piyasaP(o, k);
            const p = pb != null ? (pp != null ? 0.85 * pb + 0.15 * pp : pb) : pp;   // bot varsa bot ağırlıklı, yoksa piyasa
            return { kod: k, ad: k === 'ev' ? `${ev} ${B4_AD.ev}` : k === 'dep' ? `${dep} ${B4_AD.dep}` : B4_AD[k], oran: +o[k], p: +p.toFixed(4), kaynak: pb != null ? 'bot' : 'piyasa', deger: +(o[k] * p - 1).toFixed(3) };
        }).filter(x => x.p);
        if (bahis.length) out.push({ id: b.id, t: b.baslama, ulke: (b.ulkeAd || b.ulke || '').trim(), lig: (b.lig || '').trim(), kademe: b.kademe, ev, dep, bot: !!m, bahis });
    }
    out.sort((a, c) => a.t - c.t);
    // Bet Builder: botun %70 ve üstü dediği kombinler için Betnano'nun gerçek BB oranı (yalnız seçili lig ve gün)
    let bbSay = 0, bbHata = '';
    try { bbSay = await bbEkle(out, botBn, secim); } catch (e) { bbHata = e.message; }
    BT = { t: Date.now(), v: { guncel: Date.now(), bitis, macSayisi: out.length, botlu: out.filter(m => m.bot).length, bb: bbSay, bbHata, maclar: out } };
    return BT.v;
}
const BB_KOMBIN = [   // [kod, bot pazarları, ad]
    ['ev05_o15', ['Ev 0.5 Üst', 'Maç 1.5 Üst'], (e, d) => `BB: ${e} 0,5 Üst + Toplam Gol 1,5 Üst`],
    ['ev05_o25', ['Ev 0.5 Üst', 'Maç 2.5 Üst'], (e, d) => `BB: ${e} 0,5 Üst + Toplam Gol 2,5 Üst`],
    ['dep05_o15', ['Dep 0.5 Üst', 'Maç 1.5 Üst'], (e, d) => `BB: ${d} 0,5 Üst + Toplam Gol 1,5 Üst`],
    ['dep05_o25', ['Dep 0.5 Üst', 'Maç 2.5 Üst'], (e, d) => `BB: ${d} 0,5 Üst + Toplam Gol 2,5 Üst`],
    ['ev15', ['Ev 1.5 Üst'], (e, d) => `${e} Toplam Gol 1,5 Üst`],
    ['dep15', ['Dep 1.5 Üst'], (e, d) => `${d} Toplam Gol 1,5 Üst`],
    ['ev15_o25', ['Ev 1.5 Üst', 'Maç 2.5 Üst'], (e, d) => `BB: ${e} 1,5 Üst + Toplam Gol 2,5 Üst`],
    ['dep15_o25', ['Dep 1.5 Üst', 'Maç 2.5 Üst'], (e, d) => `BB: ${d} 1,5 Üst + Toplam Gol 2,5 Üst`],
];
async function bbEkle(out, botBn, secim) {
    const ligler = secim.ligler ? new Set(String(secim.ligler).split(',')) : null, gun = String(secim.gun || '');
    const gunKey = t => new Date(t + 3 * 3600e3).toISOString().slice(0, 10);
    const L = await liste(), idx = new Map(L.map(x => [x.id, x])), istek = [], aday = new Map();
    for (const m of out) {
        if (!m.bot || (ligler && !ligler.has(`${m.ulke}|${m.kademe}`)) || (gun && gunKey(m.t) !== gun)) continue;
        const bm = botBn.get(m.id), x = bm && idx.get(bm.id), k = x && katalog(x); if (!k) continue;
        const l = [];
        for (const [kod, pz, ad] of BB_KOMBIN) { const p = birlikte(k, pz); if (p != null && p >= 0.70) l.push({ kod, p, ad: ad(m.ev, m.dep) }); }
        if (l.length) { aday.set(m.id, l); istek.push({ id: m.id, k: l.map(z => z.kod) }); }
    }
    if (!istek.length) return 0;
    const r = await fetch(`${CANLI_SITE}api/bb-oran`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ istek }), signal: AbortSignal.timeout(170000) });
    const o = await r.json(); if (o.hata) throw new Error('BB: ' + o.hata);
    let n = 0;
    for (const m of out) for (const z of aday.get(m.id) || []) {
        const oran = +(o[m.id] || {})[z.kod]; if (!(oran > 1.01)) continue;
        const pp = Math.min(0.97, 1 / oran / 1.08), p = 0.85 * z.p + 0.15 * pp;
        m.bahis.push({ kod: z.kod, ad: z.ad, oran, p: +p.toFixed(4), kaynak: 'bb', bb: z.kod.includes('_'), deger: +(oran * p - 1).toFixed(3) }); n++;
    }
    return n;
}

// ---------- Express ----------
module.exports = function kuponAnalizModul(app) {
    const express = require('express');
    app.get('/betnano-ui.js', (req, res) => res.sendFile(require('path').join(__dirname, 'betnano-ui.js')));
    app.get('/api/betnano-tara', async (req, res) => { try { res.json(await betnanoTara(req.query.zorla === '1', { ligler: req.query.ligler, gun: req.query.gun })); } catch (e) { res.status(500).json({ hata: e.message }); } });
    app.get('/api/betnano-kupon', async (req, res) => { try { res.json(await betnanoKupon(+req.query.bitis || 0)); } catch (e) { res.status(500).json({ hata: e.message }); } });
    app.get('/api/analiz/durum', (req, res) => res.json({ yapayZeka: !!process.env.GEMINI_API_KEY }));
    app.get('/api/analiz/maclar', async (req, res) => {
        try { res.json((await liste()).filter(x => x.t > Date.now() - 2 * 3600e3).map(x => ({ id: x.id, ev: x.ev, dep: x.dep, lig: x.lig, t: x.t, ara: x.ara }))); }
        catch (e) { res.status(500).json({ hata: e.message }); }
    });
    app.get('/api/analiz/pazarlar', async (req, res) => {
        try {
            const x = (await liste()).find(y => y.id === req.query.id); if (!x) return res.status(404).json({ hata: 'Maç bulunamadı' });
            const k = katalog(x); if (!k) return res.json({ mac: { id: x.id, ev: x.ev, dep: x.dep, lig: x.lig, t: x.t }, yok: 'Bu maç için yeterli veri yok.' });
            const gruplar = GRUP_AD.map(([g, ad]) => ({ ad, pazarlar: [...k.pazar.values()].filter(l => l.grup === g).sort((a, b) => SIRA(a.ad) - SIRA(b.ad)).map(l => ({ kod: l.ad, ad: gorunur(l.ad, x), p: l.p })) })).filter(g => g.pazarlar.length);
            res.json({ mac: { id: x.id, ev: x.ev, dep: x.dep, lig: x.lig, t: x.t }, kaynak: k.kaynak, gruplar });
        } catch (e) { res.status(500).json({ hata: e.message }); }
    });
    app.post('/api/analiz/metin', express.json({ limit: '200kb' }), async (req, res) => {
        try { res.json(await metindenKupon(String(req.body?.metin || '').slice(0, 20000))); } catch (e) { res.status(500).json({ hata: e.message }); }
    });
    app.post('/api/analiz', express.json({ limit: '200kb' }), async (req, res) => {
        try { res.json(await analiz({ bacaklar: Array.isArray(req.body?.bacaklar) ? req.body.bacaklar : [], miktar: +req.body?.miktar || 100 })); } catch (e) { res.status(500).json({ hata: e.message }); }
    });
    // Resim: yalnızca yapay zekâ anahtarı varsa sunucuda okunur; yoksa tarayıcı kendisi metne çevirir
    app.post('/api/analiz/resim', express.raw({ type: () => true, limit: '8mb' }), async (req, res) => {
        try {
            if (!process.env.GEMINI_API_KEY) return res.status(501).json({ hata: 'Yapay zekâ anahtarı yok' });
            const tip = String(req.headers['content-type'] || 'image/png').split(';')[0];
            const metin = await gemini([{ inline_data: { mime_type: tip, data: Buffer.from(req.body).toString('base64') } },
                { text: 'Bu bir futbol bahis kuponunun ekran görüntüsü. Her bahsi ayrı satırlara şu biçimde yaz, başka hiçbir şey yazma:\nEv sahibi takım - Deplasman takımı\nBahis (ör. Maç Sonucu 1, Çifte Şans 1-X, 2,5 Üst, KG Var, İY 0,5 Üst, Korner 9,5 Alt)\nOran\nBoş satır\nEn sonda varsa: Miktar: ... ' }]);
            res.json({ metin, ...(await metindenKupon(metin)) });
        } catch (e) { res.status(500).json({ hata: e.message }); }
    });
    app.post('/api/analiz/sohbet', express.json({ limit: '300kb' }), async (req, res) => {
        try {
            if (!process.env.GEMINI_API_KEY) return res.status(501).json({ hata: 'Yapay zekâ anahtarı yok' });
            const { analiz: a, soru, gecmis = [] } = req.body || {};
            const yazi = await gemini([{ text: `Sen bir futbol bahis botunun kupon danışmanısın. Kullanıcıyla Türkçe, kısa ve samimi konuş. Yalnızca aşağıdaki analiz verisindeki sayıları kullan; sayı uydurma. Hiçbir zaman "kesin", "garanti" deme; kazanç vaat etme. Kuponun toplam tutma olasılığını, riskli bacakları ve önerileri açıkla. Kullanıcı kararını kendisi verir.\n\nANALİZ:\n${JSON.stringify(a).slice(0, 60000)}\n\nÖNCEKİ KONUŞMA:\n${gecmis.slice(-8).map(m => (m.ben ? 'Kullanıcı: ' : 'Bot: ') + m.yazi).join('\n')}\n\nKullanıcı: ${String(soru || '').slice(0, 1000)}\nBot:` }]);
            res.json({ yazi });
        } catch (e) { res.status(500).json({ hata: e.message }); }
    });
};
module.exports.betnanoKupon = betnanoKupon;
// 1000 oran merdiveni ve hazır kupon yazıcısı (merdiven.js) Betnano oranlarını buradan alır
module.exports.betnanoListe = async (bekle = 20000) => { await Promise.race([betnano(), new Promise(r => setTimeout(r, bekle))]); return BN.v; };
module.exports.bnBul = bnBul;
module.exports._test = { liste, katalog, pazarBul, pazarAl, metindenKupon, analiz, sonucTuttu };
