// =====================================================================
//  CANAVAR TAKIMLAR — kendi liginin lideri, çok gol atan, açık oynanan ligdeki takımlar.
//  Süzgeç güncel sezonun skorlarından. Şut/korner verisi yok: ESPN maç özetini
//  canlı sunucuya vermiyor (HTTP 403, 28 Aralık 2026).
// =====================================================================
const ESIK = { mac: 10, gol: 2.2, fark: 1.2, golYz: 85, ligGol: 2.6 };
const uygun = (t, L) => !!(t.lider && t.n >= ESIK.mac && t.ort >= ESIK.gol && t.av / t.n >= ESIK.fark && t.golYz >= ESIK.golYz && L.golOrt >= ESIK.ligGol && L.kalite.seviye !== 'Düşük');

module.exports = { ESIK, uygun };
