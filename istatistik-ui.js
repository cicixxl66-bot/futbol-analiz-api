// Kuponlardaki altın "📊 İstatistik" açılır penceresi (servis: istatistik.js, /api/istatistik)
// Kullanım: istat.dugme({ kod, mev, mdep, ev, dep, sab | bk }) düğme HTML'i verir; tıklayınca maçın altında altın pencere açılır.
// Yeniden çizilen kuponlarda istat.yenile(kök) açık pencereleri geri açar. istat.kisa(bacak) resim/yazdırma için kısa satırlar verir.
(function () {
    if (window.istat) return;
    const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const sayi = x => String(x).replace('.', ',');
    const yz = (t, n) => n ? Math.round(t / n * 100) : 0;
    const gunAy = t => new Date(t).toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul', day: '2-digit', month: '2-digit' });
    const SON_AD = { G: 'galibiyet', B: 'beraberlik', M: 'mağlubiyet' };

    const stil = document.createElement('style');
    stil.textContent = `
.ist-dg{display:inline-flex;align-items:center;gap:4px;border:1px solid #f5b942;background:linear-gradient(135deg,#f5b942,#f5b942);color:#0d1621;border-radius:999px;padding:2px 9px;font:800 11px/1.55 system-ui,-apple-system,'Segoe UI',sans-serif;cursor:pointer;box-shadow:0 1px 0 #4a4027;white-space:nowrap;letter-spacing:.02em;vertical-align:middle}
.ist-dg:hover{filter:brightness(1.08)}.ist-dg.on{background:linear-gradient(135deg,#f5b942,#f5b942);box-shadow:0 0 0 2px #f5b94255}
.ist-dg i{font-style:normal;display:inline-block;transition:transform .2s}.ist-dg.on i{transform:rotate(180deg)}
.ist-dg.kucuk{padding:1px 6px;font-size:10.5px;margin-left:5px}
.ist-tr>td{padding:0 4px !important;border-top:0 !important;background:transparent !important}
.ist-panel{margin:6px 0 9px;border:1.5px solid #f5b942;border-radius:12px;overflow:hidden;text-align:left;background:linear-gradient(160deg,#151f28 0%,#0d1621 45%,#0a121b 100%);color:#f5b942;font:12px/1.4 system-ui,-apple-system,'Segoe UI',sans-serif;box-shadow:0 8px 22px #0007,inset 0 1px #f5b94233;animation:istAc .22s ease-out;white-space:normal}
@keyframes istAc{from{opacity:0;transform:translateY(-4px)}}
.ist-bas{display:flex;justify-content:space-between;gap:8px;align-items:center;padding:6px 10px;background:linear-gradient(90deg,#f5b942,#f5b942);color:#0d1621;font-weight:900;letter-spacing:.04em;font-size:11.5px}
.ist-bas small{font-weight:600;opacity:.78;letter-spacing:0;font-size:10.5px;text-align:right}
.ist-ic{padding:8px 10px 10px}
.ist-tk{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);gap:6px;align-items:start;margin-bottom:6px}
.ist-tk .ad{font-weight:800;color:#f5b942;font-size:13px;line-height:1.2;overflow-wrap:anywhere}.ist-tk .s{color:#f5b942;font-size:10.5px}
.ist-tk .sag{text-align:right}.ist-tk .vs{color:#f5b942;font-weight:900;padding-top:2px;font-size:11px}
.ist-form{display:flex;gap:2px;margin-top:4px}.ist-tk .sag .ist-form{justify-content:flex-end}
.ist-f{min-width:16px;height:16px;border-radius:4px;display:inline-grid;place-items:center;font:800 9.5px/1 system-ui,sans-serif;color:#fff;padding:0 2px}
.ist-f.G{background:#19d987}.ist-f.B{background:#94a3b8}.ist-f.M{background:#f05252}
.ist-tab{width:100%;border-collapse:collapse;margin:0}.ist-tab td{padding:3px 4px;border-top:1px solid #f5b94222;text-align:center;font-variant-numeric:tabular-nums;background:none}
.ist-tab td.l{color:#f5b942;font-size:10px;text-transform:uppercase;letter-spacing:.04em;line-height:1.2}.ist-tab td.v{font-weight:700;color:#f5b942;width:31%}
.ist-tab td.iyi{color:#f5b942}.ist-tab td small{color:#f5b942;font-weight:600;font-size:10px}
.ist-alt{font-size:10px;color:#f5b942;text-transform:uppercase;letter-spacing:.06em;margin:9px 0 3px;font-weight:900}
.ist-son{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px}
.ist-son div{font-size:11px;display:flex;gap:4px;align-items:center;white-space:nowrap;overflow:hidden;margin:2px 0}
.ist-son span.rk{overflow:hidden;text-overflow:ellipsis}.ist-son .tr{color:#f5b942;font-size:9.5px;flex:none}.ist-son b{flex:none}
.ist-h2h div{font-size:11px;margin:2px 0}
.ist-sart{margin-top:9px;border:1px dashed #f5b942;border-radius:9px;padding:6px 8px;background:#f5b94212;font-size:11.5px}
.ist-sart b{color:#f5b942}.ist-sart .y{display:flex;justify-content:space-between;gap:8px;margin-top:3px}
.ist-not{color:#f5b942;font-size:10px;margin-top:7px}
.ist-bekle{padding:12px;text-align:center;color:#f5b942}
.ist-panel.kagit{background:linear-gradient(160deg,#fff9e3,#f9e6ad);color:#2a2108;border-color:#c39023;box-shadow:0 2px 10px #0002}
.ist-panel.kagit .ist-tk .ad{color:#6e4b00}.ist-panel.kagit .ist-tk .s,.ist-panel.kagit .ist-tab td.l,.ist-panel.kagit .ist-son .tr,.ist-panel.kagit .ist-not{color:#7a6533}
.ist-panel.kagit .ist-tab td{border-top-color:#c3902333}.ist-panel.kagit .ist-tab td.v{color:#2a2108}.ist-panel.kagit .ist-tab td.iyi{color:#a35d00}.ist-panel.kagit .ist-tab td small{color:#86703c}
.ist-panel.kagit .ist-alt{color:#8a5a00}.ist-panel.kagit .ist-sart{background:#fff5cc;border-color:#c39023}.ist-panel.kagit .ist-sart b{color:#8a4b00}.ist-panel.kagit .ist-bekle{color:#7a5a10}
.ist-panel.kagit .ist-tk .vs{color:#a08442}
.ist-den{margin:0 0 8px;border-radius:9px;padding:7px 9px;border:1.5px solid;background:#00000030}
.ist-den.s2{border-color:#19d987;background:#19d98720}.ist-den.s1{border-color:#f5b942;background:#f5b94220}.ist-den.s0{border-color:#f05252;background:#f0525222}
.ist-den h5{margin:0 0 4px;font-size:12.5px;letter-spacing:.03em;color:#f5b942;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap}
.ist-den p{margin:3px 0;font-size:11.5px;line-height:1.42}.ist-den p:last-child{font-weight:800}
.ist-panel.kagit .ist-den h5{color:#6e4b00}.ist-panel.kagit .ist-den{background:#fff8dc}
.ist-kd{margin:10px 0;border:2px solid #f5b942;border-radius:14px;overflow:hidden;background:linear-gradient(160deg,#151f28,#0a121b);color:#f5b942;font:13px/1.45 system-ui,'Segoe UI',sans-serif;text-align:left}
.ist-kd .b{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:9px 12px;background:linear-gradient(90deg,#f5b942,#f5b942);color:#0d1621;font-weight:900;letter-spacing:.03em}
.ist-kd .b span:last-child{font-size:15px}
.ist-kd .g{padding:9px 12px}.ist-kd p{margin:5px 0}.ist-kd .l{display:flex;gap:6px;justify-content:space-between;align-items:baseline;border-top:1px solid #f5b94222;padding:5px 0;font-size:12px}
.ist-kd .l b{white-space:nowrap}.ist-kd details{margin:2px 0}.ist-kd summary{cursor:pointer;font-weight:700}
.ist-kd .t{font-size:11px;color:#f5b942;margin-top:6px;border-top:1px dashed #f5b94244;padding-top:6px}
.ist-kd .son{font-weight:800;color:#f5b942}
.ist-dn{display:inline-flex;gap:5px;align-items:center;border:1px solid #f5b942;background:#0d1621;color:#f5b942;border-radius:999px;padding:5px 12px;font:800 12px system-ui,sans-serif;cursor:pointer}`;
    document.head.appendChild(stil);

    // ---------- Veri ----------
    const ALAN = ['kod', 'mev', 'mdep', 'ev', 'dep', 'sab', 'bk'];
    const temizle = b => { const o = {}; for (const k of ALAN) if (b && b[k] != null && b[k] !== '') o[k] = String(b[k]);
        if (b && b.p != null && b.p !== '') o.p = String(+(+b.p).toFixed(4)); if (b && b.oran != null && b.oran !== '') o.oran = String(b.oran);
        const pb = b && (b.pb != null ? b.pb : b.pBot); if (pb != null && pb !== '') o.pb = String(pb); if (b && b.kaynak === 'tahmini') o.tahmini = '1'; return o; };
    const anahtar = b => ALAN.concat(['p', 'oran']).map(k => (b && b[k]) || '').join('|');
    const VERI = new Map(), ACIK = new Set();
    function getir(b) {
        const i = temizle(b), k = anahtar(i);
        const c = VERI.get(k); if (c && (c.v || c.p) && !(c.v && (c.v.hata || c.v.hazirlaniyor))) return c.p || Promise.resolve(c.v);
        const p = fetch('/api/istatistik?' + new URLSearchParams(i)).then(r => r.json()).catch(e => ({ hata: 'Sunucuya ulaşılamadı: ' + e.message }))
            .then(v => { VERI.set(k, { v }); return v; });
        VERI.set(k, { p });
        return p;
    }

    // ---------- Pencere ----------
    function satir(ad, e, d, o = {}) {   // o.az: küçük olan iyi; o.yok: renk yok
        const ev = typeof e === 'object' && e ? e : { v: e }, dp = typeof d === 'object' && d ? d : { v: d };
        let ie = '', id = '';
        if (!o.yok && ev.n != null && dp.n != null && ev.n !== dp.n) { const evIyi = o.az ? ev.n < dp.n : ev.n > dp.n; ie = evIyi ? ' iyi' : ''; id = evIyi ? '' : ' iyi'; }
        return `<tr><td class="v${ie}">${ev.v}</td><td class="l">${ad}</td><td class="v${id}">${dp.v}</td></tr>`;
    }
    const sk = (t, n) => ({ v: `${t}/${n} <small>%${yz(t, n)}</small>`, n: n ? t / n : 0 });
    const ortV = (top, n) => ({ v: `${top} <small>(${n ? sayi((top / n).toFixed(2)) : '–'})</small>`, n: n ? top / n : 0 });
    const form = T => `<div class="ist-form" title="Son 5 maç (soldan sağa: eskiden yeniye)">${T.form.split('').map(s => `<span class="ist-f ${s}" title="${SON_AD[s]}">${s}</span>`).join('')}</div>`;
    function panelHtml(V, b) {
        if (!V) return '<div class="ist-bekle">⏳ İstatistikler yükleniyor…</div>';
        if (V.hazirlaniyor) return '<div class="ist-bekle">Bot verileri hazırlanıyor (ilk açılışta 1-2 dk). Birazdan tekrar aç.</div>';
        if (V.hata || V.yok) return `<div class="ist-bekle">${esc(V.hata || V.yok)}</div>`;
        const E = V.ev, D = V.dep;
        const tk = (T, sag) => `<div class="${sag ? 'sag' : ''}"><div class="ad">${esc(T.ad)}</div><div class="s">${T.sira ? `${T.sira}. sıra / ${T.takimSay} · ${T.puan} puan` : ''}</div>${form(T)}</div>`;
        const yerV = T => ({ v: `${T.yer.g}-${T.yer.b}-${T.yer.m}<br><small>${T.yer.atti} attı · ${T.yer.yedi} yedi</small>`, n: T.yer.mac ? (T.yer.g * 3 + T.yer.b) / T.yer.mac : 0 });
        const ay = o => o ? { v: sayi(o.ort), n: o.ort } : { v: '–' };
        const ekstra = V.ayrinti ? satir('İlk yarı attığı', ay(E.iyAtti), ay(D.iyAtti)) + satir('İlk yarı yediği', ay(E.iyYedi), ay(D.iyYedi), { az: 1 })
            + satir('Korner (kendi)', ay(E.kornerKendi), ay(D.kornerKendi)) + satir('Korner (rakip)', ay(E.kornerRakip), ay(D.kornerRakip), { az: 1 })
            + satir('Sarı kart (maç başı)', ay(E.kart), ay(D.kart), { yok: 1 }) : '';
        const son = T => T.son5.map(m => `<div title="${esc(gunAy(m.t))} · ${m.yer === 'İ' ? 'iç saha' : 'deplasman'}${m.iy ? ' · İY ' + m.iy : ''}"><span class="ist-f ${m.s}">${m.s}</span><b>${esc(m.skor)}</b><span class="rk">${esc(m.rakip)}</span><span class="tr">${m.yer} · ${esc(gunAy(m.t))}</span></div>`).join('') || '<div>–</div>';
        const h2h = V.h2h && V.h2h.length ? `<div class="ist-alt">Bu sezon aralarında</div><div class="ist-h2h">${V.h2h.map(m => `<div>${esc(gunAy(m.t))} · ${esc(m.ev)} <b>${esc(m.skor)}</b> ${esc(m.dep)}${m.iy ? ` <small style="opacity:.7">(İY ${esc(m.iy)})</small>` : ''}</div>`).join('')}</div>` : '';
        const B = V.bahis;
        const sart = B ? `<div class="ist-sart">🎯 <b>${esc(B.ad)}</b>: bu bahsin şartı bu sezon kaç maçta oldu?
<div class="y"><span>${esc(E.ad)} maçlarında</span><b>${B.ev.t}/${B.ev.n} (%${yz(B.ev.t, B.ev.n)})</b></div><div class="y"><span>· evinde oynadıklarında</span><span>${B.ev.yt}/${B.ev.yn}</span></div>
<div class="y"><span>${esc(D.ad)} maçlarında</span><b>${B.dep.t}/${B.dep.n} (%${yz(B.dep.t, B.dep.n)})</b></div><div class="y"><span>· deplasmanda oynadıklarında</span><span>${B.dep.yt}/${B.dep.yn}</span></div></div>` : '';
        const dn = V.denetim ? `<div class="ist-den s${V.denetim.seviye}"><h5><span>🔍 DENETİM: ${V.denetim.simge} ${V.denetim.karar}</span><span>denetim ihtimali %${Math.round(V.denetim.pk * 100)}</span></h5>${V.denetim.aciklama.map(x => `<p>${esc(x)}</p>`).join('')}</div>` : '';
        return `<div class="ist-bas"><span>📊 BU SEZON · ${esc(V.lig)}</span><small>${esc(V.kaynak)} · son maç ${esc(gunAy(V.sonMac))}</small></div><div class="ist-ic">${dn}
<div class="ist-tk">${tk(E)}<div class="vs">VS</div>${tk(D, 1)}</div>
<table class="ist-tab">${satir('Oynadığı maç', E.mac, D.mac, { yok: 1 })}${satir('Galibiyet - Beraberlik - Mağlubiyet', { v: `${E.g}-${E.b}-${E.m}`, n: E.mac ? (E.g * 3 + E.b) / E.mac : 0 }, { v: `${D.g}-${D.b}-${D.m}`, n: D.mac ? (D.g * 3 + D.b) / D.mac : 0 })}
${satir('⚽ Attığı gol (maç başı)', ortV(E.atti, E.mac), ortV(D.atti, D.mac))}${satir('🥅 Yediği gol (maç başı)', ortV(E.yedi, E.mac), ortV(D.yedi, D.mac), { az: 1 })}
${satir(`${esc(E.yer.ad)} / ${esc(D.yer.ad)}`, yerV(E), yerV(D))}${satir('2,5 Üst biten', sk(E.ust25, E.mac), sk(D.ust25, D.mac), { yok: 1 })}${satir('Karşılıklı gol', sk(E.kg, E.mac), sk(D.kg, D.mac), { yok: 1 })}
${satir('Gol yemediği', sk(E.yemedi, E.mac), sk(D.yemedi, D.mac))}${satir('Gol atamadığı', sk(E.atamadi, E.mac), sk(D.atamadi, D.mac), { az: 1 })}${ekstra}</table>
<div class="ist-alt">Son 5 maç (yeniden eskiye)</div><div class="ist-son"><div style="display:block">${son(E)}</div><div style="display:block">${son(D)}</div></div>
${h2h}${sart}<div class="ist-not">Yalnız bu sezonun bitmiş maçları. İ: iç saha, D: deplasman. Altın renkli değer, o satırda daha iyi olan takım.${V.ayrinti ? '' : ' Bu ligde yalnız maç sonu skorları var.'}</div></div>`;
    }

    function bilgi(btn) { try { return JSON.parse(decodeURIComponent(btn.dataset.ist)); } catch (e) { return null; } }
    function yerBul(btn) {
        const tr = btn.closest('tr');
        if (tr && !btn.closest('[data-ist-yer]')) return { sonra: tr, tablo: true };
        return { sonra: btn.closest('[data-ist-yer]') || btn.parentElement, tablo: false };
    }
    function ac(btn, durum) {
        const b = bilgi(btn); if (!b) return;
        const k = anahtar(temizle(b)), acik = btn._panel && btn._panel.isConnected;
        const istenen = durum == null ? !acik : durum;
        if (!istenen) { if (acik) btn._panel.remove(); btn._panel = null; btn.classList.remove('on'); ACIK.delete(k); document.dispatchEvent(new CustomEvent('istat-degisti')); return; }
        if (acik) return;
        const { sonra, tablo } = yerBul(btn), kagit = !!btn.closest('.yz-fis');
        const panel = document.createElement('div'); panel.className = 'ist-panel' + (kagit ? ' kagit' : '');
        let kap = panel;
        if (tablo) { const tr = document.createElement('tr'); tr.className = 'ist-tr'; const td = document.createElement('td'); td.colSpan = Math.max(1, sonra.children.length); td.appendChild(panel); tr.appendChild(td); kap = tr; }
        sonra.after(kap); btn._panel = kap; btn.classList.add('on'); ACIK.add(k); document.dispatchEvent(new CustomEvent('istat-degisti'));
        const c = VERI.get(k);
        panel.innerHTML = panelHtml(c && c.v);
        if (!(c && c.v) || c.v.hata || c.v.hazirlaniyor) getir(b).then(v => { if (kap.isConnected) panel.innerHTML = panelHtml(v); document.dispatchEvent(new CustomEvent('istat-geldi')); });
    }
    document.addEventListener('click', e => {
        const btn = e.target.closest && e.target.closest('.ist-dg'); if (!btn) return;
        e.preventDefault(); e.stopPropagation(); ac(btn);
    }, true);

    // Bütün düğmeler (ör. fişte "Bütün istatistikleri aç")
    async function hepsi(kok, durum) {
        const l = [...(kok || document).querySelectorAll('.ist-dg')];
        l.forEach(b => ac(b, !!durum));
        if (durum) await Promise.all(l.map(b => getir(bilgi(b) || {})));
    }
    function yenile(kok) { (kok || document).querySelectorAll('.ist-dg').forEach(b => { const x = bilgi(b); if (x && ACIK.has(anahtar(temizle(x)))) ac(b, true); }); }
    function dugme(b, o = {}) {
        const i = temizle(b); if (!(i.ev || i.mev) || !(i.dep || i.mdep)) return '';
        return `<button type="button" class="ist-dg${o.kucuk ? ' kucuk' : ''}" title="Bu maçın istatistikleri: kaç gol attılar, kaç gol yediler" data-ist="${encodeURIComponent(JSON.stringify(i))}">📊${o.kucuk ? '' : ' İstatistik'} <i>▾</i></button>`;
    }
    const acikMi = b => ACIK.has(anahtar(temizle(b)));
    function kisa(b) {   // resim ve yazdırma için: açık penceresi olan maçın kısa özeti
        if (!acikMi(b)) return null;
        const c = VERI.get(anahtar(temizle(b))), V = c && c.v; if (!V || !V.ev) return null;
        const t = T => `${T.ad}${T.sira ? ' ' + T.sira + '.' : ''}: ${T.mac}m ${T.g}-${T.b}-${T.m} · ${T.atti} attı ${T.yedi} yedi · ${T.form}`;
        const l = [t(V.ev), t(V.dep), `${V.ev.yer.ad}: ${V.ev.yer.atti}-${V.ev.yer.yedi} · ${V.dep.yer.ad}: ${V.dep.yer.atti}-${V.dep.yer.yedi}`];
        if (V.bahis) l.push(`Bahis şartı: ${V.ev.ad} ${V.bahis.ev.t}/${V.bahis.ev.n} · ${V.dep.ad} ${V.bahis.dep.t}/${V.bahis.dep.n}`);
        return l;
    }
    // ---------- Kupon denetimi ----------
    let TEST = null;
    async function testGetir() { if (TEST) return TEST; try { TEST = await (await fetch('/api/denetim/test')).json(); } catch (e) { TEST = {}; } if (TEST.hazirlaniyor) { const t = TEST; TEST = null; return t; } return TEST; }
    const yb = x => '%' + (x * 100 >= 10 ? Math.round(x * 100) : (x * 100).toFixed(1).replace('.', ','));
    function kartHtml(K, T) {
        if (!K || K.hata) return `<div class="ist-kd"><div class="g">Denetim yapılamadı: ${esc(K && K.hata || 'bilinmeyen hata')}</div></div>`;
        const SIM = { 2: '✅', 1: '⚠️', 0: '❌' };
        const satir = K.bacak.map(x => `<details><summary>${x.d ? SIM[x.d.seviye] : '❔'} ${esc(x.ev)} - ${esc(x.dep)} <span style="font-weight:400;opacity:.8">· ${esc(x.bahis || '')}${x.oran ? ' · ' + String(x.oran).replace('.', ',') : ''}</span></summary>
${x.d ? x.d.aciklama.map(a => `<p style="font-size:11.5px;margin:3px 0 3px 14px">${esc(a)}</p>`).join('') : `<p style="font-size:11.5px;margin:3px 0 3px 14px">${esc(x.yok || 'Denetlenemedi')}</p>`}</details>`).join('');
        const t = T && T.n ? `<div class="t">🧪 Denetimin kendi testi: bu sezon ${T.n.toLocaleString('tr-TR')} geçmiş bahiste, yalnız o maçtan önceki maçlarla hesaplanan takım-verisi ihtimali ortalama %${String(T.tahmin).replace('.', ',')} dedi, gerçekte %${String(T.gercek).replace('.', ',')} tuttu. %80 ve üstü dediği bahisler %${String((T.bantlar[T.bantlar.length - 1] || {}).gercek).replace('.', ',')} tuttu (ortalama %${String((T.bantlar[T.bantlar.length - 1] || {}).tahmin).replace('.', ',')} demişti). Hata ölçüsü (Brier) ${String(T.brier).replace('.', ',')}; hiç veri kullanmayıp ligin genel oranını söyleseydi ${String(T.brierTaban).replace('.', ',')} olurdu (düşük daha iyi), yani takım verisi yalnızca küçük bir üstünlük sağlıyor. Botun/sitenin ihtimali geçmiş için elde olmadığından o kısım ayrıca sınanmadı.</div>` : '';
        return `<div class="ist-kd"><div class="b"><span>🔍 KUPON DENETİMİ</span><span>${K.simge} ${K.karar}</span></div><div class="g">${K.aciklama.map((a, i) => `<p${i === K.aciklama.length - 1 ? ' class="son"' : ''}>${esc(a)}</p>`).join('')}<div style="margin-top:6px">${satir}</div>${t}</div></div>`;
    }
    async function denetimKart(bacaklar, el) {
        if (!el) return null;
        el.innerHTML = '<div class="ist-kd"><div class="g">⏳ Kupon denetleniyor…</div></div>';
        let K; try { K = await (await fetch('/api/denetim', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bacak: bacaklar.map(b => ({ ...temizle(b), bahis: b.bahis || '' })) }) })).json(); } catch (e) { K = { hata: e.message }; }
        const T = await testGetir();
        if (el.isConnected) el.innerHTML = kartHtml(K, T);
        el._kupon = K; return K;
    }
    window.istat = { denetimKart, kartHtml, dugme, ac, hepsi, yenile, getir, kisa, acikMi, panelHtml };
})();
