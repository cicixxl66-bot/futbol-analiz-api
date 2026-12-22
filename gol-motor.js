// =====================================================================
//  GLOBAL GOL AVCISI — analiz motoru (saf hesap; ağ ve dosya işi yok)
//  Girdi: gol-veri.js'in topladığı lig kayıtları. Çıktı: takım istatistikleri,
//  Gol Gücü Puanı (0-100), profiller, lig durumu, lig liderleri, önümüzdeki
//  maç tahminleri ve geçmişe dönük test.
//
//  Kurallar:
//   - Yalnız ligin güncel sezonu kullanılır; sezonlar karıştırılmaz.
//   - Eksik veri null kalır, sıfır sayılmaz (ör. ilk yarı skoru yoksa).
//   - Oynanmamış, ertelenen ve iptal edilen maçlar istatistiğe girmez.
//   - Az maçı olan takımın puanı sınırlanır; 5 maçtan azına puan verilmez.
//
//  Maç kaydı: [id, dakika(UTC epoch/60s), evId, depId, evGol, depGol, evİY, depİY, sezon, tür]
//    tür 0 = normal sezon, 1 = eleme / play-off (gole girer, puan tablosuna girmez)
//  Fikstür kaydı: [id, dakika, evId, depId, sezon, durum]   durum 1 = planlı, 2 = ertelendi
// =====================================================================
const G = require('./garanti')._test;
const DK = 6e4, GUN = 864e5;

const AY = {
    // Gol Gücü Puanı ağırlıkları (yüzde). GOL_AGIRLIK="25,20,15,15,10,10,5" ile ya da ekrandan değiştirilebilir.
    agirlik: { son5: 25, son10: 20, sezon: 15, mekan: 15, rakip: 10, istikrar: 10, ilkYari: 5 },
    ligPay: 0.4,            // karşılaştırma tabanı: %60 dünya ortalaması + %40 takımın kendi ligi
    dunya: { gol: 1.36, ev: 1.52, dep: 1.20, iy: 0.60, istikrar: 0.56 },
    sapma: { son5: 0.62, son10: 0.50, sezon: 0.42, mekan: 0.42, rakip: 0.38, istikrar: 0.14, ilkYari: 0.24 },
    minMac: 5,              // bundan az maçta puan yok
    tavan: [[8, 69], [10, 79]],   // 5-7 maç: en fazla 69, 8-9 maç: en fazla 79
    araGun: 16,             // iki maç arası bu kadar açıksa lig arada sayılır
    takimAra: 21,           // takım bu kadar gündür oynamadıysa "uzun ara"
    makine: 80,             // gol makinesi sınırı
};
if (process.env.GOL_AGIRLIK) { const o = agirlikOku(process.env.GOL_AGIRLIK); if (o) AY.agirlik = o; }
function agirlikOku(s) {
    const v = String(s || '').split(',').map(Number), k = ['son5', 'son10', 'sezon', 'mekan', 'rakip', 'istikrar', 'ilkYari'];
    if (v.length !== 7 || v.some(x => !(x >= 0 && x <= 100)) || !(v.reduce((a, b) => a + b, 0) > 0)) return null;
    return Object.fromEntries(k.map((x, i) => [x, v[i]]));
}
const PROFIL = {
    A: ['Her maç 2+ gol', 'Son 5 maçının hepsinde en az 2 gol attı'],
    B: ['Kesintisiz golcü', 'Son 5 maçının hepsinde gol attı'],
    C: ['Evinde gol makinesi', 'İç sahada maç başına 2,2+ gol (en az 4 iç saha maçı)'],
    D: ['Deplasmanda da atıyor', 'Deplasmanda maç başına 1,7+ gol ve maçların %75\'inde gol (en az 4 maç)'],
    E: ['Savunma zayıf, gol var', 'Lig ortalamasından çok gol yiyor ama maçların %80\'inde gol atıyor, ortalaması 1,5+'],
    F: ['Lider değil, golde zirvede', 'Ligin lideri değil ama ligin en çok gol atan takımı'],
    G: ['Gol artışı', 'Son 5 maç ortalaması önceki maçlarından en az 0,8 gol fazla ve 2,0+'],
    H: ['Alt lig canavarı', '2. lig ve altında maç başına 2,0+ gol (en az 8 maç)'],
};
const r1 = x => x == null ? null : Math.round(x * 10) / 10, r2 = x => x == null ? null : Math.round(x * 100) / 100;
const yz = (a, n) => n ? Math.round(1000 * a / n) / 10 : null;
const phi = z => { const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989423 * Math.exp(-z * z / 2), p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; };

// ---------- Güncel sezon ----------
// Sezon etiketi veriden gelir. En yeni bitmiş maçın sezonu günceldir; yeni sezonun yalnız fikstürü varsa o "gelecek sezon"dur.
function sezonBul(L) {
    let son = null; for (const m of L.mac) if (!son || m[1] > son[1]) son = m;
    let ilk = null; for (const f of L.fik) if (f[5] === 1 && (!ilk || f[1] < ilk[1])) ilk = f;
    const guncel = son ? son[8] : ilk ? ilk[4] : null;
    return { guncel, gelecek: ilk && ilk[4] !== guncel && ilk[4] > (guncel ?? '') ? ilk[4] : null };
}

// ---------- Takım istatistiği ----------
// l: takımın maçları (eskiden yeniye) {t, ev, rk, g, y, hg, hy}
const topla = l => {
    const o = { n: l.length, ag: 0, yg: 0 }; for (const m of l) { o.ag += m.g; o.yg += m.y; }
    o.ort = o.n ? r2(o.ag / o.n) : null; o.yort = o.n ? r2(o.yg / o.n) : null; return o;
};
const say = (l, f) => l.reduce((s, m) => s + (f(m) ? 1 : 0), 0);
const sonuc = m => m.g > m.y ? 'G' : m.g === m.y ? 'B' : 'M';
function takimStat(l) {
    const n = l.length, s5 = l.slice(-5), s10 = l.slice(-10), s15 = l.slice(-15), iy = l.filter(m => m.hg != null), T = topla(l);
    const pencere = w => ({ ...topla(w), dizi: w.map(m => m.g), form: w.map(sonuc).join(''), golAtti: say(w, m => m.g > 0), iki: say(w, m => m.g > 1), u25: say(w, m => m.g + m.y > 2), kg: say(w, m => m.g > 0 && m.y > 0) });
    return {
        n, g: say(l, m => m.g > m.y), b: say(l, m => m.g === m.y), m: say(l, m => m.g < m.y), ag: T.ag, yg: T.yg, av: T.ag - T.yg, ort: T.ort, yort: T.yort,
        s5: pencere(s5), s10: pencere(s10), s15: pencere(s15), ic: topla(l.filter(m => m.ev)), dis: topla(l.filter(m => !m.ev)), disGol: yz(say(l, m => !m.ev && m.g > 0), say(l, m => !m.ev)),
        iy: iy.length ? { n: iy.length, ag: iy.reduce((s, m) => s + m.hg, 0), ort: r2(iy.reduce((s, m) => s + m.hg, 0) / iy.length), ag2: iy.reduce((s, m) => s + m.g - m.hg, 0), ort2: r2(iy.reduce((s, m) => s + m.g - m.hg, 0) / iy.length) } : null,
        gy: say(l, m => m.y === 0), golsuz: say(l, m => m.g === 0), golYz: yz(say(l, m => m.g > 0), n), ikiYz: yz(say(l, m => m.g > 1), n), kg: yz(say(l, m => m.g > 0 && m.y > 0), n),
        u15: yz(say(l, m => m.g + m.y > 1), n), u25: yz(say(l, m => m.g + m.y > 2), n), u35: yz(say(l, m => m.g + m.y > 3), n), u45: yz(say(l, m => m.g + m.y > 4), n),
        once: l.length > 5 ? r2(topla(l.slice(0, -5)).ag / (l.length - 5)) : null, sonMac: n ? l[n - 1].t : null,
    };
}
// Ligin güncel ortalamaları (takım başına)
function ligOrt(mac) {
    let e = 0, d = 0, h = 0, hn = 0, a1 = 0, a2 = 0; const n = mac.length;
    for (const m of mac) { e += m[4]; d += m[5]; if (m[6] != null) { h += m[6] + m[7]; hn += 2; } a1 += (m[4] > 0) + (m[5] > 0); a2 += (m[4] > 1) + (m[5] > 1); }
    return n ? { n, ev: e / n, dep: d / n, gol: (e + d) / n / 2, iy: hn ? h / hn : null, istikrar: (a1 + a2) / (4 * n), u25: mac.filter(m => m[4] + m[5] > 2).length / n, kg: mac.filter(m => m[4] && m[5]).length / n } : null;
}

// ---------- Gol Gücü Puanı ----------
// Her bileşen, dünya ortalaması ile takımın kendi liginin karışımına göre yüzdelik dilime çevrilir (50 = ortalama).
// Az maçlı pencere tabana çekilir. Verisi olmayan bileşen (ör. ilk yarı) sıfır sayılmaz, ağırlığı ötekilere dağılır.
// mac: {ev: true/false, rakip: {n, yort, ...}} verilirse mekân ve rakip bileşeni o maça göre hesaplanır.
function bilesenler(S, O, mac) {
    const D = AY.dunya, s = AY.sapma, w = AY.ligPay, taban = (d, l) => l == null ? d : (1 - w) * d + w * l;
    const cek = (top, n, b, k) => (top + k * b) / (n + k), p = (x, b, sd) => 100 * phi((x - b) / sd);
    const g = taban(D.gol, O.gol), e = taban(D.ev, O.ev), d = taban(D.dep, O.dep), o = {};
    o.son5 = p(cek(S.s5.ag, S.s5.n, g, 1), g, s.son5);
    o.son10 = p(cek(S.s10.ag, S.s10.n, g, 1.5), g, s.son10);
    o.sezon = p(cek(S.ag, S.n, g, 2), g, s.sezon);
    const pi = S.ic.n ? p(cek(S.ic.ag, S.ic.n, e, 2), e, s.mekan) : null, pd = S.dis.n ? p(cek(S.dis.ag, S.dis.n, d, 2), d, s.mekan) : null;
    o.mekan = mac ? (mac.ev ? pi : pd) ?? pi ?? pd : pi != null && pd != null ? (pi + pd) / 2 : pi ?? pd;
    o.rakip = mac && mac.rakip && mac.rakip.n >= AY.minMac ? p(cek(mac.rakip.yg, mac.rakip.n, g, 2), g, s.rakip) : null;
    const ti = taban(D.istikrar, O.istikrar), s10 = S.s10; o.istikrar = p(cek((s10.golAtti + s10.iki) / 2, s10.n, ti, 1.5), ti, s.istikrar);
    const h = taban(D.iy, O.iy); o.ilkYari = S.iy && S.iy.n >= AY.minMac ? p(cek(S.iy.ag, S.iy.n, h, 2), h, s.ilkYari) : null;
    return o;
}
function puanla(b, n, ag = AY.agirlik) {
    if (n < AY.minMac) return null;
    let t = 0, w = 0; for (const k in ag) if (b[k] != null && ag[k] > 0) { t += ag[k] * b[k]; w += ag[k]; }
    if (!w) return null;
    let p = t / w; for (const [m, x] of AY.tavan) if (n < m) { p = Math.min(p, x); break; }
    return Math.round(p * 10) / 10;
}
const SINIF = [[90, 'ELİT GOL MAKİNESİ', 'elit'], [80, 'ÇOK GÜÇLÜ', 'cok'], [70, 'GÜÇLÜ', 'guclu'], [60, 'TAKİP EDİLMELİ', 'takip'], [0, 'NORMAL', 'normal']];
const sinif = p => p == null ? { ad: 'VERİ YETERSİZ', kod: 'yok' } : (([, ad, kod]) => ({ ad, kod }))(SINIF.find(x => p >= x[0]));

function profiller(S, L, O, lider, enCok) {
    const p = []; if (S.n < AY.minMac) return p;
    if (S.s5.iki === 5) p.push('A');
    if (S.s5.golAtti === 5) p.push('B');
    if (S.ic.n >= 4 && S.ic.ort >= 2.2) p.push('C');
    if (S.dis.n >= 4 && S.dis.ort >= 1.7 && S.disGol >= 75) p.push('D');
    if (S.yort > O.gol * 1.08 && S.golYz >= 80 && S.ort >= 1.5) p.push('E');
    if (!lider && enCok) p.push('F');
    if (S.once != null && S.n >= 10 && S.s5.ort - S.once >= 0.8 && S.s5.ort >= 2) p.push('G');
    if ((L.kademe || 9) > 1 && S.n >= 8 && S.ort >= 2) p.push('H');
    return p;
}

// ---------- Puan tablosu ----------
function tablo(L, mac) {
    const T = {}, ek = id => T[id] = T[id] || { id, o: 0, p: 0, av: 0, ag: 0 };
    for (const m of mac) { if (m[9]) continue; const h = ek(m[2]), a = ek(m[3]); h.o++; a.o++; h.ag += m[4]; a.ag += m[5]; h.av += m[4] - m[5]; a.av += m[5] - m[4]; if (m[4] > m[5]) h.p += 3; else if (m[4] < m[5]) a.p += 3; else { h.p++; a.p++; } }
    return Object.values(T).sort((x, y) => y.p - x.p || y.av - x.av || y.ag - x.ag);
}
// Resmî tablo (ESPN) varsa sıra oradan; yoksa skorlardan hesaplanır (puan silme cezası görünmez)
function siralar(L, sz, mac) {
    const grupAd = g => L.tablo.gruplar.length > 1 || /apertura|clausura/i.test(g.ad) ? g.ad : null;
    const R = L.tablo && L.tablo.sezon === sz ? L.tablo.gruplar.filter(g => g.sira.length > 1) : [], out = {}, liderler = [], kac = new Set(mac.filter(m => !m[9]).flatMap(m => [m[2], m[3]])).size;
    // Eleme grubu tablosu (ör. yarı final grupları) lig sırası sayılmaz: takımların en az %80'i tabloda olmalı
    if (R.length && R.reduce((s, g) => s + g.sira.length, 0) >= 0.8 * kac) { for (const g of R) { g.sira.forEach((id, i) => { if (!out[id]) out[id] = { sira: i + 1, n: g.sira.length, grup: grupAd(g) }; }); liderler.push({ id: g.sira[0], grup: grupAd(g) }); } return { out, liderler, resmi: true }; }
    const t = tablo(L, mac); t.forEach((x, i) => out[x.id] = { sira: i + 1, n: t.length, grup: null }); if (t.length) liderler.push({ id: t[0].id, grup: null });
    return { out, liderler, resmi: false };
}

// ---------- Lig durumu (tarihe göre) ----------
const DURUM = { aktif: 'Aktif', ara: 'Devre arasında', donuyor: '7 gün içinde yeniden başlıyor', yeni: '7 gün içinde yeni sezon', bekliyor: 'Yeni sezon bekleniyor', bitti: 'Sezon bitti', belirsiz: 'Sürüyor, fikstür bilgisi yok' };
function ligDurum(L, S, simdi) {
    const gec = L.mac.filter(m => m[8] === S.guncel), son = gec.length ? gec.reduce((a, m) => Math.max(a, m[1]), 0) * DK : null;
    const gel = L.fik.filter(f => f[5] === 1 && f[1] * DK > simdi - 3 * 3600e3), ilk = gel.length ? gel.reduce((a, f) => Math.min(a, f[1]), Infinity) * DK : null;
    const ilkF = ilk && gel.find(f => f[1] * DK === ilk), yeniSezon = !!ilkF && ilkF[4] !== S.guncel, kala = ilk ? (ilk - simdi) / GUN : null, bosluk = ilk && son ? (ilk - son) / GUN : null;
    let k;
    if (ilk && yeniSezon) k = kala <= 7 ? 'yeni' : 'bekliyor';
    else if (ilk && !son) k = kala <= 7 ? 'yeni' : 'bekliyor';
    else if (ilk) k = bosluk >= AY.araGun ? (kala <= 7 ? 'donuyor' : 'ara') : 'aktif';
    else {   // fikstür yok: herkes herkesle iki kez oynadıysa sezon bitmiştir, değilse yeni fikstür beklenir
        const nor = gec.filter(m => !m[9]), n = new Set(nor.flatMap(m => [m[2], m[3]])).size; k = son && simdi - son < 21 * GUN && 2 * nor.length / n < 2 * (n - 1) - 1 ? 'belirsiz' : 'bitti';
    }
    return { kod: k, ad: DURUM[k], sonMac: son, ilkMac: ilk, bosluk: bosluk == null ? null : Math.round(bosluk), haftaMac: gel.filter(f => f[1] * DK < simdi + 7 * GUN).length };
}
// ---------- Veri kalitesi ----------
function kalite(L, S, simdi) {
    const mac = L.mac.filter(m => m[8] === S.guncel), n = mac.length, t = new Set(mac.flatMap(m => [m[2], m[3]])).size, ort = t ? 2 * n / t : 0;
    const iy = n ? mac.filter(m => m[6] != null).length / n : 0, acik = L.fik.filter(f => f[5] === 1 && f[1] * DK < simdi - 30 * 3600e3).length, eksik = n + acik ? acik / (n + acik) : 0, yas = (simdi - L.alindi) / 3600e3;
    const not = [];
    if (ort < 8) not.push(`takım başına yalnız ${r1(ort)} maç`); if (iy < 0.9) not.push(iy ? `ilk yarı skoru maçların %${Math.round(iy * 100)}'inde var` : 'ilk yarı skoru yok');
    if (acik) not.push(`${acik} maçın sonucu kaynakta yok`); if (yas > 48) not.push(`veri ${Math.round(yas / 24)} gün önce alındı`); if (!L.fik.some(f => f[1] * DK > simdi)) not.push('yaklaşan fikstür yok');
    const k = ort < 5 || eksik > 0.06 || yas > 96 ? 'Düşük' : ort < 8 || iy < 0.9 || eksik > 0.02 || yas > 48 ? 'Orta' : 'Yüksek';
    return { seviye: k, not, mac: n, takim: t, macBasi: r1(ort), iy: Math.round(iy * 100), acik };
}

// ---------- Tahmin: lig içi Poisson gücü (garanti.js'teki model) + testten gelen düzeltme ----------
const MODEL = { yari: 250, sut: 0, pencere: 420, buz: 25, minMac: 5, tur: 25, turIlik: 6 };
const poi = (l, n = 13) => { const a = []; let p = Math.exp(-l); for (let k = 0; k < n; k++) { a.push(p); p = p * l / (k + 1); } return a; };
const finCevir = mac => mac.map(m => ({ t: m[1] * DK, h: m[2], a: m[3], fh: m[4], fa: m[5], sh: null, sa: null }));
function lambda(M, h, a) {
    const i = M.id.get(h), j = M.id.get(a); if (i == null || j == null || M.say[i] < MODEL.minMac || M.say[j] < MODEL.minMac) return null;
    return { lh: Math.exp(M.mu + M.ev + M.atk[i] - M.def[j]), la: Math.exp(M.mu + M.atk[j] - M.def[i]) };
}
function pazarlar({ lh, la }, K) {
    const top = poi(lh + la), ust = c => 1 - top.slice(0, Math.ceil(c)).reduce((s, x) => s + x, 0), kal = (k, p) => K && K[k] ? G.kal(K[k], p) : p;
    const ham = { u15: ust(1.5), u25: ust(2.5), u35: ust(3.5), kg: (1 - Math.exp(-lh)) * (1 - Math.exp(-la)) };
    return { ham, u15: kal('u15', ham.u15), u25: kal('u25', ham.u25), u35: kal('u35', ham.u35), kg: kal('kg', ham.kg), top };
}
// En az `pay` olasılığı kapsayan en dar toplam gol aralığı
function aralik(top, pay) { let en = null; for (let a = 0; a < 8; a++) { let s = 0; for (let b = a; b < top.length; b++) { s += top[b]; if (s >= pay) { if (!en || b - a < en.b - en.a || (b - a === en.b - en.a && s > en.s)) en = { a, b, s }; break; } } } return en; }

// ---------- Bir ligin tamamı ----------
function ligHesap(L, simdi, K) {
    const S = sezonBul(L), mac = L.mac.filter(m => m[8] === S.guncel).sort((a, b) => a[1] - b[1]), O = ligOrt(mac), D = ligDurum(L, S, simdi), Q = kalite(L, S, simdi);
    const ozet = { k: L.k, ad: L.ad, ulke: L.ulke, kademe: L.kademe, populer: !!L.populer, kaynak: L.kaynak, sezon: S.guncel, sezonAd: L.sezonAd?.[S.guncel] || S.guncel, gelecekSezon: S.gelecek ? L.sezonAd?.[S.gelecek] || S.gelecek : null, durum: D, kalite: Q, alindi: L.alindi, takim: Q.takim, mac: mac.length,
        golOrt: O ? r2(O.gol * 2) : null, u25: O ? Math.round(O.u25 * 100) : null, kg: O ? Math.round(O.kg * 100) : null, liderler: [], ertelenen: L.fik.filter(f => f[5] === 2 && f[4] === S.guncel).length };
    if (!O) return { ozet, takimlar: [], maclar: [] };
    const lst = {}; for (const m of mac) { const t = m[1] * DK; (lst[m[2]] = lst[m[2]] || []).push({ id: m[0], t, ev: true, rk: m[3], g: m[4], y: m[5], hg: m[6], hy: m[7] }); (lst[m[3]] = lst[m[3]] || []).push({ id: m[0], t, ev: false, rk: m[2], g: m[5], y: m[4], hg: m[7], hy: m[6] }); }
    const R = siralar(L, S.guncel, mac), st = {}; for (const id in lst) st[id] = takimStat(lst[id]);
    const enCok = Math.max(...Object.values(st).map(s => s.ag)), lid = new Set(R.liderler.map(x => String(x.id)));
    const gel = L.fik.filter(f => f[5] === 1 && f[1] * DK > simdi - 10 * DK).sort((a, b) => a[1] - b[1]), sirada = {}; for (const f of gel) { if (!sirada[f[2]]) sirada[f[2]] = f; if (!sirada[f[3]]) sirada[f[3]] = f; }
    const takimlar = Object.entries(st).map(([id, s]) => {
        const f = sirada[id], ev = f && String(f[2]) === id, rk = f && (ev ? f[3] : f[2]), b = bilesenler(s, O, f && f[4] === S.guncel ? { ev, rakip: st[rk] } : null), z = R.out[id];
        if (f) b.mekan = bilesenler(s, O, null).mekan;     // takım listesinde mekân: iç saha ve deplasmanın ortalaması
        return { id: `${L.k}:${id}`, ad: L.takim[id] || '?', arma: L.arma?.[id] || (L.kaynak === 'ESPN' ? `https://a.espncdn.com/i/teamlogos/soccer/500/${id}.png` : null), lig: L.k, sira: z ? z.sira : null, siraN: z ? z.n : null, grup: z ? z.grup : null, lider: lid.has(id), bl: Object.fromEntries(Object.entries(b).map(([k, v]) => [k, r1(v)])),
            profil: profiller(s, L, O, lid.has(id), s.ag === enCok), dususte: s.once != null && s.n >= 10 && s.once >= 1.6 && s.once - s.s5.ort >= 0.8, ...s,
            sonraki: f ? { t: f[1] * DK, rakip: L.takim[rk] || '?', ev, rakipYort: st[rk]?.yort ?? null, ara: s.sonMac ? Math.round((f[1] * DK - s.sonMac) / GUN) : null } : null };
    });
    ozet.liderler = R.liderler.map(x => ({ ...x, id: `${L.k}:${x.id}` })); ozet.resmiTablo = R.resmi;
    // Yaklaşan maçlar (14 gün): tahmin yalnız bu sezonun maçlarından
    const maclar = [], yakin = gel.filter(f => f[1] * DK < simdi + 14 * GUN);
    if (yakin.length) {
        const fin = finCevir(mac), M = G.kur(fin, fin.length, simdi, null, MODEL);
        for (const f of yakin) {
            const h = st[f[2]], a = st[f[3]], l = f[4] === S.guncel && M ? lambda(M, f[2], f[3]) : null, t = f[1] * DK;
            const ara = [h, a].map(x => x && x.sonMac ? Math.round((t - x.sonMac) / GUN) : null), uzun = ara.some(x => x != null && x >= AY.takimAra) || f[4] !== S.guncel;
            const p = l && pazarlar(l, K), ar = p && aralik(p.top, uzun ? 0.75 : 0.65), ph = h && puanla(bilesenler(h, O, { ev: true, rakip: a }), h.n), pa = a && puanla(bilesenler(a, O, { ev: false, rakip: h }), a.n);
            maclar.push({ id: `${L.k}:${f[0]}`, t, lig: L.k, ev: { id: `${L.k}:${f[2]}`, ad: L.takim[f[2]] || '?', puan: f[4] === S.guncel ? ph ?? null : null }, dep: { id: `${L.k}:${f[3]}`, ad: L.takim[f[3]] || '?', puan: f[4] === S.guncel ? pa ?? null : null }, uzunAra: uzun, ara,
                tahmin: p ? { golEv: r2(l.lh), golDep: r2(l.la), golTop: r2(l.lh + l.la), kg: r1(100 * p.kg), u15: r1(100 * p.u15), u25: r1(100 * p.u25), u35: r1(100 * p.u35), aralik: [ar.a, ar.b], aralikP: Math.round(100 * ar.s) } : null,
                neden: p ? null : f[4] !== S.guncel ? 'Yeni sezonun ilk maçları: bu sezona ait veri yok' : 'Takımlardan birinin bu sezon 5 maçı yok' });
        }
    }
    return { ozet, takimlar, maclar, lst };
}

// ---------- Geçmişe dönük test ----------
// Her maç yalnız kendisinden önceki maçlarla (aynı sezon) tahmin edilir; model haftada bir yeniden kurulur.
const bekle = () => new Promise(r => setImmediate(r));
const PZ = [['u15', m => m.fh + m.fa > 1], ['u25', m => m.fh + m.fa > 2], ['u35', m => m.fh + m.fa > 3], ['kg', m => m.fh > 0 && m.fa > 0]];
async function gecmisKayit(ligler, simdi, geri = 400) {
    const K = [];
    for (const L of ligler) for (const sz of new Set(L.mac.map(m => m[8]))) {
        const mac = L.mac.filter(m => m[8] === sz).sort((a, b) => a[1] - b[1]), fin = finCevir(mac), lst = {}; if (fin.length < 25) continue;
        let M = null, hafta = -1, O = null, i = 0;
        while (i < mac.length) {
            const t = mac[i][1]; let j = i; while (j < mac.length && mac[j][1] === t) j++;         // aynı saatte başlayanlar birbirini görmez
            const w = Math.floor(fin[i].t / (7 * GUN)); if (w !== hafta && i >= 20) { hafta = w; let n = i; const bas = w * 7 * GUN; while (n > 0 && fin[n - 1].t >= bas) n--; if (n >= 20) { M = G.kur(fin, n, bas, M, MODEL); O = ligOrt(mac.slice(0, n)); } }
            if (M && fin[i].t > simdi - geri * GUN) for (let q = i; q < j; q++) {
                const m = fin[q], h = lst[m.h], a = lst[m.a]; if (!h || !a || h.length < AY.minMac || a.length < AY.minMac) continue;
                const l = lambda(M, m.h, m.a), sh = takimStat(h), sa = takimStat(a); if (!l) continue;
                const p = pazarlar(l).ham, ara = Math.max(m.t - sh.sonMac, m.t - sa.sonMac) / GUN;
                K.push({ lig: L.k, kademe: L.kademe, t: m.t, fh: m.fh, fa: m.fa, p, l: l.lh + l.la, ara, O: { u15: 0.74, u25: O.u25, u35: 0.29, kg: O.kg },
                    ph: puanla(bilesenler(sh, O, { ev: true, rakip: sa }), sh.n), pa: puanla(bilesenler(sa, O, { ev: false, rakip: sh }), sa.n), bh: bilesenler(sh, O, { ev: true, rakip: sa }), ba: bilesenler(sa, O, { ev: false, rakip: sh }), nh: sh.n, na: sa.n, oh: sh.ort, oa: sa.ort });
            }
            for (let q = i; q < j; q++) { const m = mac[q], z = m[1] * DK; (lst[m[2]] = lst[m[2]] || []).push({ t: z, ev: true, g: m[4], y: m[5], hg: m[6], hy: m[7] }); (lst[m[3]] = lst[m[3]] || []).push({ t: z, ev: false, g: m[5], y: m[4], hg: m[7], hy: m[6] }); }
            i = j;
        }
        await bekle();
    }
    return K.sort((a, b) => a.t - b.t);
}
const lojit = p => { p = Math.min(0.995, Math.max(0.005, p)); return Math.log(p / (1 - p)); };
const duzelt = (K, k, y) => K.length >= 400 ? G.platt(K.map(x => lojit(x.p[k])), K.map(x => y(x) ? 1 : 0)) : null;
// Test son `gun` günde; düzeltme ve lig taban oranları yalnız daha eski maçlardan. Canlı kullanım için düzeltme bütün kayıttan.
function testRapor(K, simdi, gun = 90) {
    const sinir = simdi - gun * GUN, eski = K.filter(x => x.t < sinir), yeni = K.filter(x => x.t >= sinir);
    const once = {}, canli = {}; for (const [k, y] of PZ) { once[k] = duzelt(eski, k, y); canli[k] = duzelt(K, k, y); }
    if (yeni.length < 200) return { yeterli: false, mac: yeni.length, gun, kalib: canli };
    const ort = (l, f) => l.reduce((s, x) => s + f(x), 0) / l.length, pz = {}, taban = {};
    for (const [k, y] of PZ) taban[k] = eski.length ? ort(eski, x => y(x) ? 1 : 0) : ort(yeni, x => y(x) ? 1 : 0);
    const AD = { u15: '1,5 Üst', u25: '2,5 Üst', u35: '3,5 Üst', kg: 'Karşılıklı gol' };
    for (const [k, y] of PZ) {
        const P = yeni.map(x => ({ x, p: once[k] ? G.kal(once[k], x.p[k]) : x.p[k], y: y(x) ? 1 : 0 })), b = P.filter(q => q.p >= 0.5), a = P.filter(q => q.p < 0.5), sirali = P.slice().sort((q, w) => w.p - q.p), ust = sirali.slice(0, Math.round(P.length / 10));
        const kova = [[0, .35], [.35, .45], [.45, .55], [.55, .65], [.65, .75], [.75, 1.01]].map(([lo, hi]) => { const l = P.filter(q => q.p >= lo && q.p < hi); return l.length >= 20 ? { aralik: lo === 0 ? '%35 altı' : hi > 1 ? '%75 üstü' : `%${Math.round(lo * 100)}-${Math.round(hi * 100)}`, n: l.length, tahmin: r1(100 * ort(l, q => q.p)), gercek: r1(100 * ort(l, q => q.y)) } : null; }).filter(Boolean);
        pz[k] = { ad: AD[k], n: P.length, tahmin: r1(100 * ort(P, q => q.p)), gercek: r1(100 * ort(P, q => q.y)), var: b.length ? { n: b.length, dogru: r1(100 * ort(b, q => q.y)) } : null, yok: a.length ? { n: a.length, dogru: r1(100 * ort(a, q => 1 - q.y)) } : null, isabet: r1(100 * ort(P, q => (q.p >= 0.5) === !!q.y ? 1 : 0)), hepCogunluk: r1(100 * Math.max(ort(P, q => q.y), 1 - ort(P, q => q.y))),
            enGuclu: { n: ust.length, tahmin: r1(100 * ort(ust, q => q.p)), gercek: r1(100 * ort(ust, q => q.y)) }, brier: +ort(P, q => (q.p - q.y) ** 2).toFixed(4), brierTaban: +ort(P, q => (taban[k] - q.y) ** 2).toFixed(4), kova };
    }
    // Puan grupları: maç öncesi puanı bu aralıkta olan takım o maçta ne yaptı?
    const T = yeni.flatMap(x => [{ p: x.ph, g: x.fh, y: x.fa }, { p: x.pa, g: x.fa, y: x.fh }]).filter(x => x.p != null);
    const puan = SINIF.map(([alt, ad, kod], i) => { const ust = i ? SINIF[i - 1][0] : 101, l = T.filter(x => x.p >= alt && x.p < ust); return { ad, kod, aralik: `${alt}-${ust === 101 ? 100 : ust - 1}`, n: l.length, ...(l.length >= 20 ? { gol: r2(ort(l, x => x.g)), golAtti: r1(100 * ort(l, x => x.g > 0 ? 1 : 0)), iki: r1(100 * ort(l, x => x.g > 1 ? 1 : 0)), u25: r1(100 * ort(l, x => x.g + x.y > 2 ? 1 : 0)), kg: r1(100 * ort(l, x => x.g && x.y ? 1 : 0)) } : {}) }; });
    const lig = {}; for (const x of yeni) (lig[x.lig] = lig[x.lig] || []).push(x);
    const ligler = Object.entries(lig).filter(([, l]) => l.length >= 20).map(([k, l]) => { const o = { k, n: l.length }; for (const [z, y] of PZ) if (z === 'u25' || z === 'kg') { const P = l.map(x => ({ p: once[z] ? G.kal(once[z], x.p[z]) : x.p[z], y: y(x) ? 1 : 0 })); o[z] = { isabet: r1(100 * ort(P, q => (q.p >= 0.5) === !!q.y ? 1 : 0)), tahmin: r1(100 * ort(P, q => q.p)), gercek: r1(100 * ort(P, q => q.y)) }; } return o; }).sort((a, b) => b.n - a.n);
    // Uzun ara: 21+ gün dinlenmiş takımın maçlarında gol beklentisi tuttu mu? (bütün kayıt)
    const grp = f => { const l = K.filter(f); return l.length >= 30 ? { n: l.length, beklenen: r2(ort(l, x => x.l)), gercek: r2(ort(l, x => x.fh + x.fa)), hata: r2(ort(l, x => Math.abs(x.fh + x.fa - x.l))) } : null; };
    return { yeterli: true, uretildi: simdi, gun, mac: yeni.length, ligSayisi: Object.keys(lig).length, bas: yeni[0].t, bit: yeni[yeni.length - 1].t, egitim: eski.length, pazarlar: pz, puan, ligler, ara: { uzun: grp(x => x.ara >= AY.takimAra), normal: grp(x => x.ara < AY.takimAra) }, kalib: canli };
}

module.exports = { AY, PROFIL, SINIF, DURUM, MODEL, agirlikOku, sezonBul, takimStat, ligOrt, bilesenler, puanla, sinif, ligDurum, kalite, ligHesap, gecmisKayit, testRapor, pazarlar, lambda, tablo, PZ };
