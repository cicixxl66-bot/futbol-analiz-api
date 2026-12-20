// =====================================================================
//  HAZIR KUPON — bu sezonun verisinden, oran KULLANMADAN
//  Her maç için aynı maçta birbirini destekleyen bahislerden (gol, İY/2Y
//  gol, kart, korner) birlikte tutma olasılığı yüksek kombin kurar;
//  en sağlam maçlardan çok maçlı kupon yapar; kuponu PNG resim olarak
//  çizer ve Telegram'a gönderir. Yorum: verilerden kural tabanlı; .env'de
//  GEMINI_API_KEY varsa yapay zekâ yorumu eklenir.
// =====================================================================
const path = require('path');
const T = require('./tahmin');
const AV = require('./avrupa');

const AYAR = {
    minBacak: 0.70,     // bir bacağın en düşük olasılığı
    minKombin: 0.65,    // tek maç kombininin en düşük olasılığı
    bacakMin: 2, bacakMax: 3,
    gereksiz: 0.03,     // her bacak kombinin olasılığını en az bu kadar düşürmeli
};

// ---------- Gol ızgarası (İY ev, İY dep, 2Y ev, 2Y dep) ----------
const G = 8, N = G ** 4;
const H1 = new Uint8Array(N), A1 = new Uint8Array(N), H2 = new Uint8Array(N), A2 = new Uint8Array(N);
for (let c = 0; c < N; c++) { H1[c] = Math.floor(c / G ** 3); A1[c] = Math.floor(c / G ** 2) % G; H2[c] = Math.floor(c / G) % G; A2[c] = c % G; }
const pois = l => { const a = []; let p = Math.exp(-l); for (let k = 0; k < G; k++) { a.push(p); p = p * l / (k + 1); } return a; };
function izgara(m) {
    const [a, b, c, d] = [m.l1e, m.l1d, m.l2e, m.l2d].map(pois), P = new Float64Array(N); let s = 0;
    for (let i = 0; i < N; i++) { P[i] = a[H1[i]] * b[A1[i]] * c[H2[i]] * d[A2[i]]; s += P[i]; }
    for (let i = 0; i < N; i++) P[i] /= s;
    return P;
}
const maske = f => { const k = new Uint8Array(N); for (let i = 0; i < N; i++) k[i] = f(H1[i], A1[i], H2[i], A2[i]) ? 1 : 0; return k; };
function negbin(mu, phi, n = 40) {
    if (phi <= 1.02) { const a = []; let p = Math.exp(-mu); for (let k = 0; k <= n; k++) { a.push(p); p = p * mu / (k + 1); } return a; }
    const r = mu / (phi - 1), q = r / (r + mu), a = []; let v = Math.pow(q, r);
    for (let k = 0; k <= n; k++) { a.push(v); v = v * (k + r) / (k + 1) * (1 - q); }
    return a;
}
const ust = (d, c) => d.reduce((s, p, k) => s + (k > c ? p : 0), 0);

// ---------- Bacak kataloğu ----------
function bacaklar(mm, minP = AYAR.minBacak) {
    const { m, ev, dep } = mm, P = izgara(m), out = [];
    const gol = (ad, grup, f) => { const mk = maske(f); let p = 0; for (let i = 0; i < N; i++) if (mk[i]) p += P[i]; out.push({ ad, grup, tur: 'gol', mk, p }); };
    const T_ = (h1, a1, h2, a2) => h1 + a1 + h2 + a2, IY = (h1, a1) => h1 + a1, Y2 = (h1, a1, h2, a2) => h2 + a2;
    const EV = (h1, a1, h2) => h1 + h2, DP = (h1, a1, h2, a2) => a1 + a2;
    for (const c of [0.5, 1.5, 2.5, 3.5, 4.5]) { gol(`Maç ${c} Üst`, 'ms', (...x) => T_(...x) > c); gol(`Maç ${c} Alt`, 'ms', (...x) => T_(...x) < c); }
    for (const c of [0.5, 1.5, 2.5]) {
        gol(`İY ${c} Üst`, 'iy', (...x) => IY(...x) > c); gol(`İY ${c} Alt`, 'iy', (...x) => IY(...x) < c);
        gol(`2Y ${c} Üst`, '2y', (...x) => Y2(...x) > c); gol(`2Y ${c} Alt`, '2y', (...x) => Y2(...x) < c);
        gol(`${ev} ${c} Üst`, 'evg', (...x) => EV(...x) > c); gol(`${ev} ${c} Alt`, 'evg', (...x) => EV(...x) < c);
        gol(`${dep} ${c} Üst`, 'depg', (...x) => DP(...x) > c); gol(`${dep} ${c} Alt`, 'depg', (...x) => DP(...x) < c);
    }
    gol(`MS 1 (${ev})`, 'ms1x2', (...x) => EV(...x) > DP(...x)); gol(`MS 2 (${dep})`, 'ms1x2', (...x) => EV(...x) < DP(...x)); gol('MS Beraberlik', 'ms1x2', (...x) => EV(...x) === DP(...x));
    gol('KG Var', 'kg', (...x) => EV(...x) > 0 && DP(...x) > 0); gol('KG Yok', 'kg', (...x) => !(EV(...x) > 0 && DP(...x) > 0));
    gol('İY KG Yok', 'iykg', (h1, a1) => !(h1 > 0 && a1 > 0));
    gol('Çifte Şans 1X', 'cs', (...x) => EV(...x) >= DP(...x)); gol('Çifte Şans X2', 'cs', (...x) => EV(...x) <= DP(...x)); gol('Çifte Şans 12', 'cs', (...x) => EV(...x) !== DP(...x));
    const kart = negbin(m.ye + m.yd, m.phiY), korner = negbin(m.ce + m.cd, m.phiC);
    for (const c of [2.5, 3.5, 4.5, 5.5]) { out.push({ ad: `Sarı Kart ${c} Üst`, grup: 'kart', tur: 'bag', p: ust(kart, c) }, { ad: `Sarı Kart ${c} Alt`, grup: 'kart', tur: 'bag', p: 1 - ust(kart, c) }); }
    for (const c of [8.5, 9.5, 10.5, 11.5, 12.5]) { out.push({ ad: `Korner ${c} Üst`, grup: 'korner', tur: 'bag', p: ust(korner, c) }, { ad: `Korner ${c} Alt`, grup: 'korner', tur: 'bag', p: 1 - ust(korner, c) }); }
    // Yalnızca maç sonu verisi olan liglerde (Avusturya, Danimarka, Norveç...) sadece maç sonucu ve çifte şans:
    // bu liglerde testte değer gösteren tek pazar bu; İY, kart, korner verisi zaten yok
    const kullan = m.sadeceMS ? out.filter(l => l.grup === 'ms1x2' || l.grup === 'cs') : out;
    return { P, legs: kullan.filter(l => l.p >= minP && l.p < 0.985), hepsi: kullan };
}
function kombinP(P, legs) {
    const g = legs.filter(l => l.tur === 'gol'); let pg = 1;
    if (g.length) { pg = 0; for (let i = 0; i < N; i++) { let ok = true; for (const l of g) if (!l.mk[i]) { ok = false; break; } if (ok) pg += P[i]; } }
    return legs.filter(l => l.tur !== 'gol').reduce((p, l) => p * l.p, pg);
}
// Genel kombin arayıcı: izin verilen bacaklardan, olasılığı minKombin'i geçenler içinde adil oranı en yüksek olan
function kombinAra(mm, { gerekli = null, filtre = () => true, minBacak = AYAR.minBacak, minKombin = AYAR.minKombin, bacakMin = AYAR.bacakMin, bacakMax = AYAR.bacakMax, hazir = null } = {}) {
    const B = hazir || bacaklar(mm, Math.min(minBacak, 0.5));
    const P = B.P, L = B.hepsi.filter(l => l.p >= minBacak && l.p < 0.985 && filtre(l)).sort((a, b) => b.p - a.p).slice(0, 22);
    let en = null;
    const dene = sec => {
        if (new Set(sec.map(l => l.grup)).size !== sec.length) return;
        if (gerekli && !sec.some(gerekli)) return;
        const p = sec.length === 1 ? sec[0].p : kombinP(P, sec); if (p < minKombin) return;
        if (sec.length > 1) for (let i = 0; i < sec.length; i++) if (kombinP(P, sec.filter((x, j) => j !== i)) - p < AYAR.gereksiz) return;
        const skor = (1 / p) * (1 + 0.02 * sec.length);
        if (!en || skor > en.skor) en = { sec, p, skor };
    };
    for (let i = 0; i < L.length; i++) {
        if (bacakMin <= 1) dene([L[i]]);
        if (bacakMax >= 2) for (let j = i + 1; j < L.length; j++) {
            dene([L[i], L[j]]);
            if (bacakMax >= 3) for (let k = j + 1; k < L.length; k++) dene([L[i], L[j], L[k]]);
        }
    }
    return en && { bacaklar: en.sec.map(l => ({ ad: l.ad, olasilik: l.p })), olasilik: en.p, adilOran: 1 / en.p };
}
// Bir maç için en iyi kombin: olasılık eşiğini geçenler içinde adil oranı en yüksek olan
function enIyiKombin(mm) { return kombinAra(mm); }
function enIyiKombinEski(mm) {
    const { P, legs } = bacaklar(mm);
    const L = legs.sort((a, b) => b.p - a.p).slice(0, 22);
    let en = null;
    const dene = sec => {
        if (new Set(sec.map(l => l.grup)).size !== sec.length) return;        // aynı pazardan iki bacak yok
        const p = kombinP(P, sec); if (p < AYAR.minKombin) return;
        for (let i = 0; i < sec.length; i++) if (kombinP(P, sec.filter((x, j) => j !== i)) - p < AYAR.gereksiz) return;
        const skor = (1 / p) * (1 + 0.02 * sec.length);
        if (!en || skor > en.skor) en = { sec, p, skor };
    };
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
        dene([L[i], L[j]]);
        if (AYAR.bacakMax >= 3) for (let k = j + 1; k < L.length; k++) dene([L[i], L[j], L[k]]);
    }
    return en && { bacaklar: en.sec.map(l => ({ ad: l.ad, olasilik: l.p })), olasilik: en.p, adilOran: 1 / en.p };
}

// ---------- Yorum (kural tabanlı, istenirse yapay zekâ) ----------
const f1 = x => (Math.round(x * 10) / 10).toFixed(1);
function kuralYorum(mm, k) {
    const { m, ev, dep, ortEv: a, ortDep: b } = mm;
    const bek = m.l1e + m.l1d + m.l2e + m.l2d, iy = m.l1e + m.l1d, kart = m.ye + m.yd;
    const p = [];
    p.push(`Beklenen gol ${f1(bek)} (İY ${f1(iy)}).`);
    p.push(`${ev} bu sezon maç başı ${f1(a.golAtti)} atıp ${f1(a.golYedi)} yedi; ${dep} ${f1(b.golAtti)} atıp ${f1(b.golYedi)} yedi.`);
    if (k.bacaklar.some(x => /Kart/.test(x.ad))) p.push(`Kart beklentisi ${f1(kart)}; ${ev} maç başı ${f1(a.kart)}, ${dep} ${f1(b.kart)} sarı görüyor.`);
    if (k.bacaklar.some(x => /Alt|Üst/.test(x.ad) && !/Kart|Korner/.test(x.ad))) p.push(`2.5 üst biten maç oranı: ${ev} %${Math.round(a.ustu25 * 100)}, ${dep} %${Math.round(b.ustu25 * 100)}.`);
    return p.join(' ');
}
async function aiYorum(metin) {
    const key = process.env.GEMINI_API_KEY; if (!key) return null;
    try {
        const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20000),
            body: JSON.stringify({ contents: [{ parts: [{ text: `Aşağıdaki futbol istatistiklerinden, kupon için 2 cümlelik sade Türkçe bir yorum yaz. Kesinlik iddia etme, sayıları koru, emoji kullanma.\n\n${metin}` }] }] }),
        });
        const j = await r.json();
        return j?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
    } catch (e) { return null; }
}

// ---------- Kupon kurma ----------
async function kuponKur({ macSayisi = 3, bitis } = {}) {
    const IC = require('./fikstur');
    const simdi = Date.now();
    const son = bitis || (() => { const d = new Date(); d.setHours(23, 59, 59, 999); return d.getTime(); })();
    const adaylar = [];
    for (const { g, c } of IC.tumMaclar()) {
        const bas = g.start_ts * 1000;
        if (IC.canliMi(g) || bas < simdi + 10 * 60e3 || bas > son) continue;
        const mm = T.macModeli({ ligId: c.id, ligAd: c.name, ev: g.team1_name, dep: g.team2_name, zaman: bas });
        if (!mm || mm.ortEv.mac < 6 || mm.ortDep.mac < 6) continue;           // bu sezon en az 6 maç verisi
        const k = enIyiKombin(mm); if (!k) continue;
        const evAd = g.team1_name.trim(), depAd = g.team2_name.trim();
        k.bacaklar = k.bacaklar.map(b => ({ ...b, ad: b.ad.split(mm.ev).join(evAd).split(mm.dep).join(depAd) }));
        adaylar.push({ id: g.id, ev: evAd, dep: depAd, lig: mm.lig, baslama: bas, mm, k });
    }
    adaylar.sort((x, y) => y.k.olasilik - x.k.olasilik);
    const sec = adaylar.slice(0, macSayisi).sort((x, y) => x.baslama - y.baslama);
    for (const s of sec) {
        s.yorum = kuralYorum(s.mm, s.k);
        const ai = await aiYorum(`${s.ev} - ${s.dep} (${s.lig}). Kombin: ${s.k.bacaklar.map(b => b.ad).join(' + ')} (olasılık %${Math.round(s.k.olasilik * 100)}). Veriler: ${s.yorum}`);
        if (ai) { s.yorum = ai; s.ai = true; }
    }
    const p = sec.reduce((t, s) => t * s.k.olasilik, 1);
    return {
        tarih: new Date().toISOString(), macSayisi: sec.length, adayMac: adaylar.length,
        olasilik: p, adilOran: sec.length ? 1 / p : null,
        maclar: sec.map(({ mm, ...s }) => s),
    };
}

// ---------- Resim ----------
let CANVAS = null;
function canvasYukle() {
    if (CANVAS) return CANVAS;
    const c = require('@napi-rs/canvas');
    const f = n => path.join(__dirname, 'fonts', n);
    c.GlobalFonts.registerFromPath(f('Inter_400Regular.ttf'), 'Inter');
    c.GlobalFonts.registerFromPath(f('Inter_600SemiBold.ttf'), 'InterSemi');
    c.GlobalFonts.registerFromPath(f('Inter_800ExtraBold.ttf'), 'InterBold');
    return CANVAS = c;
}
function sar(ctx, metin, maxW) {
    const kel = metin.split(' '), sat = []; let s = '';
    for (const k of kel) { const t = s ? s + ' ' + k : k; if (ctx.measureText(t).width > maxW && s) { sat.push(s); s = k; } else s = t; }
    if (s) sat.push(s); return sat;
}
function resimCiz(kupon) {
    const { createCanvas } = canvasYukle();
    const W = 1080, PAD = 48;
    const tmp = createCanvas(W, 100).getContext('2d'); tmp.font = '24px Inter';
    const satirlar = kupon.maclar.map(m => sar(tmp, m.yorum || '', W - PAD * 2 - 40));
    const macH = kupon.maclar.map((m, i) => 132 + m.k.bacaklar.length * 46 + satirlar[i].length * 32 + 24);
    const H = 210 + macH.reduce((a, b) => a + b + 18, 0) + 200;
    const cv = createCanvas(W, H), x = cv.getContext('2d');
    const ACC = '#f6c21b', BG = '#141414', CARD = '#1f1f1f', MUTED = '#9a9a9a', GREEN = '#2fbf5a';
    x.fillStyle = BG; x.fillRect(0, 0, W, H);
    // Başlık
    x.fillStyle = ACC; x.beginPath(); x.roundRect(PAD, 48, 64, 64, 14); x.fill();
    x.fillStyle = '#1a1400'; x.font = '30px InterBold'; x.textAlign = 'center'; x.fillText('FA', PAD + 32, 91); x.textAlign = 'left';
    x.fillStyle = '#ffffff'; x.font = '40px InterBold'; x.fillText('FutbolAnaliz', PAD + 84, 84);
    x.fillStyle = MUTED; x.font = '24px Inter';
    const gun = new Date(kupon.tarih).toLocaleDateString('tr-TR', { day: '2-digit', month: 'long', year: 'numeric', weekday: 'long', timeZone: 'Europe/Istanbul' });
    x.fillText(`${kupon.baslik || 'Hazır Kupon'} · ${gun}`, PAD + 84, 116);
    x.fillStyle = ACC; x.font = '26px InterSemi'; x.textAlign = 'right'; x.fillText(`${kupon.macSayisi} MAÇ`, W - PAD, 84); x.textAlign = 'left';
    let y = 170;
    kupon.maclar.forEach((m, i) => {
        const h = macH[i];
        x.fillStyle = CARD; x.beginPath(); x.roundRect(PAD, y, W - PAD * 2, h, 18); x.fill();
        x.fillStyle = ACC; x.fillRect(PAD, y + 20, 6, 60);
        let fs = 32; const baslik = `${m.ev} - ${m.dep}`;
        do { x.font = `${fs}px InterBold`; } while (x.measureText(baslik).width > W - PAD * 2 - 230 && --fs > 20);
        x.fillStyle = '#ffffff'; x.fillText(baslik, PAD + 30, y + 52);
        const saat = new Date(m.baslama).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' });
        x.fillStyle = MUTED; x.font = '22px Inter'; x.fillText(`${m.lig} · ${saat}`, PAD + 30, y + 86);
        x.textAlign = 'right'; x.fillStyle = ACC; x.font = '36px InterBold'; x.fillText(m.k.adilOran.toFixed(2), W - PAD - 28, y + 54);
        x.fillStyle = MUTED; x.font = '20px Inter'; x.fillText(`tutma %${Math.round(m.k.olasilik * 100)}`, W - PAD - 28, y + 84); x.textAlign = 'left';
        let yy = y + 132;
        for (const b of m.k.bacaklar) {
            x.fillStyle = GREEN; x.beginPath(); x.arc(PAD + 40, yy - 9, 8, 0, Math.PI * 2); x.fill();
            x.fillStyle = '#e9e9e9'; x.font = '27px InterSemi'; x.fillText(b.ad, PAD + 62, yy);
            x.textAlign = 'right'; x.fillStyle = MUTED; x.font = '22px Inter'; x.fillText(`%${Math.round(b.olasilik * 100)}`, W - PAD - 28, yy); x.textAlign = 'left';
            yy += 46;
        }
        x.fillStyle = '#b8b8b8'; x.font = '24px Inter';
        satirlar[i].forEach((s, j) => x.fillText(s, PAD + 30, yy + 6 + j * 32));
        y += h + 18;
    });
    // Alt bilgi
    y += 10;
    x.fillStyle = '#191919'; x.beginPath(); x.roundRect(PAD, y, W - PAD * 2, 120, 18); x.fill();
    const kutu = (etiket, deger, xx, renk) => { x.fillStyle = MUTED; x.font = '22px Inter'; x.fillText(etiket, xx, y + 44); x.fillStyle = renk; x.font = '40px InterBold'; x.fillText(deger, xx, y + 92); };
    kutu('Toplam adil oran', kupon.adilOran ? kupon.adilOran.toFixed(2) : '-', PAD + 30, ACC);
    kutu('Tutma olasılığı', `%${Math.round(kupon.olasilik * 100)}`, PAD + 330, '#ffffff');
    kutu('Maç başı', `%${Math.round(Math.pow(kupon.olasilik, 1 / Math.max(1, kupon.macSayisi)) * 100)}`, PAD + 620, '#ffffff');
    x.fillStyle = '#6d6d6d'; x.font = '19px Inter';
    x.fillText('Olasılıklar geçmiş maç verisinden hesaplanır; garanti değildir. Adil oran = 1 ÷ olasılık.', PAD, y + 160);
    return cv.toBuffer('image/png');
}

// ---------- Telegram ----------
async function telegramaGonder(png, kupon) {
    const tok = process.env.TELEGRAM_BOT_TOKEN, chat = process.env.TELEGRAM_CHAT_ID;
    if (!tok || !chat) throw new Error('TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID tanımlı değil');
    const satir = kupon.maclar.map(m => `⚽ <b>${m.ev} - ${m.dep}</b>\n   ${m.k.bacaklar.map(b => b.ad).join(' + ')}  (%${Math.round(m.k.olasilik * 100)})`).join('\n');
    const fd = new FormData();
    fd.append('chat_id', chat);
    fd.append('caption', `🎯 <b>${kupon.baslik || 'Hazır Kupon'}</b> · ${kupon.macSayisi} maç\n${satir}\n\nToplam adil oran <b>${kupon.adilOran.toFixed(2)}</b> · tutma %${Math.round(kupon.olasilik * 100)}`.slice(0, 1024));
    fd.append('parse_mode', 'HTML');
    fd.append('photo', new Blob([png], { type: 'image/png' }), 'kupon.png');
    const r = await fetch(`https://api.telegram.org/bot${tok}/sendPhoto`, { method: 'POST', body: fd });
    const j = await r.json(); if (!j.ok) throw new Error('Telegram: ' + (j.description || r.status));
    return true;
}

// ---------- Puan durumu (bu sezon, veriden) ----------
function puanDurumu(kod) {
    const rows = (T._test.D.maclar[kod] || []), t = {};
    const ek = (ad) => (t[ad] = t[ad] || { ad, o: 0, p: 0, av: 0 });
    for (const r of rows) {
        const h = ek(r.h), a = ek(r.a); h.o++; a.o++; h.av += r.fh - r.fa; a.av += r.fa - r.fh;
        if (r.fh > r.fa) h.p += 3; else if (r.fh < r.fa) a.p += 3; else { h.p++; a.p++; }
    }
    const sira = Object.values(t).sort((x, y) => y.p - x.p || y.av - x.av);
    sira.forEach((x, i) => x.sira = i + 1);
    return { n: sira.length, takim: Object.fromEntries(sira.map(x => [x.ad, x])) };
}

// ---------- Kategoriler ----------
const KATEGORI = {
    ilk3:  { ad: 'İlk 3', aciklama: 'Ligin ilk 3 takımının maçları; o takımın lehine bahisler.' },
    orta:  { ad: 'Orta Sıra', aciklama: 'İki takımın da puan tablosunun ortasında olduğu maçlar; tek maç kombinleri.' },
    galip: { ad: 'Galipler', aciklama: 'Maç sonucu tahmini en net olan maçlar.' },
    ust25: { ad: '2.5 Üst', aciklama: '2.5 üst olasılığı en yüksek maçlar.' },
    karma: { ad: 'Karma', aciklama: 'Bütün maçlardan en sağlam tek maç kombinleri (gol, yarı, kart, korner).' },
    sampiyon: { ad: 'Şampiyonlar Ligi', aciklama: 'Şampiyonlar Ligi maçları; yalnızca maç sonucu ve gol bahisleri.' },
    avrupa: { ad: 'Avrupa ve Konferans', aciklama: 'Avrupa Ligi ve Konferans Ligi maçları; yalnızca maç sonucu ve gol bahisleri.' },
};
let KCACHE = { k: '', t: 0, v: null };
async function kategoriler(bitis) {
    const anahtar = `${bitis}|${AV._test.D.son}`;
    if (KCACHE.k === anahtar && Date.now() - KCACHE.t < 10 * 60e3) return KCACHE.v;
    const IC = require('./fikstur'), simdi = Date.now(), pdCache = {};
    const secim = { ilk3: [], orta: [], galip: [], ust25: [], karma: [], sampiyon: [], avrupa: [] };
    let uygun = 0;
    for (const { g, c } of IC.tumMaclar()) {
        const bas = g.start_ts * 1000;
        if (IC.canliMi(g) || bas < simdi + 10 * 60e3 || (bitis && bas > bitis)) continue;
        const mm = T.macModeli({ ligId: c.id, ligAd: c.name, ev: g.team1_name, dep: g.team2_name, zaman: bas });
        if (!mm || mm.ortEv.mac < 6 || mm.ortDep.mac < 6) continue;
        uygun++;
        const pd = pdCache[mm.kod] = pdCache[mm.kod] || puanDurumu(mm.kod);
        const se = pd.takim[mm.ev]?.sira, sd = pd.takim[mm.dep]?.sira;
        const temel = { id: g.id, ev: g.team1_name.trim(), dep: g.team2_name.trim(), evSira: se, depSira: sd, ligTakim: pd.n, lig: mm.lig, ligKod: mm.kod, baslama: bas };
        const B = bacaklar(mm, 0.45);
        const adDuzelt = a => a.split(mm.ev).join(temel.ev).split(mm.dep).join(temel.dep);
        const ek = (kat, k, not) => { if (k) secim[kat].push({ ...temel, ...k, bacaklar: k.bacaklar.map(b => ({ ...b, ad: adDuzelt(b.ad) })), not: not && adDuzelt(not) }); };
        // Karma + Orta sıra: tek maç kombinleri
        const karma = kombinAra(mm, { hazir: B });
        ek('karma', karma);
        const ortaMi = r => r && r > Math.round(pd.n * 0.3) && r <= Math.round(pd.n * 0.7);
        if (ortaMi(se) && ortaMi(sd)) ek('orta', karma);
        // İlk 3: ilk 3'teki takımın lehine
        const ust = [se <= 3 ? { ad: mm.ev, ms: `MS 1 (${mm.ev})`, cs: 'Çifte Şans 1X', yer: 'ev' } : null, sd <= 3 ? { ad: mm.dep, ms: `MS 2 (${mm.dep})`, cs: 'Çifte Şans X2', yer: 'dep' } : null].filter(Boolean);
        for (const u of ust) {
            const lehine = l => l.ad === u.ms || l.ad === u.cs || l.ad.startsWith(u.ad + ' ') && /Üst/.test(l.ad);
            const k = kombinAra(mm, { hazir: B, minBacak: 0.55, minKombin: 0.55, bacakMin: 1, bacakMax: 2, gerekli: lehine,
                filtre: l => l.ad === u.ms || l.ad === u.cs || l.ad.startsWith(u.ad + ' ') && /Üst/.test(l.ad) || /^Maç (1\.5|2\.5) Üst$/.test(l.ad) });
            ek('ilk3', k, `${u.ad} ligde ${u.yer === 'ev' ? se : sd}. sırada`);
        }
        // Galip: maç sonucu
        const ms = B.hepsi.filter(l => l.grup === 'ms1x2' && !/Beraberlik/.test(l.ad)).sort((a, b) => b.p - a.p)[0];
        if (ms && ms.p >= 0.5) ek('galip', { bacaklar: [{ ad: ms.ad, olasilik: ms.p }], olasilik: ms.p, adilOran: 1 / ms.p });
        // 2.5 Üst
        const u25 = B.hepsi.find(l => l.ad === 'Maç 2.5 Üst');
        if (u25 && u25.p >= 0.55) ek('ust25', { bacaklar: [{ ad: 'Maç 2.5 Üst', olasilik: u25.p }], olasilik: u25.p, adilOran: 1 / u25.p });
    }
    // Avrupa kupaları: ayrı model; yalnızca geçmiş testte ölçülen bahis türleri (yarı, kart, korner yok)
    for (const x of AV.maclar(bitis)) {
        if (!x.m) continue;                                                    // veri yetersiz takım
        const mm = { m: x.m, ev: x.ev, dep: x.dep };
        const k = kombinAra(mm, { filtre: l => l.tur === 'gol' && !['iy', '2y', 'iykg'].includes(l.grup) });
        if (!k) continue;
        uygun++;
        secim[x.kupa === 'uefa.champions' ? 'sampiyon' : 'avrupa'].push({ id: x.id, ev: x.ev, dep: x.dep, lig: x.lig, baslama: x.baslama, ...k });
    }
    const kupon = (maclar) => { const p = maclar.reduce((t, m) => t * m.olasilik, 1); return { maclar, olasilik: p, adilOran: 1 / p }; };
    const out = {};
    for (const [k, list] of Object.entries(secim)) {
        // aynı maç bir kategoride bir kez
        const sirali = []; const gor = new Set();
        for (const m of list.sort((a, b) => b.olasilik - a.olasilik)) { if (gor.has(m.id)) continue; gor.add(m.id); sirali.push(m); }
        // Her ligden sırayla: önce her ligin en iyisi, sonra ikincisi... (tek bir lig listeyi doldurmasın)
        const ligBazli = {}; for (const m of sirali) (ligBazli[m.ligKod || m.lig] = ligBazli[m.ligKod || m.lig] || []).push(m);
        const tek = [];
        for (let tur = 0; tek.length < sirali.length; tur++) {
            const bu = Object.values(ligBazli).map(l => l[tur]).filter(Boolean).sort((a, b) => b.olasilik - a.olasilik);
            if (!bu.length) break; tek.push(...bu);
        }
        const grup = (n, adet) => { const r = []; for (let i = 0; i + n <= tek.length && r.length < adet; i += n) r.push(kupon(tek.slice(i, i + n).sort((a, b) => a.baslama - b.baslama))); return r; };
        out[k] = { ...KATEGORI[k], macSayisi: tek.length, ligSayisi: Object.keys(ligBazli).length, havuz: tek.slice(0, 150), tekli: tek.slice(0, 25).map(m => kupon([m])), ikili: grup(2, 10), uclu: grup(3, 7) };
    }
    const v = { tarih: new Date().toISOString(), uygunMac: uygun, kategoriler: out };
    KCACHE = { k: anahtar, t: Date.now(), v };
    return v;
}
// Ana sayfa: maç listesi + tahmin özeti
let MCACHE = { k: '', t: 0, v: null };
function maclarOzet(bitis) {
    const anahtar = String(bitis);
    if (MCACHE.k === anahtar && Date.now() - MCACHE.t < 5 * 60e3) return MCACHE.v;
    const IC = require('./fikstur'), simdi = Date.now(), pdCache = {}, out = [];
    for (const { g, c } of IC.tumMaclar()) {
        const bas = g.start_ts * 1000, canli = IC.canliMi(g);
        if (!canli && (bas < simdi - 5 * 60e3 || (bitis && bas > bitis))) continue;
        const mm = T.macModeli({ ligId: c.id, ligAd: c.name, ev: g.team1_name, dep: g.team2_name, zaman: bas });
        const o = { id: g.id, ev: g.team1_name.trim(), dep: g.team2_name.trim(), lig: (c.name || '').trim(), ligId: c.id, baslama: bas, canli,
            dakika: canli ? (parseInt(g.info?.current_game_time, 10) || 0) : null, skor: canli ? `${g.info?.score1 ?? 0}-${g.info?.score2 ?? 0}` : null };
        if (mm && mm.ortEv.mac >= 4 && mm.ortDep.mac >= 4) {
            const pd = pdCache[mm.kod] = pdCache[mm.kod] || puanDurumu(mm.kod);
            const t = T.olasiliklar(mm.m);
            Object.assign(o, { lig: mm.lig, ligKod: mm.kod, evSira: pd.takim[mm.ev]?.sira, depSira: pd.takim[mm.dep]?.sira, ligTakim: pd.n,
                tahmin: { gol: t.gol.beklenen.toplam, iy: t.ilkYari.beklenen.toplam, ust25: t.gol.ust[2.5], kg: t.gol.kgVar, ms: t.gol.ms, kart: t.sariKart.beklenen.toplam, skor: t.gol.enOlasiSkor[0] } });
        }
        out.push(o);
    }
    out.sort((a, b) => (b.canli - a.canli) || (a.baslama - b.baslama));
    MCACHE = { k: anahtar, t: Date.now(), v: out };
    return out;
}
// Arayüzden gelen bir kuponu resme çevirmek için biçim dönüştürme
function resimIcin(kupon, baslik) {
    return {
        tarih: new Date().toISOString(), baslik, macSayisi: kupon.maclar.length, olasilik: kupon.olasilik, adilOran: kupon.adilOran,
        maclar: kupon.maclar.map(m => ({ ev: m.ev, dep: m.dep, lig: m.lig, baslama: m.baslama, yorum: m.not || '', k: { bacaklar: m.bacaklar, olasilik: m.olasilik, adilOran: m.adilOran } })),
    };
}

// ---------- Express ----------
module.exports = function hazirKuponModul(app) {
    let son = null, sonTg = 0;
    AV.hazir(); setInterval(() => AV.hazir(), 30 * 60e3).unref();
    app.get('/kupon', (req, res) => res.redirect('/yeni#/kupon/karma'));
    app.get('/api/maclar-ozet', async (req, res) => { try { await require('./fikstur').hazir(); res.json(maclarOzet(+req.query.bitis || 0)); } catch (e) { res.status(500).json({ hata: e.message }); } });
    app.get('/api/kuponlar', async (req, res) => { try { await Promise.all([require('./fikstur').hazir(), AV.hazir()]); res.json(await kategoriler(+req.query.bitis || 0)); } catch (e) { res.status(500).json({ hata: e.message }); } });
    app.post('/api/kupon-resim', (req, res) => {
        try { const k = req.body?.kupon; if (!k?.maclar?.length) return res.status(400).json({ hata: 'Kupon yok' }); res.type('png').send(resimCiz(resimIcin(k, String(req.body.baslik || 'Hazır Kupon').slice(0, 40)))); }
        catch (e) { res.status(500).json({ hata: e.message }); }
    });
    app.post('/api/kupon-telegram', async (req, res) => {
        try {
            if (process.env.TELEGRAM_ENABLED !== 'true') return res.status(403).json({ hata: 'Telegram bu sunucuda kapalı.' });
            if (Date.now() - sonTg < 20e3) return res.status(429).json({ hata: '20 saniyede bir gönderilebilir' });
            const k = req.body?.kupon; if (!k?.maclar?.length) return res.status(400).json({ hata: 'Kupon yok' });
            const r = resimIcin(k, String(req.body.baslik || 'Hazır Kupon').slice(0, 40));
            sonTg = Date.now(); await telegramaGonder(resimCiz(r), r); res.json({ ok: true });
        } catch (e) { res.status(500).json({ hata: e.message }); }
    });
    const al = async (q) => { await require('./fikstur').hazir(); const n = Math.min(15, Math.max(1, Math.floor(+q.mac) || 3)); const k = await kuponKur({ macSayisi: n, bitis: +q.bitis || 0 }); son = k; return k; };
    app.get('/api/hazir-kupon', async (req, res) => { try { res.json(await al(req.query)); } catch (e) { res.status(500).json({ hata: e.message }); } });
    app.get('/api/hazir-kupon.png', async (req, res) => {
        try { const k = await al(req.query); if (!k.macSayisi) return res.status(404).json({ hata: 'Uygun maç yok', adayMac: k.adayMac }); res.type('png').send(resimCiz(k)); }
        catch (e) { res.status(500).json({ hata: e.message }); }
    });
    app.post('/api/hazir-kupon/telegram', async (req, res) => {
        try {
            if (process.env.TELEGRAM_ENABLED !== 'true') return res.status(403).json({ hata: 'Telegram bu sunucuda kapalı.' }); const k = await al({ ...req.query, ...(req.body || {}) }); if (!k.macSayisi) return res.status(404).json({ hata: 'Uygun maç yok' }); await telegramaGonder(resimCiz(k), k); res.json({ ok: true, kupon: k }); }
        catch (e) { res.status(500).json({ hata: e.message }); }
    });
};
module.exports._test = { maclarOzet, kategoriler, puanDurumu, kombinAra, resimIcin, kuponKur, enIyiKombin, bacaklar, kombinP, resimCiz, kuralYorum, AYAR };
