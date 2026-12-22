const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

// .env dosyası varsa oku (ek paket gerekmez). Anahtarlar koda YAZILMAZ.
try {
    fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split(/\r?\n/).forEach(l => {
        const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
        if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    });
} catch (e) {}

const API_KEY = process.env.API_KEY || '';
const BASE_URL = 'https://api.football-data.org/v4';
const TELEGRAM_ENABLED = process.env.TELEGRAM_ENABLED === 'true';   // herkese açık sitede KAPALI kalmalı
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID || '';
const ODDS_API_KEY = process.env.ODDS_API_KEY || '';                 // isteğe bağlı: gerçek piyasa oranı (The Odds API)
const ODDS_CACHE_MS = (parseFloat(process.env.ODDS_CACHE_HOURS) || 24) * 3600e3;   // ücretsiz plan ayda 500 kredi: lig sayısı arttığı için 24 saat
const VALUE_EDGE = 0.05;                                             // "değerli" için minimum avantaj (%5)
const PORT = process.env.PORT || 3000;
// football-data.org (ücretsiz planda olan ligler, sayısal kod)
const FD_CODES = ['2015', '2021', '2014', '2002', '2019', '2001', '2003', '2017'];
// ESPN (anahtarsız, resmi olmayan uç nokta; noktalı kod = ESPN lig kısaltması)
const ESPN_CODES = ['tur.1', 'bel.1', 'nor.1', 'uefa.nations', 'uefa.europa', 'uefa.europa.conf'];
const LEAGUE_CODES = [...FD_CODES, ...ESPN_CODES];
const ALT_FILE = path.join(__dirname, 'altleagues-cache.json'), ALT = { updatedAt: 0, leagues: [] }, ALT_SET = new Set();   // /api/altleagues ile keşfedilen alt lig / kupa / U21 kodları (ESPN)
try { const d = JSON.parse(fs.readFileSync(ALT_FILE, 'utf8')); if (d && Array.isArray(d.leagues)) { ALT.leagues = d.leagues; ALT.updatedAt = d.updatedAt || 0; d.leagues.forEach(l => ALT_SET.add(l.code)); } } catch (e) {}
const isEspn = code => ESPN_CODES.includes(code) || ALT_SET.has(code);
if (!API_KEY) console.log('ℹ️  API_KEY yok: ana ligler ESPN üzerinden (anahtarsız) çekilecek.');

const app = express();
app.use(cors());
const _json100 = express.json({ limit: '100kb' });
app.use((req, res, next) => req.path === '/api/bot/import' ? next() : _json100(req, res, next));

// ---------- Önbellek: herkese açık sitede football-data limitini (dk'da 10 istek) korur ----------
const cache = new Map();
function cached(key, ttl, fn) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.t < ttl) return hit.p;
    const p = fn().catch(err => {
        if (hit) { cache.set(key, { t: Date.now() - ttl + 30000, p: hit.p }); return hit.p; }   // hata olursa eski veriyi göster
        cache.delete(key); throw err;
    });
    cache.set(key, { t: Date.now(), p });
    return p;
}
// football-data ücretsiz planı dakikada 10 istek verir: 9'u geçmemek için sıraya sokar
const fdTimes = [];
async function fdSlot() {
    for (;;) {
        const now = Date.now();
        while (fdTimes.length && now - fdTimes[0] > 60e3) fdTimes.shift();
        if (fdTimes.length < 9) { fdTimes.push(now); return; }
        await new Promise(r => setTimeout(r, 60e3 - (now - fdTimes[0]) + 250));
    }
}
async function fd(pathname) {
    await fdSlot();
    const r = await fetch(`${BASE_URL}${pathname}`, { headers: { 'X-Auth-Token': API_KEY } });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(r.status === 429 ? 'Veri kaynağı istek sınırına ulaştı, bir dakika sonra tekrar dene.' : `Veri kaynağı hata verdi (${r.status}).`);
    return data;
}
const liveFlag = {};   // o ligde şu an canlı maç var mı? Varsa önbellek 1 dakikaya iner
const isLiveStatus = st => st === 'IN_PLAY' || st === 'PAUSED' || st === 'LIVE';
// ---------- ESPN adaptörü: ESPN verisini football-data biçimine çevirir (model, kupon, takip aynen çalışır) ----------
const ESPN_BASE = 'https://site.api.espn.com/apis';
async function espnGet(p) {
    let r;
    for (let i = 0; i < 2; i++) {
        try { r = await fetch(ESPN_BASE + p); }
        catch (e) { throw new Error(`ESPN'e bağlanılamadı (${(e && e.cause && (e.cause.code || e.cause.message)) || (e && e.message) || 'bilinmeyen'})`); }
        if (r.status === 429 || r.status >= 500) { await new Promise(res => setTimeout(res, 800 * (i + 1))); continue; }   // ESPN hız sınırı ya da geçici hata
        break;
    }
    if (!r.ok) throw new Error(`Veri kaynağı (ESPN) hata verdi (${r.status}).`);
    return r.json();
}
function espnStatus(t) {
    const n = (t && t.name) || '';
    if (n === 'STATUS_POSTPONED') return 'POSTPONED';
    if (n === 'STATUS_CANCELED' || n === 'STATUS_ABANDONED') return 'CANCELLED';
    if (n === 'STATUS_SUSPENDED') return 'SUSPENDED';
    if (t && t.state === 'post') return t.completed ? 'FINISHED' : 'POSTPONED';
    if (t && t.state === 'in') return n === 'STATUS_HALFTIME' ? 'PAUSED' : 'IN_PLAY';
    return 'TIMED';
}
const espnTeam = c => ({ id: +c.team.id, name: c.team.displayName, shortName: c.team.shortDisplayName || c.team.displayName, tla: c.team.abbreviation, crest: c.team.logo || '' });
// ESPN maç listesinde competitor.linescores varsa ilk yarı golü oradan alınır (yoksa null: İY/2Y kalıpları o maç için hesaplanmaz)
function espnHT(H, A, hs, as) {
    const v = x => x && Array.isArray(x.linescores) && x.linescores.length >= 2 && x.linescores[0] && x.linescores[0].value != null ? +x.linescores[0].value : null;
    const h = v(H), a = v(A);
    if (hs == null || as == null || h == null || a == null || h > hs || a > as || isNaN(h) || isNaN(a)) return { home: null, away: null };
    return { home: h, away: a };
}
function espnEvent(e) {
    const c = e.competitions && e.competitions[0];
    const H = c && c.competitors.find(x => x.homeAway === 'home'), A = c && c.competitors.find(x => x.homeAway === 'away');
    if (!H || !A || !H.team || !A.team) return null;
    const status = espnStatus(e.status && e.status.type);
    const has = status === 'FINISHED' || isLiveStatus(status);
    const hs = has && H.score != null && H.score !== '' ? +H.score : null, as = has && A.score != null && A.score !== '' ? +A.score : null;
    return { id: +e.id, utcDate: new Date(e.date).toISOString(), status, matchday: 0, homeTeam: espnTeam(H), awayTeam: espnTeam(A),
        score: { winner: hs == null ? null : hs > as ? 'HOME_TEAM' : hs < as ? 'AWAY_TEAM' : 'DRAW', fullTime: { home: hs, away: as }, halfTime: espnHT(H, A, hs, as) } };
}
async function espnMatches(code) {
    const head = await espnGet(`/site/v2/sports/soccer/${code}/scoreboard`);
    const L = (head.leagues && head.leagues[0]) || {}, se = L.season || {};
    const start = new Date(se.startDate || L.calendarStartDate || Date.now() - 300 * 864e5).getTime();
    const end = new Date(se.endDate || L.calendarEndDate || Date.now() + 60 * 864e5).getTime();
    const y0 = new Date(start).getUTCFullYear(), y1 = new Date(Math.min(end, Date.now() + 365 * 864e5)).getUTCFullYear();
    const byId = new Map();
    for (let y = y0; y <= y1; y++) {
        const d = await espnGet(`/site/v2/sports/soccer/${code}/scoreboard?dates=${y}&limit=1000`);
        (d.events || []).forEach(e => { const t = new Date(e.date).getTime(); if (t >= start && t <= end) { const m = espnEvent(e); if (m) byId.set(m.id, m); } });
    }
    const matches = [...byId.values()].sort((a, b) => new Date(a.utcDate) - new Date(b.utcDate));
    // ESPN hafta numarası vermiyor: maçları Salı başlangıçlı haftalara göre numaralandır (lig haftaları Cuma-Pazartesi oynanır)
    const wk = m => Math.floor((new Date(m.utcDate).getTime() / 864e5 + 2 + 0.125) / 7);
    const weeks = [...new Set(matches.map(wk))].sort((a, b) => a - b);
    matches.forEach(m => m.matchday = weeks.indexOf(wk(m)) + 1);
    return { competition: { id: code, code, name: L.name || code, emblem: (L.logos && L.logos[0] && L.logos[0].href) || '' },
        resultSet: { count: matches.length, played: matches.filter(m => m.status === 'FINISHED').length }, matches };
}
async function espnStandings(code) {
    const d = await espnGet(`/v2/sports/soccer/${code}/standings`);
    const groups = d.children && d.children.length ? d.children : [d];
    const standings = groups.filter(g => g.standings && g.standings.entries && g.standings.entries.length).map(g => {
        const table = g.standings.entries.map(e => {
            const st = n => { const s = (e.stats || []).find(x => x.name === n); return s ? +s.value || 0 : 0; };
            return { position: st('rank'), team: { id: +e.team.id, name: e.team.displayName, shortName: e.team.shortDisplayName || e.team.displayName,
                    crest: (e.team.logos && e.team.logos[0] && e.team.logos[0].href) || '' },
                playedGames: st('gamesPlayed'), won: st('wins'), draw: st('ties'), lost: st('losses'), points: st('points'),
                goalsFor: st('pointsFor'), goalsAgainst: st('pointsAgainst'), goalDifference: st('pointDifferential') };
        }).sort((a, b) => (a.position || 999) - (b.position || 999) || b.points - a.points || b.goalDifference - a.goalDifference);
        table.forEach((r, i) => { if (!r.position) r.position = i + 1; });
        return { stage: 'REGULAR_SEASON', type: 'TOTAL', group: groups.length > 1 ? g.name || null : null, table };
    });
    return { competition: { id: code, code, name: d.name || code }, standings };
}

// football-data anahtarı yok ya da çalışmıyorsa aynı ligleri anahtarsız ESPN'den al
const FD_ESPN = { '2021': 'eng.1', '2014': 'esp.1', '2019': 'ita.1', '2002': 'ger.1', '2015': 'fra.1', '2001': 'uefa.champions', '2003': 'ned.1', '2017': 'por.1' };
let fdBozukSon = API_KEY ? 0 : Infinity;
const fdKullan = () => Date.now() - fdBozukSon > 30 * 60e3;
async function fdYaDaEspn(code, fdYol, espnFn) {
    if (fdKullan()) {
        try { return await fd(fdYol); }
        catch (e) { if (/\((400|401|403)\)/.test(e.message)) { fdBozukSon = Date.now(); console.log('ℹ️  football-data anahtarı çalışmıyor, ESPN kullanılıyor.'); } else if (!FD_ESPN[code]) throw e; }
    }
    if (!FD_ESPN[code]) throw new Error('Veri kaynağı kullanılamıyor.');
    return espnFn(FD_ESPN[code]);
}
const leagueMatches = code => cached('m' + code, liveFlag[code] ? 60e3 : 5 * 60e3, async () => {
    const d = isEspn(code) ? await espnMatches(code) : await fdYaDaEspn(code, `/competitions/${code}/matches`, espnMatches);
    liveFlag[code] = (d.matches || []).some(m => isLiveStatus(m.status));
    return d;
});
function loadAdjustments() {
    try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'duzeltmeler.json'), 'utf8')); }
    catch (e) { if (e.code !== 'ENOENT') console.log('duzeltmeler.json okunamadı:', e.message); return {}; }
}
const leagueStandings = code => cached('s' + code, 30 * 60e3, () => isEspn(code) ? espnStandings(code) : fdYaDaEspn(code, `/competitions/${code}/standings`, espnStandings));
const okLeague = (req, res) => { if (!LEAGUE_CODES.includes(req.params.leagueId) && !ALT_SET.has(req.params.leagueId)) { res.status(400).json({ error: 'Geçersiz lig' }); return false; } return true; };

// ---------- Sayfa, ads.txt, sağlık kontrolü ----------
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));
app.get('/yeni', (req, res) => res.sendFile(path.join(__dirname, 'app.html')));
app.use('/varlik', express.static(path.join(__dirname, 'varlik'), { maxAge: '10m' }));   // tema, simgeler, yazı tipleri
app.get('/analiz', (req, res) => res.redirect('/'));
app.get('/ads.txt', (req, res) => res.type('text/plain').send('google.com, pub-8868735664160445, DIRECT, f08c47fec0942fa0\n'));
app.get('/api/health', (req, res) => res.json({ ok: true }));

app.get('/api/standings/:leagueId', async (req, res) => {
    if (!okLeague(req, res)) return;
    try { res.json(await leagueStandings(req.params.leagueId)); }
    catch (error) { res.status(502).json({ error: error.message }); }
});

// ---------- Gerçek piyasa oranı (The Odds API, isteğe bağlı) -> "Değerli" etiketi ----------
const ODDS_SPORTS = { '2021': 'soccer_epl', '2014': 'soccer_spain_la_liga', '2019': 'soccer_italy_serie_a', '2002': 'soccer_germany_bundesliga', '2015': 'soccer_france_ligue_one', '2001': 'soccer_uefa_champs_league', '2003': 'soccer_netherlands_eredivisie', '2017': 'soccer_portugal_primeira_liga',
    'tur.1': 'soccer_turkey_super_league', 'bel.1': 'soccer_belgium_first_div', 'nor.1': 'soccer_norway_eliteserien', 'uefa.europa': 'soccer_uefa_europa_league', 'uefa.europa.conf': 'soccer_uefa_europa_conference_league' };
const STOP = new Set(['fc', 'cf', 'afc', 'ac', 'sc', 'sv', 'ssc', 'as', 'us', 'rc', 'rcd', 'ud', 'cd', 'fk', 'vfl', 'vfb', 'tsg', 'fsv', 'bv', 'sl', 'club', 'de', 'the', 'calcio', '1']);
const toks = s => new Set((s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(t => t && !STOP.has(t)));
const jac = (a, b) => { const i = [...a].filter(x => b.has(x)).length, u = new Set([...a, ...b]).size; return u ? i / u : 0; };
const nameScore = (team, oddsName) => Math.max(...[team.name, team.shortName].filter(Boolean).map(n => jac(toks(n), toks(oddsName))), 0);

async function fetchOdds(code) {
    const url = `https://api.the-odds-api.com/v4/sports/${ODDS_SPORTS[code]}/odds/?apiKey=${ODDS_API_KEY}&regions=eu&markets=h2h,totals&oddsFormat=decimal`;
    const r = await fetch(url);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const events = await r.json();
    return events.map(ev => {
        const over = [], under = [], pOver = [], h2h = [];
        (ev.bookmakers || []).forEach(b => (b.markets || []).forEach(m => {
            if (m.key === 'totals') {
                const o = m.outcomes.find(x => x.name === 'Over' && x.point === 2.5), u = m.outcomes.find(x => x.name === 'Under' && x.point === 2.5);
                if (o && u) { over.push(o.price); under.push(u.price); pOver.push((1 / o.price) / (1 / o.price + 1 / u.price)); }   // marj (vig) çıkarılmış olasılık
            } else if (m.key === 'h2h') {
                const h = m.outcomes.find(x => x.name === ev.home_team), a = m.outcomes.find(x => x.name === ev.away_team), d = m.outcomes.find(x => x.name === 'Draw');
                if (h && a && d) { const t = 1 / h.price + 1 / d.price + 1 / a.price; h2h.push([1 / h.price / t, 1 / d.price / t, 1 / a.price / t]); }
            }
        }));
        const avg = a => a.reduce((s, x) => s + x, 0) / a.length;
        const avgH = i => avg(h2h.map(x => x[i]));
        return { home: ev.home_team, away: ev.away_team, time: new Date(ev.commence_time).getTime(), books: over.length, over: over.length ? avg(over) : null, under: under.length ? avg(under) : null,
            pOver: pOver.length ? avg(pOver) : null, ms: h2h.length >= 3 ? [avgH(0), avgH(1), avgH(2)] : null };
    }).filter(e => e.books >= 3);
}

async function attachMarket(code, matches) {
    if (!ODDS_API_KEY || !ODDS_SPORTS[code]) return matches;
    let events;
    try { events = await cached('o' + code, ODDS_CACHE_MS, () => fetchOdds(code)); }
    catch (e) { console.log('Oran servisi hatası:', e.message); return matches; }
    return matches.map(m => {
        if (!m.prediction) return m;
        const t = new Date(m.utcDate).getTime();
        let best = null, bestScore = 0;
        events.forEach(ev => {
            if (Math.abs(ev.time - t) > 36 * 3600e3) return;
            const h = nameScore(m.homeTeam, ev.home), a = nameScore(m.awayTeam, ev.away);
            if (h >= 0.5 && a >= 0.5 && h + a > bestScore) { best = ev; bestScore = h + a; }
        });
        if (!best) return m;
        const p = m.prediction, value = [];
        [['over25', best.over], ['under25', best.under]].forEach(([k, odd]) => {
            const edge = p[k] / 100 * odd - 1;
            if (edge >= VALUE_EDGE && edge <= 0.30) value.push({ key: k, odd: +odd.toFixed(2), edge: Math.round(edge * 100) });   // %30 üstü genelde model/eşleşme hatasıdır
        });
        return { ...m, prediction: { ...p, market: { over25: +best.over.toFixed(2), under25: +best.under.toFixed(2), books: best.books,
            // Bahis şirketlerinin marjsız ortalama olasılığı (%), sitede "Piyasa %" olarak gösterilir
            po25: best.pOver != null ? Math.round(best.pOver * 100) : null, pu25: best.pOver != null ? 100 - Math.round(best.pOver * 100) : null,
            pms1: best.ms ? Math.round(best.ms[0] * 100) : null, pmsX: best.ms ? Math.round(best.ms[1] * 100) : null, pms2: best.ms ? Math.round(best.ms[2] * 100) : null }, value } };
    });
}

// ---------- Sakat / cezalı oyuncu bilgisi (API-Football, isteğe bağlı). Olasılıkları DEĞİŞTİRMEZ, sadece gösterir ----------
const APIFOOTBALL_KEY = process.env.APIFOOTBALL_KEY || '';
const AF_LEAGUES = { '2021': 39, '2014': 140, '2019': 135, '2002': 78, '2015': 61, '2001': 2, '2003': 88, '2017': 94,
    'tur.1': 203, 'bel.1': 144, 'nor.1': 103, 'uefa.nations': 5, 'uefa.europa': 3, 'uefa.europa.conf': 848 };
const AF_SEASON = parseInt(process.env.AF_SEASON) || (new Date().getMonth() >= 6 ? new Date().getFullYear() : new Date().getFullYear() - 1);
// API-Football'un bildirdiği günlük kalan istek hakkı (rating toplama bunu korur)
let afRemaining = null, afAt = 0;
const readQuota = r => { const n = parseInt(r.headers && r.headers.get('x-ratelimit-requests-remaining')); if (!isNaN(n)) { afRemaining = n; afAt = Date.now(); } };
async function fetchInjuries(code) {
    const r = await fetch(`https://v3.football.api-sports.io/injuries?league=${AF_LEAGUES[code]}&season=${AF_SEASON}`, { headers: { 'x-apisports-key': APIFOOTBALL_KEY } });
    readQuota(r);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const data = await r.json();
    if (data.errors && Object.keys(data.errors).length) throw new Error(JSON.stringify(data.errors));   // api-sports hataları 200 ile döner
    const since = Date.now() - 36 * 3600e3;
    return (data.response || []).filter(x => x.fixture && new Date(x.fixture.date).getTime() >= since && x.team && x.player)
        .map(x => ({ id: x.player.id, team: x.team.name, ad: String(x.player.name || '').slice(0, 40), tur: x.player.type, neden: String(x.player.reason || '').slice(0, 40), t: new Date(x.fixture.date).getTime() }));
}
// ---------- Sakat oyuncuların rating'i (sezon ortalaması), uyarı sistemi için ----------
// API-Football /players: oyuncu başına 1 istek. Ücretsiz planda günlük hak az olduğu için:
//  - arka planda toplanır (maç yanıtını yavaşlatmaz), bir sonraki yenilemede maçlara eklenir
//  - oyuncu başına 7 gün önbellek (bulunamayan/az oynayan 3 gün), her turda en fazla RATING_PER_RUN istek
//  - API'nin bildirdiği günlük kalan hak RATING_RESERVE altına düşerse durur (sakat listesine pay kalır)
//  - RATINGS=0 ile tamamen kapatılır
const RATINGS_ON = process.env.RATINGS !== '0';
const RATING_PER_RUN = parseInt(process.env.RATING_PER_RUN) || 10;
const RATING_RESERVE = parseInt(process.env.RATING_RESERVE) || 40;
const RATING_GAP_MS = process.env.RATING_GAP_MS !== undefined ? parseInt(process.env.RATING_GAP_MS) : 6500;   // dakikada ~9 istek
const RATING_MIN_DK = 300;                        // ~3 maçtan az oynayanın rating'i güvenilmez, gösterilmez
const RATING_TTL = 7 * 864e5, RATING_MISS_TTL = 3 * 864e5;
const ratingDb = new Map();                       // oyuncuId -> { r, dk, t } | { miss: 1, t }
let ratingRunning = false;
async function fetchRating(id, leagueId) {
    const r = await fetch(`https://v3.football.api-sports.io/players?id=${id}&league=${leagueId}&season=${AF_SEASON}`, { headers: { 'x-apisports-key': APIFOOTBALL_KEY } });
    readQuota(r);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const data = await r.json();
    if (data.errors && Object.keys(data.errors).length) throw new Error(JSON.stringify(data.errors));
    const sts = ((data.response && data.response[0] && data.response[0].statistics) || []).filter(x => x.games && parseFloat(x.games.rating) > 0);
    let w = 0, sum = 0;
    sts.forEach(x => { const dk = Number(x.games.minutes) || 0; w += dk; sum += parseFloat(x.games.rating) * dk; });   // dakikaya göre ağırlıklı
    if (!w || w < RATING_MIN_DK) return null;
    return { r: +(sum / w).toFixed(2), dk: w };
}
async function warmRatings(code, ids) {
    if (!APIFOOTBALL_KEY || !RATINGS_ON || ratingRunning) return;
    const now = Date.now();
    const need = [...new Set(ids)].filter(id => { const h = ratingDb.get(id); return !h || now - h.t > (h.miss ? RATING_MISS_TTL : RATING_TTL); }).slice(0, RATING_PER_RUN);
    if (!need.length) return;
    ratingRunning = true;
    let n = 0;
    try {
        for (const id of need) {
            if (afRemaining != null && Date.now() - afAt < 6 * 3600e3 && afRemaining < RATING_RESERVE) { console.log(`Rating: günlük API hakkı az (${afRemaining}), bekliyor.`); break; }
            try {
                const x = await fetchRating(id, AF_LEAGUES[code]);
                ratingDb.set(id, x ? { ...x, t: Date.now() } : { miss: 1, t: Date.now() });
                n++;
            } catch (e) {
                console.log('Rating servisi hatası:', e.message);
                ratingDb.set(id, { miss: 1, t: Date.now() - RATING_MISS_TTL + 3600e3 });   // 1 saat sonra yeniden dene
                break;   // hata varken istek yakma
            }
            if (RATING_GAP_MS) await new Promise(r => setTimeout(r, RATING_GAP_MS));
        }
    } finally { ratingRunning = false; }
    if (n) console.log(`Rating: ${n} oyuncu eklendi (${code}), API'de kalan hak: ${afRemaining == null ? '?' : afRemaining}.`);
}
async function attachInjuries(code, matches) {
    if (!APIFOOTBALL_KEY || !AF_LEAGUES[code]) return matches;
    let list;
    try { list = await cached('i' + code, 12 * 3600e3, () => fetchInjuries(code)); }
    catch (e) { console.log('Sakatlık servisi hatası:', e.message); return matches; }
    const want = [];   // rating'i toplanacak oyuncular (yakın maçtakiler önce)
    const out = matches.map(m => {
        if (!m.prediction) return m;
        const t = new Date(m.utcDate).getTime();
        const upcoming = t > Date.now() - 3 * 3600e3 && t - Date.now() < 5 * 864e5;
        const pick = team => {
            const arr = list.filter(x => Math.abs(x.t - t) <= 36 * 3600e3 && nameScore(team, x.team) >= 0.5);
            if (upcoming) arr.forEach(x => { if (x.id) want.push({ id: x.id, t }); });
            return arr.map(x => { const h = ratingDb.get(x.id), o = { ad: x.ad, tur: x.tur, neden: x.neden }; if (h && h.r) { o.rating = h.r; o.dk = h.dk; } return o; })
                .sort((a, b) => (b.rating || 0) - (a.rating || 0)).slice(0, 8);   // rating'i yüksek (kilit) oyuncular önce
        };
        const home = pick(m.homeTeam), away = pick(m.awayTeam);
        return home.length || away.length ? { ...m, prediction: { ...m.prediction, injuries: { home, away } } } : m;
    });
    warmRatings(code, want.sort((a, b) => a.t - b.t).map(x => x.id)).catch(e => console.log('Rating hatası:', e.message));
    return out;
}

// ---------- Önceki sezonların maçları (veri/*.csv, veri-indir.ps1 hazırlar) -> H2H geçmişi ----------
// Klasör yoksa (ör. sunucuda) H2H sadece bu sezonun maçlarıyla çalışır.
const CSV_LEAGUE = { E0: '2021', SP1: '2014', D1: '2002', I1: '2019', F1: '2015', N1: '2003', P1: '2017', B1: 'bel.1', T1: 'tur.1', UNL: 'uefa.nations', UEL: 'uefa.europa', UECL: 'uefa.europa.conf' };
const CLUB_CSV = ['E0', 'SP1', 'D1', 'I1', 'F1', 'N1', 'P1', 'T1', 'UEL', 'UECL'];
let pastDb = null;
function loadPast() {
    if (pastDb) return pastDb;
    pastDb = {};
    let files = [];
    try { files = fs.readdirSync(path.join(__dirname, 'veri')).filter(f => /^\d{4}_[A-Z0-9]+\.csv$/i.test(f)); } catch (e) { return pastDb; }
    files.forEach(f => {
        const key = f.slice(5, -4).toUpperCase();
        if (!CSV_LEAGUE[key]) return;
        try {
            const lines = fs.readFileSync(path.join(__dirname, 'veri', f), 'latin1').replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim());
            const head = lines[0].split(',').map(s => s.trim()), ix = n => head.indexOf(n);
            const iD = ix('Date'), iH = ix('HomeTeam'), iA = ix('AwayTeam'), iHG = ix('FTHG'), iAG = ix('FTAG');
            const list = pastDb[key] || (pastDb[key] = []);
            lines.slice(1).forEach(l => {
                const c = l.split(','); if (!c[iH] || c[iHG] === '' || c[iAG] === '' || c[iHG] == null) return;
                let [d, m, y] = (c[iD] || '').split('/').map(Number); if (!y) return; if (y < 100) y += 2000;
                list.push({ d: new Date(Date.UTC(y, m - 1, d, 12)).toISOString(), h: c[iH].trim(), a: c[iA].trim(), hs: +c[iHG], as: +c[iAG], s: f.slice(0, 4) });
            });
        } catch (e) { console.log('CSV okunamadı:', f, e.message); }
    });
    const n = Object.values(pastDb).reduce((s, x) => s + x.length, 0);
    if (n) console.log(`H2H geçmişi: veri klasöründen ${n} maç yüklendi.`);
    return pastDb;
}
// Bu ligin maçları için: takım adlarını CSV adlarıyla eşleştirir, sezon başından önceki karşılaşmaları verir
// find: iki takımın geçmiş maçları; prior: geçen sezonun puanları (bu ligin takım adlarıyla)
function pastFinder(code, matches) {
    const db = loadPast();
    const keys = code === '2001' ? CLUB_CSV : Object.keys(CSV_LEAGUE).filter(k => CSV_LEAGUE[k] === code);
    const pool = keys.flatMap(k => db[k] || []);
    if (!pool.length || !matches.length) return { find: () => [], prior: null };
    const seasonStart = Math.min(...matches.map(m => new Date(m.utcDate).getTime()));
    const before = pool.filter(x => new Date(x.d).getTime() < seasonStart - 7 * 864e5);
    const names = [...new Set(before.flatMap(x => [x.h, x.a]))];
    const nameMap = new Map();
    const csvName = team => {
        if (nameMap.has(team.shortName)) return nameMap.get(team.shortName);
        let best = null, bs = 0;
        names.forEach(n => { const s = n === team.shortName || n === team.name ? 2 : nameScore(team, n); if (s > bs) { bs = s; best = n; } });
        const r = bs >= 0.5 ? best : null; nameMap.set(team.shortName, r); return r;
    };
    const find = (homeTeam, awayTeam) => {
        const ch = csvName(homeTeam), ca = csvName(awayTeam);
        if (!ch || !ca || ch === ca) return [];
        return before.filter(x => (x.h === ch && x.a === ca) || (x.h === ca && x.a === ch))
            .map(x => ({ d: x.d, h: x.h === ch ? homeTeam.shortName : awayTeam.shortName, a: x.h === ch ? awayTeam.shortName : homeTeam.shortName, hs: x.hs, as: x.as, past: 1 }));
    };
    // Şampiyonlar Ligi'nde takımlar farklı liglerden; Uluslar Ligi'nde A/B/C/D grupları birbiriyle oynamaz (geçen sezon B ligindeki takım şişik görünür):
    // bu ikisinde puanlar kıyaslanamaz, prior kullanılmaz
    let prior = null;
    if (code !== '2001' && code !== 'uefa.nations' && before.length) {
        const lastS = before.reduce((m, x) => x.s > m ? x.s : m, '');
        const p = priorRatings(before.filter(x => x.s === lastS));
        if (p) {
            prior = {};
            const teams = new Map(); matches.forEach(m => { teams.set(m.homeTeam.shortName, m.homeTeam); teams.set(m.awayTeam.shortName, m.awayTeam); });
            teams.forEach((t, sn) => { const c = csvName(t); if (c && p[c]) prior[sn] = p[c]; });
        }
    }
    return { find, prior };
}

const analyzedLeague = code => cached('a' + code, liveFlag[code] ? 60e3 : 5 * 60e3, async () => {
    const data = await leagueMatches(code);
    let ms = analyzeMatches(data.matches, loadAdjustments(), pastFinder(code, data.matches || []));
    ms = await attachMarket(code, ms);
    ms = await attachInjuries(code, ms);
    return { competition: data.competition, resultSet: data.resultSet, matches: ms };
});

app.get('/api/matches/:leagueId', async (req, res) => {
    if (!okLeague(req, res)) return;
    try { res.json(await analyzedLeague(req.params.leagueId)); }
    catch (error) { res.status(502).json({ error: error.message }); }
});

// İdeal kuponlar: sunucu kendi önbelleğindeki analizlerden üretir (mode: dengeli | yuksek)
app.get('/api/ideal', async (req, res) => {
    const mode = req.query.mode === 'yuksek' ? 'yuksek' : 'dengeli';
    try {
        res.json(await cached('ideal' + mode, 5 * 60e3, async () => {
            const rs = await Promise.allSettled(LEAGUE_CODES.map(analyzedLeague));
            const leagues = LEAGUE_CODES.map((code, i) => ({ code, matches: rs[i].status === 'fulfilled' ? rs[i].value.matches : [] }));
            if (rs.every(r => r.status === 'rejected')) throw new Error(rs[0].reason && rs[0].reason.message || 'Veri alınamadı');
            return buildIdealCoupons(leagues, mode, Date.now());
        }));
    } catch (error) { res.status(502).json({ error: error.message }); }
});

// ========== POISSON TAHMİN MODELİ ==========
// Her takımın ev/deplasman gol gücünden beklenen golü bulur, sonra skor ihtimalleri
// tablosundan MS, çifte şans, alt/üst ve KG değerlerini TEK kaynaktan türetir.
const MAX_GOALS = 10;
const DC_RHO = -0.08;   // Dixon-Coles düşük skor düzeltmesi (0-0 ve 1-1 biraz artar)
const HALF_LIFE_DAYS = parseFloat(process.env.HALF_LIFE_DAYS) || 0;  // 0 = kapalı. >0 ise eski maçların ağırlığı bu kadar günde yarıya düşer
const SHRINK = 5;       // az maçı olan takımı lig ortalamasına doğru çeker
const FORM_WEIGHT = parseFloat(process.env.FORM_WEIGHT || '0.05'); // sezon boyu ivmenin beklenen gole etkisi (en fazla ±%5)
const GOAL_CAP = parseFloat(process.env.GOAL_CAP || '5');      // puan hesabında bir maçta en fazla 5 gol sayılır (7-0 gibi uç skorlar tek başına modeli bozmasın)
const MOM_ALPHA = 0.25;   // ivme: son maçlar daha ağır, ama sezon başındaki maçlar da hesaba girer
// Değerler backtest ile seçildi (9.115 maç, Kasım 2026): eski modele göre Brier 0.6014 -> 0.5900
const VENUE_BLEND = parseFloat(process.env.VENUE_BLEND || '0');    // ev/deplasman ayrımının payı (0 = sadece rakibe göre ayarlı sezon puanı; saha avantajı lig ortalamasından gelir)
const PRIOR_KEEP = parseFloat(process.env.PRIOR_KEEP || '0.8');   // geçen sezonki gücün ne kadarı taşınır (0 = hiç, 1 = tamamı; kadrolar değiştiği için kısmen)
const H2H_WEIGHT = parseFloat(process.env.H2H_WEIGHT || '0.3'); // aralarındaki maçların (önceki sezonlar dahil) beklenen gol farkına etkisi

function poissonPmf(lambda) {
    const out = [Math.exp(-lambda)];
    for (let k = 1; k <= MAX_GOALS; k++) out.push(out[k - 1] * lambda / k);
    return out;
}

function scoreMatrix(lh, la) {
    const ph = poissonPmf(lh), pa = poissonPmf(la);
    const m = []; let sum = 0;
    for (let i = 0; i <= MAX_GOALS; i++) {
        m[i] = [];
        for (let j = 0; j <= MAX_GOALS; j++) {
            let tau = 1;
            if (i === 0 && j === 0) tau = 1 - lh * la * DC_RHO;
            else if (i === 0 && j === 1) tau = 1 + lh * DC_RHO;
            else if (i === 1 && j === 0) tau = 1 + la * DC_RHO;
            else if (i === 1 && j === 1) tau = 1 - DC_RHO;
            m[i][j] = ph[i] * pa[j] * tau;
            sum += m[i][j];
        }
    }
    for (let i = 0; i <= MAX_GOALS; i++) for (let j = 0; j <= MAX_GOALS; j++) m[i][j] /= sum;
    return m;
}

// Önceki sezonun maçlarından takım puanları (prior). rows: [{h, a, hs, as}]
function priorRatings(rows) {
    if (!rows || rows.length < 20) return null;
    const ms = rows.map(x => ({ utcDate: x.d, homeTeam: { shortName: x.h }, awayTeam: { shortName: x.a }, score: { fullTime: { home: x.hs, away: x.as } } }));
    const out = {}, fr = fitRatings(ms, () => 1, null).r;
    Object.keys(fr).forEach(k => out[k] = { att: fr[k].att, def: fr[k].def });
    return out;
}

function buildTeamStats(matches, refDate, prior) {
    const t = {}; let hg = 0, ag = 0, n = 0; const list = [];
    const ref = refDate ? new Date(refDate).getTime() : Date.now();
    const wOf = d => HALF_LIFE_DAYS > 0 ? Math.pow(0.5, Math.max(0, (ref - new Date(d).getTime()) / 864e5) / HALF_LIFE_DAYS) : 1;
    const get = name => t[name] || (t[name] = { form: [], games: [], hGF: 0, hGA: 0, hN: 0, aGF: 0, aGA: 0, aN: 0 });
    const finished = matches
        .filter(m => m.status === 'FINISHED' && m.score && m.score.fullTime && m.score.fullTime.home !== null && m.score.fullTime.away !== null)
        .sort((a, b) => new Date(a.utcDate) - new Date(b.utcDate));
    finished.forEach(match => {
        const H = get(match.homeTeam.shortName), A = get(match.awayTeam.shortName);
        const hs = match.score.fullTime.home, as = match.score.fullTime.away;
        const w = wOf(match.utcDate);
        H.hGF += hs * w; H.hGA += as * w; H.hN += w;
        A.aGF += as * w; A.aGA += hs * w; A.aN += w;
        H.form.push(hs > as ? 'G' : hs < as ? 'M' : 'B');
        A.form.push(as > hs ? 'G' : as < hs ? 'M' : 'B');
        const ht = match.score.halfTime && match.score.halfTime.home != null && match.score.halfTime.away != null ? match.score.halfTime.home + match.score.halfTime.away : null;
        H.games.push({ d: match.utcDate, opp: match.awayTeam.shortName, gf: hs, ga: as, home: true, ht });
        A.games.push({ d: match.utcDate, opp: match.homeTeam.shortName, gf: as, ga: hs, home: false, ht });
        list.push({ d: match.utcDate, h: match.homeTeam.shortName, a: match.awayTeam.shortName, hs, as });
        hg += hs * w; ag += as * w; n += w;
    });
    const avgHome = n ? hg / n : 1.5, avgAway = n ? ag / n : 1.2;
    const ratings = fitRatings(finished, wOf, prior);
    // İvme: sezon başından bugüne her maçta "beklenene göre" ne yaptı (rakibin gücü hesaba katılır), üstel ortalama
    Object.keys(t).forEach(name => {
        const T = t[name], R = ratings.r[name]; let mom = 0, pts = 0;
        T.games.forEach(g => {
            const O = ratings.r[g.opp] || { att: 1, def: 1 };
            const xgf = (g.home ? ratings.avgH : ratings.avgA) * R.att * O.def, xga = (g.home ? ratings.avgA : ratings.avgH) * O.att * R.def;
            const perf = Math.min(g.gf, GOAL_CAP) - Math.min(g.ga, GOAL_CAP) - (xgf - xga);
            mom = mom * (1 - MOM_ALPHA) + perf * MOM_ALPHA;
            pts += g.gf > g.ga ? 3 : g.gf === g.ga ? 1 : 0;
            g.perf = +perf.toFixed(2); g.mom = +mom.toFixed(2); g.pts = pts; g.d = g.d || null;
        });
        T.mom = mom; T.att = R.att; T.def = R.def;
    });
    return { teams: t, avgHome, avgAway, finished: list };
}

// Rakip gücüne göre ayarlı hücum/savunma puanları (sezon başından itibaren TÜM maçlar).
// 7-0 gibi tek bir uç skor her şeyi bozmasın diye goller GOAL_CAP ile sınırlanır; az maçlı takım lig ortalamasına çekilir.
// prior: önceki sezondan gelen puanlar (varsa). Az maç oynanmışken takım lig ortalamasına değil, geçen sezonki seviyesine çekilir.
function fitRatings(finished, wOf, prior) {
    const r = {}; let hg = 0, ag = 0, n = 0;
    const pr = x => { const p = prior && prior[x]; return p ? { att: Math.pow(p.att, PRIOR_KEEP), def: Math.pow(p.def, PRIOR_KEEP) } : { att: 1, def: 1 }; };
    const rows = finished.map(m => {
        const w = wOf(m.utcDate), hs = Math.min(m.score.fullTime.home, GOAL_CAP), as = Math.min(m.score.fullTime.away, GOAL_CAP);
        hg += hs * w; ag += as * w; n += w;
        [m.homeTeam.shortName, m.awayTeam.shortName].forEach(x => r[x] || (r[x] = { att: 1, def: 1, p: pr(x) }));
        return { h: m.homeTeam.shortName, a: m.awayTeam.shortName, hs, as, w };
    });
    const avgH = n ? hg / n : 1.5, avgA = n ? ag / n : 1.2, g = (avgH + avgA) / 2;
    for (let it = 0; it < 12; it++) {
        const acc = {};
        Object.keys(r).forEach(x => acc[x] = { gf: 0, ef: 0, ga: 0, ea: 0 });
        rows.forEach(({ h, a, hs, as, w }) => {
            acc[h].gf += hs * w; acc[h].ef += avgH * r[a].def * w; acc[h].ga += as * w; acc[h].ea += avgA * r[a].att * w;
            acc[a].gf += as * w; acc[a].ef += avgA * r[h].def * w; acc[a].ga += hs * w; acc[a].ea += avgH * r[h].att * w;
        });
        Object.keys(r).forEach(x => { const c = acc[x], p = r[x].p; r[x] = { att: (c.gf + SHRINK * g * p.att) / (c.ef + SHRINK * g), def: (c.ga + SHRINK * g * p.def) / (c.ea + SHRINK * g), p }; });
        const names = Object.keys(r), ma = names.reduce((s, x) => s + Math.log(r[x].att), 0) / (names.length || 1), md = names.reduce((s, x) => s + Math.log(r[x].def), 0) / (names.length || 1);
        names.forEach(x => { r[x].att /= Math.exp(ma); r[x].def /= Math.exp(md); });
    }
    return { r, avgH, avgA };
}

const momFactor = mom => 1 + Math.max(-1, Math.min(1, (mom || 0) / 1.5)) * FORM_WEIGHT;
const clampP = x => Math.max(1, Math.min(98, x));
const pct = x => Math.round(x * 100);

function teamSummary(T) {
    const part = arr => ({
        n: arr.length,
        w: arr.filter(x => x.gf > x.ga).length, d: arr.filter(x => x.gf === x.ga).length, l: arr.filter(x => x.gf < x.ga).length,
        gf: arr.reduce((a, x) => a + x.gf, 0), ga: arr.reduce((a, x) => a + x.ga, 0),
        o25: arr.filter(x => x.gf + x.ga >= 3).length,
        o15: arr.filter(x => x.gf + x.ga >= 2).length,
        u35: arr.filter(x => x.gf + x.ga <= 3).length,
        htn: arr.filter(x => x.ht != null).length, ht05: arr.filter(x => x.ht != null && x.ht >= 1).length,
        btts: arr.filter(x => x.gf > 0 && x.ga > 0).length,
        cs: arr.filter(x => x.ga === 0).length
    });
    const g = T.games || [];
    // season: sezon başından bugüne tüm maçlar (ivme grafiği için kısa biçim)
    return { all: part(g), home: part(g.filter(x => x.home)), away: part(g.filter(x => !x.home)), last5: g.slice(-5),
        season: g.map(x => ({ d: x.d ? x.d.slice(0, 10) : null, o: x.opp, gf: x.gf, ga: x.ga, h: x.home ? 1 : 0, m: x.mom, p: x.pts })) };
}

// Aralarındaki maçlar (bu sezon + önceki sezonlar). Ev sahibinin gözünden, saha avantajı düzeltilmiş ortalama gol farkı
function h2hEdge(home, list, avgHome, avgAway, refMs) {
    let sw = 0, sgd = 0;
    const ha = avgHome - avgAway;
    list.forEach(x => {
        const age = Math.max(0, (refMs - new Date(x.d).getTime()) / (365 * 864e5));
        if (age > 6) return;
        const w = Math.pow(0.5, age / 2);   // 2 yılda ağırlık yarıya iner
        const gd = Math.max(-GOAL_CAP, Math.min(GOAL_CAP, x.h === home ? x.hs - x.as : x.as - x.hs));
        sgd += w * (gd + (x.h === home ? -ha : ha)); sw += w;   // deplasmanda alınan sonuç saha avantajı kadar değerli sayılır
    });
    return sw ? { gd: sgd / sw, n: sw } : null;
}

function predictMatch(home, away, league, homeStats, awayStats, adj, past) {
    const { avgHome, avgAway } = league;
    const strength = (sum, cnt, avg, prior) => (sum + SHRINK * avg * prior) / (cnt + SHRINK) / avg;
    const empty = { form: [], games: [], hGF: 0, hGA: 0, hN: 0, aGF: 0, aGA: 0, aN: 0, att: 1, def: 1, mom: 0 };
    const H = homeStats || empty, A = awayStats || empty;
    const rH = { att: H.att || 1, def: H.def || 1 }, rA = { att: A.att || 1, def: A.def || 1 };
    // Ev/deplasman ayrımı tek başına az maça dayanır: rakibe göre ayarlı sezon puanıyla harmanlanır
    const mix = (venue, overall) => Math.exp(VENUE_BLEND * Math.log(venue) + (1 - VENUE_BLEND) * Math.log(overall));
    const homeAtt = mix(strength(H.hGF, H.hN, avgHome, rH.att), rH.att), homeDef = mix(strength(H.hGA, H.hN, avgAway, rH.def), rH.def);
    const awayAtt = mix(strength(A.aGF, A.aN, avgAway, rA.att), rA.att), awayDef = mix(strength(A.aGA, A.aN, avgHome, rA.def), rA.def);
    let lh = avgHome * homeAtt * awayDef * momFactor(H.mom);
    let la = avgAway * awayAtt * homeDef * momFactor(A.mom);
    // H2H: aralarındaki maçlar modelin gol farkından ayrışıyorsa beklenen golleri o yöne kaydır (sınırlı)
    const seen = new Set(), h2hAll = [...(past || []), ...(league.finished || []).filter(x => (x.h === home && x.a === away) || (x.h === away && x.a === home))]
        .filter(x => { const k = x.d.slice(0, 10) + x.h + x.a; if (seen.has(k)) return false; seen.add(k); return true; })
        .sort((x, y) => new Date(x.d) - new Date(y.d));
    const refMs = (league.finished && league.finished.length) ? new Date(league.finished[league.finished.length - 1].d).getTime() : Date.now();
    const he = h2hEdge(home, h2hAll, avgHome, avgAway, refMs);
    let h2hShift = 0;
    if (he && H2H_WEIGHT > 0) {
        h2hShift = Math.max(-0.5, Math.min(0.5, H2H_WEIGHT * he.n / (he.n + 2) * (he.gd - (lh - la))));
        lh = lh + h2hShift / 2; la = la - h2hShift / 2;
    }
    // Elle girilen düzeltmeler (duzeltmeler.json): sakat/cezalı, hava, saha durumu gibi. Backtest EDİLMEZ.
    const notes = [];
    const cl = x => Math.max(-0.3, Math.min(0.3, +x || 0));
    const live = x => x && typeof x === 'object' && (!x.bitis || new Date(x.bitis + 'T23:59:59') >= new Date());
    const clean = t => String(t).replace(/[<>"'`]/g, '').slice(0, 80);
    const tA = (adj && adj.takimlar) || {}, mA = (adj && adj.maclar) || {};
    if (live(tA[home])) { lh *= 1 + cl(tA[home].atak); la *= 1 + cl(tA[home].savunma); if (tA[home].not) notes.push(clean(home + ': ' + tA[home].not)); }
    if (live(tA[away])) { la *= 1 + cl(tA[away].atak); lh *= 1 + cl(tA[away].savunma); if (tA[away].not) notes.push(clean(away + ': ' + tA[away].not)); }
    const mk = mA[home + '-' + away];
    if (live(mk)) { lh *= 1 + cl(mk.gol); la *= 1 + cl(mk.gol); if (mk.not) notes.push(clean(mk.not)); }
    lh = Math.max(0.25, Math.min(4, lh)); la = Math.max(0.25, Math.min(4, la));

    const m = scoreMatrix(lh, la);
    let pH = 0, pD = 0, pA = 0, pBtts = 0;
    const totals = new Array(2 * MAX_GOALS + 1).fill(0);
    for (let i = 0; i <= MAX_GOALS; i++) for (let j = 0; j <= MAX_GOALS; j++) {
        const p = m[i][j];
        if (i > j) pH += p; else if (i === j) pD += p; else pA += p;
        if (i > 0 && j > 0) pBtts += p;
        totals[i + j] += p;
    }
    const over = line => { let s = 0; for (let k = Math.floor(line) + 1; k < totals.length; k++) s += totals[k]; return s; };

    const joint = fn => { let sum = 0; for (let i = 0; i <= MAX_GOALS; i++) for (let j = 0; j <= MAX_GOALS; j++) if (fn(i, j)) sum += m[i][j]; return sum; };
    const combos = {
        ms1_o15: joint((i, j) => i > j && i + j >= 2), ms1_o25: joint((i, j) => i > j && i + j >= 3), ms1_u35: joint((i, j) => i > j && i + j <= 3),
        ms2_o15: joint((i, j) => j > i && i + j >= 2), ms2_o25: joint((i, j) => j > i && i + j >= 3), ms2_u35: joint((i, j) => j > i && i + j <= 3),
        dc1x_o15: joint((i, j) => i >= j && i + j >= 2), dcx2_o15: joint((i, j) => j >= i && i + j >= 2), dc12_o15: joint((i, j) => i !== j && i + j >= 2),
        ms1_kg: joint((i, j) => i > j && j > 0), ms1_kgyok: joint((i, j) => i > j && j === 0),
        ms2_kg: joint((i, j) => j > i && i > 0), ms2_kgyok: joint((i, j) => j > i && i === 0)
    };
    Object.keys(combos).forEach(k => combos[k] = clampP(pct(combos[k])));
    const h2h = h2hAll.slice(-10);

    let ms1 = clampP(pct(pH)), msX = clampP(pct(pD)), ms2 = 100 - ms1 - msX;
    if (ms2 < 1) { ms2 = 1; ms1 = 100 - msX - 1; }
    // Kalibrasyon düzeltmesi (8.567 maçlık backtest'e göre): model uçlarda fazla iddialıydı, olasılıklar 50'ye doğru çekilir.
    const shr = (x, k) => clampP(Math.round(50 + k * (pct(x) - 50)));
    const over15 = shr(over(1.5), 0.9), over25 = shr(over(2.5), 0.9);
    const over35 = shr(over(3.5), 0.9), over45 = shr(over(4.5), 0.9);
    const kgVar = shr(pBtts, 0.45);
    // Takım golü: ev / deplasman en az 1 gol atar (0.5 Üst)
    const home05 = shr(joint((i, j) => i > 0), 0.9), away05 = shr(joint((i, j) => j > 0), 0.9);

    let fav;
    if (ms1 > ms2 + 15) fav = `${home} (MS 1)`;
    else if (ms2 > ms1 + 15) fav = `${away} (MS 2)`;
    else if (msX > Math.max(ms1, ms2)) fav = 'Beraberlik (MS X)';
    else fav = 'Dengeli';

    return {
        ms1, msX, ms2, fav,
        doubleChance1X: ms1 + msX, doubleChance12: ms1 + ms2, doubleChanceX2: msX + ms2,
        over15, under15: 100 - over15, over25, under25: 100 - over25,
        over35, under35: 100 - over35, over45, under45: 100 - over45,
        kgVar, kgYok: 100 - kgVar,
        home05, away05,
        adjust: notes.length ? notes : undefined,
        combos, stats: { home: teamSummary(H), away: teamSummary(A), h2h, h2hEdge: he ? +he.gd.toFixed(2) : null, h2hShift: +h2hShift.toFixed(2) },
        momentum: { home: +(H.mom || 0).toFixed(2), away: +(A.mom || 0).toFixed(2) },
        expectedHomeGoals: lh.toFixed(1), expectedAwayGoals: la.toFixed(1),
        homeForm: H.form.slice(-5).join('') || '----',
        awayForm: A.form.slice(-5).join('') || '----'
    };
}

function analyzeMatches(matches, adj, past) {
    const findPast = past && past.find;
    const league = buildTeamStats(matches, undefined, past && past.prior);
    return matches.map(match => {
        const home = match.homeTeam.shortName;
        const away = match.awayTeam.shortName;
        if (match.status === 'FINISHED') return { ...match, prediction: null, result: `${match.score.fullTime.home} - ${match.score.fullTime.away}` };
        const past = findPast ? findPast(match.homeTeam, match.awayTeam) : [];
        return { ...match, prediction: predictMatch(home, away, league, league.teams[home], league.teams[away], adj, past) };
    });
}


// ========== İDEAL KUPON MOTORU ==========
// Her maç için "model + bahis şirketleri + takımın bu sezonki istatistiği" birlikte destekleyen en iyi bahsi seçer,
// sonra bunlardan lig, gün ve hafta kuponları kurar. Kazanç garantisi vermez; olasılıklar tahmindir.
// Oran hesabı index.html'deki calculateBookmakerOdd ile AYNI olmalı (kesinti değerlerini ikisinde birlikte değiştir).
const ODD_MARGIN = { x12: 0.091, two: 0.076, other: 0.091 };
const IDEAL_MIN_ODD = 1.10, IDEAL_MIN_ODD_FAV = 1.03;
function idealOdd(probPct, kind, fav) {
    const p = Math.min(99, Math.max(1, probPct)) / 100;
    return +Math.max(fav ? IDEAL_MIN_ODD_FAV : IDEAL_MIN_ODD, 1 / (p * (1 + ODD_MARGIN[kind]))).toFixed(2);
}
const IDEAL_MODES = {
    dengeli: { minConf: 60, minOdd: 1.25, tol: 4, maxDis: 10, legsLeague: 4, legsDay: 4, legsWeek: 6, byOdd: false },
    yuksek:  { minConf: 48, minOdd: 1.50, tol: 10, maxDis: 12, legsLeague: 4, legsDay: 4, legsWeek: 6, byOdd: true }
};
const IDEAL_LEAGUES = { '2015': ['Ligue 1', '🇫🇷'], '2021': ['Premier League', '🏴󠁧󠁢󠁥󠁮󠁧󠁿'], '2014': ['La Liga', '🇪🇸'], '2002': ['Bundesliga', '🇩🇪'], '2019': ['Serie A', '🇮🇹'], '2001': ['Şampiyonlar Ligi', '🇪🇺'], '2003': ['Eredivisie', '🇳🇱'], '2017': ['Primeira Liga', '🇵🇹'],
    'tur.1': ['Süper Lig', '🇹🇷'], 'bel.1': ['Belçika Pro Lig', '🇧🇪'], 'nor.1': ['Eliteserien', '🇳🇴'], 'uefa.nations': ['Uluslar Ligi', '🇪🇺'], 'uefa.europa': ['Avrupa Ligi', '🇪🇺'], 'uefa.europa.conf': ['Konferans Ligi', '🇪🇺'] };

// Tekli bahisler: k = sitedeki bahis anahtarı, pk = tahmin alanı, hit = sonuç kontrolü
const IDEAL_SINGLES = {
    MS1:     { label: 'MS 1',     kind: 'x12',   fav: true,  get: p => p.ms1,            mkt: m => m.pms1,                hit: (h, a) => h > a },
    MS2:     { label: 'MS 2',     kind: 'x12',   fav: true,  get: p => p.ms2,            mkt: m => m.pms2,                hit: (h, a) => a > h },
    DC1X:    { label: '1X',       kind: 'other', fav: true,  get: p => p.doubleChance1X, mkt: m => m.pms1 != null ? m.pms1 + m.pmsX : null, hit: (h, a) => h >= a },
    DCX2:    { label: 'X2',       kind: 'other', fav: true,  get: p => p.doubleChanceX2, mkt: m => m.pms2 != null ? m.pms2 + m.pmsX : null, hit: (h, a) => a >= h },
    OVER15:  { label: '1.5 Üst',  kind: 'two',   fav: false, get: p => p.over15,         mkt: null,                       hit: (h, a) => h + a > 1.5 },
    OVER25:  { label: '2.5 Üst',  kind: 'two',   fav: false, get: p => p.over25,         mkt: m => m.po25,                hit: (h, a) => h + a > 2.5 },
    UNDER25: { label: '2.5 Alt',  kind: 'two',   fav: false, get: p => p.under25,        mkt: m => m.pu25,                hit: (h, a) => h + a < 2.5 },
    UNDER35: { label: '3.5 Alt',  kind: 'two',   fav: false, get: p => p.under35,        mkt: null,                       hit: (h, a) => h + a < 3.5 },
    KG:      { label: 'KG Var',   kind: 'two',   fav: false, get: p => p.kgVar,          mkt: null,                       hit: (h, a) => h > 0 && a > 0 },
    KG_YOK:  { label: 'KG Yok',   kind: 'two',   fav: false, get: p => p.kgYok,          mkt: null,                       hit: (h, a) => h === 0 || a === 0 }
};
// Kombolar (tahmindeki combos alanından): bileşenleri tekli bahislerdir
const IDEAL_COMBOS = {
    MS1_O15: ['MS1', 'OVER15'], MS1_O25: ['MS1', 'OVER25'], MS1_KG: ['MS1', 'KG'], MS1_U35: ['MS1', 'UNDER35'],
    MS2_O15: ['MS2', 'OVER15'], MS2_O25: ['MS2', 'OVER25'], MS2_KG: ['MS2', 'KG'], MS2_U35: ['MS2', 'UNDER35'],
    DC1X_O15: ['DC1X', 'OVER15'], DCX2_O15: ['DCX2', 'OVER15']
};
const idealHit = (k, h, a) => IDEAL_SINGLES[k] ? IDEAL_SINGLES[k].hit(h, a) : IDEAL_COMBOS[k].every(c => IDEAL_SINGLES[c].hit(h, a));
const idealLabel = k => IDEAL_SINGLES[k] ? IDEAL_SINGLES[k].label : IDEAL_COMBOS[k].map(c => IDEAL_SINGLES[c].label).join(' & ');

// Takımın bu sezonki istatistiğinden bir bahsi destekleyen oranlar (ev sahibi evde, deplasman deplasmanda). n < 4 ise kanıt yok.
function idealEvidence(k, ctx) {
    const { h, a, H, A } = ctx;
    if (!H || !A || H.n < 4 || A.n < 4) return null;
    const rt = (x, n) => x / n, P = x => Math.round(x * 100) + '%';
    const one = {
        MS1:  () => [rt(H.w, H.n), rt(A.l, A.n), `${h} evde ${H.n} maçın ${H.w}'ini kazandı (${H.w}-${H.d}-${H.l}), ${a} deplasmanda ${A.n} maçın ${A.l}'ini kaybetti`],
        MS2:  () => [rt(A.w, A.n), rt(H.l, H.n), `${a} deplasmanda ${A.n} maçın ${A.w}'ini kazandı, ${h} evde ${H.n} maçın ${H.l}'ini kaybetti`],
        DC1X: () => [rt(H.w + H.d, H.n), rt(A.l + A.d, A.n), `${h} evde ${H.n} maçta yenilmedi oranı ${P(rt(H.w + H.d, H.n))}, ${a} deplasmanda kazanamama oranı ${P(rt(A.l + A.d, A.n))}`],
        DCX2: () => [rt(A.w + A.d, A.n), rt(H.l + H.d, H.n), `${a} deplasmanda yenilmedi oranı ${P(rt(A.w + A.d, A.n))}, ${h} evde kazanamama oranı ${P(rt(H.l + H.d, H.n))}`],
        OVER15: () => [rt(H.o15, H.n), rt(A.o15, A.n), `1.5 Üst: ${h} evde %${Math.round(rt(H.o15, H.n) * 100)}, ${a} deplasmanda %${Math.round(rt(A.o15, A.n) * 100)}`],
        OVER25: () => [rt(H.o25, H.n), rt(A.o25, A.n), `2.5 Üst: ${h} evde ${P(rt(H.o25, H.n))}, ${a} deplasmanda ${P(rt(A.o25, A.n))} (ort. gol ${(H.gf / H.n).toFixed(1)}+${(H.ga / H.n).toFixed(1)} ve ${(A.gf / A.n).toFixed(1)}+${(A.ga / A.n).toFixed(1)})`],
        UNDER25: () => [1 - rt(H.o25, H.n), 1 - rt(A.o25, A.n), `2.5 Alt: ${h} evde ${P(1 - rt(H.o25, H.n))}, ${a} deplasmanda ${P(1 - rt(A.o25, A.n))}`],
        UNDER35: () => [rt(H.u35, H.n), rt(A.u35, A.n), `3.5 Alt: ${h} evde ${P(rt(H.u35, H.n))}, ${a} deplasmanda ${P(rt(A.u35, A.n))}`],
        KG:   () => [rt(H.btts, H.n), rt(A.btts, A.n), `KG Var: ${h} evde ${P(rt(H.btts, H.n))}, ${a} deplasmanda ${P(rt(A.btts, A.n))}`],
        KG_YOK: () => [1 - rt(H.btts, H.n), 1 - rt(A.btts, A.n), `KG Yok: ${h} evde ${P(1 - rt(H.btts, H.n))}, ${a} deplasmanda ${P(1 - rt(A.btts, A.n))}`]
    };
    const parts = IDEAL_COMBOS[k] || [k];
    const rows = parts.map(c => one[c]());
    const f = Math.min(...rows.map(r => (r[0] + r[1]) / 2));   // kombo: en zayıf bileşen belirler
    return { f, texts: rows.map(r => r[2]) };
}

function idealCandidates(p, h, a, M) {
    const ctx = p.stats ? { h, a, H: p.stats.home && p.stats.home.home, A: p.stats.away && p.stats.away.away } : { h, a };
    const mk = p.market || null;
    const defs = [...Object.keys(IDEAL_SINGLES).map(k => ({ k, ...IDEAL_SINGLES[k], prob: IDEAL_SINGLES[k].get(p),
            mp: mk && IDEAL_SINGLES[k].mkt ? IDEAL_SINGLES[k].mkt(mk) : null })),
        ...Object.keys(IDEAL_COMBOS).filter(k => p.combos && p.combos[k.toLowerCase()] !== undefined).map(k => {
            const first = IDEAL_SINGLES[IDEAL_COMBOS[k][0]];
            return { k, label: idealLabel(k), kind: 'other', fav: false, prob: p.combos[k.toLowerCase()], mp: null };
        })];
    const out = [];
    defs.forEach(d => {
        if (d.prob == null || isNaN(d.prob)) return;
        const ev = idealEvidence(d.k, ctx);
        const evPct = ev ? ev.f * 100 : null;
        if (d.mp != null && Math.abs(d.prob - d.mp) > M.maxDis) return;          // model ile bahis şirketleri ayrışıyorsa alma
        if (evPct != null && evPct < d.prob - 15) return;                          // takımın sezon istatistiği tahminin çok altındaysa alma
        let conf;
        if (d.mp != null) conf = 0.5 * d.mp + 0.3 * d.prob + 0.2 * (evPct != null ? evPct : d.prob);
        else if (evPct != null) conf = 0.7 * d.prob + 0.3 * evPct;
        else conf = d.prob - 4;                                                    // kanıt yoksa küçük ceza
        const odd = idealOdd(d.prob, d.kind, d.fav);
        if (conf < M.minConf || odd < M.minOdd) return;
        out.push({ k: d.k, label: d.label, prob: d.prob, conf: +conf.toFixed(1), odd, market: d.mp, evidence: ev });
    });
    return out;
}

// Bir maç için tek seçim: güveni en yüksek bahse yakın olanlar arasında oranı en yüksek olan
function idealPick(p, h, a, M) {
    const c = idealCandidates(p, h, a, M);
    if (!c.length) return null;
    const best = Math.max(...c.map(x => x.conf));
    const pool = c.filter(x => x.conf >= best - M.tol).sort((x, y) => y.odd - x.odd || y.conf - x.conf);
    return pool[0];
}

function idealReasons(pick, p, h, a) {
    const r = [];
    if (pick.evidence) pick.evidence.texts.forEach(t => r.push(t));
    else r.push('Bu iki takımın bu sezon yeterli ev/deplasman maçı yok, sadece model tahmini kullanıldı.');
    r.push(`Model: ${pick.label} %${pick.prob}` + (pick.market != null ? `, bahis şirketleri ortalaması %${pick.market}` : '') + `. Beklenen gol ${p.expectedHomeGoals} - ${p.expectedAwayGoals}.`);
    const mo = p.momentum, mt = x => x >= 0.3 ? 'yükselişte' : x <= -0.3 ? 'düşüşte' : 'dengeli';
    r.push(`Son 5 maç: ${h} ${p.homeForm}, ${a} ${p.awayForm}.` + (mo ? ` Sezon ivmesi: ${h} ${mt(mo.home)} (${mo.home > 0 ? '+' : ''}${mo.home}), ${a} ${mt(mo.away)} (${mo.away > 0 ? '+' : ''}${mo.away}).` : ''));
    const hh = p.stats && p.stats.h2h;
    if (hh && hh.length) { const w = hh.filter(x => (x.h === h ? x.hs - x.as : x.as - x.hs) > 0).length, l = hh.filter(x => (x.h === h ? x.hs - x.as : x.as - x.hs) < 0).length; r.push(`Aralarındaki son ${hh.length} maç: ${h} ${w} galibiyet, ${hh.length - w - l} beraberlik, ${l} mağlubiyet.`); }
    const H = p.stats && p.stats.home.home, A = p.stats && p.stats.away.away;
    if (H && A && H.htn >= 4 && A.htn >= 4) r.push(`İlk yarıda gol görülme oranı (bilgi): ${h} evde %${Math.round(H.ht05 / H.htn * 100)}, ${a} deplasmanda %${Math.round(A.ht05 / A.htn * 100)}.`);
    const inj = p.injuries;
    if (inj) { const n1 = inj.home.filter(x => x.tur !== 'Questionable').length, n2 = inj.away.filter(x => x.tur !== 'Questionable').length; if (n1 || n2) r.push(`⚠️ Eksik oyuncu bilgisi var (${h}: ${n1}, ${a}: ${n2}), kupondan önce kadroyu kontrol et.`); }
    return r;
}

const trDay = iso => new Date(new Date(iso).getTime() + 3 * 3600e3).toISOString().slice(0, 10);   // Türkiye saati (UTC+3)

function idealAssemble(picks, maxLegs, minLegs, M, meta) {
    if (picks.length < minLegs) return null;
    const score = x => M.byOdd ? x.conf / 100 * x.odd : x.conf;
    const legs = picks.slice().sort((x, y) => score(y) - score(x)).slice(0, maxLegs).sort((x, y) => x.t - y.t);
    const totalOdd = +legs.reduce((s, x) => s * x.odd, 1).toFixed(2);
    const jointModel = +(legs.reduce((s, x) => s * x.prob / 100, 1) * 100).toFixed(1);
    const jointConf = +(legs.reduce((s, x) => s * x.conf / 100, 1) * 100).toFixed(1);
    return { ...meta, legs, totalOdd, jointModel, jointConf };
}

function buildIdealCoupons(leagues, mode, nowMs) {
    const M = IDEAL_MODES[mode] || IDEAL_MODES.dengeli;
    const horizon = nowMs + 7 * 864e5;
    const picks = [];
    leagues.forEach(L => (L.matches || []).forEach(m => {
        if (!m.prediction || (m.status !== 'TIMED' && m.status !== 'SCHEDULED')) return;
        const t = new Date(m.utcDate).getTime(); if (t < nowMs || t > horizon) return;
        const h = m.homeTeam.shortName, a = m.awayTeam.shortName;
        const pk = idealPick(m.prediction, h, a, M); if (!pk) return;
        const [ln, lf] = IDEAL_LEAGUES[L.code] || [L.name || '', ''];
        picks.push({ matchId: m.id, matchName: `${h} - ${a}`, leagueCode: L.code, leagueName: ln, leagueFlag: lf, utcDate: m.utcDate, t, day: trDay(m.utcDate),
            betType: pk.k, betLabel: pk.label, pickName: pk.k === 'MS1' ? h : pk.k === 'MS2' ? a : pk.k.startsWith('OVER') ? 'Üst' : pk.k.startsWith('UNDER') ? 'Alt' : pk.label,
            prob: pk.prob, conf: pk.conf, odd: pk.odd, market: pk.market, reasons: idealReasons(pk, m.prediction, h, a) });
    }));
    const coupons = [];
    const week = idealAssemble(picks, M.legsWeek, 3, M, { id: 'karma-hafta', scope: 'week', title: 'Karma Hafta Kuponu', sub: 'Tüm liglerden, önümüzdeki 7 günün en güçlü seçimleri' });
    if (week) coupons.push(week);
    [...new Set(picks.map(x => x.day))].sort().slice(0, 4).forEach(day => {
        const c = idealAssemble(picks.filter(x => x.day === day), M.legsDay, 3, M, { id: 'gun-' + day, scope: 'day', day, title: 'Günün Kuponu', sub: 'Aynı günün maçlarından' });
        if (c) coupons.push(c);
    });
    const empty = [];
    leagues.forEach(L => {
        const c = idealAssemble(picks.filter(x => x.leagueCode === L.code), M.legsLeague, 2, M, { id: 'lig-' + L.code, scope: 'league', leagueCode: L.code, leagueName: (IDEAL_LEAGUES[L.code] || [L.name])[0], leagueFlag: (IDEAL_LEAGUES[L.code] || ['', ''])[1], title: (IDEAL_LEAGUES[L.code] || [L.name])[0], sub: 'Önümüzdeki 7 gün' });
        if (c) coupons.push(c); else empty.push({ leagueCode: L.code, leagueName: (IDEAL_LEAGUES[L.code] || [L.name])[0], leagueFlag: (IDEAL_LEAGUES[L.code] || ['', ''])[1] });
    });
    return { mode, generated: new Date(nowMs).toISOString(), pickCount: picks.length, coupons, empty };
}


// ========== BU SEZON: sezon içi kupon tekrarı (walk-forward) ==========
// Sadece bu sezonun maçları kullanılır: önceki sezon puanı ve eski sezon H2H'si YOK.
// Her hafta, o haftanın ilk maçından ÖNCE oynanan maçlarla tahmin edilir (geleceği bilmeden), sonra gerçek sonuçla karşılaştırılır.
const SEASON_MIN_GAMES = 3;                      // iki takımın da bu sezon en az bu kadar maçı olmalı, yoksa o maç atlanır
const SEASON_CATS = { banko: [85, 101], guvenilir: [70, 85], riskli: [50, 70], cilgin: [35, 50] };
const SEASON_BETS = {
    MS1: ['MS 1', p => p.ms1], MSX: ['MS X', p => p.msX], MS2: ['MS 2', p => p.ms2],
    DC1X: ['1X', p => p.doubleChance1X], DC12: ['12', p => p.doubleChance12], DCX2: ['X2', p => p.doubleChanceX2],
    OVER15: ['1.5 Üst', p => p.over15], UNDER15: ['1.5 Alt', p => p.under15],
    OVER25: ['2.5 Üst', p => p.over25], UNDER25: ['2.5 Alt', p => p.under25],
    OVER35: ['3.5 Üst', p => p.over35], UNDER35: ['3.5 Alt', p => p.under35],
    KG: ['KG Var', p => p.kgVar], KG_YOK: ['KG Yok', p => p.kgYok],
    HOME05: ['Ev 0.5 Üst', p => p.home05], AWAY05: ['Dep 0.5 Üst', p => p.away05]
};
const SEASON_DEFAULT_TYPES = ['MS1', 'MSX', 'MS2', 'OVER15', 'OVER25', 'KG'];   // Tahminler sekmesindeki varsayılan seçimle aynı
const seasonOdd = prob => +Math.max(1.01, 1 / (Math.min(99, Math.max(1, prob)) / 100 * 1.06)).toFixed(2);   // index.html BOOKMAKER_MARGIN (%6) ile aynı
const seasonDone = m => m.status === 'FINISHED' && m.score && m.score.fullTime && m.score.fullTime.home !== null && m.score.fullTime.away !== null;
function seasonPickName(k, h, a, label) {
    if (k === 'MS1') return h; if (k === 'MS2') return a; if (k === 'MSX') return 'Beraberlik';
    if (k === 'HOME05') return h + ' gol atar'; if (k === 'AWAY05') return a + ' gol atar';
    if (k.startsWith('OVER')) return 'Üst'; if (k.startsWith('UNDER')) return 'Alt';
    return label;
}

async function seasonReplay(code, types, legsN) {
    const data = await leagueMatches(code);
    const all = (data.matches || []).slice().sort((a, b) => new Date(a.utcDate) - new Date(b.utcDate));
    const weeksMap = new Map();
    all.forEach(m => { if (!(m.matchday > 0)) return; if (!weeksMap.has(m.matchday)) weeksMap.set(m.matchday, []); weeksMap.get(m.matchday).push(m); });
    const sum = {}; Object.keys(SEASON_CATS).forEach(c => sum[c] = { n: 0, won: 0, probSum: 0, cn: 0, cw: 0 });
    const weeks = [], flat = [], nowMs = Date.now();
    [...weeksMap.keys()].sort((a, b) => a - b).forEach(w => {
        const every = weeksMap.get(w), dts = every.map(m => new Date(m.utcDate).getTime()).sort((a, b) => a - b), med = dts[Math.floor(dts.length / 2)];
        // ertelenmiş ya da haftanın ortanca tarihinden 5+ gün uzağa taşınmış maçlar bu haftanın kuponuna girmez (ertelenen maç haftayı kaydırmasın)
        let ms = every.filter(m => !['POSTPONED', 'CANCELLED', 'SUSPENDED'].includes(m.status) && Math.abs(new Date(m.utcDate).getTime() - med) <= 5 * 864e5);
        const moved = every.length - ms.length; if (!ms.length) ms = every;
        const start = new Date(ms[0].utcDate).getTime();
        const prior = all.filter(m => seasonDone(m) && new Date(m.utcDate).getTime() < start);   // haftanın ilk maçından önceki sonuçlar
        const league = buildTeamStats(prior, new Date(start).toISOString(), null);               // prior = null: önceki sezon etkisi yok
        const picks = []; let skipped = 0;
        ms.forEach(m => {
            const h = m.homeTeam.shortName, a = m.awayTeam.shortName, H = league.teams[h], A = league.teams[a];
            if (!H || !A || H.games.length < SEASON_MIN_GAMES || A.games.length < SEASON_MIN_GAMES) { skipped++; return; }
            const p = predictMatch(h, a, league, H, A, null, []);
            const fin = seasonDone(m), hs = fin ? m.score.fullTime.home : null, as = fin ? m.score.fullTime.away : null;
            const cand = types.map(k => ({ k, label: SEASON_BETS[k][0], prob: SEASON_BETS[k][1](p) })).filter(x => x.prob != null && !isNaN(x.prob));
            Object.keys(SEASON_CATS).forEach(c => {
                const [lo, hi] = SEASON_CATS[c];
                const best = cand.filter(x => x.prob >= lo && x.prob < hi).sort((x, y) => y.prob - x.prob)[0];
                if (!best) return;
                if (fin) flat.push({ id: m.id, c, p: best.prob, res: betWonSrv(best.k, hs, as) ? 'won' : 'lost' });
                picks.push({ c, id: m.id, m: `${h} - ${a}`.replace(/['"]/g, ''), k: best.k, label: best.label, pickName: seasonPickName(best.k, h, a, best.label).replace(/['"]/g, ''),
                    p: best.prob, odd: seasonOdd(best.prob), res: fin ? (betWonSrv(best.k, hs, as) ? 'won' : 'lost') : null, score: fin ? `${hs}-${as}` : null, t: m.utcDate });
            });
        });
        const cats = {};
        Object.keys(SEASON_CATS).forEach(c => {
            const pc = picks.filter(x => x.c === c);
            pc.forEach(x => { if (x.res) { sum[c].n++; sum[c].probSum += x.p; if (x.res === 'won') sum[c].won++; } });   // tek maç istatistiği: kategorideki TÜM bahisler
            if (!pc.length) return;
            const legs = pc.slice().sort((x, y) => y.p - x.p).slice(0, legsN).sort((x, y) => new Date(x.t) - new Date(y.t));   // hafta kuponu: en yüksek olasılıklı N bahis
            const lost = legs.filter(x => x.res === 'lost').length, won = legs.filter(x => x.res === 'won').length;
            const state = lost ? 'lost' : (won === legs.length ? 'won' : 'pending');
            if (state !== 'pending') { sum[c].cn++; if (state === 'won') sum[c].cw++; }
            cats[c] = { legs: legs.map(({ c: _c, ...x }) => x), odd: +legs.reduce((s, x) => s * x.odd, 1).toFixed(2), state, total: pc.length };
        });
        weeks.push({ w, from: ms[0].utcDate, to: ms[ms.length - 1].utcDate, mid: new Date(med).toISOString(), total: ms.length, done: ms.filter(seasonDone).length, skipped, moved, cats });
    });
    const summary = {};
    Object.keys(sum).forEach(c => { const s = sum[c]; summary[c] = { n: s.n, won: s.won, hit: s.n ? +(s.won / s.n * 100).toFixed(1) : null, avgProb: s.n ? +(s.probSum / s.n).toFixed(1) : null, couponN: s.cn, couponWon: s.cw }; });
    const cur = weeks.find(x => new Date(x.mid).getTime() > nowMs - 36 * 3600e3) || weeks[weeks.length - 1];   // ortanca tarihe göre: tek bir ertelenen maç haftayı geriye çekmez
    return { code, competition: data.competition, types, legs: legsN, minGames: SEASON_MIN_GAMES, generated: new Date().toISOString(),
        played: all.filter(seasonDone).length, currentWeek: cur ? cur.w : null, weeks, summary, flat };
}

app.get('/api/season/:leagueId', async (req, res) => {
    if (!okLeague(req, res)) return;
    let types = String(req.query.types || '').split(',').filter(k => SEASON_BETS[k]);
    if (!types.length) types = SEASON_DEFAULT_TYPES;
    types = [...new Set(types)].sort();
    const legsN = Math.max(1, Math.min(12, parseInt(req.query.legs) || 5));
    try { const { flat, ...out } = await cached('season' + req.params.leagueId + types.join('') + legsN, 10 * 60e3, () => seasonReplay(req.params.leagueId, types, legsN)); res.json(out); }
    catch (error) { res.status(502).json({ error: error.message }); }
});


// ========== TAHMİN OYUNU: ilk 11 + kim gol atar ==========
// Veri kaynağı: ESPN (anahtarsız, resmi olmayan uç nokta). football-data.org ücretsiz planı kadro ve gol atan vermez.
// Oyuncu rating verisi ücretsiz olmadığından puan pozisyona göre: forvet 3, orta saha 5, defans/kaleci 7.
const ESPN_SLUG = { '2021': 'eng.1', '2014': 'esp.1', '2002': 'ger.1', '2019': 'ita.1', '2015': 'fra.1', '2003': 'ned.1', '2017': 'por.1', '2001': 'uefa.champions' };
const gameSlug = code => isEspn(code) ? code : (ESPN_SLUG[code] || null);
const POS_PTS = { FWD: 3, MID: 5, DEF: 7, GK: 7 };
function posGroup(abbr, name) {
    const a = String(abbr || name || '').toUpperCase().trim();
    if (/^(G|GK|GOALKEEPER)/.test(a)) return 'GK';
    if (/^(DM|CDM|AM|CAM|CM|LM|RM|M)/.test(a)) return 'MID';
    if (/^(D|CB|CD|LB|RB|WB|LWB|RWB|SW)/.test(a)) return 'DEF';
    if (/^(F|ST|CF|SS|LW|RW|LF|RF|W)/.test(a)) return 'FWD';
    return 'MID';
}
const flatAthletes = d => ((d && d.athletes) || []).flatMap(x => x && x.items ? x.items : [x]);
function mkPlayer(a, extra) {
    const pos = (a && a.position) || {}, g = posGroup(pos.abbreviation, pos.name);
    return { id: String(a.id), name: a.displayName || a.fullName || a.shortName || '?', jersey: a.jersey || '', pos: pos.abbreviation || '', grp: g, pts: POS_PTS[g], ...(extra || {}) };
}
// football-data maçının ESPN karşılığını bul (ESPN liglerinde maç numarası zaten ESPN etkinlik numarasıdır)
async function espnFindEvent(slug, m) {
    const base = new Date(m.utcDate).getTime();
    for (const off of [0, -1, 1]) {
        const day = new Date(base + off * 864e5).toISOString().slice(0, 10).replace(/-/g, '');
        const sb = await cached(`sb${slug}${day}`, 30 * 60e3, () => espnGet(`/site/v2/sports/soccer/${slug}/scoreboard?dates=${day}`));
        for (const e of (sb.events || [])) {
            const c = e.competitions && e.competitions[0]; if (!c) continue;
            const H = c.competitors.find(x => x.homeAway === 'home'), A = c.competitors.find(x => x.homeAway === 'away');
            if (!H || !A) continue;
            if (nameScore(m.homeTeam, H.team.displayName) >= 0.4 && nameScore(m.awayTeam, A.team.displayName) >= 0.4) return { eid: String(e.id), hid: String(H.team.id), aid: String(A.team.id) };
        }
    }
    return null;
}
function parseGoals(sum, comps, hid, aid) {
    const list = (sum && sum.keyEvents && sum.keyEvents.length ? sum.keyEvents : (comps && comps.details) || []);
    const out = [];
    list.forEach(e => {
        const txt = String((e.type && (e.type.text || e.type.type)) || e.text || '').toLowerCase();
        const isGoal = typeof e.scoringPlay === 'boolean' ? e.scoringPlay : /goal|penalty - scored/.test(txt);
        if (!isGoal || /missed|saved|disallow|cancel|no goal/.test(txt)) return;
        const ath = (e.participants && e.participants[0] && e.participants[0].athlete) || (e.athletesInvolved && e.athletesInvolved[0]) || null;
        if (!ath || ath.id == null) return;
        const tid = e.team && e.team.id != null ? String(e.team.id) : null;
        out.push({ id: String(ath.id), name: ath.displayName || ath.fullName || '?', side: tid === hid ? 'home' : tid === aid ? 'away' : null,
            kind: /own/.test(txt) ? 'own' : /penalty/.test(txt) ? 'pen' : 'goal', min: (e.clock && e.clock.displayValue) || '' });
    });
    return out;
}
async function gameInfo(code, id) {
    const slug = gameSlug(code); if (!slug) throw new Error('Bu lig için oyun verisi yok.');
    const data = await leagueMatches(code);
    const m = (data.matches || []).find(x => String(x.id) === String(id)); if (!m) throw new Error('Maç bulunamadı.');
    let ev;
    if (isEspn(code)) ev = { eid: String(m.id), hid: String(m.homeTeam.id), aid: String(m.awayTeam.id) };
    else { ev = await espnFindEvent(slug, m); if (!ev) throw new Error('Bu maç oyun veri kaynağında bulunamadı.'); }
    let sum = null; try { sum = await espnGet(`/site/v2/sports/soccer/${slug}/summary?event=${ev.eid}`); } catch (e) {}
    const comps = sum && sum.header && sum.header.competitions && sum.header.competitions[0];
    const rosters = (sum && sum.rosters) || [];
    const lineup = s => { const r = rosters.find(x => x.homeAway === s); return r ? (r.roster || []).map(p => mkPlayer({ ...(p.athlete || {}), position: p.position || (p.athlete && p.athlete.position), jersey: p.jersey || (p.athlete && p.athlete.jersey) }, { starter: !!p.starter })) : []; };
    const L = { home: lineup('home'), away: lineup('away') };
    const fmOf = s => { const r = rosters.find(x => x.homeAway === s), f = r && r.formation, d = String((f && (f.name || f.displayName)) || f || '').replace(/\D/g, ''); return d.length >= 3 ? d.split('').join('-') : null; };   // "4-2-3-1" ya da "4231" -> "4-2-3-1"
    const squadOf = async (tid, s) => {
        let sq = []; try { const d = await cached(`roster${slug}${tid}`, 6 * 3600e3, () => espnGet(`/site/v2/sports/soccer/${slug}/teams/${tid}/roster`)); sq = flatAthletes(d).filter(a => a && a.id != null).map(a => mkPlayer(a)); } catch (e) {}
        if (!sq.length) sq = L[s];
        const starters = L[s].filter(p => p.starter).map(p => p.id);
        const ss = new Set(starters);
        return { squad: sq.map(p => ({ ...p, starter: ss.has(p.id) })), starters };
    };
    const [H, A] = [await squadOf(ev.hid, 'home'), await squadOf(ev.aid, 'away')];
    if (!H.squad.length && !A.squad.length) throw new Error('Bu maç için kadro verisi henüz yok.');
    const state = comps && comps.status && comps.status.type;
    const finished = m.status === 'FINISHED' || !!(state && (state.completed === true || state.state === 'post'));
    const scorers = parseGoals(sum, comps, ev.hid, ev.aid);
    const first = (sum && sum.keyEvents && sum.keyEvents[0]) || null;
    return { ok: true, source: 'espn', eventId: ev.eid, finished, started: finished || isLiveStatus(m.status) || !!(state && state.state && state.state !== 'pre'),
        match: { id: m.id, home: m.homeTeam.shortName, away: m.awayTeam.shortName, utcDate: m.utcDate, status: m.status },
        lineupsKnown: H.starters.length >= 11 && A.starters.length >= 11,
        home: { name: m.homeTeam.shortName, squad: H.squad, starters: H.starters, formation: fmOf('home') }, away: { name: m.awayTeam.shortName, squad: A.squad, starters: A.starters, formation: fmOf('away') }, scorers,
        _debug: { summaryKeys: Object.keys(sum || {}), rosterTeams: rosters.length, keyEvents: ((sum && sum.keyEvents) || []).length, firstEvent: first ? JSON.stringify(first).slice(0, 280) : null } };
}
app.get('/api/game/info', async (req, res) => {
    const code = String(req.query.league || ''), id = String(req.query.id || '');
    if (!LEAGUE_CODES.includes(code) || !/^\d+$/.test(id)) { res.status(400).json({ error: 'Geçersiz istek' }); return; }
    try {
        const data = await leagueMatches(code), m = (data.matches || []).find(x => String(x.id) === id);
        const ttl = !m ? 60e3 : m.status === 'FINISHED' ? 3600e3 : isLiveStatus(m.status) ? 30e3 : 5 * 60e3;
        res.json(await cached('game' + code + id, ttl, () => gameInfo(code, id)));
    } catch (error) { res.status(502).json({ error: error.message }); }
});


// ========== TAKIM FORMU: son N lig maçı, seriler ve kara liste adayları ==========
// Sadece bu sezonun BİTMİŞ maçları. Seri = en son maçtan geriye doğru kesintisiz devam eden dizi.
const formRun = (games, pred) => { let n = 0; for (let i = games.length - 1; i >= 0 && pred(games[i]); i--) n++; return n; };
const formRes = g => g.gf > g.ga ? 'W' : g.gf === g.ga ? 'D' : 'L';
async function teamForm(code, N) {
    const data = await leagueMatches(code);
    const fin = (data.matches || []).filter(seasonDone).sort((a, b) => new Date(a.utcDate) - new Date(b.utcDate));
    const T = new Map();
    const add = (t, g) => { const k = t.shortName; if (!T.has(k)) T.set(k, []); T.get(k).push(g); };
    fin.forEach(m => {
        const h = m.score.fullTime.home, a = m.score.fullTime.away;
        add(m.homeTeam, { gf: h, ga: a, home: true, opp: m.awayTeam.shortName });
        add(m.awayTeam, { gf: a, ga: h, home: false, opp: m.homeTeam.shortName });
    });
    const teams = [...T.entries()].map(([name, all]) => {
        const last = all.slice(-N), n = last.length, c = f => last.filter(f).length, sum = f => last.reduce((s, g) => s + f(g), 0);
        const w = c(g => formRes(g) === 'W'), d = c(g => formRes(g) === 'D'), l = c(g => formRes(g) === 'L');
        const st = { win: formRun(all, g => formRes(g) === 'W'), unbeaten: formRun(all, g => formRes(g) !== 'L'), loss: formRun(all, g => formRes(g) === 'L'), winless: formRun(all, g => formRes(g) !== 'W'),
            score: formRun(all, g => g.gf >= 1), score2: formRun(all, g => g.gf >= 2), noScore: formRun(all, g => g.gf === 0), over15: formRun(all, g => g.gf + g.ga >= 2), over25: formRun(all, g => g.gf + g.ga >= 3) };
        const t = { name, played: all.length, n, w, d, l, pts: w * 3 + d, gf: sum(g => g.gf), ga: sum(g => g.ga), s1: c(g => g.gf >= 1), s2: c(g => g.gf >= 2), s3: c(g => g.gf >= 3), blank: c(g => g.gf === 0),
            o15: c(g => g.gf + g.ga >= 2), o25: c(g => g.gf + g.ga >= 3), btts: c(g => g.gf > 0 && g.ga > 0), cs: c(g => g.ga === 0), form: last.map(formRes).join(''), st,
            recent: all.slice(-5).reverse().map(g => ({ opp: g.opp, home: g.home, gf: g.gf, ga: g.ga, r: formRes(g) })) };
        const why = [];   // kara liste adayı nedenleri
        if (n >= 5) {
            if (st.loss >= 3) why.push(`${st.loss} maç üst üste yenildi`);
            if (st.noScore >= 2) why.push(`${st.noScore} maçtır gol atamıyor`);
            if (t.blank >= 4) why.push(`Son ${n} maçta ${t.blank} kez gol atamadı`);
            if (n >= 8 && l >= 6) why.push(`Son ${n} maçta ${l} yenilgi`);
            if (n >= 8 && t.pts <= 0.7 * n) why.push(`Son ${n} maçta sadece ${t.pts} puan`);
            if (st.winless >= 6) why.push(`${st.winless} maçtır galibiyet yok`);
        }
        t.risk = why.length ? { score: why.length, reasons: why } : null;
        return t;
    });
    return { code, competition: data.competition, n: N, generated: new Date().toISOString(), played: fin.length, teams };
}
app.get('/api/forma/:leagueId', async (req, res) => {
    if (!okLeague(req, res)) return;
    const N = Math.max(5, Math.min(20, parseInt(req.query.n) || 10));
    try { res.json(await cached('forma' + req.params.leagueId + N, 10 * 60e3, () => teamForm(req.params.leagueId, N))); }
    catch (error) { res.status(502).json({ error: error.message }); }
});


// ========== MAÇ BAĞLAMI: milli ara, Avrupa dönüşü, dinlenme süresi, puan kaybı analizi ==========
// Sadece bu sezonun maçları. Avrupa maçları football-data (Şampiyonlar Ligi) + ESPN (Avrupa/Konferans Ligi) fikstüründen alınır.
const CTX_EURO = ['2001', 'uefa.europa', 'uefa.europa.conf'];
const CTX_LEAGUES = ['2021', '2014', '2019', '2002', '2015', '2003', '2017', 'tur.1', 'bel.1', 'nor.1'];   // yurt içi ligler
const DAY = 864e5, SHORT_REST = 3.6, EURO_RET = 5.6, EURO_NEXT = 4.6;
const ctxMedian = a => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
async function ctxEuroSchedule() {
    const out = [];
    for (const c of CTX_EURO) { try { const d = await leagueMatches(c); (d.matches || []).forEach(m => { if (m.status !== 'CANCELLED' && m.utcDate) out.push({ comp: c, t: new Date(m.utcDate).getTime(), home: m.homeTeam, away: m.awayTeam }); }); } catch (e) {} }
    return out;
}
function ctxSameTeam(code, team, comp, x) {   // aynı kaynaktaysa id, değilse isim benzerliği
    if ((isEspn(code) === isEspn(comp)) && x.id != null && team.id === x.id) return true;
    return nameScore(team, x.name || x.shortName || '') >= 0.6 || nameScore(team, x.shortName || '') >= 0.6;
}
const ctxMonthKind = t => { const m = new Date(t).getUTCMonth() + 1; return [9, 10, 11, 3, 6].includes(m) ? 'intl' : [12, 1, 2].includes(m) ? 'winter' : 'other'; };
const CTX_POST_LABEL = { intl: 'Milli ara sonrası', winter: 'Kış arası sonrası', other: 'Uzun ara sonrası' };

async function leagueContext(code) {
    const data = await leagueMatches(code);
    const all = (data.matches || []).filter(m => m.utcDate && m.status !== 'CANCELLED');
    const euro = await ctxEuroSchedule();
    // 1) turlar ve ara dönemleri (ortanca tarihe göre; ertelenen tek maç turu bozmaz)
    const wk = new Map(); all.forEach(m => { if (m.matchday > 0) { if (!wk.has(m.matchday)) wk.set(m.matchday, []); wk.get(m.matchday).push(new Date(m.utcDate).getTime()); } });
    const rounds = [...wk.entries()].sort((a, b) => a[0] - b[0]).map(([w, d]) => ({ w, mid: ctxMedian(d) }));
    const postKind = new Map(), breaks = [];
    for (let i = 1; i < rounds.length; i++) {
        const gap = (rounds[i].mid - rounds[i - 1].mid) / DAY;
        if (gap >= 11) { const kind = ctxMonthKind((rounds[i].mid + rounds[i - 1].mid) / 2); postKind.set(rounds[i].w, kind); breaks.push({ w: rounds[i].w, kind, label: CTX_POST_LABEL[kind], gap: Math.round(gap), from: new Date(rounds[i - 1].mid).toISOString(), to: new Date(rounds[i].mid).toISOString() }); }
    }
    // 2) takımların tüm maç programı (lig + Avrupa)
    const teams = new Map(); all.forEach(m => { teams.set(m.homeTeam.shortName, m.homeTeam); teams.set(m.awayTeam.shortName, m.awayTeam); });
    const sched = new Map();
    teams.forEach((tm, sn) => {
        const L = all.filter(m => m.homeTeam.shortName === sn || m.awayTeam.shortName === sn).map(m => ({ t: new Date(m.utcDate).getTime(), comp: 'L', id: m.id }));
        const E = euro.filter(e => ctxSameTeam(code, tm, e.comp, e.home) || ctxSameTeam(code, tm, e.comp, e.away)).map(e => ({ t: e.t, comp: 'E' }));
        sched.set(sn, [...L, ...E].sort((a, b) => a.t - b.t));
    });
    const side = (sn, m) => {
        const t = new Date(m.utcDate).getTime(), s = sched.get(sn) || [];
        let prev = null, next = null; for (const x of s) { if (x.comp === 'L' && x.id === m.id) continue; if (x.t < t - 3 * 3600e3) prev = x; else if (x.t > t + 3 * 3600e3) { next = x; break; } }
        const rest = prev ? (t - prev.t) / DAY : null, nd = next ? (next.t - t) / DAY : null;
        return { rest, prevEuro: !!(prev && prev.comp === 'E'), euroRet: !!(prev && prev.comp === 'E' && rest <= EURO_RET), short: rest != null && rest <= SHORT_REST,
            preEuro: !!(next && next.comp === 'E' && nd <= EURO_NEXT), nextDays: nd, euroNext: next && next.comp === 'E' ? nd : null };
    };
    const fin = all.filter(seasonDone).sort((a, b) => new Date(a.utcDate) - new Date(b.utcDate));
    const matchCtx = new Map();
    all.forEach(m => matchCtx.set(m.id, { h: side(m.homeTeam.shortName, m), a: side(m.awayTeam.shortName, m), post: postKind.get(m.matchday) || null }));
    // 3) takım bazında puan kaybı analizi
    const tagsOf = (c, s, post) => { const t = []; if (post) t.push('post'); if (s.euroRet) t.push('euroRet'); if (s.preEuro) t.push('preEuro'); if (s.short && !s.euroRet) t.push('short'); return t; };
    const per = new Map();
    fin.forEach(m => {
        const c = matchCtx.get(m.id), hs = m.score.fullTime.home, as = m.score.fullTime.away;
        [[m.homeTeam.shortName, true, c.h, hs, as, m.awayTeam.shortName], [m.awayTeam.shortName, false, c.a, as, hs, m.homeTeam.shortName]].forEach(([sn, home, s, gf, ga, opp]) => {
            if (!per.has(sn)) per.set(sn, []);
            per.get(sn).push({ d: m.utcDate, opp, home, gf, ga, pts: gf > ga ? 3 : gf === ga ? 1 : 0, tags: [...tagsOf(c, s, c.post), home ? 'home' : 'away'], rest: s.rest });
        });
    });
    const ppg = a => a.length ? +(a.reduce((x, g) => x + g.pts, 0) / a.length).toFixed(2) : null;
    const split = (arr, tag) => { const a = arr.filter(g => g.tags.includes(tag)); return { n: a.length, ppg: ppg(a) }; };
    const teamRows = [...per.entries()].map(([name, g]) => {
        const lost = g.filter(x => x.pts < 3);
        const lostTags = {}; ['post', 'euroRet', 'preEuro', 'short'].forEach(k => lostTags[k] = lost.filter(x => x.tags.includes(k)).length);
        return { name, n: g.length, ppg: ppg(g), splits: { post: split(g, 'post'), euroRet: split(g, 'euroRet'), preEuro: split(g, 'preEuro'), short: split(g, 'short'), home: split(g, 'home'), away: split(g, 'away') },
            lostCount: lost.length, lostTags, lost: lost.slice(-8).reverse().map(x => ({ d: x.d, opp: x.opp, home: x.home, gf: x.gf, ga: x.ga, tags: x.tags.filter(t => t !== 'home' && t !== 'away'), rest: x.rest == null ? null : +x.rest.toFixed(1) })) };
    }).sort((a, b) => a.ppg - b.ppg);
    // 4) lig geneli: bağlama göre sonuçlar
    const grp = { base: [], post: [], homeEuroRet: [], awayEuroRet: [], homePreEuro: [], awayPreEuro: [], homeShort: [], awayShort: [] };
    fin.forEach(m => { const c = matchCtx.get(m.id); grp.base.push(m); if (c.post) grp.post.push(m); if (c.h.euroRet) grp.homeEuroRet.push(m); if (c.a.euroRet) grp.awayEuroRet.push(m);
        if (c.h.preEuro) grp.homePreEuro.push(m); if (c.a.preEuro) grp.awayPreEuro.push(m); if (c.h.short && !c.h.euroRet) grp.homeShort.push(m); if (c.a.short && !c.a.euroRet) grp.awayShort.push(m); });
    const agg = a => { const n = a.length; if (!n) return { n: 0 }; const f = x => x.score.fullTime; return { n, hw: +(a.filter(m => f(m).home > f(m).away).length / n * 100).toFixed(1), d: +(a.filter(m => f(m).home === f(m).away).length / n * 100).toFixed(1), aw: +(a.filter(m => f(m).home < f(m).away).length / n * 100).toFixed(1),
        goals: +(a.reduce((s, m) => s + f(m).home + f(m).away, 0) / n).toFixed(2), o25: +(a.filter(m => f(m).home + f(m).away >= 3).length / n * 100).toFixed(1) }; };
    const groups = {}; Object.keys(grp).forEach(k => groups[k] = agg(grp[k]));
    // 5) modelin tutma oranı bağlama göre (sezon içi walk-forward tahminlerle)
    let model = null;
    try {
        const dt = [...SEASON_DEFAULT_TYPES].sort(), S = await cached('season' + code + dt.join('') + 5, 10 * 60e3, () => seasonReplay(code, dt, 5));
        const buckets = { normal: [], anyEuroRet: [], post: [], anyShort: [], anyPreEuro: [] };
        (S.flat || []).forEach(p => { const c = matchCtx.get(p.id); if (!c || !p.res) return; let any = false;
            if (c.h.euroRet || c.a.euroRet) { buckets.anyEuroRet.push(p); any = true; } if (c.post) { buckets.post.push(p); any = true; }
            if ((c.h.short && !c.h.euroRet) || (c.a.short && !c.a.euroRet)) { buckets.anyShort.push(p); any = true; } if (c.h.preEuro || c.a.preEuro) { buckets.anyPreEuro.push(p); any = true; } if (!any) buckets.normal.push(p); });
        const mh = a => { const b = a.filter(p => p.p >= 70); const f = x => ({ n: x.length, model: x.length ? +(x.reduce((s, p) => s + p.p, 0) / x.length).toFixed(1) : null, hit: x.length ? +(x.filter(p => p.res === 'won').length / x.length * 100).toFixed(1) : null }); return { all: f(a), strong: f(b) }; };
        model = {}; Object.keys(buckets).forEach(k => model[k] = mh(buckets[k]));
    } catch (e) {}
    // 6) yaklaşan maçlar için bağlam uyarıları
    const now = Date.now(); let anMap = new Map();
    try { const an = await analyzedLeague(code); (an.matches || []).forEach(m => anMap.set(m.id, m)); } catch (e) {}
    const tRow = new Map(teamRows.map(r => [r.name, r]));
    const upcoming = all.filter(m => (m.status === 'TIMED' || m.status === 'SCHEDULED') && new Date(m.utcDate).getTime() > now - 3 * 3600e3 && new Date(m.utcDate).getTime() < now + 10 * DAY)
        .sort((a, b) => new Date(a.utcDate) - new Date(b.utcDate)).slice(0, 30).map(m => {
            const c = matchCtx.get(m.id), notes = []; let score = 0;
            const one = (sn, s) => {
                const r = tRow.get(sn), pick = k => r && r.splits[k] && r.splits[k].n >= 3 ? r.splits[k] : null, weak = sp => sp && r.ppg != null && sp.ppg <= r.ppg - 0.6;
                if (s.euroRet) { score++; const sp = pick('euroRet'); notes.push(`${sn}: ${Math.round(s.rest)} gün önce Avrupa maçı oynadı${sp ? ` (bu sezon Avrupa dönüşü ${sp.n} maçta ${sp.ppg} puan/maç, genel ${r.ppg})` : ''}`); if (weak(sp)) score++; }
                else if (s.short) { score++; const sp = pick('short'); notes.push(`${sn}: sadece ${s.rest.toFixed(1)} gün dinlendi${sp ? ` (kısa dinlenmede ${sp.n} maçta ${sp.ppg} puan/maç, genel ${r.ppg})` : ''}`); if (weak(sp)) score++; }
                if (s.preEuro) { score++; notes.push(`${sn}: ${s.euroNext.toFixed(1)} gün sonra Avrupa maçı var (rotasyon riski)`); }
                if (c.post) { const sp = pick('post'); if (weak(sp)) { score++; notes.push(`${sn}: ${CTX_POST_LABEL[c.post]} ${sp.n} maçta ${sp.ppg} puan/maç aldı (genel ${r.ppg})`); } }
            };
            one(m.homeTeam.shortName, c.h); one(m.awayTeam.shortName, c.a);
            if (c.post) { score++; notes.unshift(`${CTX_POST_LABEL[c.post]} ilk tur (${(breaks.find(b => b.w === m.matchday) || {}).gap || '?'} günlük ara)`); }
            const am = anMap.get(m.id), inj = am && am.prediction && am.prediction.injuries;
            if (inj) { [['home', m.homeTeam.shortName], ['away', m.awayTeam.shortName]].forEach(([k, sn]) => { if (inj[k] && inj[k].length >= 3) { score++; notes.push(`${sn}: ${inj[k].length} eksik oyuncu (${inj[k].slice(0, 3).map(x => x.ad).join(', ')}...)`); } }); }
            const p = am && am.prediction;
            return { id: m.id, utcDate: m.utcDate, matchday: m.matchday, home: m.homeTeam.shortName, away: m.awayTeam.shortName, level: score >= 3 ? 'riskli' : score >= 1 ? 'dikkat' : 'temiz', score, notes,
                homeRest: c.h.rest == null ? null : +c.h.rest.toFixed(1), awayRest: c.a.rest == null ? null : +c.a.rest.toFixed(1), model: p ? { ms1: p.ms1, msX: p.msX, ms2: p.ms2, over25: p.over25 } : null };
        });
    return { code, competition: data.competition, generated: new Date().toISOString(), played: fin.length, euroMatches: euro.length, injuriesOn: !!APIFOOTBALL_KEY, breaks, groups, model, teams: teamRows, upcoming };
}
app.get('/api/context/:leagueId', async (req, res) => {
    if (!okLeague(req, res)) return;
    if (!CTX_LEAGUES.includes(req.params.leagueId)) { res.status(400).json({ error: 'Bu analiz yurt içi ligler için yapılır.' }); return; }
    try { res.json(await cached('ctx' + req.params.leagueId, 10 * 60e3, () => leagueContext(req.params.leagueId))); }
    catch (error) { res.status(502).json({ error: error.message }); }
});


// ========== DÜNYA LİGLERİ: alt liglere kadar tüm ligler (ESPN keşif uç noktası), seriler, kusursuz takımlar, hazır kuponlar ==========
// ESPN yaklaşık 250 futbol ligini listeler (alt ligler ve gençler dahil). Hepsi taranır, takım tabloları ve seriler hesaplanır, dunya-cache.json dosyasına yazılır.
// Oranlar TAHMİNİDİR (model olasılığı + bahis şirketi marjı). Hiçbir kupon garanti değildir; tutma olasılığı her kuponun yanında gösterilir.
const WORLD_FILE = path.join(__dirname, 'dunya-cache.json');
const WORLD = { updatedAt: 0, leagues: {} };
const WSTATE = { running: false, done: 0, total: 0, startedAt: 0, finishedAt: 0, ok: 0, skipped: 0, failed: 0, current: '', error: null, errors: {} };
try { const d = JSON.parse(fs.readFileSync(WORLD_FILE, 'utf8')); if (d && d.leagues) { WORLD.updatedAt = d.updatedAt || 0; WORLD.leagues = d.leagues; } } catch (e) {}
const WORLD_FALLBACK = ['eng.1', 'eng.2', 'eng.3', 'eng.4', 'eng.5', 'esp.1', 'esp.2', 'ger.1', 'ger.2', 'ger.3', 'ita.1', 'ita.2', 'fra.1', 'fra.2', 'ned.1', 'ned.2', 'por.1', 'por.2', 'tur.1', 'tur.2', 'bel.1', 'bel.2', 'nor.1', 'nor.2',
    'swe.1', 'swe.2', 'den.1', 'den.2', 'sco.1', 'sco.2', 'sco.3', 'sco.4', 'aut.1', 'sui.1', 'gre.1', 'rus.1', 'ukr.1', 'pol.1', 'cze.1', 'rou.1', 'hun.1', 'cro.1', 'srb.1', 'isr.1', 'usa.1', 'usa.2', 'mex.1', 'bra.1', 'bra.2', 'arg.1', 'col.1', 'chi.1', 'uru.1', 'jpn.1', 'jpn.2', 'kor.1', 'chn.1', 'aus.1', 'sau.1', 'egy.1', 'rsa.1'];
// kadın, milli takım, kupa ve kıtalararası turnuvalar atlanır: eleme maçları "kusursuz seri" gibi yanıltıcı sonuçlar üretir
const WORLD_SKIP = /(\.w\.|\.w$|^fifa\.|^uefa\.|^afc\.|^caf\.|^concacaf\.|^conmebol\.|^ofc\.|friendl|cup|copa|pokal|coupe|coppa|taca|trophy|shield|super|charity|playoff|qualif|league_cup|\.fa$|olympic|club\.)/i;
async function espnAllSlugs() {
    const out = new Set();
    try {
        for (let page = 1; page <= 4; page++) {
            const r = await fetch(`https://sports.core.api.espn.com/v2/sports/soccer/leagues?limit=1000&page=${page}`);
            if (!r.ok) break; const d = await r.json();
            (d.items || []).forEach(i => { const m = String(i.$ref || '').match(/\/leagues\/([^?/]+)/); if (m) out.add(m[1]); });
            if (!d.pageCount || page >= d.pageCount) break;
        }
    } catch (e) {}
    WORLD_FALLBACK.forEach(s => out.add(s));
    return [...out];
}
const worldDiscover = async () => (await espnAllSlugs()).filter(s => !WORLD_SKIP.test(s));
function worldTable(fin) {
    const T = new Map(), add = (t, g) => { if (!T.has(t.shortName)) T.set(t.shortName, []); T.get(t.shortName).push(g); };
    fin.forEach(m => { const h = m.score.fullTime.home, a = m.score.fullTime.away; add(m.homeTeam, { gf: h, ga: a }); add(m.awayTeam, { gf: a, ga: h }); });
    const rows = [...T.entries()].map(([t, g]) => {
        const n = g.length, w = g.filter(x => formRes(x) === 'W').length, d = g.filter(x => formRes(x) === 'D').length, l = n - w - d, gf = g.reduce((s, x) => s + x.gf, 0), ga = g.reduce((s, x) => s + x.ga, 0), last = g.slice(-10);
        return { t, n, w, d, l, gf, ga, pts: w * 3 + d, ppg: +((w * 3 + d) / n).toFixed(2), form: g.slice(-8).map(formRes).join(''),
            st: { win: formRun(g, x => formRes(x) === 'W'), unb: formRun(g, x => formRes(x) !== 'L'), loss: formRun(g, x => formRes(x) === 'L'), sc: formRun(g, x => x.gf >= 1), sc2: formRun(g, x => x.gf >= 2), o15: formRun(g, x => x.gf + x.ga >= 2) },
            l10: { s2: last.filter(x => x.gf >= 2).length, n: last.length } };
    }).sort((a, b) => b.pts - a.pts || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf);
    rows.forEach((r, i) => r.rk = i + 1);
    return rows;
}
async function worldScanOne(slug) {
    const d = await espnMatches(slug), ms = d.matches || [], now = Date.now();
    const fin = ms.filter(seasonDone); if (fin.length < 10) return null;
    const lastFin = new Date(fin[fin.length - 1].utcDate).getTime();
    const soon = ms.filter(m => (m.status === 'TIMED' || m.status === 'SCHEDULED') && new Date(m.utcDate).getTime() > now - 3 * 3600e3 && new Date(m.utcDate).getTime() < now + 7 * DAY);
    if (now - lastFin > 40 * DAY && !soon.length) return null;           // sezon bitmiş
    const rows = worldTable(fin), cnt = new Map(rows.map(r => [r.t, r.n]));
    const an = analyzeMatches([...fin, ...soon], {}, { find: () => [], prior: null });
    const up = an.filter(m => m.prediction && (cnt.get(m.homeTeam.shortName) || 0) >= 5 && (cnt.get(m.awayTeam.shortName) || 0) >= 5).map(m => { const p = m.prediction;
        return { id: m.id, t: m.utcDate, h: m.homeTeam.shortName, a: m.awayTeam.shortName, ms1: p.ms1, msX: p.msX, ms2: p.ms2, dc1X: p.doubleChance1X, dcX2: p.doubleChanceX2, dc12: p.doubleChance12, o15: p.over15, o25: p.over25, o35: p.over35, kg: p.kgVar }; });
    return { name: (d.competition && d.competition.name) || slug, played: fin.length, size: rows.length, rows, up };
}
async function worldScan(force) {
    if (WSTATE.running) return;
    if (!force && WORLD.updatedAt && Date.now() - WORLD.updatedAt < 3 * 3600e3) return;
    Object.assign(WSTATE, { running: true, done: 0, total: 0, startedAt: Date.now(), finishedAt: 0, ok: 0, skipped: 0, failed: 0, current: 'Lig listesi alınıyor', error: null, errors: {} });
    try {
        const slugs = await worldDiscover(); WSTATE.total = slugs.length; const out = {}; let idx = 0;
        const worker = async () => { while (idx < slugs.length) { const s = slugs[idx++]; WSTATE.current = s;
            try { const r = await worldScanOne(s); if (r) { out[s] = r; WSTATE.ok++; } else WSTATE.skipped++; }
            catch (e) { const msg = String((e && e.message) || e).slice(0, 160); if (/\(404\)/.test(msg)) WSTATE.skipped++; else { WSTATE.failed++; const o = WSTATE.errors[msg] || (WSTATE.errors[msg] = { n: 0, ex: s }); o.n++; } }
            WSTATE.done++; await new Promise(r => setTimeout(r, 150)); } };
        await Promise.all([worker(), worker(), worker()]);
        if (Object.keys(out).length) { WORLD.leagues = out; WORLD.updatedAt = Date.now(); try { fs.writeFileSync(WORLD_FILE, JSON.stringify({ updatedAt: WORLD.updatedAt, leagues: out })); } catch (e) {} }
        else { const top = Object.entries(WSTATE.errors).sort((a, b) => b[1].n - a[1].n)[0]; WSTATE.error = 'Hiçbir lig alınamadı.' + (top ? ` En sık hata: ${top[0]}` : ' ESPN lig listesi boş döndü.'); }
    } catch (e) { WSTATE.error = e.message; }
    finally { WSTATE.running = false; WSTATE.finishedAt = Date.now(); WSTATE.current = ''; }
}
const WCATS = { perfect: r => r.n >= 1 && r.w === r.n ? r.w : null, win: r => r.st.win, unb: r => r.st.unb, sc: r => r.st.sc, sc2: r => r.st.sc2, o15: r => r.st.o15, loss: r => r.st.loss, all: r => r.ppg };
const WTHR = { perfect: 0, win: 5, unb: 10, sc: 10, sc2: 4, o15: 10, loss: 4, all: -1 };
function worldNext(L, team) { const u = (L.up || []).filter(x => x.h === team || x.a === team).sort((a, b) => new Date(a.t) - new Date(b.t))[0]; if (!u) return null; const home = u.h === team; return { opp: home ? u.a : u.h, home, t: u.t, p: home ? u.ms1 : u.ms2 }; }
app.get('/api/world/status', (req, res) => { let teams = 0; Object.values(WORLD.leagues).forEach(L => teams += L.rows.length); res.json({ ...WSTATE, updatedAt: WORLD.updatedAt, leagues: Object.keys(WORLD.leagues).length, teams }); });
app.get('/api/world/scan', (req, res) => { worldScan(req.query.force === '1'); res.json({ ...WSTATE }); });
app.get('/api/world/leagues', (req, res) => res.json(Object.entries(WORLD.leagues).map(([slug, L]) => ({ slug, name: L.name, size: L.size, played: L.played, leader: L.rows[0] ? L.rows[0].t : '' })).sort((a, b) => a.name.localeCompare(b.name))));
app.get('/api/world/league/:slug', (req, res) => { const L = WORLD.leagues[req.params.slug]; if (!L) { res.status(404).json({ error: 'Lig bulunamadı' }); return; } res.json({ slug: req.params.slug, name: L.name, played: L.played, rows: L.rows.map(r => ({ ...r, next: worldNext(L, r.t) })) }); });
app.get('/api/world/teams', (req, res) => {
    const cat = WCATS[req.query.cat] ? req.query.cat : 'perfect', min = Math.max(1, parseInt(req.query.min) || 5), top = parseInt(req.query.top) || 0, q = String(req.query.q || '').toLowerCase().trim();
    const thr = req.query.thr != null && req.query.thr !== '' ? parseInt(req.query.thr) : WTHR[cat], limit = Math.min(500, Math.max(10, parseInt(req.query.limit) || 100)), offset = Math.max(0, parseInt(req.query.offset) || 0);
    let rows = [];
    Object.entries(WORLD.leagues).forEach(([slug, L]) => L.rows.forEach(r => {
        if (r.n < min) return; const v = WCATS[cat](r); if (v == null || (thr >= 0 && v < thr && cat !== 'perfect')) return; if (top && r.rk > top) return;
        if (q && !(`${r.t} ${L.name}`.toLowerCase().includes(q))) return;
        rows.push({ ls: slug, lg: L.name, size: L.size, v, ...r });
    }));
    rows.sort((a, b) => b.v - a.v || b.ppg - a.ppg || b.n - a.n);
    const total = rows.length; rows = rows.slice(offset, offset + limit).map(r => ({ ...r, next: worldNext(WORLD.leagues[r.ls], r.t) }));
    res.json({ cat, total, offset, rows });
});
// ----- hazır kuponlar -----
function worldPool(hours) {
    const now = Date.now(), pool = [];
    Object.entries(WORLD.leagues).forEach(([slug, L]) => (L.up || []).forEach(u => {
        const t = new Date(u.t).getTime(); if (t < now - 3600e3 || t > now + hours * 3600e3) return;
        const c = [['MS 1', u.ms1, 'x12', u.h], ['MS 2', u.ms2, 'x12', u.a], ['ÇŞ 1X', u.dc1X, 'other', u.h + ' ya da beraberlik'], ['ÇŞ X2', u.dcX2, 'other', u.a + ' ya da beraberlik'], ['1.5 Üst', u.o15, 'two', 'Üst']];
        let best = null; c.forEach(([label, p, kind, pick]) => { if (p == null) return; const odd = idealOdd(p, kind, false); if (odd >= 1.12 && (!best || p > best.p)) best = { label, p, odd, pick }; });
        if (best) pool.push({ lg: L.name, slug, id: u.id, t: u.t, m: `${u.h} - ${u.a}`, h: u.h, a: u.a, ...best });
    }));
    return pool;
}
function worldBuild(pool, target) {
    const legs = []; let odd = 1, prob = 1;
    for (const x of pool.slice().sort((a, b) => b.p - a.p)) { if (odd >= target || legs.length >= 90) break; if (odd * x.odd > target * 1.6) continue; legs.push(x); odd *= x.odd; prob *= x.p / 100; }   // hedefi çok aşacak büyük oranlı maçı atla
    return { legs, odd: +odd.toFixed(1), prob, reached: odd >= target };
}
const worldTier = (name, target, b) => ({ name, target, n: b.legs.length, odd: b.odd, prob: b.legs.length ? b.prob : null, probPct: b.legs.length ? +(b.prob * 100).toFixed(b.prob < 0.01 ? 3 : 1) : null, tries: b.legs.length && b.prob > 0 ? Math.round(1 / b.prob) : null, reached: b.reached, legs: b.legs });
const worldOdd = (p, kind) => +Math.max(1.01, 1 / (Math.min(99, Math.max(1, p)) / 100 * (1 + ODD_MARGIN[kind]))).toFixed(2);   // alt sınırsız: çok favori maçların gerçek oranı 1.05 civarıdır
app.get('/api/world/coupons', (req, res) => {
    const hours = Math.min(168, Math.max(6, parseInt(req.query.hours) || 72)), target = Math.max(2, Math.min(100000, parseFloat(req.query.target) || 1000)), pool = worldPool(hours);
    const tiers = [...new Set([10, 50, 100, 500, 1000, target])].sort((a, b) => a - b).map(t => worldTier(`${t}x hedefli (en olası maçlar)`, t, worldBuild(pool, t)));
    // temalı kuponlar: hiç kaybetmemiş (tüm maçlarını kazanmış) takımlar ve galibiyet serisindekiler: takımın kendi galibiyeti
    const now = Date.now();
    const themed = (name, pred) => { const legs = [];
        Object.entries(WORLD.leagues).forEach(([slug, L]) => L.rows.filter(pred).forEach(r => { const u = (L.up || []).filter(x => (x.h === r.t || x.a === r.t) && new Date(x.t).getTime() > now - 3600e3 && new Date(x.t).getTime() < now + hours * 3600e3).sort((a, b) => new Date(a.t) - new Date(b.t))[0]; if (!u) return;
            const home = u.h === r.t, p = home ? u.ms1 : u.ms2; if (p == null || p < 55) return; legs.push({ lg: L.name, slug, id: u.id, t: u.t, m: `${u.h} - ${u.a}`, label: home ? 'MS 1' : 'MS 2', pick: r.t, p, odd: worldOdd(p, 'x12'), note: `${r.w}/${r.n} galibiyet` }); }));
        legs.sort((a, b) => b.p - a.p); let odd = 1, prob = 1; legs.forEach(l => { odd *= l.odd; prob *= l.p / 100; });
        return worldTier(name, null, { legs, odd: +odd.toFixed(1), prob, reached: true }); };
    res.json({ generated: new Date().toISOString(), hours, poolSize: pool.length, leaguesOk: Object.keys(WORLD.leagues).length, updatedAt: WORLD.updatedAt,
        themed: [themed('Kusursuz takımlar: bütün maçlarını kazananlar, kendi galibiyetleri', r => r.n >= 4 && r.w === r.n), themed('Galibiyet serisi 6+ olan takımlar', r => r.st.win >= 6 && r.w !== r.n)], tiers });
});


// ========== ALT LİGLER (ESPN keşfi) + AKILLI KUPON (/api/combo) ==========
// /api/altleagues: sezonu süren alt lig, kupa ve U21/gençlik liglerini ESPN'den bulur (ilk seferde yavaş, sonra 12 saat önbellekte).
// /api/combo: hedef toplam orana ulaşan, ortak tutma ihtimali en yüksek kombinasyonları kurar (garanti yoktur).
const ALT_COUNTRY = { eng: ['İngiltere', '🏴󠁧󠁢󠁥󠁮󠁧󠁿'], sco: ['İskoçya', '🏴󠁧󠁢󠁳󠁣󠁴󠁿'], wal: ['Galler', '🏴󠁧󠁢󠁷󠁬󠁳󠁿'], esp: ['İspanya', '🇪🇸'], ger: ['Almanya', '🇩🇪'], ita: ['İtalya', '🇮🇹'], fra: ['Fransa', '🇫🇷'], ned: ['Hollanda', '🇳🇱'], por: ['Portekiz', '🇵🇹'], tur: ['Türkiye', '🇹🇷'], bel: ['Belçika', '🇧🇪'], nor: ['Norveç', '🇳🇴'], swe: ['İsveç', '🇸🇪'], den: ['Danimarka', '🇩🇰'],
    aut: ['Avusturya', '🇦🇹'], sui: ['İsviçre', '🇨🇭'], gre: ['Yunanistan', '🇬🇷'], rus: ['Rusya', '🇷🇺'], ukr: ['Ukrayna', '🇺🇦'], pol: ['Polonya', '🇵🇱'], cze: ['Çekya', '🇨🇿'], rou: ['Romanya', '🇷🇴'], hun: ['Macaristan', '🇭🇺'], cro: ['Hırvatistan', '🇭🇷'], srb: ['Sırbistan', '🇷🇸'], isr: ['İsrail', '🇮🇱'], usa: ['ABD', '🇺🇸'], mex: ['Meksika', '🇲🇽'], bra: ['Brezilya', '🇧🇷'], arg: ['Arjantin', '🇦🇷'], col: ['Kolombiya', '🇨🇴'], chi: ['Şili', '🇨🇱'], uru: ['Uruguay', '🇺🇾'], jpn: ['Japonya', '🇯🇵'], kor: ['G. Kore', '🇰🇷'], chn: ['Çin', '🇨🇳'], aus: ['Avustralya', '🇦🇺'], sau: ['S. Arabistan', '🇸🇦'], egy: ['Mısır', '🇪🇬'], rsa: ['G. Afrika', '🇿🇦'] };
const ALT_SKIP = /(\.w\.|\.w$|^fifa\.|^uefa\.|^afc\.|^caf\.|^concacaf\.|^conmebol\.|^ofc\.|friendl|olympic|^club\.)/i;
const ALT_YOUTH = /(u-?(17|18|19|20|21|23)\b|youth|reserve|academy|premier league 2|primavera|juniors?|\bu\d{2}\b)/i, ALT_CUP = /(\bcup\b|copa|pokal|coupe|coppa|taça|taca|trophy|shield|super ?(cup|copa|coppa)|league cup|charity)/i;
async function altProbe(slug) {
    const h = await espnGet(`/site/v2/sports/soccer/${slug}/scoreboard`), L = (h.leagues && h.leagues[0]) || {}, se = L.season || {}, now = Date.now();
    const start = new Date(se.startDate || 0).getTime(), end = new Date(se.endDate || 0).getTime();
    if (end && end < now - 7 * DAY) return null; if (start && start > now + 30 * DAY) return null;      // sezonu bitmiş ya da çok uzakta
    const name = L.name || slug; if (/women|femin|femen|frauen|femenil/i.test(name)) return null;
    const pre = slug.split('.')[0], [country, flag] = ALT_COUNTRY[pre] || ['Dünya', '🌱'];
    const group = ALT_YOUTH.test(name) || ALT_YOUTH.test(slug) ? 'U21 / Gençlik' : ALT_CUP.test(name) ? 'Kupalar' : 'Alt ligler';
    return { code: slug, country, name, flag, group };
}
let altPromise = null;
async function altRefresh() {
    const slugs = (await espnAllSlugs()).filter(s => !ALT_SKIP.test(s) && !LEAGUE_CODES.includes(s));
    const out = []; let idx = 0;
    const worker = async () => { while (idx < slugs.length) { const s = slugs[idx++]; try { const r = await altProbe(s); if (r) out.push(r); } catch (e) {} await new Promise(r => setTimeout(r, 80)); } };
    await Promise.all([worker(), worker(), worker(), worker()]);
    if (!out.length) throw new Error('ESPN lig listesi alınamadı. Biraz sonra tekrar dene.');
    const order = { 'Alt ligler': 0, 'Kupalar': 1, 'U21 / Gençlik': 2 };
    out.sort((a, b) => order[a.group] - order[b.group] || a.country.localeCompare(b.country, 'tr') || a.name.localeCompare(b.name));
    ALT.leagues = out; ALT.updatedAt = Date.now(); out.forEach(l => ALT_SET.add(l.code));
    try { fs.writeFileSync(ALT_FILE, JSON.stringify(ALT)); } catch (e) {}
}
// ===================== BOT TAHMİN: tahmin kaydı + sonuçlandırma + haftalık rapor =====================
// Bot her turda (lazy + saatlik) ana liglerin ve dünya liglerinin yaklaşan maçlarını kaydeder, maç bitince sonucu işler.
// Not: Render ücretsiz diskinde dosya yeniden başlatmada silinir -> DATA_DIR (kalıcı disk) veya /api/bot/export ile yedek alın.
const BOT_FILE = path.join(process.env.DATA_DIR || __dirname, 'bot-tahminler.json');
const BOT_KEY = process.env.BOT_KEY || '';
const BOT_KEEP_DAYS = parseInt(process.env.BOT_KEEP_DAYS) || 180;
const BOT_FREEZE_MS = 15 * 60e3, BOT_AHEAD_MS = 7 * DAY;
const BOT = new Map(), BSTATE = { running: false, lastSnap: 0, lastSettle: 0, lastErr: '', added: 0, updated: 0, settled: 0 };
try { const d = JSON.parse(fs.readFileSync(BOT_FILE, 'utf8')); (d.records || []).forEach(r => r && r.k && BOT.set(r.k, r)); } catch (e) {}
let botSaveT = null;
function botSave() {
    if (botSaveT) return;
    botSaveT = setTimeout(() => { botSaveT = null; try { const tmp = BOT_FILE + '.tmp'; fs.writeFileSync(tmp, JSON.stringify({ v: 1, savedAt: Date.now(), records: [...BOT.values()] })); fs.renameSync(tmp, BOT_FILE); } catch (e) { BSTATE.lastErr = 'kayıt: ' + e.message; } }, 500);
}
const BOT_TYPES = { ms1: ['MS 1', 'r'], msX: ['MS X', 'r'], ms2: ['MS 2', 'r'], dc1X: ['Çifte Şans 1X', 'r'], dc12: ['Çifte Şans 12', 'r'], dcX2: ['Çifte Şans X2', 'r'],
    o15: ['1.5 Üst', 'g'], u15: ['1.5 Alt', 'g'], o25: ['2.5 Üst', 'g'], u25: ['2.5 Alt', 'g'], o35: ['3.5 Üst', 'g'], u35: ['3.5 Alt', 'g'], kg: ['KG Var', 'k'], kgy: ['KG Yok', 'k'] };
function betHit(type, h, a) {
    switch (type) {
        case 'ms1': return h > a; case 'msX': return h === a; case 'ms2': return a > h;
        case 'dc1X': return h >= a; case 'dc12': return h !== a; case 'dcX2': return a >= h;
        case 'o15': return h + a >= 2; case 'u15': return h + a < 2; case 'o25': return h + a >= 3; case 'u25': return h + a < 3;
        case 'o35': return h + a >= 4; case 'u35': return h + a < 4; case 'kg': return h > 0 && a > 0; case 'kgy': return !(h > 0 && a > 0);
    }
    return null;
}
function botPicks(p) {
    const best = {};
    Object.keys(BOT_TYPES).forEach(k => { const v = p[k]; if (typeof v !== 'number' || v <= 0) return; const g = BOT_TYPES[k][1]; if (!best[g] || v > best[g][1]) best[g] = [k, Math.round(v)]; });
    return Object.values(best).sort((x, y) => y[1] - x[1]);
}
function botProbsFromPrediction(p) {
    return { ms1: p.ms1, msX: p.msX, ms2: p.ms2, dc1X: p.doubleChance1X, dc12: p.doubleChance12, dcX2: p.doubleChanceX2, o15: p.over15, u15: p.under15, o25: p.over25, u25: p.under25, o35: p.over35, u35: p.under35, kg: p.kgVar, kgy: p.kgYok };
}
function botUpsert(lg, ln, id, h, a, t, probs) {
    const kick = new Date(t).getTime(), now = Date.now();
    if (!kick || kick - now < BOT_FREEZE_MS || kick - now > BOT_AHEAD_MS) return;
    Object.keys(probs).forEach(k => { if (typeof probs[k] !== 'number' || isNaN(probs[k])) delete probs[k]; else probs[k] = Math.round(probs[k]); });
    const pk = botPicks(probs); if (!pk.length) return;
    const k = lg + ':' + id, old = BOT.get(k);
    if (old && old.st !== 'open') return;
    if (old) { old.p = probs; old.pk = pk; old.t = new Date(t).toISOString(); old.upd = now; old.h = h; old.a = a; BSTATE.updated++; }
    else { BOT.set(k, { k, lg, ln, id: String(id), h, a, t: new Date(t).toISOString(), p: probs, pk, at: now, upd: now, st: 'open' }); BSTATE.added++; }
}
async function botSnapshot() {
    // dünya ligleri: tarama eskiyse yenile (arka planda; bu turda eldeki veriyle devam)
    try { if (!WORLD.updatedAt || Date.now() - WORLD.updatedAt > 3 * 3600e3) worldScan(false); } catch (e) {}
    for (const code of LEAGUE_CODES) {
        try {
            const an = await analyzedLeague(code);
            const ln = (an.competition && an.competition.name) || (IDEAL_LEAGUES[code] && IDEAL_LEAGUES[code][0]) || code;
            (an.matches || []).forEach(m => { if (m.prediction && (m.status === 'TIMED' || m.status === 'SCHEDULED')) botUpsert(code, ln, m.id, m.homeTeam.shortName, m.awayTeam.shortName, m.utcDate, botProbsFromPrediction(m.prediction)); });
        } catch (e) { BSTATE.lastErr = code + ': ' + e.message; }
    }
    Object.keys(WORLD.leagues || {}).forEach(slug => {
        const L = WORLD.leagues[slug];
        (L.up || []).forEach(u => botUpsert(slug, L.name || slug, u.id, u.h, u.a, u.t, { ms1: u.ms1, msX: u.msX, ms2: u.ms2, dc1X: u.dc1X, dc12: u.dc12 != null ? u.dc12 : (u.ms1 != null ? u.ms1 + u.ms2 : undefined), dcX2: u.dcX2, o15: u.o15, u15: u.o15 != null ? 100 - u.o15 : undefined, o25: u.o25, u25: u.o25 != null ? 100 - u.o25 : undefined, o35: u.o35, u35: u.o35 != null ? 100 - u.o35 : undefined, kg: u.kg, kgy: u.kg != null ? 100 - u.kg : undefined }));
    });
    BSTATE.lastSnap = Date.now();
}
async function botSettle() {
    const now = Date.now(), due = [...BOT.values()].filter(r => r.st === 'open' && new Date(r.t).getTime() < now - 2 * 3600e3);
    const byLg = new Map(); due.forEach(r => { if (!byLg.has(r.lg)) byLg.set(r.lg, []); byLg.get(r.lg).push(r); });
    for (const [lg, rs] of byLg) {
        let ms = null;
        try { const d = LEAGUE_CODES.includes(lg) ? await leagueMatches(lg) : (isEspn(lg) || lg.includes('.') ? await espnMatches(lg) : null); ms = d && d.matches; } catch (e) { BSTATE.lastErr = lg + ': ' + e.message; }
        for (const r of rs) {
            const m = ms && ms.find(x => String(x.id) === r.id), ageD = (now - new Date(r.t).getTime()) / DAY;
            const ft = m && m.score && m.score.fullTime;
            if (m && m.status === 'FINISHED' && ft && ft.home != null && ft.away != null) {
                r.res = { h: ft.home, a: ft.away }; r.hit = {};
                Object.keys(r.p).forEach(k => { r.hit[k] = betHit(k, ft.home, ft.away); }); r.st = 'done'; r.done = now; BSTATE.settled++;
            } else if (m && ['POSTPONED', 'CANCELLED', 'SUSPENDED'].includes(m.status) && ageD > 1) { r.st = 'void'; r.done = now; }
            else if (ageD > 5) { r.st = 'void'; r.done = now; }
        }
    }
    const cut = now - BOT_KEEP_DAYS * DAY; for (const [k, r] of BOT) if (new Date(r.t).getTime() < cut) BOT.delete(k);
    BSTATE.lastSettle = Date.now();
}
async function botRun(force) {
    if (BSTATE.running) return false;
    if (!force && BSTATE.lastSnap && Date.now() - BSTATE.lastSnap < 30 * 60e3) return false;
    BSTATE.running = true; BSTATE.added = 0; BSTATE.updated = 0; BSTATE.settled = 0;
    try { await botSnapshot(); await botSettle(); } catch (e) { BSTATE.lastErr = e.message; }
    BSTATE.running = false; botSave(); return true;
}
// Haftalar: Pazartesi 00:00 (İstanbul, UTC+3) – Pazar
const botWeekStart = ms => { const t = ms + 3 * 3600e3, d = new Date(t); const dow = (d.getUTCDay() + 6) % 7; return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - dow) - 3 * 3600e3; };
function botAgg(rs) {
    const n = rs.length; if (!n) return { n: 0 };
    let hit = 0, pr = 0, all = 0, allHit = 0; const bands = {}, types = {}, lgs = {};
    const band = p => p >= 90 ? '90+' : p >= 80 ? '80-89' : p >= 70 ? '70-79' : p >= 60 ? '60-69' : '50-59';
    rs.forEach(r => {
        const [pt, pp] = r.pk[0], ok = !!(r.hit && r.hit[pt]);
        hit += ok; pr += pp;
        const b = bands[band(pp)] = bands[band(pp)] || { n: 0, hit: 0, pr: 0 }; b.n++; b.hit += ok; b.pr += pp;
        const l = lgs[r.ln] = lgs[r.ln] || { n: 0, hit: 0 }; l.n++; l.hit += ok;
        r.pk.forEach(([t, p]) => { const o = !!(r.hit && r.hit[t]); all++; allHit += o; const y = types[t] = types[t] || { n: 0, hit: 0, pr: 0 }; y.n++; y.hit += o; y.pr += p; });
    });
    return { n, hit, rate: +(hit / n * 100).toFixed(1), avgPred: +(pr / n).toFixed(1), allN: all, allRate: all ? +(allHit / all * 100).toFixed(1) : 0, bands, types, lgs };
}
function botReport() {
    const done = [...BOT.values()].filter(r => r.st === 'done' && r.hit && r.pk && r.pk.length);
    const wk = new Map(); done.forEach(r => { const s = botWeekStart(new Date(r.t).getTime()); if (!wk.has(s)) wk.set(s, []); wk.get(s).push(r); });
    const weeks = [...wk.entries()].sort((a, b) => b[0] - a[0]).slice(0, 12).map(([s, rs]) => ({ start: new Date(s).toISOString(), end: new Date(s + 7 * DAY - 1).toISOString(), ...botAgg(rs) }));
    return { total: botAgg(done), weeks, open: [...BOT.values()].filter(r => r.st === 'open').length };
}
const botPub = r => ({ k: r.k, lg: r.lg, ln: r.ln, id: r.id, h: r.h, a: r.a, t: r.t, p: r.p, pk: r.pk, st: r.st, res: r.res, hit: r.hit, at: r.at, upd: r.upd });
app.get('/api/bot/predictions', (req, res) => {
    botRun(false).catch(() => {});
    const now = Date.now(), list = [...BOT.values()].filter(r => r.st === 'open' && new Date(r.t).getTime() > now - 3 * 3600e3).sort((a, b) => new Date(a.t) - new Date(b.t)).map(botPub);
    res.json({ updatedAt: BSTATE.lastSnap, running: BSTATE.running, count: list.length, predictions: list });
});
app.get('/api/bot/history', (req, res) => {
    const days = Math.min(+req.query.days || 14, BOT_KEEP_DAYS), cut = Date.now() - days * DAY;
    const list = [...BOT.values()].filter(r => r.st !== 'open' && new Date(r.t).getTime() > cut).sort((a, b) => new Date(b.t) - new Date(a.t)).map(botPub);
    res.json({ count: list.length, predictions: list });
});
app.get('/api/bot/report', (req, res) => res.json(botReport()));
app.get('/api/bot/status', (req, res) => res.json({ ...BSTATE, total: BOT.size, persistent: !!process.env.DATA_DIR, file: path.basename(BOT_FILE) }));
app.post('/api/bot/run', (req, res) => { botRun(true).catch(() => {}); res.json({ started: !BSTATE.running }); });
app.get('/api/bot/export', (req, res) => { res.setHeader('Content-Disposition', 'attachment; filename="bot-tahminler.json"'); res.json({ v: 1, savedAt: Date.now(), records: [...BOT.values()] }); });
app.post('/api/bot/import', express.json({ limit: '20mb' }), (req, res) => {
    if (!BOT_KEY || req.get('x-bot-key') !== BOT_KEY) return res.status(403).json({ error: 'BOT_KEY gerekli' });
    const rs = (req.body && req.body.records) || []; let n = 0;
    rs.forEach(r => { if (r && typeof r.k === 'string' && r.k.length < 100 && r.t && Array.isArray(r.pk) && !BOT.has(r.k)) { BOT.set(r.k, r); n++; } });
    botSave(); res.json({ imported: n });
});
setInterval(() => botRun(true).catch(() => {}), 60 * 60e3).unref();
setTimeout(() => botRun(false).catch(() => {}), 20e3).unref();

// ===================== GOL TESTİ: sezon içi walk-forward, "iki golcü takım karşılaşınca" modeli nasıl şaşıyor =====================
// Sadece bu sezonun maçları. Her gün, o günden ÖNCE bitmiş maçlarla tahmin edilir; sonra gerçek skorla karşılaştırılır.
// Kullanım: /api/gol-testi            -> ana ligler toplamı (HTML tablo)
//           /api/gol-testi?lig=tur.1  -> tek lig (kod veya dünya slug'ı)   &json=1 -> ham JSON
async function golTest(codes) {
    const seg = {}, add = (k, o) => { const s = seg[k] || (seg[k] = { n: 0, g: 0, o15p: 0, o15: 0, o25p: 0, o25: 0, kgp: 0, kg: 0, u2: 0 }); s.n++; s.g += o.tot; s.o15p += o.p.over15; s.o15 += o.tot >= 2; s.o25p += o.p.over25; s.o25 += o.tot >= 3; s.kgp += o.p.kgVar; s.kg += o.h > 0 && o.a > 0; s.u2 += o.tot <= 1; };
    for (const code of codes) {
        let ms; try { const d = LEAGUE_CODES.includes(code) ? await leagueMatches(code) : await espnMatches(code); ms = (d.matches || []).filter(seasonDone).sort((a, b) => new Date(a.utcDate) - new Date(b.utcDate)); } catch (e) { continue; }
        if (ms.length < 40) continue;
        const days = new Map(); ms.forEach(m => { const k = m.utcDate.slice(0, 10); if (!days.has(k)) days.set(k, []); days.get(k).push(m); });
        let before = [];
        for (const [day, todays] of days) {
            if (before.length >= 40) {
                const league = buildTeamStats(before, day + 'T00:00:00Z', null), ts = league.teams, atts = Object.values(ts).filter(x => (x.hN + x.aN) >= 5).map(x => x.att || 1).sort((a, b) => a - b);
                if (atts.length >= 8) {
                    const lo = atts[Math.floor(atts.length / 3)], hi = atts[Math.floor(atts.length * 2 / 3)], defs = Object.values(ts).filter(x => (x.hN + x.aN) >= 5).map(x => x.def || 1).sort((a, b) => a - b), dhi = defs[Math.floor(defs.length * 2 / 3)], dlo = defs[Math.floor(defs.length / 3)];
                    const cls = x => (x.att || 1) >= hi ? 'Y' : (x.att || 1) <= lo ? 'D' : 'O';       // hücum: Yüksek / Orta / Düşük
                    for (const m of todays) {
                        const H = ts[m.homeTeam.shortName], A = ts[m.awayTeam.shortName]; if (!H || !A || (H.hN + H.aN) < 5 || (A.hN + A.aN) < 5) continue;
                        let p; try { p = predictMatch(m.homeTeam.shortName, m.awayTeam.shortName, league, H, A, {}, []); } catch (e) { continue; }
                        const h = m.score.fullTime.home, a = m.score.fullTime.away, o = { p, h, a, tot: h + a };
                        const ch = cls(H), ca = cls(A), key = [ch, ca].sort().join('');
                        add('Tümü', o);
                        add('Hücum: ' + ({ YY: 'iki golcü takım', OY: 'golcü + orta', DY: 'golcü + zayıf hücum', OO: 'iki orta', DO: 'orta + zayıf', DD: 'iki zayıf hücum' }[key] || key), o);
                        const sav = x => (x.def || 1) >= dhi ? 'K' : (x.def || 1) <= dlo ? 'S' : 'O';     // savunma: Kötü(çok yiyor) / Sağlam
                        if (key === 'YY') add(sav(H) === 'K' && sav(A) === 'K' ? 'İki golcü + ikisi de kötü savunma' : 'İki golcü ama en az biri sağlam savunmalı', o);
                    }
                }
            }
            before = before.concat(todays);
        }
    }
    return Object.entries(seg).map(([k, s]) => ({ seg: k, n: s.n, ortGol: +(s.g / s.n).toFixed(2), o15: [+(s.o15p / s.n).toFixed(1), +(s.o15 / s.n * 100).toFixed(1)], o25: [+(s.o25p / s.n).toFixed(1), +(s.o25 / s.n * 100).toFixed(1)], kg: [+(s.kgp / s.n).toFixed(1), +(s.kg / s.n * 100).toFixed(1)], az: +(s.u2 / s.n * 100).toFixed(1) }));
}
app.get('/api/gol-testi', async (req, res) => {
    try {
        const codes = req.query.lig ? [String(req.query.lig).replace(/[^\w.\-]/g, '')] : LEAGUE_CODES.filter(c => !c.startsWith('uefa'));
        const rows = await golTest(codes);
        if (req.query.json) return res.json({ ligler: codes, rows });
        const f = x => `${x[0]}% → <b>${x[1]}%</b>`;
        res.send(`<meta charset="utf-8"><body style="font-family:sans-serif;background:#111;color:#eee;padding:16px"><h3>Gol testi (sezon içi walk-forward) · ${codes.join(', ')}</h3><p>Her hücre: <i>modelin tahmini → gerçekleşen</i>. Gerçekleşen tahminin çok altındaysa model o grupta fazla iddialı.</p><table border=1 cellpadding=6 style="border-collapse:collapse"><tr><th>Grup</th><th>Maç</th><th>Ort. gol</th><th>1.5 Üst</th><th>2.5 Üst</th><th>KG Var</th><th>≤1 gol</th></tr>${rows.map(r => `<tr><td>${r.seg}</td><td>${r.n}</td><td>${r.ortGol}</td><td>${f(r.o15)}</td><td>${f(r.o25)}</td><td>${f(r.kg)}</td><td>${r.az}%</td></tr>`).join('')}</table>`);
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// ===================== TAKIM KALIPLARI: "her maç 2 gol attı", "İY'de hep gol attı", "2Y'de hep gol attı" =====================
// Bir takımın son N bitmiş maçında (iç saha/deplasman fark etmeksizin) gol kalıpları. İY verisi yoksa o alanlar null döner.
function teamPatterns(finished, team, n) {
    const mine = finished.filter(m => m.homeTeam.shortName === team || m.awayTeam.shortName === team).slice(-n);
    const rows = mine.map(m => {
        const home = m.homeTeam.shortName === team, ft = m.score.fullTime, ht = m.score.halfTime || {};
        const gf = home ? ft.home : ft.away, ga = home ? ft.away : ft.home, hf = home ? ht.home : ht.away, hg = home ? ht.away : ht.home;
        const has = hf != null && hg != null;
        return { gf, ga, h1: has ? hf : null, h2: has ? gf - hf : null, c1: has ? hg : null, c2: has ? ga - hg : null };
    });
    const cnt = (f, set) => { const r = rows.filter(set || (() => true)); return r.length ? { k: r.filter(f).length, n: r.length } : null; };
    const hasHT = x => x.h1 != null;
    return { team, n: rows.length,
        attiGol: cnt(x => x.gf >= 1), atti2: cnt(x => x.gf >= 2), atti3: cnt(x => x.gf >= 3), yemedi: cnt(x => x.ga === 0), golYedi: cnt(x => x.ga >= 1),
        iyGol: cnt(x => x.h1 >= 1, hasHT), ikinciYariGol: cnt(x => x.h2 >= 1, hasHT), ikiYariDaGol: cnt(x => x.h1 >= 1 && x.h2 >= 1, hasHT), iyYedi: cnt(x => x.c1 >= 1, hasHT), ikinciYariYedi: cnt(x => x.c2 >= 1, hasHT),
        son: rows.map(x => x.gf + '-' + x.ga + (x.h1 != null ? ' (İY ' + x.h1 + ')' : '')) };
}
app.get('/api/takim-kalip', async (req, res) => {
    try {
        const code = String(req.query.lig || 'tur.1').replace(/[^\w.\-]/g, ''), n = Math.min(Math.max(+req.query.n || 6, 3), 15);
        const d = LEAGUE_CODES.includes(code) ? await leagueMatches(code) : await espnMatches(code);
        const fin = (d.matches || []).filter(seasonDone).sort((a, b) => new Date(a.utcDate) - new Date(b.utcDate));
        const names = [...new Set(fin.flatMap(m => [m.homeTeam.shortName, m.awayTeam.shortName]))];
        const want = req.query.takim ? names.filter(t => t.toLowerCase().includes(String(req.query.takim).toLowerCase())) : names;
        const out = want.map(t => teamPatterns(fin, t, n)).filter(x => x.n >= Math.min(n, 3));
        res.json({ lig: code, n, takimlar: out.length, iyVerisiVar: fin.some(m => m.score.halfTime && m.score.halfTime.home != null), kalip: out });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/altleagues', async (req, res) => {
    try {
        if (!ALT.leagues.length || Date.now() - ALT.updatedAt > 12 * 3600e3) {
            if (!altPromise) altPromise = altRefresh().finally(() => { altPromise = null; });
            if (!ALT.leagues.length) await altPromise;          // eski liste varsa onu hemen ver, yenileme arka planda sürer
        }
        res.json({ leagues: ALT.leagues, updatedAt: ALT.updatedAt });
    } catch (error) { res.status(502).json({ error: error.message }); }
});
// ----- akıllı kupon -----
function comboPicks(leagues, M, nowMs, days) {
    const horizon = nowMs + days * 864e5, picks = [];
    leagues.forEach(L => (L.matches || []).forEach(m => {
        if (!m.prediction || (m.status !== 'TIMED' && m.status !== 'SCHEDULED')) return;
        const t = new Date(m.utcDate).getTime(); if (t < nowMs || t > horizon) return;
        const h = m.homeTeam.shortName, a = m.awayTeam.shortName, pk = idealPick(m.prediction, h, a, M); if (!pk) return;
        const [ln, lf] = IDEAL_LEAGUES[L.code] || [L.name || '', ''];
        picks.push({ matchId: m.id, matchName: `${h} - ${a}`, leagueCode: L.code, leagueName: ln, leagueFlag: lf, utcDate: m.utcDate, t, day: trDay(m.utcDate), betType: pk.k, betLabel: pk.label,
            pickName: pk.k === 'MS1' ? h : pk.k === 'MS2' ? a : pk.k.startsWith('OVER') ? 'Üst' : pk.k.startsWith('UNDER') ? 'Alt' : pk.label, prob: pk.prob, conf: pk.conf, odd: pk.odd, market: pk.market, reasons: idealReasons(pk, m.prediction, h, a) });
    }));
    return picks;
}
function comboSearch(pool, target, maxLegs) {
    const cand = pool.slice().sort((a, b) => b.conf - a.conf).slice(0, 18), lo = target * 0.9, hi = target * 1.35, found = [];
    const rec = (i, chosen, odd, prob) => {
        if (chosen.length && odd >= lo && odd <= hi) found.push({ legs: chosen.slice(), odd, prob });
        if (chosen.length >= maxLegs) return;
        for (let j = i; j < cand.length; j++) { if (odd * cand[j].odd > hi) continue; chosen.push(cand[j]); rec(j + 1, chosen, odd * cand[j].odd, prob * cand[j].prob / 100); chosen.pop(); }
    };
    rec(0, [], 1, 1);
    found.sort((a, b) => b.prob - a.prob || Math.abs(a.odd - target) - Math.abs(b.odd - target));
    const out = [];
    for (const f of found) {
        const ids = new Set(f.legs.map(l => l.matchId));
        if (out.every(o => { const common = o.legs.filter(l => ids.has(l.matchId)).length; return common / Math.max(o.legs.length, ids.size) < 0.7; })) out.push(f);
        if (out.length >= 3) break;
    }
    return out.map(o => ({ totalOdd: +o.odd.toFixed(2), nLegs: o.legs.length, jointModel: +(o.prob * 100).toFixed(1), legs: o.legs.slice().sort((a, b) => a.t - b.t).map(({ t, day, conf, ...l }) => l) }));
}
app.get('/api/combo', async (req, res) => {
    const period = req.query.period === 'week' ? 'week' : 'day', mode = req.query.mode === 'yuksek' ? 'yuksek' : 'dengeli';
    const target = Math.max(1.3, Math.min(200, parseFloat(req.query.target) || 2)), maxLegs = Math.max(1, Math.min(10, parseInt(req.query.maxLegs) || (period === 'day' ? 4 : 7)));
    try {
        res.json(await cached(`combo${period}${mode}${target}${maxLegs}`, 5 * 60e3, async () => {
            const rs = await Promise.allSettled(LEAGUE_CODES.map(analyzedLeague));
            if (rs.every(r => r.status === 'rejected')) throw new Error((rs[0].reason && rs[0].reason.message) || 'Veri alınamadı');
            const leagues = LEAGUE_CODES.map((code, i) => ({ code, matches: rs[i].status === 'fulfilled' ? rs[i].value.matches : [] }));
            const M = IDEAL_MODES[mode], now = Date.now(), picks = comboPicks(leagues, M, now, period === 'day' ? 4 : 7);
            const groups = period === 'week' ? [{ title: 'Önümüzdeki 7 gün', matchCount: picks.length, options: picks.length ? comboSearch(picks, target, maxLegs) : [] }]
                : [...new Set(picks.map(x => x.day))].sort().slice(0, 4).map(day => { const pool = picks.filter(x => x.day === day); return { day, matchCount: pool.length, options: comboSearch(pool, target, maxLegs) }; });
            return { period, mode, target, maxLegs, poolSize: picks.length, generated: new Date(now).toISOString(), groups };
        }));
    } catch (error) { res.status(502).json({ error: error.message }); }
});


// ---------- Telegram (yalnızca TELEGRAM_ENABLED=true ise; herkese açık sitede kapalı kalır) ----------
const tgOff = res => res.status(403).json({ success: false, ok: false, disabled: true, error: 'Telegram bu sunucuda kapalı.' });

app.post('/api/telegram/send', async (req, res) => {
    if (!TELEGRAM_ENABLED || !TELEGRAM_BOT_TOKEN) return tgOff(res);
    const message = typeof req.body.message === 'string' ? req.body.message.slice(0, 4000) : '';
    if (!message) return res.status(400).json({ success: false, error: 'Mesaj boş' });
    try {
        const response = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: TELEGRAM_CHAT_ID, text: message, parse_mode: 'HTML', disable_web_page_preview: true })
        });
        const data = await response.json();
        if (data.ok) res.json({ success: true }); else res.status(500).json({ success: false, error: data.description });
    } catch (error) { res.status(500).json({ success: false, error: error.message }); }
});

app.get('/api/telegram/test', async (req, res) => {
    if (!TELEGRAM_ENABLED || !TELEGRAM_BOT_TOKEN) return res.status(403).json({ success: false, ok: false, disabled: true, bulut: process.env.TELEGRAM_BOT_RENDER === 'true', error: 'Telegram bu sunucuda kapalı.' });
    try {
        const response = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getMe`);
        const data = await response.json();
        res.json({ ok: !!data.ok });   // bot bilgilerini dışarı vermiyoruz
    } catch (error) { res.status(500).json({ ok: false }); }
});

app.post('/api/check-results', async (req, res) => {
    const ids = Array.isArray(req.body.matchIds) ? req.body.matchIds.filter(Number.isInteger).slice(0, 100) : null;
    if (!ids) return res.status(400).json({ error: 'matchIds gerekli' });
    const results = {};
    const all = await Promise.allSettled(LEAGUE_CODES.map(leagueMatches));   // önbellekten okunur, API'yi yormaz
    if (all.every(x => x.status === 'rejected')) return res.status(502).json({ error: 'Veri kaynağına ulaşılamadı.' });
    all.forEach(x => {
        if (x.status !== 'fulfilled' || !x.value.matches) return;
        x.value.matches.forEach(m => {
            if (ids.includes(m.id)) results[m.id] = { status: m.status, homeScore: m.score.fullTime.home, awayScore: m.score.fullTime.away, winner: m.score.winner };
        });
    });
    res.json({ results });
});

// ---------- Sunucu tarafı kupon takibi (sayfa kapalıyken de Telegram'a haber verir) ----------
// Sayfa, kupondaki bahisleri /api/watch ile buraya bildirir. Sunucu maçları dakikada bir kontrol eder,
// bahis tutunca ya da yatınca Telegram'a yazar. Yalnızca TELEGRAM_ENABLED=true olan sunucuda çalışır.
const WATCH_FILE = path.join(__dirname, 'izlenen.json');
const escH = s => String(s == null ? '' : s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
let watchState = { legs: {}, done: {} };   // legs: anahtar -> bahis, done: anahtar -> 'won' | 'lost' (bildirildi)
try { const j = JSON.parse(fs.readFileSync(WATCH_FILE, 'utf8')); if (j && j.legs && j.done) watchState = j; } catch (e) {}
const saveWatch = () => { try { fs.writeFileSync(WATCH_FILE, JSON.stringify(watchState)); } catch (e) {} };

async function sendTelegram(text) {
    if (!TELEGRAM_ENABLED || !TELEGRAM_BOT_TOKEN) return false;
    try {
        const r = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: TELEGRAM_CHAT_ID, text: String(text).slice(0, 4000), parse_mode: 'HTML', disable_web_page_preview: true })
        });
        return !!(await r.json()).ok;
    } catch (e) { console.log('Telegram gönderilemedi:', e.message); return false; }
}

// index.html'deki betWon ile AYNI olmalı
function betWonSrv(type, hs, as) {
    const t = hs + as;
    switch (type) {
        case 'MS1': return hs > as; case 'MSX': return hs === as; case 'MS2': return as > hs;
        case 'DC1X': return hs >= as; case 'DC12': return hs !== as; case 'DCX2': return as >= hs;
        case 'OVER15': return t > 1.5; case 'UNDER15': return t < 1.5;
        case 'OVER25': return t > 2.5; case 'UNDER25': return t < 2.5;
        case 'OVER35': return t > 3.5; case 'UNDER35': return t < 3.5;
        case 'OVER45': return t > 4.5; case 'UNDER45': return t < 4.5;
        case 'KG': return hs > 0 && as > 0; case 'KG_YOK': return hs === 0 || as === 0;
        case 'HOME05': return hs > 0; case 'AWAY05': return as > 0;
    }
    const m = /^(MS1|MS2|DC1X|DCX2|DC12)_(O15|O25|U35|KG|KGYOK)$/.exec(type);
    if (!m) return false;
    const r = { MS1: hs > as, MS2: as > hs, DC1X: hs >= as, DCX2: as >= hs, DC12: hs !== as }[m[1]];
    const c = { O15: t > 1.5, O25: t > 2.5, U35: t < 3.5, KG: hs > 0 && as > 0, KGYOK: hs === 0 || as === 0 }[m[2]];
    return r && c;
}
// Maç bitmeden kesin tutmuş sayılan bahisler (gol sayısı çizgiyi geçti, iki takım da attı)
const instantWinSrv = (type, hs, as) => ['OVER15', 'OVER25', 'OVER35', 'OVER45', 'KG', 'HOME05', 'AWAY05'].includes(type) ? betWonSrv(type, hs, as) : false;

app.post('/api/watch', (req, res) => {
    if (!TELEGRAM_ENABLED || !TELEGRAM_BOT_TOKEN) return tgOff(res);
    const arr = Array.isArray(req.body.legs) ? req.body.legs.slice(0, 60) : null;
    if (!arr) return res.status(400).json({ success: false, error: 'legs gerekli' });
    const legs = {};
    arr.forEach(l => {
        if (!Number.isInteger(l.matchId) || typeof l.betType !== 'string') return;
        const key = l.matchId + ':' + l.betType;
        legs[key] = { matchId: l.matchId, betType: l.betType.slice(0, 20), matchName: String(l.matchName || '').slice(0, 80), betLabel: String(l.betLabel || '').slice(0, 40),
            pickName: String(l.pickName || '').slice(0, 40), odd: Number(l.odd) || 0, g: String(l.g || '').slice(0, 40), gOdd: Number(l.gOdd) || 0 };
        // Sayfa sonucu zaten biliyorsa tekrar bildirme
        if (l.rs === 'won' || l.rs === 'lost') watchState.done[key] = l.rs;
    });
    watchState.legs = legs;
    saveWatch();
    res.json({ success: true, count: Object.keys(legs).length });
});

let watching = false;
async function watchTick() {
    if (watching || !TELEGRAM_ENABLED || !TELEGRAM_BOT_TOKEN) return;
    const keys = Object.keys(watchState.legs);
    if (!keys.length) return;
    watching = true;
    try {
        const ids = new Set(keys.map(k => watchState.legs[k].matchId)), found = {};
        const all = await Promise.allSettled(LEAGUE_CODES.map(leagueMatches));
        all.forEach(x => { if (x.status === 'fulfilled' && x.value.matches) x.value.matches.forEach(m => { if (ids.has(m.id)) found[m.id] = m; }); });
        const now = Date.now(), wins = [], losses = [], pendingTotal = [];
        keys.forEach(k => {
            const l = watchState.legs[k], m = found[l.matchId];
            if (!m || watchState.done[k]) return;
            const ft = m.score && m.score.fullTime; if (!ft || ft.home == null || ft.away == null) return;
            const hs = ft.home, as = ft.away; let res = null, final = false;
            if (m.status === 'FINISHED') { res = betWonSrv(l.betType, hs, as) ? 'won' : 'lost'; final = true; }
            else if (isLiveStatus(m.status) && instantWinSrv(l.betType, hs, as)) res = 'won';
            if (!res) return;
            watchState.done[k] = res;
            if (now - new Date(m.utcDate).getTime() > 8 * 3600e3) return;   // eski maç için gürültü yapma
            (res === 'won' ? wins : losses).push({ l, hs, as, final });
        });
        // Bir kuponun tüm bahisleri tuttuysa büyük mesaj
        const groups = {};
        keys.forEach(k => { const l = watchState.legs[k]; if (l.g) (groups[l.g] = groups[l.g] || []).push(k); });
        const bigGroups = [];
        Object.keys(groups).forEach(g => {
            const gk = 'kupon:' + g;
            if (watchState.done[gk] || groups[g].length < 2) return;
            if (groups[g].every(k => watchState.done[k] === 'won')) { watchState.done[gk] = 'won'; if (wins.some(w => w.l.g === g)) bigGroups.push({ n: groups[g].length, odd: watchState.legs[groups[g][0]].gOdd }); }
        });
        saveWatch();
        for (const w of wins) await sendTelegram(`✅ <b>TUTTU!</b>\n${escH(w.l.matchName)}\n${escH(w.l.betLabel)} → ${escH(w.l.pickName)} (@${w.l.odd})\nSkor: ${w.hs}-${w.as} (${w.final ? 'maç sonu' : 'canlı'})`);
        for (const b of bigGroups) await sendTelegram(`🏆 <b>KUPON TUTTU!</b>\n${b.n} maçın hepsi tuttu${b.odd ? ' · Toplam oran ' + b.odd.toFixed(2) : ''}`);
        for (const x of losses) await sendTelegram(`❌ <b>Yattı</b>\n${escH(x.l.matchName)}\n${escH(x.l.betLabel)} → ${escH(x.l.pickName)} (@${x.l.odd})\nSkor: ${x.hs}-${x.as} (maç sonu)`);
        // Şişmeyi önle
        const dk = Object.keys(watchState.done); if (dk.length > 1000) { dk.slice(0, dk.length - 1000).forEach(k => delete watchState.done[k]); saveWatch(); }
    } catch (e) { console.log('Kupon takibi hatası:', e.message); }
    finally { watching = false; }
}
if (TELEGRAM_ENABLED && TELEGRAM_BOT_TOKEN) { setInterval(watchTick, 60e3); setTimeout(watchTick, 15e3); }

// Canlı (Betnano) bölümü ayrı projeye taşındı: canli-bot/ klasörü, ayrı çalışır.
// Veri tabanlı maç tahmini (gol, İY/2Y gol, sarı kart, korner) — oran kullanmaz
try { require('./tahmin')(app); } catch (e) { console.log('❌ Tahmin modülü yüklenemedi:', e.message); }
try { require('./apitest')(app); } catch (e) { console.log('❌ API testi yüklenemedi:', e.message); }
// Hazır kupon (bu sezon verisi, oransız) + resim + Telegram → /api/hazir-kupon.png
try { require('./logolar')(app); } catch (e) { console.log('❌ Logo modülü yüklenemedi:', e.message); }
try { require('./hazirkupon')(app); } catch (e) { console.log('❌ Hazır kupon modülü yüklenemedi:', e.message); }
// En garanti maçlar: ESPN'deki bütün liglerin favorileri, kendini her hafta test eder → /yeni#/garanti
try { require('./garanti')(app); } catch (e) { console.log('❌ En garanti modülü yüklenemedi:', e.message); }
// Kupon analizi: kullanıcının kendi kuponu (resim/metin/elle) → /yeni#/analiz
try { require('./kuponanaliz')(app); } catch (e) { console.log('❌ Kupon analizi modülü yüklenemedi:', e.message); }
try { require('./takip')(app); } catch (e) { console.log('❌ Takip modülü yüklenemedi:', e.message); }
try { require('./basketbol')(app); } catch (e) { console.log('❌ Basketbol modülü yüklenemedi:', e.message); }
try { require('./voleybol')(app); } catch (e) { console.log('❌ Voleybol modülü yüklenemedi:', e.message); }
try { require('./pazar')(app); } catch (e) { console.log('❌ Pazar modülü yüklenemedi:', e.message); }
// Hazır kupon yazıcısı + 1000 oran merdiveni (Bot Tahmin bahisleri, Betnano oranı) → ana sayfa ve "1000 Merdiven" sekmesi
try { require('./merdiven')(app); } catch (e) { console.log('❌ Merdiven modülü yüklenemedi:', e.message); }
// Liderler: 10 ana ligin ilk 3'ü (ana takımlar), haftalık lider kuponları, bu sezon düzeltmesi → "👑 Liderler" sekmesi ve Kuponlarım
try { require('./liderler')(app); } catch (e) { console.log('❌ Liderler modülü yüklenemedi:', e.message); }
try { require('./telegram-bot')(app); } catch (e) { console.log('❌ Telegram bot modülü yüklenemedi:', e.message); }
// Global Gol Avcısı: dünya liglerinde gol makinesi takımlar, lig liderleri, 7 günlük gol tahmini → "Global Gol Avcısı" sekmesi ve ana sayfa
try { require('./gol-avcisi')(app); } catch (e) { console.log('❌ Gol avcısı modülü yüklenemedi:', e.message); }
// Kuponlardaki altın "📊 İstatistik" penceresi: takımların bu sezon attığı/yediği gol, iç saha/deplasman, son 5 maç, bahsin şartı
try { require('./istatistik')(app); } catch (e) { console.log('❌ İstatistik modülü yüklenemedi:', e.message); }

app.listen(PORT, () => {
    console.log(`✅ Sunucu çalışıyor: http://localhost:${PORT}`);
    console.log(`🎯 Hazır kupon: http://localhost:${PORT}/yeni#/kupon/karma`);
    if (!APIFOOTBALL_KEY) console.log('ℹ️  APIFOOTBALL_KEY yok: sakat/cezalı listesi kapalı.');
    else console.log(RATINGS_ON ? `ℹ️  Sakat oyuncu rating'i açık (tur başına en fazla ${RATING_PER_RUN} istek, ${RATING_RESERVE} günlük hak ayrılır). Kapatmak için RATINGS=0.` : 'ℹ️  Sakat oyuncu rating\'i kapalı (RATINGS=0).');
    if (!ODDS_API_KEY) console.log('ℹ️  ODDS_API_KEY yok: "💰 Değerli" etiketi kapalı (gerçek oran gerekir).');
});
