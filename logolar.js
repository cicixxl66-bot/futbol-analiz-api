// Takım logoları: ESPN'in açık takım listesinden (anahtarsız). Ada göre eşleştirir, 24 saat önbellekler.
// Kullanım: <img src="/api/logo?ad=Kasımpaşa&lig=T1">  → logo yoksa baş harfli SVG rozet döner.
const LIG_ESPN = {
    T1: 'tur.1', E0: 'eng.1', E1: 'eng.2', SP1: 'esp.1', SP2: 'esp.2', D1: 'ger.1', D2: 'ger.2', I1: 'ita.1', I2: 'ita.2',
    F1: 'fra.1', F2: 'fra.2', N1: 'ned.1', P1: 'por.1', SC0: 'sco.1', SC1: 'sco.2', B1: 'bel.1', G1: 'gre.1',
    UCL: 'uefa.champions', UEL: 'uefa.europa', UECL: 'uefa.europa.conf', N2: 'ned.2', P2: 'por.2', T2: 'tur.2',
    AUT: 'aut.1', DEN: 'den.1', DNK: 'den.1', SC3: 'sco.4', NOR: 'nor.1', POL: 'pol.1', CYP: 'cyp.1', CZE: 'cze.1', SUI: 'sui.1', SWE: 'swe.1',
};
const L = { takim: {}, hepsi: [], son: 0, yukleniyor: null };

async function yukle() {
    const yeni = {}, hepsi = [];
    await Promise.all(Object.entries(LIG_ESPN).map(async ([kod, slug]) => {
        try {
            const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/soccer/${slug}/teams`, { signal: AbortSignal.timeout(20000) });
            const j = await r.json();
            const list = (j.sports?.[0]?.leagues?.[0]?.teams || []).map(x => x.team).filter(t => t?.logos?.[0]?.href)
                .map(t => ({ ad: t.displayName, kisa: t.shortDisplayName, kod3: t.abbreviation, logo: t.logos[0].href, renk: t.color ? '#' + t.color : null }));
            yeni[kod] = list; hepsi.push(...list);
        } catch (e) { /* lig yoksa geç */ }
    }));
    if (hepsi.length) { L.takim = yeni; L.hepsi = hepsi; L.son = Date.now(); }
}
function hazirla() {
    if (Date.now() - L.son > 24 * 3600e3 && !L.yukleniyor) L.yukleniyor = yukle().finally(() => { L.yukleniyor = null; });
    return L.son ? Promise.resolve() : L.yukleniyor;
}
const cache = new Map();
function bul(ad, lig) {
    const k = (lig || '') + '|' + ad; if (cache.has(k)) return cache.get(k);
    const { benzerlik } = require('./tahmin')._test;
    const ara = list => { let en = null, ep = 0; for (const t of list) { const p = Math.max(benzerlik(ad, t.ad), benzerlik(ad, t.kisa || '')); if (p > ep) { ep = p; en = t; } } return ep >= 0.5 ? en : null; };
    const t = (lig && L.takim[lig] && ara(L.takim[lig])) || ara(L.hepsi);
    if (L.son) cache.set(k, t);
    return t;
}
function rozet(ad) {
    const bas = String(ad || '?').replace(/\b(FC|SK|AFC|CF|SC|AC|FK)\b/g, '').trim().split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
    let h = 0; for (const c of String(ad)) h = (h * 31 + c.charCodeAt(0)) % 360;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="hsl(${h},45%,42%)"/><stop offset="1" stop-color="hsl(${h},50%,26%)"/></linearGradient></defs><path d="M32 3 L57 12 V32 C57 47 46 57 32 61 C18 57 7 47 7 32 V12 Z" fill="url(#g)" stroke="rgba(255,255,255,.35)" stroke-width="2"/><text x="32" y="40" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="20" fill="#fff">${bas.replace(/[<>&]/g, '')}</text></svg>`;
}

module.exports = function logoModul(app) {
    hazirla();
    app.get('/api/logo', async (req, res) => {
        const ad = String(req.query.ad || '').slice(0, 80), lig = String(req.query.lig || '').slice(0, 8);
        try { await hazirla(); } catch (e) {}
        const t = ad && bul(ad, lig);
        res.set('Cache-Control', 'public, max-age=86400');
        if (t) return res.redirect(302, t.logo.replace('/500/', '/500/'));
        res.type('image/svg+xml').send(rozet(ad));
    });
};
module.exports.bul = bul;
module.exports.hazirla = hazirla;
