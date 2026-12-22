// =====================================================================
//  EN GARANTİ MAÇLAR — ESPN'de verisi olan bütün liglerin en güçlü favorileri
//  Her lig için ayrı güç modeli (zaman ağırlıklı Poisson: hücum, savunma,
//  ev avantajı) kurulur. Bot kendini sürekli test eder: son 12 ayın her
//  haftasını yalnızca o haftadan önceki maçlarla tahmin eder, sonuçla
//  karşılaştırır ve olasılıkları bu teste göre düzeltir (kalibrasyon).
//  Bahisler: favori kazanır (MS) ya da favori kaybetmez (çifte şans).
//  Hiçbir maç garanti değildir; gösterilen olasılıklar testte ölçülür.
// =====================================================================
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const AY = {
    yari: 200,       // gün: bu kadar önceki maç yarı ağırlıkta
    sut: 0.3,        // gol gücünde isabetli şutun payı (63 ligde test: favori isabeti +0,6 puan)
    pencere: 540,    // gün: modele giren en eski maç
    buz: 3,          // az maçlı takım lig ortalamasına çekilir
    minMac: 8,       // takımın son 365 günde bu ligde en az maçı
    minLig: 80,      // ligin modele girmek için en az bitmiş maçı
    tur: 30, turIlik: 6,
    testGun: 400,    // geriye dönük test süresi
    piyasaModel: 0.15,  // oranı olan maçta: olasılık ∝ model^0.15 × piyasa^0.85 (football-data 7 lig 4 sezon testi)
};
// Piyasa karışımı için başlangıç düzeltmesi (football-data testinden). Bot kendi kaydettiği oranlardan 400 maç biriktirince kendi değerini kullanır.
// football-data (7 büyük lig, 2024-26) testinde her lig-haftanın favorisi: yalnız model ↔ model + piyasa
const PIYASA_TEST = { kaynak: '7 büyük lig, 2024-2026, 496 hafta-lig', ms: [76.6, 78.2], cs: [90.1, 92.1] };
const PIYASA_KAL = { ms: { a: 0.047, b: 1.145 }, cs: { a: -0.03, b: 1.142 } };
const havuz = (m, k, w) => { const v = m.map((x, i) => Math.pow(x, w) * Math.pow(k[i], 1 - w)), s = v[0] + v[1] + v[2]; return v.map(x => x / s); };
const piyasaP = o => { const i = o.map(v => 1 / v), s = i[0] + i[1] + i[2]; return i.map(v => v / s); };
const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/soccer';
// ESPN'de maç verisi olan ligler (Aralık 2026 taraması); lig listesinden yenileri de otomatik eklenir
const ADAY = ('eng.1 eng.2 eng.3 eng.4 eng.5 esp.1 esp.2 ger.1 ger.2 ita.1 ita.2 fra.1 fra.2 ned.1 ned.2 ned.3 por.1 tur.1 bel.1 sco.1 sco.2 sco.3 sco.4 gre.1 aut.1 den.1 nor.1 swe.1 '
    + 'rus.1 cyp.1 sui.1 rou.1 irl.1 nir.1 isr.1 usa.1 usa.usl.1 usa.usl.l1 mex.1 mex.2 crc.1 gua.1 hon.1 slv.1 bra.1 bra.2 bra.3 arg.1 arg.2 arg.3 arg.4 col.1 col.2 chi.1 uru.1 par.1 per.1 '
    + 'ecu.1 bol.1 ven.1 jpn.1 chn.1 ksa.1 aus.1 ind.1 ind.2 idn.1 tha.1 mys.1 sgp.1 rsa.1 nga.1 gha.1 ken.1').split(' ');
const ATLA = /(\.w\.|\.w$|^fifa\.|^uefa\.|^afc\.|^caf\.|^concacaf\.|^conmebol\.|^ofc\.|^aff\.|^global\.|^club\.|nonfifa|friendl|cup|copa|pokal|coupe|coppa|taca|trophy|shield|super|charity|playoff|promotion|relegation|\.ply|qualif|_qual|league_cup|\.fa$|olympic|ncaa|nwsl|campeon|trofeo|gamper|challenge|tennents|\.cis$|\.open$|finalissima)/i;
const ULKE = { eng: 'İngiltere', esp: 'İspanya', ger: 'Almanya', ita: 'İtalya', fra: 'Fransa', ned: 'Hollanda', por: 'Portekiz', tur: 'Türkiye', bel: 'Belçika', sco: 'İskoçya', gre: 'Yunanistan',
    aut: 'Avusturya', den: 'Danimarka', nor: 'Norveç', swe: 'İsveç', rus: 'Rusya', cyp: 'Kıbrıs', sui: 'İsviçre', rou: 'Romanya', irl: 'İrlanda', nir: 'K. İrlanda', isr: 'İsrail', wal: 'Galler', mlt: 'Malta',
    usa: 'ABD', mex: 'Meksika', crc: 'Kosta Rika', gua: 'Guatemala', hon: 'Honduras', slv: 'El Salvador', bra: 'Brezilya', arg: 'Arjantin', col: 'Kolombiya', chi: 'Şili', uru: 'Uruguay',
    par: 'Paraguay', per: 'Peru', ecu: 'Ekvador', bol: 'Bolivya', ven: 'Venezuela', jpn: 'Japonya', chn: 'Çin', ksa: 'S. Arabistan', aus: 'Avustralya', ind: 'Hindistan', idn: 'Endonezya',
    tha: 'Tayland', mys: 'Malezya', sgp: 'Singapur', rsa: 'G. Afrika', nga: 'Nijerya', gha: 'Gana', ken: 'Kenya' };
const SIFAT = /^(English|Spanish|German|Italian|French|Dutch|Portuguese|Turkish|Belgian|Scottish|Greek|Austrian|Danish|Norwegian|Swedish|Russian|Cypriot|Swiss|Romanian|Irish|Northern Irish|Israeli|Welsh|Maltese|Mexican|Costa Rican|Guatemalan|Honduran|Salvadoran|Brazilian|Argentine|Colombian|Chilean|Uruguayan|Paraguayan|Peruvian|Ecuadorian|Bolivian|Venezuelan|Japanese|Chinese|Saudi|Australian|Indian|Indonesian|Thai|Malaysian|Singaporean|South African|Nigerian|Ghanaian|Kenyan)\s+/;
const ONBELLEK = path.join(__dirname, 'veri', 'garanti-onbellek.json');
const TOHUM = path.join(__dirname, 'garanti-tohum.json.gz');
const GUN = 864e5, HAFTA = 7 * GUN;
const D = { model: {}, bittiIdx: null, onb: null, ligler: {}, son: 0, hata: '', yukleniyor: null, denendi: 0, test: null, canli: null, testCalisiyor: false, liste: null, listeT: 0 };

// ---------- Veri ----------
async function cekYil(slug, tarih) {
    const r = await fetch(`${ESPN}/${slug}/scoreboard?dates=${tarih}&limit=1000`, { signal: AbortSignal.timeout(30000) });
    if (r.status === 400 || r.status === 404) return null;
    if (!r.ok) throw new Error(`${slug} HTTP ${r.status}`);
    return r.json();
}
async function cek(slug, y) {
    let j = await cekYil(slug, y);
    const L = j?.leagues?.[0] || {};
    let ev = j?.events || [];
    if (ev.length >= 1000) {                       // yıl tek istekte sığmadı → ay ay
        ev = [];
        for (let a = 1; a <= 12; a++) { const k = await cekYil(slug, `${y}${String(a).padStart(2, '0')}`); ev.push(...(k?.events || [])); }
    }
    const takim = {}, olaylar = [], oran = {};
    const sut = x => { const v = (x.statistics || []).find(s => s.name === 'shotsOnTarget'); return v && v.displayValue !== '' ? +v.displayValue : -1; };
    for (const e of ev) {
        const c = e.competitions?.[0]; if (!c) continue;
        const H = c.competitors.find(x => x.homeAway === 'home'), A = c.competitors.find(x => x.homeAway === 'away');
        if (!H?.team?.id || !A?.team?.id) continue;
        const st = e.status?.type || {};
        const durum = st.name === 'STATUS_FULL_TIME' ? 0 : st.state === 'pre' && !/POSTPON|CANCEL|SUSPEND|DELAY|ABANDON/.test(st.name || '') ? 1 : 2;
        if (durum === 2) continue;
        takim[H.team.id] = H.team.displayName; takim[A.team.id] = A.team.displayName;
        olaylar.push([String(e.id), Math.round(new Date(e.date).getTime() / 6e4), +H.team.id, +A.team.id, durum ? -1 : +H.score, durum ? -1 : +A.score, durum ? -1 : sut(H), durum ? -1 : sut(A)]);
        if (durum === 1) { const o = espnOran(c); if (o) oran[e.id] = o; }
    }
    return { v: 2, oran, ad: L.name || slug, sezonBas: L.season?.startDate ? Date.parse(L.season.startDate) : 0, olaylar, takim, alindi: Date.now(), bos: !j || !olaylar.length };
}
// ESPN (DraftKings) 1X2 oranı: Amerikan → ondalık; kapanış yoksa açılış
function espnOran(c) {
    const ml = (c.odds || []).find(Boolean)?.moneyline; if (!ml) return null;
    const d = x => { const v = parseFloat(String(x?.close?.odds ?? x?.open?.odds ?? '').replace('+', '')); return !isFinite(v) || v === 0 ? null : v > 0 ? 1 + v / 100 : 1 + 100 / -v; };
    const o = [d(ml.home), d(ml.draw), d(ml.away)];
    return o.every(v => v > 1) ? o.map(v => +v.toFixed(3)) : null;
}
async function ligListesi() {
    if (D.liste && Date.now() - D.listeT < 24 * 3600e3) return D.liste;
    const s = new Set(ADAY);
    try {
        for (let p = 1; p <= 4; p++) {
            const r = await fetch(`https://sports.core.api.espn.com/v2/sports/soccer/leagues?limit=1000&page=${p}`, { signal: AbortSignal.timeout(20000) });
            if (!r.ok) break; const d = await r.json();
            (d.items || []).forEach(i => { const m = String(i.$ref || '').match(/\/leagues\/([^?/]+)/); if (m) s.add(m[1]); });
            if (!d.pageCount || p >= d.pageCount) break;
        }
    } catch (e) {}
    D.liste = [...s].filter(x => !ATLA.test(x)); D.listeT = Date.now();
    return D.liste;
}
const CANLI_SITE = (process.env.TUM_MACLAR_SITE || 'https://tum-maclar-canli.onrender.com/').replace(/\/?$/, '/');
const TR_AD = { marsilya: 'marseille', kopenhag: 'copenhagen', sofya: 'sofia', prag: 'prague', atina: 'athens', belgrad: 'belgrade', varsova: 'warsaw', munih: 'munich', koln: 'cologne', napoli: 'napoli', roma: 'roma', lizbon: 'lisbon', bruksel: 'brussels' };
const GENEL = new Set(['fc', 'cf', 'sc', 'ac', 'afc', 'sk', 'fk', 'club', 'de', 'the', 'cd', 'sv', 'as', 'ssc', 'rc', 'bk', 'if', 'nk', 'kv', 'calcio', 'cp', 'sad', 'ud', 'rcd', 'vfl', 'vfb', 'tsg', 'fsv', 'spvgg', 'us', 'ca', 'cs', 'se', 'ec', 'sd', 'cfc', 'utd', 'united', 'city', 'town', 'sporting', 'real', 'atletico', 'deportivo', 'club']);
function adParca(s) {
    s = String(s).toLowerCase().replace(/æ/g, 'ae').replace(/ø/g, 'o').replace(/ß/g, 'ss').replace(/ı/g, 'i').replace(/'/g, '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
    for (const [a, b] of Object.entries(TR_AD)) s = s.replace(new RegExp('\\b' + a + '\\b', 'g'), b);
    return new Set(s.split(/[^a-z0-9]+/).filter(t => t.length > 1 && !GENEL.has(t) && !/^\d+$/.test(t)));
}
const benzer = (a, b) => { if (!a.size || !b.size) return 0; let n = 0; for (const x of a) for (const y of b) if (x === y || (x.length >= 4 && y.length >= 4 && (x.startsWith(y) || y.startsWith(x)))) { n++; break; } return n / Math.min(a.size, b.size); };
async function betnanoOranlari(onb) {
    const r = await fetch(`${CANLI_SITE}api/canli/maclar?mod=hepsi&bitis=${Date.now() + 8 * GUN}`, { signal: AbortSignal.timeout(70000) });
    if (!r.ok) throw new Error('Betnano servisi HTTP ' + r.status);
    const liste = (await r.json() || []).filter(m => !m.canli && m.ms && +m.ms['1'] > 1 && +m.ms.X > 1 && +m.ms['2'] > 1 && m.baslama > Date.now());
    // ESPN'deki yaklaşan maçlar (bu yıl ve gelecek yıl kayıtlarından)
    const gel = [];
    for (const [k, v] of Object.entries(onb)) if (!k.startsWith('__')) for (const [id, tm, h, a, fh] of v.olaylar) if (fh < 0 && tm * 6e4 > Date.now()) gel.push({ id, t: tm * 6e4, ev: adParca(v.takim[h] || ''), dep: adParca(v.takim[a] || '') });
    const out = [];
    for (const m of liste) {
        const e = adParca(m.ev), d = adParca(m.dep);
        const ad = gel.filter(g => Math.abs(g.t - m.baslama) <= 3 * 3600e3).map(g => ({ g, s: Math.min(benzer(e, g.ev), benzer(d, g.dep)) })).filter(x => x.s >= 0.5).sort((a, b) => b.s - a.s);
        if (ad.length && !(ad[1] && ad[1].s === ad[0].s)) out.push({ id: ad[0].g.id, o: [+m.ms['1'], +m.ms.X, +m.ms['2']] });   // emin değilse eşleştirme yok
    }
    return out;
}
function diskten() {
    try { return JSON.parse(fs.readFileSync(ONBELLEK, 'utf8')); } catch (e) {}
    try { return JSON.parse(zlib.gunzipSync(fs.readFileSync(TOHUM)).toString('utf8')); } catch (e) {}   // ör. Render'da ilk açılış
    return {};
}
function ligleriKur(onb) {
    const simdi = Date.now(), ligler = {};
    const gruplar = {};
    const ORAN = onb.__oran || {};
    for (const [k, v] of Object.entries(onb)) { if (k.startsWith('__')) continue; const [slug] = k.split('|'); (gruplar[slug] = gruplar[slug] || []).push([+k.split('|')[1], v]); }
    for (const [slug, yillar] of Object.entries(gruplar)) {
        if (ATLA.test(slug)) continue;
        yillar.sort((a, b) => a[0] - b[0]);
        const son = yillar[yillar.length - 1][1], takim = {}, gor = new Set(), bitti = [], gelecek = [];
        let ad = slug, sezonBas = 0;
        for (const [, v] of yillar) {
            Object.assign(takim, v.takim);
            if (v.ad && v.ad !== slug) ad = v.ad;
            if (v.sezonBas) sezonBas = v.sezonBas;
            for (const [id, tm, h, a, fh, fa, sh = -1, sa = -1] of v.olaylar) {
                if (gor.has(id)) continue; gor.add(id);
                const t = tm * 6e4, o = ORAN[id]?.o || null;
                if (fh >= 0) bitti.push({ id, t, h, a, fh, fa, sh: sh >= 0 && sa >= 0 ? sh : null, sa: sh >= 0 && sa >= 0 ? sa : null, o });
                else if (t > simdi - 3 * 3600e3) gelecek.push({ id, t, h, a, o, oKaynak: ORAN[id]?.k || null });
            }
        }
        bitti.sort((a, b) => a.t - b.t); gelecek.sort((a, b) => a.t - b.t);
        if (bitti.filter(m => simdi - m.t < 365 * GUN).length < AY.minLig) continue;
        if (/women|femen|femin|frauen/i.test(ad)) continue;
        const ulke = ULKE[slug.split('.')[0]] || '';
        ligler[slug] = { slug, ad: (ulke ? ulke + ' · ' : '') + ad.replace(SIFAT, ''), sezonBas: sezonBas && sezonBas < simdi ? sezonBas : simdi - 300 * GUN, takim, bitti, gelecek };
    }
    return ligler;
}
async function yukle() {
    const onb = D.onb || diskten();
    if (!D.son && Object.keys(onb).length) { D.onb = onb; D.ligler = ligleriKur(onb); D.son = 1; testBaslat(); }   // eski veriyle hemen başla
    const yil = new Date().getUTCFullYear(), slugs = await ligListesi();
    const yillar = [yil - 1, yil]; if (new Date(Date.now() + 8 * GUN).getUTCFullYear() > yil) yillar.push(yil + 1);
    const isler = [];
    for (const s of slugs) {
        const bu = onb[`${s}|${yil}`];
        if (bu?.bos && Date.now() - bu.alindi < 24 * 3600e3) continue;                     // bu yıl verisi olmayan lig: günde bir dene
        for (const y of yillar) {
            const v = onb[`${s}|${y}`];
            if (v && v.v === 2 && (y < yil ? v.alindi > Date.UTC(y + 1, 0, 4) : Date.now() - v.alindi < 100 * 60e3)) continue;   // bitmiş yıl değişmez
            if (y < yil && bu?.bos) continue;
            isler.push([s, y]);
        }
    }
    let hata = 0, i = 0;
    const isci = async () => { while (i < isler.length) { const [s, y] = isler[i++]; try { onb[`${s}|${y}`] = await cek(s, y); } catch (e) { hata++; } } };
    await Promise.all([isci(), isci(), isci(), isci(), isci(), isci()]);
    // Oran kaydı: maç başlamadan alınan son oran saklanır (ESPN maçtan sonra siler); bot bunlarla kendini test eder
    const OR = onb.__oran = onb.__oran || {}, sinir = Date.now() - 450 * GUN;
    for (const [k, v] of Object.entries(onb)) if (!k.startsWith('__') && v.oran) for (const [id, o] of Object.entries(v.oran)) if (!OR[id] || OR[id].k !== 'b') OR[id] = { o, k: 'e', t: Date.now() };
    try { for (const x of await betnanoOranlari(onb)) OR[x.id] = { o: x.o, k: 'b', t: Date.now() }; D.betnanoHata = ''; } catch (e) { D.betnanoHata = e.message; }
    for (const [id, x] of Object.entries(OR)) if (x.t < sinir) delete OR[id];
    D.onb = onb; D.ligler = ligleriKur(onb); D.son = Date.now(); D.model = {}; D.bittiIdx = null;
    D.hata = hata ? `${hata} istek başarısız` : '';
    try { fs.mkdirSync(path.dirname(ONBELLEK), { recursive: true }); fs.writeFileSync(ONBELLEK, JSON.stringify(onb)); } catch (e) {}
    testBaslat();
}
function hazir() {
    if (!D.son && D.denendi && Date.now() - D.denendi < 30 * 60e3) return Promise.resolve();
    if (!D.yukleniyor && Date.now() - D.son > 2 * 3600e3) { D.denendi = Date.now(); D.yukleniyor = yukle().catch(e => { D.hata = e.message; }).finally(() => { D.yukleniyor = null; }); }
    return D.son ? Promise.resolve() : D.yukleniyor || Promise.resolve();
}

// ---------- Güç modeli (bir lig) ----------
// fin: bitmiş maçlar (zamana göre sıralı); [0, son) aralığındaki ve t'den önceki maçlar kullanılır
function kur(fin, son, t, onceki, ayar = AY) {
    const L = Math.LN2 / (ayar.yari * GUN), alt = t - ayar.pencere * GUN;
    let bas = 0, ust = son; while (bas < ust) { const o = (bas + ust) >> 1; if (fin[o].t < alt) bas = o + 1; else ust = o; }
    const n = son - bas; if (n < 20) return null;
    const id = new Map(), say = [];
    const H = new Int32Array(n), A = new Int32Array(n), W = new Float64Array(n), YH = new Float64Array(n), YA = new Float64Array(n);
    let gol = 0, wt = 0, sg = 0, ss = 0;
    for (let i = bas; i < son; i++) { const m = fin[i]; if (m.sh != null) { sg += m.fh + m.fa; ss += m.sh + m.sa; } }
    const cevir = ss ? sg / ss : 0, sp = ayar.sut || 0;   // isabetli şut → gol çevrim oranı (ligin kendi verisinden)
    for (let i = 0; i < n; i++) {
        const m = fin[bas + i];
        for (const x of [m.h, m.a]) if (!id.has(x)) { id.set(x, id.size); say.push(0); }
        const s = sp && cevir && m.sh != null ? sp : 0;
        H[i] = id.get(m.h); A[i] = id.get(m.a); W[i] = Math.exp(-L * (t - m.t)); YH[i] = (1 - s) * m.fh + s * cevir * m.sh; YA[i] = (1 - s) * m.fa + s * cevir * m.sa;
        if (t - m.t < 365 * GUN) { say[H[i]]++; say[A[i]]++; }
        gol += W[i] * (m.fh + m.fa); wt += W[i];
    }
    const nt = id.size, atk = new Float64Array(nt), def = new Float64Array(nt);
    let mu = Math.log(Math.max(0.3, gol / wt / 2)), ev = 0.2;
    if (onceki) { for (const [k, j] of id) { const o = onceki.id.get(k); if (o != null) { atk[j] = onceki.atk[o]; def[j] = onceki.def[o]; } } mu = onceki.mu; ev = onceki.ev; }
    const lh = new Float64Array(n), la = new Float64Array(n), g = new Float64Array(nt), q = new Float64Array(nt);
    const hesapla = () => { for (let i = 0; i < n; i++) { lh[i] = Math.exp(mu + ev + atk[H[i]] - def[A[i]]); la[i] = Math.exp(mu + atk[A[i]] - def[H[i]]); } };
    const kirp = x => Math.max(-0.5, Math.min(0.5, x));
    const turlar = onceki ? ayar.turIlik : ayar.tur;
    for (let tur = 0; tur < turlar; tur++) {
        hesapla(); g.fill(0); q.fill(0);
        for (let i = 0; i < n; i++) { const w = W[i]; g[H[i]] += w * (YH[i] - lh[i]); q[H[i]] += w * lh[i]; g[A[i]] += w * (YA[i] - la[i]); q[A[i]] += w * la[i]; }
        for (let k = 0; k < nt; k++) atk[k] += 0.8 * kirp((g[k] - ayar.buz * atk[k]) / (q[k] + ayar.buz));
        hesapla(); g.fill(0); q.fill(0);
        for (let i = 0; i < n; i++) { const w = W[i]; g[A[i]] -= w * (YH[i] - lh[i]); q[A[i]] += w * lh[i]; g[H[i]] -= w * (YA[i] - la[i]); q[H[i]] += w * la[i]; }
        for (let k = 0; k < nt; k++) def[k] += 0.8 * kirp((g[k] - ayar.buz * def[k]) / (q[k] + ayar.buz));
        hesapla(); let gm = 0, qm = 0, ge = 0, qe = 0;
        for (let i = 0; i < n; i++) { const w = W[i]; gm += w * (YH[i] - lh[i] + YA[i] - la[i]); qm += w * (lh[i] + la[i]); ge += w * (YH[i] - lh[i]); qe += w * lh[i]; }
        mu += 0.8 * kirp(gm / qm); ev += 0.8 * kirp(ge / qe);
    }
    return { id, atk, def, mu, ev, say };
}
const POI = (l, n = 11) => { const a = []; let p = Math.exp(-l); for (let k = 0; k < n; k++) { a.push(p); p = p * l / (k + 1); } return a; };
function olasilik(M, h, a, ayar = AY) {
    if (!M) return null;
    const i = M.id.get(h), j = M.id.get(a);
    if (i == null || j == null || M.say[i] < ayar.minMac || M.say[j] < ayar.minMac) return null;
    const x = Math.exp(M.mu + M.ev + M.atk[i] - M.def[j]), y = Math.exp(M.mu + M.atk[j] - M.def[i]);
    const ph = POI(x), pa = POI(y); let e = 0, b = 0, d = 0;
    for (let u = 0; u < ph.length; u++) for (let v = 0; v < pa.length; v++) { const p = ph[u] * pa[v]; if (u > v) e += p; else if (u === v) b += p; else d += p; }
    const s = e + b + d;
    return { h: e / s, d: b / s, a: d / s, lh: x, la: y };
}

// ---------- Kalibrasyon: p' = σ(a + b·logit p) ----------
const logit = p => { p = Math.min(0.995, Math.max(0.005, p)); return Math.log(p / (1 - p)); };
const sig = x => 1 / (1 + Math.exp(-x));
function platt(X, Y) {
    let a = 0, b = 1;
    for (let it = 0; it < 25; it++) {
        let ga = -1e-2 * a, gb = -1e-2 * (b - 1), haa = 1e-2, hab = 0, hbb = 1e-2;
        for (let i = 0; i < X.length; i++) { const p = sig(a + b * X[i]), r = Y[i] - p, w = p * (1 - p); ga += r; gb += r * X[i]; haa += w; hab += w * X[i]; hbb += w * X[i] * X[i]; }
        const det = haa * hbb - hab * hab; if (!(det > 0)) break;
        a += (hbb * ga - hab * gb) / det; b += (haa * gb - hab * ga) / det;
    }
    return { a, b };
}
const kal = (c, p) => c ? sig(c.a + c.b * logit(p)) : p;

// ---------- Kendi kendini test (her hafta, yalnızca önceki maçlarla) ----------
const bekle = () => new Promise(r => setImmediate(r));
async function testEt(ayar = AY) {
    const simdi = Date.now(), g0 = Math.floor((simdi - ayar.testGun * GUN) / HAFTA) * HAFTA;
    const kayit = [];
    for (const [slug, L] of Object.entries(D.ligler)) {
        const fin = L.bitti; let M = null, j = 0;
        for (let w = g0; w < simdi; w += HAFTA) {
            while (j < fin.length && fin[j].t < w) j++;
            if (j < ayar.minLig) continue;
            let k = j; while (k < fin.length && fin[k].t < w + HAFTA) k++;
            if (k === j) continue;
            M = kur(fin, j, w, M, ayar);
            for (let i = j; i < k; i++) {
                const m = fin[i], p = olasilik(M, m.h, m.a, ayar); if (!p) continue;
                const ev = p.h >= p.a;
                kayit.push({ lig: slug, w, t: m.t, evF: ev, pw: ev ? p.h : p.a, pnl: ev ? p.h + p.d : p.a + p.d, pg: 1 - Math.exp(-(ev ? p.lh : p.la)), kaz: ev ? m.fh > m.fa : m.fa > m.fh, kay: ev ? m.fh >= m.fa : m.fa >= m.fh, gol: ev ? m.fh > 0 : m.fa > 0, pb: [p.h, p.d, p.a], y: m.fh > m.fa ? 0 : m.fh === m.fa ? 1 : 2, o: m.o });
            }
        }
        await bekle();
    }
    kayit.sort((a, b) => a.w - b.w);
    // Olasılık düzeltmesi her hafta yalnızca önceki haftaların test sonucundan kurulur (geleceği görmeden)
    const kalib = { ms: null, cs: null, gol: null };
    let i0 = 0;
    for (let i = 0; i < kayit.length;) {
        const w = kayit[i].w; let k = i; while (k < kayit.length && kayit[k].w === w) k++;
        if (i >= 400) for (const [tur, pa, ya] of [['ms', 'pw', 'kaz'], ['cs', 'pnl', 'kay'], ['gol', 'pg', 'gol']]) {
            const X = [], Y = []; for (let u = i0; u < i; u++) { X.push(logit(kayit[u][pa])); Y.push(kayit[u][ya] ? 1 : 0); }
            kalib[tur] = platt(X, Y);
        }
        for (let u = i; u < k; u++) { kayit[u].cw = kal(kalib.ms, kayit[u].pw); kayit[u].cnl = kal(kalib.cs, kayit[u].pnl); kayit[u].cg = kal(kalib.gol, kayit[u].pg); }
        i = k;
    }
    // Canlı kullanım için bütün test verisiyle son düzeltme
    const son = {};
    for (const [tur, pa, ya] of [['ms', 'pw', 'kaz'], ['cs', 'pnl', 'kay'], ['gol', 'pg', 'gol']]) son[tur] = kayit.length >= 400 ? platt(kayit.map(x => logit(x[pa])), kayit.map(x => x[ya] ? 1 : 0)) : null;
    // Piyasa karışımı: maç öncesi oranı kaydedilmiş maçlarla kendi testi
    const oranli = kayit.filter(x => x.o).map(x => { const p = havuz(x.pb, piyasaP(x.o), ayar.piyasaModel), fv = p[0] >= p[2] ? 0 : 2; return { ...x, kpw: p[fv], kpnl: p[fv] + p[1], kkaz: x.y === fv, kkay: x.y !== 2 - fv }; });
    son.msP = oranli.length >= 400 ? platt(oranli.map(x => logit(x.kpw)), oranli.map(x => x.kkaz ? 1 : 0)) : PIYASA_KAL.ms;
    son.csP = oranli.length >= 400 ? platt(oranli.map(x => logit(x.kpnl)), oranli.map(x => x.kkay ? 1 : 0)) : PIYASA_KAL.cs;
    const piyasa = { n: oranli.length, kaynak: oranli.length >= 400 ? 'kendi kaydı' : 'football-data testi', model: null, karisim: null };
    if (oranli.length >= 30) {
        const sec = (pf, yf) => { const m = new Map(); for (const x of oranli) { const k = x.lig + '|' + x.w, o = m.get(k); if (!o || x[pf] > o[pf]) m.set(k, x); } const l = [...m.values()]; return { n: l.length, gercek: +(100 * l.filter(x => x[yf]).length / l.length).toFixed(1) }; };
        piyasa.model = sec('pw', 'kaz'); piyasa.karisim = sec('kpw', 'kkaz');
    }
    // Seçim: her lig, her hafta en güçlü favorisi (sayfadaki gibi)
    const ozet = (l, p, y) => ({ n: l.length, tahmin: l.length ? +(100 * l.reduce((s, x) => s + x[p], 0) / l.length).toFixed(1) : null, gercek: l.length ? +(100 * l.filter(x => x[y]).length / l.length).toFixed(1) : null });
    const rapor = {};
    for (const [tur, p, y, ham] of [['ms', 'cw', 'kaz', 'pw'], ['cs', 'cnl', 'kay', 'pnl'], ['gol', 'cg', 'gol', 'pg']]) {
        const ilk = new Map();
        for (const x of kayit) { const key = x.lig + '|' + x.w, o = ilk.get(key); if (!o || x[ham] > o[ham]) ilk.set(key, x); }
        const sec = [...ilk.values()], son90 = sec.filter(x => x.t > simdi - 90 * GUN);
        const kovalar = (tur === 'ms' ? [[50, 60], [60, 70], [70, 80], [80, 101]] : [[70, 80], [80, 90], [90, 101]]).map(([a, b]) => ({ aralik: b > 100 ? `%${a}+` : `%${a}-${b}`, ...ozet(sec.filter(x => x[p] * 100 >= a && x[p] * 100 < b), p, y) })).filter(x => x.n);
        // Haftalık kupon: o haftanın en güçlü k favorisi (her ligden bir)
        const haftalar = new Map(); for (const x of sec) { if (!haftalar.has(x.w)) haftalar.set(x.w, []); haftalar.get(x.w).push(x); }
        const kupon = [2, 3, 5, 8].map(k => { const l = [];
            for (const liste of haftalar.values()) { if (liste.length < k) continue; const s = liste.slice().sort((a, b) => b[p] - a[p]).slice(0, k); l.push({ p: s.reduce((t, x) => t * x[p], 1), ok: s.every(x => x[y]) }); }
            return { mac: k, n: l.length, tahmin: l.length ? +(100 * l.reduce((t, x) => t + x.p, 0) / l.length).toFixed(1) : null, gercek: l.length ? +(100 * l.filter(x => x.ok).length / l.length).toFixed(1) : null }; });
        const ligler = {}; for (const x of sec) { const o = ligler[x.lig] || (ligler[x.lig] = []); o.push(x); }
        rapor[tur] = { ...ozet(sec, p, y), son90: ozet(son90, p, y), kovalar, kupon, ligler: Object.fromEntries(Object.entries(ligler).map(([k, l]) => [k, { n: l.length, tuttu: l.filter(x => x[y]).length, tahmin: +(100 * l.reduce((s, x) => s + x[p], 0) / l.length).toFixed(1) }])) };
    }
    return { guncel: simdi, veri: D.son, macSayisi: kayit.length, haftaSayisi: new Set(kayit.map(x => x.w)).size, kalib: son, piyasa, ...rapor, _kayit: kayit };
}
function puanDurumu(L) {
    const t = {}, ek = id => (t[id] = t[id] || { id, o: 0, p: 0, av: 0, ag: 0 });
    for (const m of L.bitti) { if (m.t < L.sezonBas) continue; const h = ek(m.h), a = ek(m.a); h.o++; a.o++; h.av += m.fh - m.fa; a.av += m.fa - m.fh; h.ag += m.fh; a.ag += m.fa; if (m.fh > m.fa) h.p += 3; else if (m.fh < m.fa) a.p += 3; else { h.p++; a.p++; } }
    const s = Object.values(t).sort((x, y) => y.p - x.p || y.av - x.av || y.ag - x.ag); s.forEach((x, i) => x.sira = i + 1);
    return { n: s.length, t: Object.fromEntries(s.map(x => [x.id, x])) };
}
// Önümüzdeki maçlar: her lig için güncel model + testten gelen düzeltme
function canliHesapla() {
    const simdi = Date.now(), K = D.test?.kalib || {}, out = [];
    for (const [slug, L] of Object.entries(D.ligler)) {
        const gel = L.gelecek.filter(g => g.t > simdi && g.t < simdi + 8 * GUN); if (!gel.length) continue;
        const M = D.model[slug] = kur(L.bitti, L.bitti.length, simdi, null), pd = puanDurumu(L), maclar = [];
        for (const g of gel) {
            const p = olasilik(M, g.h, g.a); if (!p) continue;
            // Oranı olan maçta piyasa olasılığı modelle birleştirilir (testte favori isabetini artırdı)
            const pv = g.o ? havuz([p.h, p.d, p.a], piyasaP(g.o), AY.piyasaModel) : [p.h, p.d, p.a];
            const ev = pv[0] >= pv[2], fav = ev ? g.h : g.a, rak = ev ? g.a : g.h, fi = ev ? 0 : 2;
            const oF = g.o ? g.o[fi] : null, oCs = g.o ? 1 / (1 / g.o[fi] + 1 / g.o[1]) : null;
            maclar.push({ id: 'g' + g.id, baslama: g.t, evId: g.h, depId: g.a, ev: L.takim[g.h] || '?', dep: L.takim[g.a] || '?', taraf: ev ? 'ev' : 'dep', favori: L.takim[fav] || '?',
                ms: kal(g.o ? K.msP : K.ms, pv[fi]), cs: kal(g.o ? K.csP : K.cs, pv[fi] + pv[1]), gol: kal(K.gol, 1 - Math.exp(-(ev ? p.lh : p.la))),
                piyasa: !!g.o, oran: g.o ? { kaynak: g.oKaynak === 'b' ? 'Betnano' : 'DraftKings', ms: +oF.toFixed(2), cs: +oCs.toFixed(2) } : null,
                golFav: +(ev ? p.lh : p.la).toFixed(2), golRak: +(ev ? p.la : p.lh).toFixed(2),
                favSira: pd.t[fav]?.sira || null, rakSira: pd.t[rak]?.sira || null, takimSayisi: pd.n });
        }
        if (maclar.length) out.push({ slug, lig: L.ad, maclar });
    }
    return out;
}
// ---------- Kupon analizi için yardımcılar ----------
// Önümüzdeki maçlar (başlamış olanlar 3 saat görünür)
function gelecekMaclar(gun = 8) {
    const simdi = Date.now(), out = [];
    for (const [slug, L] of Object.entries(D.ligler)) for (const g of L.gelecek) if (g.t > simdi - 3 * 3600e3 && g.t < simdi + gun * GUN)
        out.push({ espn: g.id, slug, lig: L.ad, ev: L.takim[g.h] || '?', dep: L.takim[g.a] || '?', evId: g.h, depId: g.a, t: g.t, o: g.o, oKaynak: g.oKaynak === 'b' ? 'Betnano' : g.o ? 'DraftKings' : null });
    return out;
}
// Bir maçın olasılıkları: model, piyasa karışımı ve testten gelen düzeltme (favori tarafı için)
function macOlasilik(slug, espn) {
    const L = D.ligler[slug]; if (!L) return null;
    const g = L.gelecek.find(x => x.id === String(espn)); if (!g) return null;
    const M = D.model[slug] || (D.model[slug] = kur(L.bitti, L.bitti.length, Date.now(), null));
    const p = olasilik(M, g.h, g.a); if (!p) return null;
    const pv = g.o ? havuz([p.h, p.d, p.a], piyasaP(g.o), AY.piyasaModel) : [p.h, p.d, p.a];
    const K = D.test?.kalib || {}, fav = pv[0] >= pv[2] ? 0 : 2;
    const pd = puanDurumu(L), T = D.test;
    return { p, pv, fav, o: g.o, oKaynak: g.oKaynak === 'b' ? 'Betnano' : g.o ? 'DraftKings' : null,
        cal: { ms: kal(g.o ? K.msP : K.ms, pv[fav]), cs: kal(g.o ? K.csP : K.cs, pv[fav] + pv[1]), gol: kal(K.gol, 1 - Math.exp(-(fav === 0 ? p.lh : p.la))) },
        sira: { ev: pd.t[g.h]?.sira || null, dep: pd.t[g.a]?.sira || null, n: pd.n }, ligTest: T ? { ms: T.ms.ligler[slug] || null, cs: T.cs.ligler[slug] || null } : null };
}
// Bitmiş maçın skoru (ESPN kimliğiyle)
function sonucBul(espn) {
    if (!D.bittiIdx) { D.bittiIdx = new Map(); for (const L of Object.values(D.ligler)) for (const m of L.bitti) D.bittiIdx.set(m.id, m); }
    const m = D.bittiIdx.get(String(espn)); return m ? { fh: m.fh, fa: m.fa } : null;
}
function testBaslat() {
    if (D.testCalisiyor) { D.testTekrar = true; return; }       // veri test sürerken yenilendiyse bitince yeniden test et
    D.testCalisiyor = true; D.testTekrar = false;
    testEt().then(r => { delete r._kayit; D.test = r; D.canli = canliHesapla(); D.canliT = Date.now();
        console.log(`🛡️  En garanti maçlar: ${Object.keys(D.ligler).length} lig, test ${r.ms.n} favori → MS %${r.ms.gercek} tuttu (bot %${r.ms.tahmin} dedi)`); })
        .catch(e => { D.hata = 'test: ' + e.message; }).finally(() => { D.testCalisiyor = false; if (D.testTekrar) testBaslat(); });
}

// ---------- Express ----------
module.exports = function garantiModul(app) {
    hazir(); setInterval(() => hazir(), 20 * 60e3).unref();
    app.get('/api/garanti', async (req, res) => {
        try {
            await hazir();
            if (!D.test) { if (D.son && !D.testCalisiyor) testBaslat(); return res.json({ hazirlaniyor: true, lig: Object.keys(D.ligler).length, hata: D.hata }); }
            if (!D.canli || Date.now() - D.canliT > 30 * 60e3) { D.canli = canliHesapla(); D.canliT = Date.now(); }
            const simdi = Date.now(), bitis = +req.query.bitis || simdi + 3 * GUN, T = D.test;
            const ligler = D.canli.map(L => {
                const k = (tur) => T[tur].ligler[L.slug] || null;
                return { ...L, test: { ms: k('ms'), cs: k('cs'), gol: k('gol') }, maclar: L.maclar.filter(m => m.baslama > simdi + 10 * 60e3 && m.baslama <= bitis) };
            }).filter(L => L.maclar.length);
            res.json({ guncel: D.son, ligSayisi: Object.keys(D.ligler).length, aktifLig: ligler.length,
                test: { guncel: T.guncel, macSayisi: T.macSayisi, haftaSayisi: T.haftaSayisi, piyasa: T.piyasa, ms: { ...T.ms, ligler: undefined }, cs: { ...T.cs, ligler: undefined }, gol: { ...T.gol, ligler: undefined } }, ligler, hata: D.hata, betnano: D.betnanoHata || 'ok', piyasaTest: PIYASA_TEST });
        } catch (e) { res.status(500).json({ hata: e.message }); }
    });
};
module.exports.hazir = hazir;
module.exports.gelecekMaclar = gelecekMaclar;
module.exports.macOlasilik = macOlasilik;
module.exports.sonucBul = sonucBul;
module.exports.adParca = adParca;
module.exports.benzer = benzer;
module.exports.ULKE = ULKE;      // gol-veri.js kullanır
module.exports.SIFAT = SIFAT;
module.exports._test = { havuz, piyasaP, PIYASA_KAL, D, AY, kur, olasilik, testEt, yukle, ligleriKur, platt, kal, canliHesapla, cek, ligListesi, TOHUM, ONBELLEK };
