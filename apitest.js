// API-Football erişim testi: anahtarı göstermeden plan, bu sezon erişimi ve uç noktaları kontrol eder.
// /api/apifootball/test  (10 dakika önbellekli; günlük 100 istek sınırını korumak için en fazla 6 istek atar)
const KEY = process.env.APIFOOTBALL_KEY || '';
let cache = null;
async function af(yol) {
    const r = await fetch('https://v3.football.api-sports.io/' + yol, { headers: { 'x-apisports-key': KEY }, signal: AbortSignal.timeout(20000) });
    const j = await r.json().catch(() => ({}));
    const hata = j.errors && (Array.isArray(j.errors) ? j.errors.length : Object.keys(j.errors).length) ? j.errors : null;
    return { http: r.status, hata, adet: j.results ?? null, cevap: j.response };
}
module.exports = function (app) {
    app.get('/api/apifootball/test', async (req, res) => {
        if (!KEY) return res.json({ anahtar: false });
        if (cache && Date.now() - cache.t < 10 * 60e3) return res.json(cache.v);
        const out = { anahtar: true };
        try {
            const s = await af('status');
            const a = s.cevap || {};
            out.durum = { hata: s.hata, plan: a.subscription?.plan, aktif: a.subscription?.active, bugunIstek: a.requests?.current, gunlukSinir: a.requests?.limit_day };
            const l = await af('leagues?id=203&current=true');
            const sez = l.cevap?.[0]?.seasons?.[0];
            out.superLigSezon = { hata: l.hata, sezon: sez?.year, kapsam: sez?.coverage };
            const yil = sez?.year || 2026;
            const f = await af(`fixtures?league=203&season=${yil}&next=2`);
            out.fikstur = { hata: f.hata, adet: f.adet, ornek: (f.cevap || []).map(x => `${x.teams?.home?.name} - ${x.teams?.away?.name} ${x.fixture?.date} hakem:${x.fixture?.referee}`) };
            const i = await af(`injuries?league=203&season=${yil}`);
            out.sakatlar = { hata: i.hata, adet: i.adet, ornek: (i.cevap || []).slice(-3).map(x => `${x.team?.name}: ${x.player?.name} (${x.player?.type} - ${x.player?.reason}) ${x.fixture?.date?.slice(0, 10)}`) };
            const takim = f.cevap?.[0]?.teams?.home?.id;
            if (takim) {
                const p = await af(`players?team=${takim}&season=${yil}`);
                out.oyuncular = { hata: p.hata, adet: p.adet, ornek: (p.cevap || []).slice(0, 4).map(x => { const st = x.statistics?.[0] || {}; return `${x.player?.name}: ${st.games?.position} ${st.games?.appearences} maç, ${st.games?.minutes} dk, reyting ${st.games?.rating}`; }) };
            }
            const son = await af(`fixtures?league=203&season=${yil}&last=1`);
            const sid = son.cevap?.[0]?.fixture?.id;
            if (sid) {
                const mp = await af(`fixtures/players?fixture=${sid}`);
                out.macOyuncuReyting = { hata: mp.hata, mac: `${son.cevap[0].teams.home.name} - ${son.cevap[0].teams.away.name}`, ornek: (mp.cevap?.[0]?.players || []).slice(0, 3).map(x => `${x.player.name}: ${x.statistics?.[0]?.games?.rating}`) };
            }
        } catch (e) { out.istisna = e.message; }
        cache = { t: Date.now(), v: out };
        res.json(out);
    });
};
