// =====================================================================
//  MAÇ İSTATİSTİKLERİ (20 Aralık 2026) — kuponlardaki altın "📊 İstatistik" penceresi
//  Kullanıcı isteği: kuponda her maçın istatistiğini kendi gözüyle görmek
//  (kaç gol atmış, kaç gol yemiş). Yalnız bu sezonun bitmiş maçları.
//  Kaynak 1: football-data (tahmin.js; gol, ilk yarı, korner, kart).
//  Kaynak 2: ESPN dünya ligleri (garanti.js; yalnız maç sonu skoru).
//  Bahsin şartı da sayılır: ev sahibinin maçlarında (o takım ev sahibiymiş gibi)
//  ve deplasman takımının maçlarında (o takım deplasmandaymış gibi) kaç kez oldu.
// =====================================================================
const path = require('path');
const TH = () => require('./tahmin')._test;
const GR = () => require('./garanti');
const PZ = () => require('./pazar')._test;

const GUN = 864e5;
// Betnano sekmesi ve Betnano kuponundaki bahis kodları (pazar.js kataloğunda olmayanlar): (ev golü, dep golü) → tuttu mu
const BK = {
    ev: [(h, a) => h > 0, '{ev} gol atar'], dep: [(h, a) => a > 0, '{dep} gol atar'],
    ms1u: [(h, a) => h > a && h + a > 1.5, 'MS 1 ve 1,5 Üst'], ms2u: [(h, a) => a > h && h + a > 1.5, 'MS 2 ve 1,5 Üst'],
    ev05_o15: [(h, a) => h > 0 && h + a > 1.5, '{ev} gol atar + 1,5 Üst'], ev05_o25: [(h, a) => h > 0 && h + a > 2.5, '{ev} gol atar + 2,5 Üst'],
    dep05_o15: [(h, a) => a > 0 && h + a > 1.5, '{dep} gol atar + 1,5 Üst'], dep05_o25: [(h, a) => a > 0 && h + a > 2.5, '{dep} gol atar + 2,5 Üst'],
    ev15: [(h, a) => h > 1.5, '{ev} 1,5 Üst'], dep15: [(h, a) => a > 1.5, '{dep} 1,5 Üst'],
    ev15_o25: [(h, a) => h > 1.5 && h + a > 2.5, '{ev} 1,5 Üst + 2,5 Üst'], dep15_o25: [(h, a) => a > 1.5 && h + a > 2.5, '{dep} 1,5 Üst + 2,5 Üst'],
};
const CIFT = [['h', 'a'], ['fh', 'fa'], ['hh', 'ha'], ['yh', 'ya'], ['ch', 'ca'], ['sh', 'sa'], ['th', 'ta'], ['kh', 'ka']];
function cevir(r) { const o = { ...r }; for (const [x, y] of CIFT) { o[x] = r[y]; o[y] = r[x]; } return o; }   // ev ↔ deplasman
const r1 = x => Math.round(x * 100) / 100;

// ---------- Takım adı eşleştirme ----------
function benzer(a, b) {
    let s = 0;
    try { s = TH().benzerlik(a, b); } catch (e) {}
    try { const G = GR(); s = Math.max(s, G.benzer(G.adParca(a), G.adParca(b))); } catch (e) {}
    return s;
}
function enIyi(adlar, ad) {
    let en = null, ep = 0;
    for (const t of adlar) { if (t === ad) return { ad: t, s: 2 }; const p = benzer(ad, t); if (p > ep) { ep = p; en = t; } }
    return { ad: en, s: ep };
}
const sezonBasi = () => { const t = new Date(), y = t.getMonth() >= 6 ? t.getFullYear() : t.getFullYear() - 1; return Date.UTC(y, 6, 1); };
let TC = { son: -1, v: {} };
function fdTakimlar(kod) {   // football-data: ligin bu sezonki takımları
    const D = TH().D;
    if (TC.son !== D.son) TC = { son: D.son, v: {} };
    return TC.v[kod] = TC.v[kod] || [...new Set((D.maclar[kod] || []).filter(r => r.t >= sezonBasi()).flatMap(r => [r.h, r.a]))];
}
function kaynakBul(q) {
    const D = TH().D, ev = String(q.mev || q.ev || ''), dep = String(q.mdep || q.dep || '');
    if (!ev || !dep) return null;
    // 1) football-data: önce kupondaki lig kodu, sonra bütün ligler
    const kodlar = q.kod && D.maclar[q.kod] ? [q.kod, ...Object.keys(D.maclar).filter(k => k !== q.kod)] : Object.keys(D.maclar);
    let en = null;
    for (const kod of kodlar) {
        const tl = fdTakimlar(kod); if (!tl.length) continue;
        const e = enIyi(tl, ev), d = enIyi(tl, dep);
        if (e.s >= 0.5 && d.s >= 0.5 && e.ad !== d.ad) {
            const s = Math.min(e.s, d.s) + (kod === q.kod ? 0.3 : 0);
            if (!en || s > en.s) en = { s, kaynak: 'fd', kod, lig: TH().LIG_AD[kod] || kod, ev: e.ad, dep: d.ad, rows: D.maclar[kod].filter(r => r.t >= sezonBasi()) };
            if (s >= 2) break;
        }
    }
    if (en) return en;
    // 2) ESPN dünya ligleri (yalnız skor)
    let GD = null; try { GD = GR()._test.D; } catch (e) {}
    for (const L of Object.values((GD && GD.ligler) || {})) {
        const adlar = Object.values(L.takim || {}); if (!adlar.length) continue;
        const e = enIyi(adlar, String(q.ev || ev)), d = enIyi(adlar, String(q.dep || dep));
        if (e.s >= 0.5 && d.s >= 0.5 && e.ad !== d.ad) {
            const s = Math.min(e.s, d.s);
            if (!en || s > en.s) en = { s, kaynak: 'espn', lig: L.ad, ev: e.ad, dep: d.ad, L };
        }
    }
    if (en && en.L) {
        const L = en.L, bas = Math.max(L.sezonBas || 0, Date.now() - 330 * GUN);
        en.rows = L.bitti.filter(m => m.t >= bas).map(m => ({ t: m.t, h: L.takim[m.h] || '?', a: L.takim[m.a] || '?', fh: m.fh, fa: m.fa, hh: null, ha: null, yh: null, ya: null, ch: null, ca: null }));
        delete en.L;
    }
    return en;
}

// ---------- Takım özeti ----------
function puanTablosu(rows) {
    const T = new Map(), al = ad => { if (!T.has(ad)) T.set(ad, { ad, o: 0, p: 0, av: 0, ag: 0 }); return T.get(ad); };
    for (const r of rows) {
        const h = al(r.h), a = al(r.a); h.o++; a.o++; h.ag += r.fh; a.ag += r.fa; h.av += r.fh - r.fa; a.av += r.fa - r.fh;
        if (r.fh > r.fa) h.p += 3; else if (r.fh < r.fa) a.p += 3; else { h.p++; a.p++; }
    }
    return [...T.values()].sort((x, y) => y.p - x.p || y.av - x.av || y.ag - x.ag);
}
function ort(l, f) { const v = l.map(f).filter(x => x != null && !isNaN(x)); return v.length ? { ort: r1(v.reduce((t, x) => t + x, 0) / v.length), n: v.length } : null; }
function takimOzeti(rows, ad, yer, tablo) {
    const l = rows.filter(r => r.h === ad || r.a === ad).sort((x, y) => x.t - y.t);
    const kendi = r => r.h === ad ? r : cevir(r);      // takım hep "h" tarafında
    const k = l.map(kendi);
    const say = f => k.filter(f).length, top = f => k.reduce((t, r) => t + f(r), 0);
    const yerL = k.filter((r, i) => (l[i].h === ad) === (yer === 'ev'));
    const sonuc = r => r.fh > r.fa ? 'G' : r.fh < r.fa ? 'M' : 'B';
    const sira = tablo.findIndex(x => x.ad === ad);
    return {
        ad, mac: k.length, sira: sira >= 0 ? sira + 1 : null, puan: sira >= 0 ? tablo[sira].p : null, takimSay: tablo.length,
        g: say(r => r.fh > r.fa), b: say(r => r.fh === r.fa), m: say(r => r.fh < r.fa),
        atti: top(r => r.fh), yedi: top(r => r.fa),
        ust25: say(r => r.fh + r.fa > 2.5), ust15: say(r => r.fh + r.fa > 1.5), kg: say(r => r.fh > 0 && r.fa > 0),
        yemedi: say(r => r.fa === 0), atamadi: say(r => r.fh === 0),
        yer: { ad: yer === 'ev' ? 'İç saha' : 'Deplasman', mac: yerL.length, g: yerL.filter(r => r.fh > r.fa).length, b: yerL.filter(r => r.fh === r.fa).length,
            m: yerL.filter(r => r.fh < r.fa).length, atti: yerL.reduce((t, r) => t + r.fh, 0), yedi: yerL.reduce((t, r) => t + r.fa, 0) },
        iyAtti: ort(k, r => r.hh), iyYedi: ort(k, r => r.ha),
        kornerKendi: ort(k, r => r.ch), kornerRakip: ort(k, r => r.ca), kart: ort(k, r => r.yh),
        son5: l.slice(-5).reverse().map((r, i) => { const x = k[k.length - 1 - i]; return { t: r.t, rakip: r.h === ad ? r.a : r.h, yer: r.h === ad ? 'İ' : 'D', skor: `${x.fh}-${x.fa}`, iy: x.hh != null ? `${x.hh}-${x.ha}` : null, s: sonuc(x) }; }),
        form: l.slice(-5).map((r, i) => sonuc(k[k.length - Math.min(5, l.length) + i])).join(''),
    };
}
// Bahsin şartı fonksiyonu: (r) → 1 tuttu, 0 tutmadı, -1 veri yok
function sartFn(q) {
    if (q.sab) { const P = PZ(), K = P.KAT.find(k => k.ad === q.sab); return K ? { f: r => P.sonuc(K, r), ad: K.ad } : null; }
    if (q.bk && BK[q.bk]) { const [g, a] = BK[q.bk]; return { f: r => g(r.fh, r.fa) ? 1 : 0, ad: a }; }
    return null;
}
// Bir takımın maçları, takım bu maçtaki yerindeymiş gibi çevrilip bahsin şartı sayılır (evMi: ev sahibi gibi)
function takimSart(rows, takim, evMi, f, once) {
    const l = rows.filter(r => (r.h === takim || r.a === takim) && (once == null || r.t < once)).sort((x, y) => x.t - y.t);
    const v = l.map(r => { const yerinde = (r.h === takim) === evMi; const s = f(yerinde ? r : cevir(r)); return { s, y: yerinde }; }).filter(x => x.s >= 0);
    const son = v.slice(-5), yv = v.filter(x => x.y);
    const t = a => a.filter(x => x.s === 1).length;
    return { t: t(v), n: v.length, yt: t(yv), yn: yv.length, st: t(son), sn: son.length };
}
const bahisSarti = (rows, ev, dep, q) => {
    const S = sartFn(q); if (!S) return null;
    return { ad: S.ad.replace('{ev}', ev).replace('{dep}', dep), ev: takimSart(rows, ev, true, S.f), dep: takimSart(rows, dep, false, S.f) };
};
// Ligdeki bu bahsin taban oranı (her maç, bahsin tarif ettiği yönde)
function tabanOran(rows, f, once) {
    let t = 0, n = 0;
    for (const r of rows) { if (once != null && r.t >= once) continue; const s = f(r); if (s >= 0) { n++; t += s; } }
    return n ? t / n : 0.5;
}
// Takım verisinin tek başına söylediği ihtimal: sezon, yer ve son 5 maç, taban orana çekilerek (az maçta aşırı yorum yapmasın)
const K_ST = 3;
function takimHiz(x, taban) {
    const k = (t, n) => (t + K_ST * taban) / (n + K_ST);
    return 0.45 * k(x.t, x.n) + 0.30 * k(x.yt, x.yn) + 0.25 * k(x.st, x.sn);
}
const K_KUCUL = 0.9;   // geçmiş testte uç bantlar fazla iddialı çıktı (%85 dedi, %80,5 tuttu): taban orana %10 çekilir
function veriIhtimali(B, taban) { const ham = (takimHiz(B.ev, taban) + takimHiz(B.dep, taban)) / 2; return taban + K_KUCUL * (ham - taban); }

// ---------- Bahis denetimi ----------
const yp = x => '%' + Math.round(x * 100);
const virg = (x, d = 2) => String(+x.toFixed(d)).replace('.', ',');
function bacakDenetim(V, q) {
    const B = V && V.bahis; if (!B) return null;
    const p = parseFloat(q.p), oran = parseFloat(q.oran), pb = parseFloat(q.pb);
    const taban = B.taban != null ? B.taban : 0.5, pe = veriIhtimali(B, taban);
    const E = V.ev, D = V.dep, bayrak = [];
    const san = (T, x, yer) => { if (x.sn >= 4 && x.st / x.sn <= 0.2 && taban >= 0.3) bayrak.push(`${T.ad} için bu şart son ${x.sn} maçın yalnız ${x.st}'inde oldu (formu kötü).`); if (x.n >= 8 && x.t / x.n <= 0.4 && taban >= 0.4) bayrak.push(`${T.ad} için bu şart sezonun yalnız %${Math.round(x.t / x.n * 100)}'inde oldu (${x.t}/${x.n}).`); };
    san(E, B.ev); san(D, B.dep);
    const sinirli = Math.min(B.ev.n, B.dep.n) < 8;
    if (sinirli) bayrak.push('Takımlardan birinin bu sezon 8\'den az maçı var, veri az.');
    let pk = isNaN(p) ? pe : 0.6 * p + 0.4 * pe;
    const fark = isNaN(p) ? 0 : p - pe;
    let seviye = pk >= 0.80 ? 2 : pk >= 0.68 ? 1 : 0;
    const dus = [];
    if (bayrak.filter(b => !b.startsWith('Takımlardan')).length) { seviye--; dus.push('form/sezon uyarısı'); }
    if (fark > 0.15) { seviye--; dus.push('bot takım verisinden çok iyimser'); }
    seviye = Math.max(0, seviye);
    const karar = ['OYNAMA', 'DİKKAT', 'OYNA'][seviye], simge = ['❌', '⚠️', '✅'][seviye];
    // Açıklama
    const par = [];
    if (!isNaN(p)) {
        const piy = !isNaN(oran) ? Math.min(0.97, 1 / oran / 1.07) : null;
        par.push(`Botun bu bahse verdiği ihtimal ${yp(p)}.` + (piy != null && !isNaN(pb) && q.tahmini !== '1' ? ` Bu yüzdenin büyük kısmı bahis sitesinin oranından geliyor (${virg(oran)} oranı site payı çıkarılınca yaklaşık ${yp(piy)} demek, ağırlığı %85); botun kendi istatistik modeli ${yp(pb)} diyor (ağırlığı %15).` : q.tahmini === '1' ? ' Bu oran tahminidir, bahis sitesinde kontrol et.' : ''));
    }
    const yerAd = (T, x, y) => `${T.ad}: ${x.n} maçın ${x.t}'inde (${yp(x.t / Math.max(1, x.n))}), ${y} ${x.yt}/${x.yn}, son ${x.sn} maçta ${x.st}/${x.sn}`;
    par.push(`Takım verisi (bu sezon, "${B.ad}" şartı): ${yerAd(E, B.ev, 'evinde')}. ${yerAd(D, B.dep, 'deplasmanda')}. Liginde bu şart genelde ${yp(taban)} oranında gerçekleşiyor. Tek başına takım verisi ${yp(pe)} diyor.`);
    if (!isNaN(p)) par.push(`Bot ile veri arasındaki fark ${virg(Math.abs(fark) * 100, 0)} puan (${fark > 0 ? 'bot daha iyimser' : 'veri daha iyimser'}). Denetimin karma ihtimali ${yp(pk)} (%60 bot, %40 veri).`);
    let deger = null;
    if (!isNaN(oran)) { deger = oran * pk - 1; par.push(`Bu oranda (${virg(oran)}) başa baş için %${Math.round(100 / oran)} gerekiyor; denetimin ihtimali ${yp(pk)} → ${deger >= 0 ? 'oran ihtimale göre değerli' : 'oran ihtimale göre ucuz değil (uzun vadede ' + virg(Math.abs(deger) * 100, 0) + ' puan eksi)'}.`); }
    if (bayrak.length) par.push('Uyarılar: ' + bayrak.join(' '));
    par.push(`Karar: ${simge} ${karar}.` + (dus.length ? ` (${dus.join(' ve ')} yüzünden bir kademe düşürüldü)` : ''));
    return { seviye, karar, simge, pk: +pk.toFixed(4), pVeri: +pe.toFixed(4), pBot: isNaN(p) ? null : p, fark: +fark.toFixed(4), taban: +taban.toFixed(4), deger: deger == null ? null : +deger.toFixed(3), bayrak, aciklama: par };
}
async function bacakIstat(b) {   // bir kupon bacağının istatistik + denetimi
    const V = istatistik(b);
    return { V, d: V && V.bahis ? bacakDenetim(V, b) : null };
}
async function kuponDenetim(bacaklar) {
    const liste = [];
    for (const b of bacaklar.slice(0, 40)) {
        const { V, d } = await bacakIstat(b);
        const oz = T => ({ ad: T.ad, sira: T.sira, g: T.g, b: T.b, m: T.m, atti: T.atti, yedi: T.yedi, mac: T.mac, form: T.form });
        liste.push({ id: b.id, ev: b.ev, dep: b.dep, bahis: b.bahis || (V && V.bahis && V.bahis.ad) || '', oran: +b.oran || null, ozet: V && V.ev ? { ev: oz(V.ev), dep: oz(V.dep) } : null, d, yok: !d ? (V && (V.yok || V.hata) || 'Bu bahis türü için denetim yok') : null });
    }
    const dl = liste.filter(x => x.d), n = liste.length;
    const oranT = liste.reduce((t, x) => t * (x.oran || 1), 1), pBotT = dl.reduce((t, x) => t * (x.d.pBot != null ? x.d.pBot : x.d.pk), 1), pkT = dl.reduce((t, x) => t * x.d.pk, 1);
    const say = [0, 1, 2].map(i => dl.filter(x => x.d.seviye === i).length);
    const karar = !dl.length ? { karar: 'BELİRSİZ', simge: '❔' } : say[0] ? { karar: 'OYNANMAZ', simge: '❌' } : say[1] ? { karar: 'DİKKAT', simge: '⚠️' } : { karar: 'OYNANIR', simge: '✅' };
    // En zayıf halka çıkarılırsa
    let zayif = null;
    if (dl.length > 1) {
        const w = dl.slice().sort((a, b) => a.d.seviye - b.d.seviye || a.d.pk - b.d.pk)[0];
        if (w.d.seviye < 2) zayif = { ev: w.ev, dep: w.dep, bahis: w.bahis, simge: w.d.simge, oran: oranT / (w.oran || 1), pk: pkT / w.d.pk };
    }
    const par = [];
    par.push(`Kuponda ${n} bahis var: ${say[2]} ✅ destekleniyor, ${say[1]} ⚠️ dikkat, ${say[0]} ❌ zayıf halka${n - dl.length ? `, ${n - dl.length} tanesi denetlenemedi` : ''}.`);
    par.push(`Toplam oran ${virg(oranT)}. Botun toplam tutma ihtimali ${yp(pBotT)}${pBotT < 0.1 ? ' (yaklaşık ' + virg(pBotT * 100, 1) + '%)' : ''}; takım verisini de katan denetim ihtimali ${pkT < 0.1 ? virg(pkT * 100, 1) + '%' : yp(pkT)}. Bu oranda uzun vadede başa baş için ${yp(1 / oranT)} gerekir.`);
    if (zayif) par.push(`En zayıf halka: ${zayif.simge} ${zayif.ev} - ${zayif.dep}, ${zayif.bahis}. Onu çıkarırsan oran ${virg(zayif.oran)}, denetim ihtimali ${zayif.pk < 0.1 ? virg(zayif.pk * 100, 1) + '%' : yp(zayif.pk)} olur.`);
    par.push(karar.karar === 'OYNANMAZ' ? 'Sonuç: bu haliyle önermem; kırmızı işaretli bahisi çıkar ya da değiştir.' : karar.karar === 'DİKKAT' ? 'Sonuç: oynanabilir ama sarı işaretli bahisler kuponu zayıflatıyor; mümkünse onları da gözden geçir.' : karar.karar === 'OYNANIR' ? 'Sonuç: bütün bahisler hem bota hem takım verisine göre sağlam görünüyor. Yine de hiçbir kupon garanti değildir.' : 'Sonuç: denetlenecek bahis bulunamadı.');
    return { karar: karar.karar, simge: karar.simge, say, oran: +oranT.toFixed(2), pBot: +pBotT.toFixed(5), pk: +pkT.toFixed(5), zayif, aciklama: par, bacak: liste };
}

// ---------- Denetimin kendi testi (geçmiş) ----------
// Her maç için yalnız o maçtan ÖNCEKİ sezon maçlarıyla "veri ihtimali" hesaplanır, sonuçla karşılaştırılır.
// Botun/piyasanın ihtimali geçmiş için elde olmadığından burada yalnız denetimin takım verisi kısmı sınanır.
const TEST_BAHIS = ['MS 1 ({ev})', 'MS 2 ({dep})', 'Çifte şans 1X', 'Çifte şans X2', 'Maç 1.5 Üst', 'Maç 2.5 Üst', 'Maç 2.5 Alt', 'Maç 3.5 Alt', 'Karşılıklı gol var', 'Karşılıklı gol yok', '{ev} 0.5 Üst', '{dep} 0.5 Üst', '{ev} 1.5 Üst', '{dep} 1.5 Üst'];
let TS = { son: -1, v: null };
function denetimTesti() {
    const D = TH().D;
    if (TS.v && TS.son === D.son) return TS.v;
    const P = PZ(), bantlar = [[0, 0.5], [0.5, 0.6], [0.6, 0.7], [0.7, 0.8], [0.8, 1.01]];
    const B = bantlar.map(([lo, hi]) => ({ lo, hi, n: 0, p: 0, t: 0 })), tum = { n: 0, bs: 0, bsTaban: 0, t: 0 };
    const sirt = { bayrakli: { n: 0, p: 0, t: 0 }, temiz: { n: 0, p: 0, t: 0 } };
    for (const [kod, hepsi] of Object.entries(D.maclar)) {
        const rows = hepsi.filter(r => r.t >= sezonBasi()).sort((a, b) => a.t - b.t); if (rows.length < 40) continue;
        for (const ad of TEST_BAHIS) {
            const K = P.KAT.find(k => k.ad === ad); if (!K) continue;
            const f = r => P.sonuc(K, r);
            // tüm takımlar için, her maçtan önceki bahis geçmişi (artımlı)
            const gec = new Map();
            let tT = 0, tN = 0;
            for (const r of rows) {
                const he = gec.get(r.h) || [], de = gec.get(r.a) || [];
                if (he.length >= 6 && de.length >= 6 && tN >= 30) {
                    const taban = tT / tN;
                    const st = (l, yer) => { const v = l.map(x => ({ s: x.s[yer ? 'ev' : 'dep'], y: x.y === yer })).filter(x => x.s >= 0), son = v.slice(-5), yv = v.filter(x => x.y), c = a => a.filter(x => x.s === 1).length; return { t: c(v), n: v.length, yt: c(yv), yn: yv.length, st: c(son), sn: son.length }; };
                    const pe = veriIhtimali({ ev: st(he, true), dep: st(de, false) }, taban), o = f(r);
                    if (o >= 0) {
                        const b = B.find(x => pe >= x.lo && pe < x.hi); b.n++; b.p += pe; b.t += o;
                        tum.n++; tum.bs += (pe - o) ** 2; tum.bsTaban += (taban - o) ** 2; tum.t += o;
                    }
                }
                // sonuçları ekle (her takım için iki yönde)
                const o1 = f(r);
                const fh = r, fa = cevir(r);
                const kayit = (takim, gercekEv) => {
                    const l = gec.get(takim) || [];
                    const asEv = gercekEv ? f(fh) : f(fa), asDep = gercekEv ? f(fa) : f(fh);
                    l.push({ s: { ev: asEv, dep: asDep }, y: gercekEv }); gec.set(takim, l);
                };
                kayit(r.h, true); kayit(r.a, false);
                if (o1 >= 0) { tT += o1; tN++; }
            }
        }
    }
    const bandRows = B.filter(b => b.n).map(b => ({ aralik: `%${Math.round(b.lo * 100)}–${b.hi > 1 ? '100' : Math.round(b.hi * 100)}`, n: b.n, tahmin: +(b.p / b.n * 100).toFixed(1), gercek: +(b.t / b.n * 100).toFixed(1) }));
    const v = { guncel: Date.now(), n: tum.n, tahmin: tum.n ? +(B.reduce((t, b) => t + b.p, 0) / tum.n * 100).toFixed(1) : null, gercek: tum.n ? +(tum.t / tum.n * 100).toFixed(1) : null,
        brier: tum.n ? +(tum.bs / tum.n).toFixed(4) : null, brierTaban: tum.n ? +(tum.bsTaban / tum.n).toFixed(4) : null, bantlar: bandRows, bahisSay: TEST_BAHIS.length };
    TS = { son: D.son, v };
    return v;
}

const CACHE = new Map();
function istatistik(q) {
    const D = TH().D;
    if (!D.son && !Object.keys(D.maclar).length) return { hazirlaniyor: true };
    const key = JSON.stringify([q.kod, q.mev, q.mdep, q.ev, q.dep, q.sab, q.bk, D.son]);
    const c = CACHE.get(key); if (c && Date.now() - c.t < 10 * 60e3) return c.v;
    const k = kaynakBul(q);
    let v;
    if (!k || !k.rows || !k.rows.length) v = { yok: 'Bu maçın takımları için bu sezonun istatistiği bulunamadı.' };
    else {
        const tablo = puanTablosu(k.rows);
        const h2h = k.rows.filter(r => (r.h === k.ev && r.a === k.dep) || (r.h === k.dep && r.a === k.ev)).sort((x, y) => y.t - x.t)
            .map(r => ({ t: r.t, ev: r.h, dep: r.a, skor: `${r.fh}-${r.fa}`, iy: r.hh != null ? `${r.hh}-${r.ha}` : null }));
        v = { kaynak: k.kaynak === 'fd' ? 'football-data' : 'ESPN', ayrinti: k.kaynak === 'fd' && k.rows.some(r => r.ch != null), lig: k.lig,
            ev: takimOzeti(k.rows, k.ev, 'ev', tablo), dep: takimOzeti(k.rows, k.dep, 'dep', tablo), h2h, bahis: (() => { const x = bahisSarti(k.rows, k.ev, k.dep, q), S = sartFn(q); if (x) x.taban = tabanOran(k.rows, S.f); return x; })(),
            sonMac: Math.max(...k.rows.map(r => r.t)) };
    }
    if (CACHE.size > 3000) CACHE.clear();
    CACHE.set(key, { t: Date.now(), v });
    return v;
}

module.exports = function istatistikModul(app) {
    const express = require('express');
    app.get('/istatistik-ui.js', (req, res) => res.sendFile(path.join(__dirname, 'istatistik-ui.js')));
    app.get('/api/istatistik', (req, res) => {
        try {
            const V = istatistik(req.query);
            if (V && V.bahis && req.query.p != null) { const d = bacakDenetim(V, req.query); return res.json({ ...V, denetim: d }); }
            res.json(V);
        } catch (e) { res.status(500).json({ hata: e.message }); }
    });
    app.post('/api/denetim', express.json({ limit: '200kb' }), async (req, res) => {
        try { const l = Array.isArray(req.body && req.body.bacak) ? req.body.bacak : []; if (!l.length) return res.status(400).json({ hata: 'Kupon boş.' }); res.json(await kuponDenetim(l)); }
        catch (e) { res.status(500).json({ hata: e.message }); }
    });
    app.get('/api/denetim/test', (req, res) => { try { if (!TH().D.son) return res.json({ hazirlaniyor: true }); res.json(denetimTesti()); } catch (e) { res.status(500).json({ hata: e.message }); } });
};
module.exports._test = { bacakDenetim, kuponDenetim, denetimTesti, istatistik, kaynakBul, takimOzeti, bahisSarti, puanTablosu, cevir, BK };
