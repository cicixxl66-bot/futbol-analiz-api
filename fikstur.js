// =====================================================================
//  ORTAK FİKSTÜR — tüm bölümler (hazır kupon, maç tahmini, ana sayfa)
//  maç listesini buradan alır. Kaynak: ESPN (anahtarsız). 17 lig tek
//  seferde çekilir, 10 dakikada bir yenilenir; herkes aynı veriyi kullanır.
// =====================================================================
const LIG = {   // football-data.co.uk kodu → ESPN kısaltması, görünen ad
    T1: ['tur.1', 'Süper Lig'], E0: ['eng.1', 'Premier Lig'], E1: ['eng.2', 'Championship'], SP1: ['esp.1', 'La Liga'], SP2: ['esp.2', 'La Liga 2'],
    D1: ['ger.1', 'Bundesliga'], D2: ['ger.2', '2. Bundesliga'], I1: ['ita.1', 'Serie A'], I2: ['ita.2', 'Serie B'], F1: ['fra.1', 'Ligue 1'], F2: ['fra.2', 'Ligue 2'],
    N1: ['ned.1', 'Eredivisie'], P1: ['por.1', 'Liga Portugal'], SC0: ['sco.1', 'İskoç Premiership'], SC1: ['sco.2', 'İskoç Championship'], B1: ['bel.1', 'Belçika Pro Lig'], G1: ['gre.1', 'Yunanistan Süper Lig'],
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
async function yukle() {
    const tum = [];
    const sonuc = await Promise.allSettled(Object.entries(LIG).map(([kod, [slug, ad]]) => ligCek(kod, slug, ad)));
    sonuc.forEach(s => { if (s.status === 'fulfilled') tum.push(...s.value); });
    const hatali = sonuc.filter(s => s.status === 'rejected').length;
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
    durum: () => ({ son: F.son, mac: F.maclar.length, hata: F.hata }),
    LIG,
};
