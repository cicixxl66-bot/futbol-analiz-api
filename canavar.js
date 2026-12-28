// =====================================================================
//  CANAVAR TAKIMLAR — kendi liginin lideri, çok gol atan, açık oynanan ligdeki takımlar.
//  Süzgeç güncel sezonun skorlarından; hücum verisi (şut, isabetli şut, korner,
//  topla oynama) yalnız ESPN liglerinde, maç özetinden çekilir. Video izlenmez.
// =====================================================================
const ESIK = { mac: 10, gol: 2.2, fark: 1.2, golYz: 85, ligGol: 2.6 };
const uygun = (t, L) => !!(t.lider && t.n >= ESIK.mac && t.ort >= ESIK.gol && t.av / t.n >= ESIK.fark && t.golYz >= ESIK.golYz && L.golOrt >= ESIK.ligGol && L.kalite.seviye !== 'Düşük');

const K = new Map(), bekleyen = new Set(); let calisiyor = false, sonHata = '';     // "lig:maç" -> { takımId: [şut, isabetli, korner, topla oynama] }
const AD = ['totalShots', 'shotsOnTarget', 'wonCorners', 'possessionPct'];
async function cek(anahtar) {
    const [lig, id] = anahtar.split(':');
    const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/soccer/${lig}/summary?event=${id}`, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const o = {};
    for (const t of (await r.json()).boxscore?.teams || []) {
        const s = Object.fromEntries((t.statistics || []).map(x => [x.name, Number(x.displayValue)])), v = AD.map(a => Number.isFinite(s[a]) ? s[a] : null);
        if (v[0] > 0) o[t.team.id] = v;       // kaynak veri vermeyince 0 gönderiyor: yok sayılır
    }
    return o;
}
// Tek tek ve aralıklı ister. Kaynak geri çevirirse (403/429) uzun bekler; üst üste üçüncüde bırakır.
const ARA = 4000, CEZA = 10 * 6e4, uyu = ms => new Promise(r => setTimeout(r, ms).unref());
let dur = 0;
async function calistir() {
    if (calisiyor || Date.now() < dur) return; calisiyor = true; let red = 0;
    try {
        for (const a of bekleyen) {
            try { K.set(a, await cek(a)); bekleyen.delete(a); red = 0; sonHata = ''; }
            catch (e) {
                sonHata = e.message;
                if (/HTTP (403|429)/.test(e.message)) { if (++red >= 3) { dur = Date.now() + 6 * CEZA; break; } await uyu(CEZA); }
                else bekleyen.delete(a);
            }
            await uyu(ARA);
        }
    } finally { calisiyor = false; }
}
// Takımın bu sezonki maçlarından hücum ortalaması; eksik maçlar arka planda çekilir
function hucum(t, L) {
    if (!L || L.kaynak !== 'ESPN') return null;
    const tid = t.id.slice(t.lig.length + 1), sezon = L.mac.reduce((a, m) => !a || m[1] > a[1] ? m : a, null)?.[8];
    const mac = L.mac.filter(m => m[8] === sezon && (String(m[2]) === tid || String(m[3]) === tid)), top = [0, 0, 0, 0]; let n = 0, eksik = 0;
    for (const m of mac) {
        const a = `${t.lig}:${m[0]}`, k = K.get(a);
        if (!k) { eksik++; bekleyen.add(a); continue; }
        const v = k[tid]; if (!v || v.some(x => x == null)) continue; n++; v.forEach((x, i) => top[i] += x);
    }
    if (eksik) calistir();
    const o = i => n ? Math.round(10 * top[i] / n) / 10 : null;
    return { n, eksik, sut: o(0), isabet: o(1), korner: o(2), top: o(3), hata: eksik ? sonHata : '' };
}
module.exports = { ESIK, uygun, hucum };
