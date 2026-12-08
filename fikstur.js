// =====================================================================
//  ORTAK FİKSTÜR — tüm bölümler (hazır kupon, maç tahmini, ana sayfa)
//  maç listesini buradan alır. Kaynak: ESPN (anahtarsız). 17 lig tek
//  seferde çekilir, 10 dakikada bir yenilenir; herkes aynı veriyi kullanır.
// =====================================================================
const LIG = {   // football-data.co.uk kodu → ESPN kısaltması, görünen ad
    T1: ['tur.1', 'Süper Lig'], E0: ['eng.1', 'Premier Lig'], E1: ['eng.2', 'Championship'], SP1: ['esp.1', 'La Liga'], SP2: ['esp.2', 'La Liga 2'],
    D1: ['ger.1', 'Bundesliga'], D2: ['ger.2', '2. Bundesliga'], I1: ['ita.1', 'Serie A'], I2: ['ita.2', 'Serie B'], F1: ['fra.1', 'Ligue 1'], F2: ['fra.2', 'Ligue 2'],
    N1: ['ned.1', 'Eredivisie'], P1: ['por.1', 'Liga Portugal'], SC0: ['sco.1', 'İskoç Premiership'], SC1: ['sco.2', 'İskoç Championship'], B1: ['bel.1', 'Belçika Pro Lig'], G1: ['gre.1', 'Yunanistan Süper Lig'],
    SC3: ['sco.4', 'İskoç League Two'], AUT: ['aut.1', 'Avusturya Bundesliga'], DNK: ['den.1', 'Danimarka Superliga'], NOR: ['nor.1', 'Norveç Eliteserien'],
};
const GUN = 7;               // bugünden itibaren kaç gün
const F = { maclar: [], son: 0, yukleniyor: null, hata: '' };

async function ligCek(kod, slug, ad) {
    const bas = Date.now() - 864e5, bit = Date.now() + GUN * 864e5;
    // ESPN tarih aralığı kabul etmiyor; ay ay çekilip süzülür (bu ay + gerekirse gelecek ay)
    const ay = t => { const d = new Date(t); return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };
    const aylar = [...new Set([ay(bas), ay(bit)])];
    const olaylar = [];
    for (const a of aylar) {
        const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/soccer/${slug}/scoreboard?dates=${a}&limit=500`, { signal: AbortSignal.timeout(20000) });
        if (!r.ok) throw new Error(slug + ' HTTP ' + r.status);
        const j = await r.json();
        for (const e of j.events || []) { const t = new Date(e.date).getTime(); if (t >= bas && t <= bit) olaylar.push(e); }
    }
    const out = [];
    for (const e of olaylar) {
        const c = e.competitions?.[0]; if (!c) continue;
        const H = c.competitors.find(x => x.homeAway === 'home'), A = c.competitors.find(x => x.homeAway === 'away');
        if (!H?.team || !A?.team) continue;
        const st = e.status?.type || {};
        const durum = st.state === 'in' ? (st.name === 'STATUS_HALFTIME' ? 'Halftime' : 'set') : st.state === 'post' ? 'finished' : 'notstarted';
        out.push({
            g: { id: 'e' + e.id, team1_name: H.team.displayName, team2_name: A.team.displayName, start_ts: Math.floor(new Date(e.date).getTime() / 1000),
                type: st.state === 'in' ? 1 : 0, info: { current_game_state: durum, current_game_time: String(parseInt(e.status?.displayClock, 10) || 0), score1: H.score ?? '0', score2: A.score ?? '0' } },
            c: { id: kod, name: ad },
        });
    }
    return out;
}
// Yedek kaynak: football-data.co.uk haftalık fikstür listesi (ESPN erişilemeyen ligler için)
function londraUtc(y, mo, d, hh, mm) {
    // İngiltere saatini UTC'ye çevir (yaz saati dahil)
    const tahmini = Date.UTC(y, mo - 1, d, hh, mm);
    const off = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', timeZoneName: 'shortOffset' }).formatToParts(new Date(tahmini)).find(p => p.type === 'timeZoneName')?.value || 'GMT';
    const m = off.match(/GMT([+-]\d+)?/); const saat = m && m[1] ? parseInt(m[1], 10) : 0;
    return tahmini - saat * 3600e3;
}
async function fdFikstur(kodlar) {
    const r = await fetch('https://www.football-data.co.uk/fixtures.csv', { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error('fixtures.csv HTTP ' + r.status);
    const satirlar = (await r.text()).replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
    const bas = satirlar.shift().split(','), i = k => bas.indexOf(k);
    const [iD, iT, iS, iH, iA] = ['Div', 'Date', 'Time', 'HomeTeam', 'AwayTeam'].map(i);
    const alt = Date.now() - 864e5, ust = Date.now() + GUN * 864e5, out = [];
    for (const l of satirlar) {
        const c = l.split(','), kod = c[iD];
        if (!kodlar.has(kod)) continue;
        const [d, mo, y] = (c[iT] || '').split('/').map(Number), [hh, mm] = (c[iS] || '15:00').split(':').map(Number);
        if (!y) continue;
        const t = londraUtc(y < 100 ? 2000 + y : y, mo, d, hh || 0, mm || 0);
        if (t < alt || t > ust) continue;
        const bitti = Date.now() > t + 2 * 3600e3;
        out.push({
            g: { id: 'f' + kod + '-' + y + mo + d + '-' + c[iH].replace(/\W+/g, '').toLowerCase(), team1_name: c[iH], team2_name: c[iA], start_ts: Math.floor(t / 1000), type: 0,
                info: { current_game_state: bitti ? 'finished' : 'notstarted', current_game_time: '0', score1: '0', score2: '0' } },
            c: { id: kod, name: LIG[kod][1] },
        });
    }
    return out;
}
// İkinci kaynak: kendi "Tüm Maçlar Canlı" servisimiz (Betnano fikstürü, 37 lig)
const CANLI_SITE = (process.env.TUM_MACLAR_SITE || 'https://tum-maclar-canli.onrender.com/').replace(/\/?$/, '/');
async function betnanoFikstur(kodlar) {
    const LIG_KOD = require('./tahmin')._test.LIG_KOD;
    const bitis = Date.now() + GUN * 864e5;
    const r = await fetch(`${CANLI_SITE}api/canli/maclar?mod=hepsi&bitis=${bitis}`, { signal: AbortSignal.timeout(70000) });
    if (!r.ok) throw new Error('Betnano servisi HTTP ' + r.status);
    const l = await r.json(), out = [];
    for (const m of Array.isArray(l) ? l : []) {
        const kod = LIG_KOD[m.ligId]; if (!kod || !kodlar.has(kod)) continue;
        out.push({
            g: { id: 'b' + m.id, team1_name: m.ev, team2_name: m.dep, start_ts: Math.floor(m.baslama / 1000), type: m.canli ? 1 : 0,
                info: { current_game_state: m.canli ? 'set1' : 'notstarted', current_game_time: String(m.dakika || 0), score1: String((m.skor || '0-0').split(/[-:]/)[0] || 0), score2: String((m.skor || '0-0').split(/[-:]/)[1] || 0) } },
            c: { id: kod, name: LIG[kod][1] },
        });
    }
    if (!out.length) throw new Error('Betnano servisinden maç gelmedi');
    return out;
}
async function yukle() {
    const tum = [];
    const giris = Object.entries(LIG);
    const sonuc = await Promise.allSettled(giris.map(([kod, [slug, ad]]) => ligCek(kod, slug, ad)));
    sonuc.forEach(s => { if (s.status === 'fulfilled') tum.push(...s.value); });
    const eksik = new Set(giris.filter((x, i) => sonuc[i].status === 'rejected').map(([kod]) => kod));
    let hatali = eksik.size;
    F.kaynak = 'ESPN';
    if (eksik.size) {
        try { const yedek = await betnanoFikstur(eksik); tum.push(...yedek); F.kaynak = hatali === giris.length ? 'Betnano (ESPN erişilemiyor)' : 'ESPN + Betnano'; hatali = 0; }
        catch (e) {
            console.log('Betnano fikstürü alınamadı:', e.message);
            try { const yedek = await fdFikstur(eksik); tum.push(...yedek); F.kaynak = hatali === giris.length ? 'football-data (ESPN erişilemiyor)' : 'ESPN + football-data'; hatali = 0; }
            catch (e2) { console.log('Yedek fikstür alınamadı:', e2.message); }
        }
    }
    F.hata = hatali ? `${hatali} lig alınamadı` : '';
    if (tum.length) { F.maclar = tum; F.son = Date.now(); }
}
function tazele() {
    if (!F.yukleniyor && Date.now() - F.son > 10 * 60e3) F.yukleniyor = yukle().catch(e => { F.hata = e.message; }).finally(() => { F.yukleniyor = null; });
    return F.yukleniyor || Promise.resolve();
}
tazele();
setInterval(tazele, 60e3);

module.exports = {
    tumMaclar: () => { tazele(); return F.maclar; },
    canliMi: g => g.type === 1 && g.info?.current_game_state !== 'finished',
    hazir: () => tazele(),
    durum: () => ({ son: F.son, mac: F.maclar.length, hata: F.hata, kaynak: F.kaynak }),
    LIG,
};
