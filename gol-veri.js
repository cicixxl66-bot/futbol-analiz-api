// =====================================================================
//  GLOBAL GOL AVCISI — veri toplayıcı
//  Dört açık kaynak, hepsi anahtarsız:
//   ESPN         ana ligler ve bir alt ligleri (skor, ilk yarı golü, fikstür, resmî puan tablosu)
//   OpenLigaDB   Almanya 3. Lig ve Regionalliga'lar (ilk yarı skoruyla)
//   TheSportsDB  öteki ülkeler ve alt ligler (skor, fikstür; ilk yarı yok; dakikada ~10 istekten sonra 2 dakika bekletiyor)
//   football-data TheSportsDB'de ya da ESPN'de güncel verisi olmayan birkaç lig için yedek
//  Aynı lig yalnız bir kaynaktan alınır; ESPN güncelse o kullanılır.
//  Depo biçimi: { v, ligler: {anahtar: lig}, tsdb: {tur durumu}, kayit: canlı tahmin kaydı, test }
// =====================================================================
const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/soccer', GR = require('./garanti');
const TS = 'https://www.thesportsdb.com/api/v1/json/' + (process.env.TSDB_KEY || '123'), DK = 6e4, GUN = 864e5;
const uyu = ms => new Promise(r => setTimeout(r, ms));
const LIGLER = require('./gol-ligler.json');       // TheSportsDB lig listesi: {id, ad, ulke, kademe, u: ülke kodu}
const POPULER = new Set('eng.1 esp.1 ger.1 ita.1 fra.1 tur.1 ned.1 por.1 bel.1 bra.1 arg.1 usa.1 mex.1 ksa.1 sco.1 eng.2'.split(' '));
const ELEME = /final|semi|quarter|round-of|play-?off|relegation|wild-card|promotion|qualif|triangular|cuadrangular|quadrangular|reducido|inconfidencia|farroupilha|^championship$|cup/i;
// Kaynağın tek yıl etiketi altında iki ayrı sezon tuttuğu ligler: bu tarihten sonrası ayrı sezon
const SEZON_BOL = { 'jpn.1': [[Date.UTC(2026, 6, 15), '2026b', '2026-27']] };
const OLDB = [   // OpenLigaDB: kısaltma, ad, kademe
    ['bl3', '3. Liga', 3], ['rlno', 'Regionalliga Nordost', 4], ['rln', 'Regionalliga Nord', 4], ['OL1', 'Oberliga Niederrhein', 5],
];
const FD = [   // football-data: TheSportsDB o ligi henüz veremiyorsa. Fikstür içermez; ana dosyalarda ilk yarı skoru var
    ['fin.1', 'FIN', 'Finlandiya', 'Veikkausliiga', 1], ['irl.1', 'IRL', 'İrlanda', 'Premier Division', 1], ['pol.1', 'POL', 'Polonya', 'Ekstraklasa', 1], ['rou.1', 'ROU', 'Romanya', 'SuperLiga', 1], ['sui.1', 'SWZ', 'İsviçre', 'Super League', 1],
    ['sco.3', 'SC2', 'İskoçya', 'League One', 3], ['sco.4', 'SC3', 'İskoçya', 'League Two', 4],
];

async function al(u, ms = 40000) { const r = await fetch(u, { signal: AbortSignal.timeout(ms) }); if (r.status === 400 || r.status === 404) return null; if (!r.ok) { const e = new Error('HTTP ' + r.status); e.kod = r.status; e.bekle = +r.headers.get('retry-after') || 0; throw e; } return r.json(); }
async function israrla(f, n = 3) { for (let k = 1; ; k++) try { return await f(); } catch (e) { if (k >= n) throw e; await uyu(1500 * k); } }

// ---------- ESPN ----------
function espnMac(e, slug) {
    const c = e.competitions?.[0]; if (!c) return null;
    const H = c.competitors.find(x => x.homeAway === 'home'), A = c.competitors.find(x => x.homeAway === 'away'); if (!H?.team?.id || !A?.team?.id || +H.team.id < 0 || +A.team.id < 0) return null;
    const st = e.status?.type?.name || '', t = Math.round(Date.parse(e.date) / DK); let sz = String(e.season?.year ?? '');
    for (const [bas, kod] of SEZON_BOL[slug] || []) if (t * DK >= bas) sz = kod;
    const tur = ELEME.test(e.season?.slug || '') ? 1 : 0, o = { h: H.team.id, a: A.team.id, ad: [H.team.displayName, A.team.displayName] };
    if (e.status?.type?.state === 'pre' && !/POSTPON|CANCEL|SUSPEND|ABANDON/.test(st)) return { ...o, fik: [String(e.id), t, o.h, o.a, sz, 1] };
    if (/POSTPON|SUSPEND/.test(st)) return { ...o, fik: [String(e.id), t, o.h, o.a, sz, 2] };
    if (!/FULL_TIME|FINAL_PEN|FINAL_AET/.test(st)) return null;       // iptal, yarıda kalan, hükmen: dışarıda
    let fh = +H.score, fa = +A.score; if (!Number.isFinite(fh) || !Number.isFinite(fa) || H.score == null || A.score == null) return null;
    const gol = (c.details || []).filter(d => d.scoringPlay && !d.shootout), dk = d => parseInt(d.clock?.displayValue, 10), tam = gol.length === fh + fa && gol.every(d => dk(d) >= 0), ev = d => String(d.team?.id) === String(o.h);
    if (st !== 'STATUS_FULL_TIME') {   // uzatma golleri 90 dakikaya sayılmaz; dakikası bilinmiyorsa maç alınmaz
        if (!tam) return null; const n = gol.filter(d => dk(d) <= 90); fh = n.filter(ev).length; fa = n.length - fh;
    }
    const iy = tam ? gol.filter(d => dk(d) <= 45) : null, hh = iy ? iy.filter(ev).length : null;
    return { ...o, mac: [String(e.id), t, o.h, o.a, fh, fa, hh, iy ? iy.length - hh : null, sz, tur] };
}
const bosLig = (k, kaynak, ad, ulke, kademe) => ({ k, kaynak, ad, ulke, kademe, populer: POPULER.has(k), takim: {}, arma: {}, mac: [], fik: [], sezonAd: {}, tablo: null, alindi: Date.now() });
function espnIsle(L, ev, slug) { for (const e of ev) { const m = espnMac(e, slug); if (!m) continue; L.takim[m.h] = m.ad[0]; L.takim[m.a] = m.ad[1]; if (m.mac) L.mac.push(m.mac); if (m.fik) L.fik.push(m.fik); } }
async function espnOlaylar(slug, tarih) {
    const j = await israrla(() => al(`${ESPN}/${slug}/scoreboard?dates=${tarih}&limit=1000`, 60000)), ev = j?.events || [];
    if (ev.length < 1000 || String(tarih).length > 4) return { j, ev };
    const l = []; for (let a = 1; a <= 12; a++) l.push(...((await israrla(() => al(`${ESPN}/${slug}/scoreboard?dates=${tarih}${String(a).padStart(2, '0')}&limit=1000`)))?.events || []));
    return { j, ev: l };
}
async function espnTablo(L, slug) {
    try {
        const s = await israrla(() => al(`https://site.api.espn.com/apis/v2/sports/soccer/${slug}/standings`)), c = s?.children || []; if (!c.length) return;
        const sira = e => e.stats?.find(x => x.name === 'rank')?.value ?? 999;
        L.tablo = { sezon: String(c[0].standings?.season ?? ''), gruplar: c.map(g => ({ ad: String(g.name || '').trim(), sira: (g.standings?.entries || []).slice().sort((a, b) => sira(a) - sira(b)).map(e => String(e.team.id)) })) };
        if (SEZON_BOL[slug]) L.tablo.sezon = SEZON_BOL[slug].at(-1)[1];
    } catch (e) {}
}
const espnKademe = s => { const n = +(s.match(/\.(\d+)$/)?.[1] || 0); return s === 'usa.usl.1' ? 2 : s === 'usa.usl.l1' ? 3 : /camp\./.test(s) ? 9 : n || 9; };
async function espnLig(slug, simdi) {
    const y = new Date(simdi).getUTCFullYear(), L = bosLig(slug, 'ESPN', slug, GR.ULKE[slug.split('.')[0]] || slug, espnKademe(slug)); let j;
    for (const yil of [y - 1, y, y + 1]) {       // yılın ilk yarısında sezonun başı önceki yıldadır
        if (yil === y - 1 && new Date(simdi).getUTCMonth() > 6) continue;
        const r = await espnOlaylar(slug, yil); if (r.j?.leagues?.[0]) j = r.j; espnIsle(L, r.ev, slug);
    }
    const b = j?.leagues?.[0]; if (!b || /women|femen|femin|frauen/i.test(b.name)) return null;
    L.ad = b.name.replace(GR.SIFAT, ''); if (b.season?.displayName) L.sezonAd[String(b.season.year)] = (b.season.displayName.match(/\d{4}(-\d{2,4})?/) || [String(b.season.year)])[0].replace(/-20(\d\d)$/, '-$1');
    for (const s of new Set([...L.mac.map(m => m[8]), ...L.fik.map(f => f[4])])) if (!L.sezonAd[s]) { const v = Object.values(L.sezonAd)[0] || ''; L.sezonAd[s] = v.includes('-') ? `${s}-${String((+s + 1) % 100).padStart(2, '0')}` : s; }
    for (const [, kod, ad] of SEZON_BOL[slug] || []) L.sezonAd[kod] = ad;
    await espnTablo(L, slug); return L;
}
// Yalnız gereken aylar (sunucudaki hızlı yenileme): bitmemiş kayıtlar silinip yeniden yazılır, saat/tarih değişikliği böyle yakalanır
async function espnAy(L, aylar) {
    const yeni = bosLig(L.k, 'ESPN'); for (const a of aylar) espnIsle(yeni, (await espnOlaylar(L.k, a)).ev, L.k);
    const ay = t => { const d = new Date(t * DK); return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`; }, s = new Set(aylar), id = new Set([...yeni.mac, ...yeni.fik].map(m => m[0]));
    if (!id.size && L.fik.some(f => s.has(ay(f[1])))) return false;       // kaynak boş döndüyse eldekini silme
    L.mac = L.mac.filter(m => !id.has(m[0])).concat(yeni.mac); L.fik = L.fik.filter(f => !id.has(f[0]) && !s.has(ay(f[1]))).concat(yeni.fik); Object.assign(L.takim, yeni.takim); L.alindi = Date.now(); return true;
}

// ---------- OpenLigaDB ----------
async function oldbLig([kod, ad, kademe], simdi) {
    const d = new Date(simdi), y = d.getUTCMonth() >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1, j = await israrla(() => al(`https://api.openligadb.de/getmatchdata/${kod}/${y}`)); if (!Array.isArray(j) || j.length < 30) return null;
    const L = bosLig('old.' + kod, 'OpenLigaDB', ad, 'Almanya', kademe), sz = String(y); L.sezonAd[sz] = `${y}-${String((y + 1) % 100)}`;
    for (const m of j) {
        const h = String(m.team1.teamId), a = String(m.team2.teamId), t = Math.round(Date.parse(m.matchDateTimeUTC) / DK), r = k => m.matchResults?.find(x => x.resultTypeID === k); if (!t) continue;
        L.takim[h] = m.team1.teamName; L.takim[a] = m.team2.teamName; if (m.team1.teamIconUrl) L.arma[h] = m.team1.teamIconUrl; if (m.team2.teamIconUrl) L.arma[a] = m.team2.teamIconUrl;
        const f = r(2), y1 = r(1);
        if (m.matchIsFinished && f) L.mac.push([String(m.matchID), t, h, a, f.pointsTeam1, f.pointsTeam2, y1 ? y1.pointsTeam1 : null, y1 ? y1.pointsTeam2 : null, sz, 0]);
        else L.fik.push([String(m.matchID), t, h, a, sz, 1]);
    }
    return L;
}

// ---------- TheSportsDB (tur tur; kotayı aşmamak için sırayla) ----------
let tsSon = 0;
async function tsAl(yol) {
    for (let k = 0; k < 4; k++) {
        const b = tsSon + 6500 - Date.now(); if (b > 0) await uyu(b); tsSon = Date.now();
        try { return await al(`${TS}/${yol}`, 25000); } catch (e) { if (k === 3) throw e; await uyu(e.kod === 429 ? (e.bekle || 60) * 1000 + 500 : 1500); }
    }
}
const sonrakiSezon = s => s.includes('-') ? s.split('-').map(x => +x + 1).join('-') : String(+s + 1);
function tsTurIsle(L, sz, r, ev) {
    const on = `${r}|`; L.mac = L.mac.filter(m => !(m[8] === sz && L._tur[m[0]] === on)); L.fik = L.fik.filter(f => !(f[4] === sz && L._tur[f[0]] === on));
    const gor = new Set([...L.mac, ...L.fik].map(m => m[0])); let acik = 0, son = 0, ilk = Infinity, bitti = 0;
    for (const e of ev) {
        const h = e.idHomeTeam, a = e.idAwayTeam, t = Math.round(Date.parse((e.strTimestamp || `${e.dateEvent}T${e.strTime || '12:00:00'}`).replace(/Z?$/, 'Z').replace(/\+00:00Z$/, 'Z')) / DK); if (!h || !a || !t || gor.has(e.idEvent)) continue;
        L.takim[h] = e.strHomeTeam; L.takim[a] = e.strAwayTeam; if (e.strHomeTeamBadge) L.arma[h] = e.strHomeTeamBadge; if (e.strAwayTeamBadge) L.arma[a] = e.strAwayTeamBadge;
        L._tur[e.idEvent] = on; son = Math.max(son, t); ilk = Math.min(ilk, t);
        const d = String(e.strStatus || ''), ert = e.strPostponed === 'yes' || /^(PST|POSTP|SUSP)/i.test(d);
        if (/^(CANC|ABD|AWD|WO|AWARD|ABAND)/i.test(d)) continue;               // iptal, yarıda kalan, hükmen
        if (ert) { L.fik.push([e.idEvent, t, h, a, sz, 2]); acik++; continue; }
        if (/^(FT|Match Finished|AP)$/i.test(d) || (!d && e.intHomeScore != null && t * DK < Date.now() - 3 * 3600e3)) { if (e.intHomeScore == null || e.intAwayScore == null || e.intHomeScore === '') { acik++; L.fik.push([e.idEvent, t, h, a, sz, 1]); continue; } L.mac.push([e.idEvent, t, h, a, +e.intHomeScore, +e.intAwayScore, null, null, sz, 0]); bitti++; }
        else if (/^(NS|TBD|Not Started|)$/i.test(d) || t * DK > Date.now()) { L.fik.push([e.idEvent, t, h, a, sz, 1]); acik++; }
    }
    L._t[r] = { al: Date.now(), n: ev.length, acik, ilk: ev.length ? ilk : 0, son };
}
// Bir ligde bu çalışmada bakılması gereken turlar
function tsGerek(L, simdi) {
    const T = L._t, no = Object.keys(T).map(Number), en = no.length ? Math.max(...no) : 0, l = [];
    for (const r of no) { const x = T[r]; if (!x.n || !x.acik) continue; const yas = simdi - x.al, bitmeli = x.son * DK + 2.2 * 3600e3 < simdi, yakin = x.ilk * DK < simdi + 10 * GUN;
        if (L.fik.some(f => L._tur[f[0]] === `${r}|` && f[1] * DK + 2.2 * 3600e3 < simdi && f[5] === 1 && f[1] * DK > simdi - 21 * GUN) && yas > 3 * 3600e3) l.push([r, 0]);
        else if (bitmeli ? yas > 3 * GUN : yakin ? yas > 20 * 3600e3 : yas > 7 * GUN) l.push([r, 1]); }
    return { l, en };
}
async function tsLig(D, x, simdi, but) {
    const k = 'ts.' + x.id; let L = D.ligler[k];
    if (!L) { L = bosLig(k, 'TheSportsDB', x.ad, x.ulke, x.kademe); L._t = {}; L._tur = {}; L.sz = x.sezon; }
    L.ad = x.ad; L.ulke = x.ulke; L.kademe = x.kademe; let degisti = false, bos = 0;
    const cek = async r => { but.n--; const j = await tsAl(`eventsround.php?id=${x.id}&r=${r}&s=${L.sz}`), ev = (j?.events || []).filter(e => e && String(e.idLeague) === String(x.id)); tsTurIsle(L, L.sz, r, ev); degisti = true; return ev.length; };
    const g = tsGerek(L, simdi); for (const [r] of g.l.sort((a, b) => a[1] - b[1])) { if (but.n <= 0) return L; await cek(r); }
    // Yeni turlar: 12 günden uzak bir tura ya da 3 boş tura gelene kadar ilerle
    let r = Math.max(0, ...Object.keys(L._t).map(Number).filter(q => L._t[q].n)), uzak = r && L._t[r].ilk * DK > simdi + 12 * GUN;
    if (!uzak) while (but.n > 0 && bos < 3 && r < 60) { r++; const v = L._t[r]; if (v && !v.n && simdi - v.al < 3 * GUN) { bos++; continue; } const n = await cek(r); bos = n ? 0 : bos + 1; if (n && L._t[r].ilk * DK > simdi + 12 * GUN) break; }
    // Sezon bittiyse yeni sezonu dene (3 günde bir)
    if (bos >= 3 && but.n > 0 && !L.fik.some(f => f[5] === 1 && f[1] * DK > simdi) && simdi - (L.yeniDeneme || 0) > 3 * GUN) {
        L.yeniDeneme = simdi; const s = sonrakiSezon(L.sz); but.n--; const j = await tsAl(`eventsround.php?id=${x.id}&r=1&s=${s}`), ev = (j?.events || []).filter(e => e && String(e.idLeague) === String(x.id));
        if (ev.length) { L.sz = s; L._t = {}; L.mac = L.mac.filter(m => m[8] !== s); tsTurIsle(L, s, 1, ev); degisti = true; }
    }
    if (degisti) L.alindi = Date.now(); for (const s of new Set([...L.mac.map(m => m[8]), ...L.fik.map(f => f[4])])) L.sezonAd[s] = s.replace(/-20(\d\d)$/, '-$1');
    return L;
}

// ---------- football-data yedeği ----------
async function fdLig([k, kod, ulke, ad, kademe], simdi) {
    const T = require('./tahmin')._test, ana = /\d$/.test(kod), sk = T.sezonlar(new Date(simdi)).at(-1), r = await israrla(() => fetch(`https://www.football-data.co.uk/${ana ? `mmz4281/${sk}` : 'new'}/${kod}.csv`, { signal: AbortSignal.timeout(30000) })); if (!r.ok) return null;
    const m = Buffer.from(await r.arrayBuffer()).toString('latin1'), l = ana ? T.csvOku(m, kod) : T.csvOkuEk(m, kod); if (!l.length) return null;
    const L = bosLig('fd.' + kod, 'football-data', ad, ulke, kademe), sz = ana ? `20${sk.slice(0, 2)}-${sk.slice(2)}` : String(l[0].sezon).replace('/20', '-'); L.sezonAd[sz] = sz;
    for (const m of l) { L.takim[m.h] = m.h; L.takim[m.a] = m.a; L.mac.push([`${m.t}${m.h}`, (m.ko || m.t) / DK, m.h, m.a, m.fh, m.fa, m.hh ?? null, m.ha ?? null, sz, 0]); } return L;
}

// ---------- Temizlik ----------
const adAnahtar = s => [...GR.adParca(s)].sort().join(' ') || String(s).toLowerCase();
function temizle(L) {
    // Aynı takım iki kimlikle geçiyorsa (yazım farkı) tek kimlikte birleştir; aynı gün birbirine karşı oynamadıkları doğrulanır
    const g = {}, rakip = new Set(L.mac.concat(L.fik).flatMap(m => [`${m[2]}|${m[3]}`, `${m[3]}|${m[2]}`])), es = {};
    for (const [id, ad] of Object.entries(L.takim)) { const n = String(ad).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').replace(/\b(fc|cf|sc|fk|afc|sk|sv|ac|cd)\b/g, '').replace(/[^\p{L}\p{N}]+/gu, ''); if (g[n] && !rakip.has(`${id}|${g[n]}`)) es[id] = g[n]; else g[n] = g[n] || id; }
    if (Object.keys(es).length) for (const m of [...L.mac, ...L.fik]) { if (es[m[2]]) m[2] = es[m[2]]; if (es[m[3]]) m[3] = es[m[3]]; }
    // Aynı eşleşme aynı günde iki kayıtsa tekini tut; bitmiş maçın fikstür kaydı düşer
    const gor = new Set(); L.mac = L.mac.filter(m => { const k = `${m[2]}|${m[3]}|${m[8]}|${Math.floor(m[1] / 2880)}`; if (gor.has(k)) return false; gor.add(k); return true; });
    const gf = new Set(), bt = new Set(L.mac.map(m => m[0])); L.fik = L.fik.filter(f => { const k = `${f[2]}|${f[3]}|${f[4]}|${Math.floor(f[1] / 1440)}`; if (bt.has(f[0]) || gf.has(k)) return false; gf.add(k); return true; });
    L.mac.sort((a, b) => a[1] - b[1]); L.fik.sort((a, b) => a[1] - b[1]);
    const var_ = new Set([...L.mac, ...L.fik].flatMap(m => [m[2], m[3]])); for (const o of [L.takim, L.arma]) for (const k in o) if (!var_.has(k)) delete o[k];
    return L;
}
// Son 45 günde maçı ya da önünde fikstürü olan lig günceldir
const guncelMi = (L, simdi) => !!L && (L.mac.some(m => m[1] * DK > simdi - 45 * GUN) || L.fik.some(f => f[5] === 1 && f[1] * DK > simdi && f[1] * DK < simdi + 60 * GUN));

// ---------- Tam tarama ----------
async function tara(D, { simdi = Date.now(), tsButce = 700, tsDakika = 90, log = () => {} } = {}) {
    D.ligler = D.ligler || {}; const hata = {}, st = { basladi: simdi, kaynak: {} };
    const slugs = await GR._test.ligListesi(), espn = new Set(slugs.filter(s => !/promotion|playoff/.test(s))); let i = 0; const L = [...espn];
    await Promise.all([1, 2, 3, 4].map(async () => { while (i < L.length) { const s = L[i++]; try { const x = await espnLig(s, simdi); if (x && x.mac.length + x.fik.length) D.ligler[s] = temizle(x); } catch (e) { hata[s] = e.message; } } }));
    log(`ESPN ${Object.values(D.ligler).filter(x => x.kaynak === 'ESPN').length} lig`);
    for (const o of OLDB) try { const x = await oldbLig(o, simdi); if (x) D.ligler[x.k] = temizle(x); } catch (e) { hata['old.' + o[0]] = e.message; }
    // TheSportsDB: ESPN'de aynı ligin güncel verisi varsa atlanır. En az veriye sahip ve maçı en yakın ligler önce
    const but = { n: tsButce }, dur = Date.now() + tsDakika * DK, aday = LIGLER.filter(x => !(x.espn && guncelMi(D.ligler[x.espn], simdi)) && !(x.oldb && D.ligler['old.' + x.oldb]));
    for (const x of LIGLER) if (!aday.includes(x)) delete D.ligler['ts.' + x.id];
    const once = x => { const l = D.ligler['ts.' + x.id]; return !l ? 1 : tsGerek(l, simdi).l.some(q => q[1] === 0) ? 0 : 2; };
    for (const x of aday.map(x => [once(x), x]).sort((a, b) => a[0] - b[0]).map(q => q[1])) {
        if (but.n <= 0 || Date.now() > dur) break;
        try { const l = await tsLig(D, x, simdi, but); if (l.mac.length + l.fik.length) D.ligler[l.k] = temizle(l); } catch (e) { hata['ts.' + x.id] = e.message; }
        log(`TheSportsDB ${x.ulke} ${x.ad}: ${D.ligler['ts.' + x.id]?.mac.length || 0} maç, kalan istek ${but.n}`);
    }
    // ESPN'in bıraktığı lig (geçen sezonda kalmış): TheSportsDB güncelse eskisi çıkarılır
    for (const x of LIGLER) if (x.espn && D.ligler['ts.' + x.id] && guncelMi(D.ligler['ts.' + x.id], simdi) && !guncelMi(D.ligler[x.espn], simdi)) delete D.ligler[x.espn];
    for (const f of FD) if (!guncelMi(D.ligler[f[0]], simdi) && !Object.values(D.ligler).some(x => x.kaynak !== 'football-data' && x.ulke === f[2] && x.kademe === f[4] && x.mac.length > 50)) try { const x = await fdLig(f, simdi); if (x) D.ligler[x.k] = temizle(x); } catch (e) { hata['fd.' + f[1]] = e.message; } else delete D.ligler['fd.' + f[1]];
    D.v = 1; D.alindi = Date.now(); D.hata = hata; D.tsKalan = but.n; D.sure = Math.round((Date.now() - simdi) / 1000); return D;
}

// ---------- Hızlı yenileme (sunucu): saati geçmiş ama sonucu gelmemiş maçlar ----------
async function hizli(D, { simdi = Date.now(), hepsi = false, tsButce = 20, ilerle = () => {} } = {}) {
    const ayAd = t => { const d = new Date(t); return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`; }, isler = [], hata = {}; let n = 0;
    for (const L of Object.values(D.ligler)) {
        const acik = L.fik.filter(f => f[5] === 1 && f[1] * DK + 2.2 * 3600e3 < simdi && f[1] * DK > simdi - 14 * GUN), yakin = L.fik.some(f => f[1] * DK > simdi && f[1] * DK < simdi + 7 * GUN);
        if (acik.length || (hepsi && yakin && simdi - L.alindi > 3600e3)) isler.push([L, acik]);
    }
    let ts = tsButce; const degisen = [];
    for (const [L, acik] of isler) {
        ilerle(n++, isler.length, L.ad);
        try {
            let ok = false;
            if (L.kaynak === 'ESPN') ok = await espnAy(L, [...new Set([...acik.map(f => ayAd(f[1] * DK)), ayAd(simdi), ...(hepsi ? [ayAd(simdi + 7 * GUN)] : [])])]);
            else if (L.kaynak === 'OpenLigaDB') { const x = await oldbLig(OLDB.find(o => 'old.' + o[0] === L.k), simdi); if (x) { Object.assign(L, x); ok = true; } }
            else if (L.kaynak === 'TheSportsDB' && acik.length) for (const r of new Set(acik.map(f => parseInt(L._tur[f[0]], 10)))) { if (ts-- <= 0) break; const j = await tsAl(`eventsround.php?id=${L.k.slice(3)}&r=${r}&s=${L.sz}`), ev = (j?.events || []).filter(e => e && String(e.idLeague) === L.k.slice(3)); if (ev.length) { tsTurIsle(L, L.sz, r, ev); L.alindi = Date.now(); ok = true; } }
            if (ok) { temizle(L); degisen.push(L.k); }
        } catch (e) { hata[L.k] = e.message; }
    }
    return { bakilan: isler.length, degisen, hata };
}

module.exports = { tara, hizli, temizle, espnMac, espnLig, oldbLig, tsLig, tsTurIsle, tsGerek, guncelMi, bosLig, POPULER, LIGLER };
