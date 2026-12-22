// Ana sayfa "🖨️ Hazır Kupon Ver" yazıcısı + "🪜 1000 Merdiven" sekmesi (servis: merdiven.js)
// Kupon oynanmaz; bot yalnızca kupon çıkarır. Olasılıklar botun hesabıdır, garanti değildir.
(function () {
    const o2 = x => (+x).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const okunur = x => x >= 100 ? Math.round(x).toLocaleString('tr-TR') : o2(x);
    const yuzde = p => { const v = p * 100; return '%' + (v >= 10 ? v.toFixed(0) : v >= 1 ? v.toFixed(1) : v >= 0.1 ? v.toFixed(2) : v.toFixed(3)).replace('.', ','); };
    const TZ = { timeZone: 'Europe/Istanbul' };
    const saat = t => new Date(t).toLocaleString('tr-TR', { ...TZ, weekday: 'short', hour: '2-digit', minute: '2-digit' });
    const sadeceSaat = t => new Date(t).toLocaleString('tr-TR', { ...TZ, hour: '2-digit', minute: '2-digit' });
    const gunAy = t => new Date(t).toLocaleDateString('tr-TR', { ...TZ, day: 'numeric', month: 'long' });
    const tarih = t => new Date(t).toLocaleString('tr-TR', { ...TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const kerede = p => p > 0 ? Math.max(1, Math.round(1 / p)).toLocaleString('tr-TR') : '∞';
    const isaret = k => k === 'tahmini' ? '≈' : k === 'yaklasik' ? '~' : '';
    const KAYNAK = { betnano: 'Betnano', yaklasik: 'Betnano MS\'den', tahmini: 'tahmini oran' };
    const DURUM = { tuttu: '✅', yatti: '❌', oynaniyor: '🔴', bekliyor: '⏱️', 'sonuc-bekleniyor': '⌛', bilinmiyor: '❔' };
    const DURUM_AD = { tuttu: 'tuttu', yatti: 'yattı', oynaniyor: 'oynanıyor', bekliyor: 'bekliyor', 'sonuc-bekleniyor': 'sonuç bekleniyor', bilinmiyor: '?' };
    let A = { hedef: 3, gun: 'hafta', yatir: 100, ses: true, mHedef: 1000, mStil: 'karisik', mGun: 'hafta', minOran: 1.15, minP: '', yalnizBn: false, banko: false, lTur: 'en3' };
    try { A = { ...A, ...JSON.parse(localStorage.getItem('yzAyar') || '{}') }; } catch (e) {}
    const kaydet = () => { try { localStorage.setItem('yzAyar', JSON.stringify(A)); } catch (e) {} };
    const al = async url => { const r = await fetch(url); const j = await r.json(); if (!r.ok && !j.hata) j.hata = 'HTTP ' + r.status; return j; };

    const stil = document.createElement('style');
    stil.textContent = `
.yz-kart{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:16px;align-items:center;margin:0 0 13px;padding:14px 18px;border-radius:18px;border:1px solid #4a4027;background:radial-gradient(120% 140% at 0% 0%,#151f28 0,#0d1621 55%,#0a121b 100%);box-shadow:0 12px 30px #0007}
.yz-ikon{width:74px;height:62px;position:relative}.yz-ikon i{position:absolute;left:8px;right:8px;top:18px;height:30px;border-radius:9px;background:linear-gradient(180deg,#3b4244,#1d2224);border:1px solid #59625f}
.yz-ikon b{position:absolute;left:18px;right:18px;top:2px;height:20px;background:#f4f1e6;border-radius:2px}.yz-ikon u{position:absolute;left:20px;right:20px;top:40px;height:22px;background:#f4f1e6;border-radius:0 0 2px 2px;animation:yzSalla 2.6s ease-in-out infinite}
.yz-ikon u::before{content:"";position:absolute;left:4px;right:8px;top:6px;height:2px;background:#9aa;box-shadow:0 5px #9aa,0 10px #bbb}
@keyframes yzSalla{50%{transform:translateY(3px)}}
.yz-kart h3{margin:0;font-family:var(--display);font-size:1.7rem;letter-spacing:.02em;color:#f5b942}.yz-kart p{margin:3px 0 0;color:#94a3b8;font-size:.85rem}
.yz-sec{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:9px}
.yz-cip{border:1px solid #233244;background:#0d1621;color:#f1f5f9;border-radius:999px;padding:6px 12px;font-weight:700;cursor:pointer;font-size:.82rem}
.yz-cip.on{background:linear-gradient(135deg,#f5b942,#f5b942);color:#0d1621;border-color:#f5b942}
.yz-in{width:64px;background:#0a121b;color:#fff;border:1px solid #233244;border-radius:999px;padding:6px 9px;font-weight:700}
.yz-sel{background:#0a121b;color:#f1f5f9;border:1px solid #233244;border-radius:999px;padding:6px 10px}
.yz-ver{border:0;border-radius:14px;padding:15px 22px;font-family:var(--display);font-size:1.35rem;font-weight:800;letter-spacing:.05em;cursor:pointer;color:#0d1621;background:linear-gradient(135deg,#f5b942,#f5b942);box-shadow:0 6px 0 #4a4027,0 10px 24px #f5b94255;white-space:nowrap}
.yz-ver:active{transform:translateY(3px);box-shadow:0 3px 0 #4a4027}
@media(max-width:860px){.yz-kart{grid-template-columns:1fr}.yz-ikon{display:none}.yz-ver{width:100%}}
.yz-modal{position:fixed;inset:0;background:#000b;z-index:9999;display:none;align-items:flex-start;justify-content:center;overflow:auto;padding:24px 10px}
.yz-modal.acik{display:flex}.yz-kutu{width:380px;max-width:100%}
.yz-yazici{position:relative;background:linear-gradient(180deg,#233244,#172637);border:1px solid #64748b;border-radius:18px 18px 10px 10px;padding:12px 14px 16px;box-shadow:0 14px 30px #000a,inset 0 1px #ffffff22}
.yz-yazici .ust{display:flex;align-items:center;gap:8px;color:#f1f5f9;font:700 12px/1 Consolas,monospace;letter-spacing:.12em}
.yz-led{width:9px;height:9px;border-radius:50%;background:#19d987;box-shadow:0 0 8px #19d987}.yz-yazici.bas .yz-led{animation:yzLed .25s steps(2) infinite}@keyframes yzLed{50%{background:#f5b942;box-shadow:0 0 8px #f5b942}}
.yz-yazici .ust span{flex:1}.yz-yazici button{background:#111d2a;border:1px solid #64748b;color:#f1f5f9;border-radius:8px;padding:4px 8px;cursor:pointer}
.yz-agiz{height:10px;margin-top:12px;border-radius:6px;background:#0a121b;box-shadow:inset 0 3px 6px #000}
.yz-cikis{margin:-6px 22px 0;overflow:hidden;padding-bottom:14px}
.yz-fis{position:relative;background:#fbfaf3;color:#151515;font:13px/1.35 Consolas,'Courier New',monospace;padding:16px 16px 12px;box-shadow:0 6px 16px #0006;transform:translateY(-101%)}
.yz-fis.cik{animation:yzCik var(--sure,2.4s) steps(28) forwards}@keyframes yzCik{to{transform:translateY(0)}}
.yz-fis::after{content:"";position:absolute;left:0;right:0;bottom:-9px;height:9px;background:linear-gradient(-45deg,transparent 6px,#fbfaf3 0),linear-gradient(45deg,transparent 6px,#fbfaf3 0);background-size:12px 12px;background-position:left bottom}
.yz-fis .c{text-align:center}.yz-fis .bas b{font-size:15px;letter-spacing:.04em}.yz-fis .bas div{font-weight:700;margin-top:2px}.yz-fis small{color:#555}
.yz-fis .cz{border-top:1.5px dashed #222;margin:9px 0}.yz-fis .r{display:flex;justify-content:space-between;gap:10px}.yz-fis .r b{white-space:nowrap}
.yz-fis .mac{margin:7px 0}.yz-fis .tk{font-weight:700}.yz-fis .k{color:#555;font-size:11.5px}.yz-fis .buyuk{font-size:17px;font-weight:800}
.yz-fis .not{font-size:11.5px;color:#333;margin-top:6px}.yz-fis .barkod{height:38px;margin:10px 8px 2px}
.yz-fis .r.k{align-items:center}.yz-fis .ist-k{margin-top:3px;padding-left:6px;border-left:2px solid #c39023}
.yz-dg .ist-tum{grid-column:1/3;background:linear-gradient(135deg,#f5b942,#f5b942);color:#0d1621;border:1px solid #f5b942;box-shadow:0 3px 0 #4a4027}
.yz-dg{display:grid;grid-template-columns:1fr 1fr;gap:7px;margin-top:4px}.yz-dg button{border:1px solid #233244;background:#0d1621;color:#f1f5f9;border-radius:10px;padding:10px;font-weight:700;cursor:pointer}
.yz-dg .ana{background:linear-gradient(135deg,#f5b942,#f5b942);color:#0d1621;border:0}
.yz-yat{display:flex;gap:6px;align-items:center;justify-content:center;color:#a7f3d0;margin:8px 0 2px;font-size:13px}.yz-yat input{width:80px}
.yz-uyari{background:#fbfaf3;color:#222;padding:16px;font:13px/1.4 Consolas,monospace}
.yz-bildir{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:#0d1621;color:#f1f5f9;border:1px solid #233244;border-radius:10px;padding:10px 16px;z-index:10000;font-weight:700}
.md-w{max-width:1150px;margin:0 auto;color:var(--text)}
.md-bas{display:flex;justify-content:space-between;align-items:flex-end;gap:12px;flex-wrap:wrap;margin-bottom:10px}.md-bas h2{margin:0;font-family:var(--display);font-size:2rem}.md-bas h2 span{color:#f5b942}
.md-bas p{margin:2px 0 0;color:var(--muted);font-size:.88rem;max-width:720px}
.md-ayar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:10px 12px;border:1px solid var(--border);border-radius:14px;background:var(--card);margin-bottom:12px}
.md-ayar label{display:flex;gap:6px;align-items:center;font-size:.85rem;color:#f1f5f9}
.md-kur{border:0;border-radius:10px;padding:9px 18px;font-weight:800;cursor:pointer;background:#19d987;color:#fff}.md-kur:disabled{opacity:.6;cursor:wait}
.md-ozet{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px;margin-bottom:10px}@media(max-width:760px){.md-ozet{grid-template-columns:repeat(2,minmax(0,1fr))}}
.md-k{border:1px solid var(--border);border-radius:12px;background:var(--card);padding:10px 12px}.md-k span{display:block;font-size:.72rem;color:var(--muted);text-transform:uppercase;letter-spacing:.06em}.md-k b{font-family:var(--display);font-size:1.6rem}.md-k small{display:block;color:var(--muted)}
.md-k.altin{border-color:#4a4027;background:linear-gradient(135deg,#151f28,#0d1621)}.md-k.altin b{color:#f5b942}
.md-kil{display:flex;gap:6px;flex-wrap:wrap;margin:6px 0 12px}.md-kil div{border:1px solid var(--border);border-radius:999px;padding:5px 11px;font-size:.82rem;background:#0a121b}.md-kil b{color:#f5b942}
.md-not{border:1px solid #4a4027;background:#0d1621;color:#f5b942;border-radius:12px;padding:9px 12px;font-size:.84rem;margin:8px 0 12px}
.md-kayit{border:1px solid #233244;background:#0a121b;border-radius:14px;padding:10px 12px;margin-bottom:12px}.md-kayit.kirik{border-color:#7a3434;background:#1a0f0f}
.md-kayit h4{margin:0 0 6px;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap}.md-serit{display:flex;gap:5px;flex-wrap:wrap}
.md-serit span{border:1px solid var(--border);border-radius:8px;padding:3px 8px;font-size:.8rem;background:#0a121b}
.md-adimlar{position:relative}.md-adim{position:relative;border:1px solid var(--border);border-radius:14px;background:var(--card);margin:0 0 10px;padding:10px 12px}
@media(min-width:900px){.md-adim{margin-left:calc(var(--n) * 16px);margin-right:calc((10 - var(--n)) * 4px)}}
.md-adim.tuttu{border-color:#19d987}.md-adim.yatti{border-color:#8a3434;opacity:.85}
.md-ah{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center}
.md-no{display:inline-grid;place-items:center;width:30px;height:30px;border-radius:9px;background:linear-gradient(135deg,#f5b942,#f5b942);color:#0d1621;font-weight:900;margin-right:8px}
.md-ah h4{margin:0;display:flex;align-items:center;font-size:1rem}.md-ah .sag{display:flex;gap:10px;align-items:center;flex-wrap:wrap;font-size:.85rem;color:#f1f5f9}.md-ah .sag b{color:#f5b942;font-size:1.05rem}
.md-t{width:100%;border-collapse:collapse;font-size:.83rem;margin-top:7px}.md-t td,.md-t th{padding:5px 6px;border-top:1px solid var(--border);text-align:left}.md-t th{color:var(--muted);font-weight:600;font-size:.74rem}
.md-t .o{font-weight:800;color:#f5b942;white-space:nowrap}.md-t .m{color:var(--muted)}
.md-b{border:1px solid #233244;background:#0d1621;color:#f1f5f9;border-radius:9px;padding:6px 10px;font-weight:700;cursor:pointer;font-size:.8rem}
.md-sec{margin-top:18px}.md-sec h3{font-family:var(--display);font-size:1.45rem;margin:0 0 6px}
.md-tt{width:100%;border-collapse:collapse;font-size:.83rem}.md-tt td,.md-tt th{padding:6px;border-top:1px solid var(--border);text-align:center}.md-tt th{color:var(--muted);font-size:.74rem}.md-tt td:first-child,.md-tt th:first-child{text-align:left}
.md-iyi{color:#19d987;font-weight:800}.md-kotu{color:#f05252;font-weight:800}
.md-hf{border:1px solid var(--border);border-radius:10px;margin:6px 0;background:#0a121b}.md-hf summary{cursor:pointer;padding:8px 10px;font-size:.86rem}.md-hf>div{padding:0 10px 8px}
.md-bos{padding:30px;text-align:center;color:var(--muted)}`;
    document.head.appendChild(stil);

    // ---------- Ses: nokta vuruşlu yazıcı ----------
    let AC = null;
    function sesCal(sure) {
        if (!A.ses) return;
        try {
            AC = AC || new (window.AudioContext || window.webkitAudioContext)();
            const n = Math.floor(sure / 75), buf = AC.createBuffer(1, AC.sampleRate * 0.04, AC.sampleRate), d = buf.getChannelData(0);
            for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2);
            const t0 = AC.currentTime + 0.05;
            for (let k = 0; k < n; k++) {
                const s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain();
                s.buffer = buf; f.type = 'bandpass'; f.frequency.value = 1800 + Math.random() * 900; f.Q.value = 3; g.gain.value = k % 7 === 6 ? 0.05 : 0.22;
                s.connect(f).connect(g).connect(AC.destination); s.start(t0 + k * 0.075 + Math.random() * 0.01);
            }
        } catch (e) {}
    }

    // ---------- Fiş ----------
    const fisNo = () => String(Math.floor(1000 + Math.random() * 9000));
    function barkod(no) {
        let x = 0, s = [], seed = +no; const r = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
        while (x < 100) { const w = 0.6 + r() * 2.2, b = 0.5 + r() * 1.6; s.push(`#111 ${x.toFixed(1)}%`, `#111 ${(x + w).toFixed(1)}%`, `transparent ${(x + w).toFixed(1)}%`, `transparent ${(x + w + b).toFixed(1)}%`); x += w + b; }
        return `background:linear-gradient(90deg,${s.join(',')})`;
    }
    const dsim = (V, b) => { const x = V.denetim && V.denetim.bacak.find(z => z.ev === b.ev && z.dep === b.dep && z.d); return x ? x.d.simge + ' ' : ''; };
    function fisHtml(V, yazdirma) {
        const k = V.kupon, y = +A.yatir || 100, tahmini = k.bacak.some(b => b.kaynak !== 'betnano'), I = window.istat;
        const maclar = k.bacak.map(b => { const ks = yazdirma && I ? I.kisa(b) : null;
            return `<div class="mac" data-ist-yer><div class="k">${esc(saat(b.t))} · ${esc(b.lig)}</div><div class="tk">${esc(b.ev)} - ${esc(b.dep)}</div>
<div class="r"><span>${dsim(V, b)}${esc(b.bahis)}</span><b>${isaret(b.kaynak)}${o2(b.oran)}</b></div><div class="r k"><span>bot ${yuzde(b.p)} · ${KAYNAK[b.kaynak] || ''}</span>${!yazdirma && I ? I.dugme(b) : ''}</div>${ks ? `<div class="k ist-k">${ks.map(esc).join('<br>')}</div>` : ''}</div>`; }).join('');
        const sz = V.sezon ? `<div class="r"><span>BU SEZON (${V.sezon.hafta} HAFTA)</span><b>${V.sezon.tuttu} tuttu · %${String(V.sezon.gercek).replace('.', ',')}</b></div>` : '';
        const md = V.merdiven ? `<div class="r"><span>ÖNCEKİ BASAMAKLAR</span><b>${okunur(V.merdiven.oncekiOran)} oran</b></div><div class="r"><span>BU BASAMAKTAN SONRA</span><b>${okunur(V.merdiven.kumOran)} oran</b></div>
<div class="r"><span>BURAYA KADAR GELME İHT.</span><b>${yuzde(V.merdiven.kumP)}</b></div>` : '';
        return `<div class="bas c"><b>⚽ FUTBOL ANALİZ BOTU</b><div>${esc(V.baslik)}</div><small>${esc(tarih(V.guncel || Date.now()))} · Fiş #${V.no}</small></div>
<div class="cz"></div>${maclar}<div class="cz"></div>
<div class="r"><span>MAÇ SAYISI</span><b>${k.bacak.length}</b></div>
<div class="r buyuk"><span>TOPLAM ORAN</span><b>${o2(k.oran)}</b></div>
<div class="r"><span>TUTMA İHTİMALİ (bot)</span><b>${yuzde(k.p)}</b></div>
<div class="r"><span>ADİL ORAN (bot)</span><b>${o2(1 / k.p)}</b></div>${V.denetim && V.denetim.karar ? `<div class="r buyuk"><span>🔍 DENETİM</span><b>${V.denetim.simge} ${V.denetim.karar}</b></div>${V.denetim.zayif ? `<div class="not">Zayıf halka: ${esc(V.denetim.zayif.ev)} - ${esc(V.denetim.zayif.dep)} (${esc(V.denetim.zayif.bahis)})</div>` : ''}` : ''}
<div class="r"><span>${y.toLocaleString('tr-TR')} TL YATIRIRSAN</span><b>${Math.round(y * k.oran).toLocaleString('tr-TR')} TL</b></div>${sz}${md}
<div class="cz"></div>${V.not ? `<div class="not"><b>${esc(V.not)}</b></div>` : ''}<div class="not">Bot bu kuponun yaklaşık ${kerede(k.p)} denemede 1 tutacağını hesaplıyor.${tahmini ? ' ≈ tahmini, ~ hesaplanmış orandır: Betnano\'da kontrol et.' : ''} İlk maç ${esc(saat(k.bas))}, son maç ${esc(sadeceSaat(k.bit - 2 * 3600e3))}.</div>
<div class="barkod" style="${barkod(V.no)}"></div><div class="c"><small>#${V.no} · İYİ ŞANSLAR</small></div>`;
    }

    // Fişi resim olarak çiz (panoya kopyalama için)
    function fisCiz(V) {
        const k = V.kupon, W = 380, P = 18, sat = [], y = +A.yatir || 100;
        const ek = (sol, sag, o = {}) => sat.push({ sol, sag, ...o });
        ek('⚽ FUTBOL ANALİZ BOTU', null, { c: 1, b: 1, s: 15 }); ek(V.baslik, null, { c: 1, b: 1 }); ek(`${tarih(V.guncel || Date.now())} · Fiş #${V.no}`, null, { c: 1, g: 1, s: 11.5 }); ek(null, null, { cz: 1 });
        for (const b of k.bacak) { ek(`${saat(b.t)} · ${b.lig}`, null, { g: 1, s: 11.5 }); ek(`${b.ev} - ${b.dep}`, null, { b: 1 }); ek(dsim(V, b) + b.bahis, isaret(b.kaynak) + o2(b.oran), { sb: 1 });
            const ks = window.istat && window.istat.kisa(b); ek(`bot ${yuzde(b.p)} · ${KAYNAK[b.kaynak] || ''}`, null, { g: 1, s: 11.5, alt: ks ? 2 : 6 });
            if (ks) ks.forEach((x, i) => ek('  ' + x, null, { s: 10.5, ist: 1, alt: i === ks.length - 1 ? 6 : 0 })); }
        ek(null, null, { cz: 1 }); ek('MAÇ SAYISI', String(k.bacak.length), { sb: 1 }); ek('TOPLAM ORAN', o2(k.oran), { sb: 1, s: 17, b: 1 }); ek('TUTMA İHTİMALİ (bot)', yuzde(k.p), { sb: 1 }); ek('ADİL ORAN (bot)', o2(1 / k.p), { sb: 1 }); if (V.denetim && V.denetim.karar) { ek('🔍 DENETİM', `${V.denetim.simge} ${V.denetim.karar}`, { sb: 1, b: 1, s: 15 }); if (V.denetim.zayif) ek(`Zayıf halka: ${V.denetim.zayif.ev} - ${V.denetim.zayif.dep}`.slice(0, 46), null, { s: 11.5 }); }
        ek(`${y.toLocaleString('tr-TR')} TL YATIRIRSAN`, `${Math.round(y * k.oran).toLocaleString('tr-TR')} TL`, { sb: 1 });
        if (V.sezon) ek(`BU SEZON (${V.sezon.hafta} HAFTA)`, `${V.sezon.tuttu} tuttu · %${String(V.sezon.gercek).replace('.', ',')}`, { sb: 1 });
        if (V.merdiven) { ek('BU BASAMAKTAN SONRA', okunur(V.merdiven.kumOran) + ' oran', { sb: 1 }); ek('BURAYA KADAR GELME İHT.', yuzde(V.merdiven.kumP), { sb: 1 }); }
        ek(null, null, { cz: 1 }); if (V.not) ek(V.not.length > 46 ? V.not.slice(0, 45) + '…' : V.not, null, { s: 11.5, b: 1 }); ek(`Bot: yaklaşık ${kerede(k.p)} denemede 1 tutar.`, null, { s: 11.5 }); if (k.bacak.some(b => b.kaynak !== 'betnano')) ek('≈ / ~ işaretli oranları Betnano\'da kontrol et.', null, { s: 11.5 });
        const yuk = s => (s.cz ? 18 : (s.s || 13) * 1.38 + (s.alt || 0));
        const H = P * 2 + sat.reduce((t, s) => t + yuk(s), 0) + 60, c = document.createElement('canvas'), r = 2;
        c.width = W * r; c.height = H * r; const g = c.getContext('2d'); g.scale(r, r);
        g.fillStyle = '#fbfaf3'; g.fillRect(0, 0, W, H); let yy = P;
        const kisalt = (t, mw) => { if (g.measureText(t).width <= mw) return t; while (t.length > 3 && g.measureText(t + '…').width > mw) t = t.slice(0, -1); return t + '…'; };
        for (const s of sat) {
            if (s.cz) { g.strokeStyle = '#222'; g.setLineDash([5, 4]); g.lineWidth = 1.5; g.beginPath(); g.moveTo(P, yy + 9); g.lineTo(W - P, yy + 9); g.stroke(); g.setLineDash([]); yy += 18; continue; }
            if (s.ist) { g.fillStyle = '#c39023'; g.fillRect(P, yy - 1, 2, yuk(s)); }
            const fs = s.s || 13; g.font = `${s.b ? 'bold ' : ''}${fs}px Consolas, "Courier New", monospace`; g.fillStyle = s.g ? '#555' : s.ist ? '#4a3a10' : '#151515'; g.textBaseline = 'top';
            if (s.c) { g.textAlign = 'center'; g.fillText(kisalt(s.sol, W - 2 * P), W / 2, yy); }
            else { let sagW = 0; if (s.sag) { g.font = `bold ${fs}px Consolas, "Courier New", monospace`; sagW = g.measureText(s.sag).width; g.textAlign = 'right'; g.fillText(s.sag, W - P, yy); g.font = `${s.b ? 'bold ' : ''}${fs}px Consolas, "Courier New", monospace`; }
                g.textAlign = 'left'; g.fillText(kisalt(s.sol, W - 2 * P - sagW - 10), P, yy); }
            yy += yuk(s);
        }
        let x = P + 14, seed = +V.no; const rr = () => (seed = (seed * 9301 + 49297) % 233280) / 233280; g.fillStyle = '#111';
        while (x < W - P - 14) { const w = 1 + rr() * 3; g.fillRect(x, yy + 8, w, 36); x += w + 1 + rr() * 3; }
        return c;
    }
    function bildir(m) { const d = document.createElement('div'); d.className = 'yz-bildir'; d.textContent = m; document.body.appendChild(d); setTimeout(() => d.remove(), 2800); }
    async function resimKopyala() {
        if (!SON) return;
        const c = fisCiz(SON), blob = await new Promise(r => c.toBlob(r, 'image/png'));
        try { if (!navigator.clipboard || !window.ClipboardItem) throw 0; await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); bildir('Kupon resmi panoya kopyalandı. WhatsApp\'ta Ctrl+V.'); }
        catch (e) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `kupon-${SON.no}.png`; a.click(); bildir('Resim indirildi.'); }
    }
    function yazdir() {
        if (!SON) return;
        const w = window.open('', '_blank', 'width=420,height=760'); if (!w) return bildir('Açılır pencere engellendi.');
        w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Kupon #${SON.no}</title><style>@page{size:80mm auto;margin:3mm}body{margin:0;width:74mm;font:12px/1.35 Consolas,'Courier New',monospace;color:#000}
.c{text-align:center}.cz{border-top:1.5px dashed #000;margin:8px 0}.r{display:flex;justify-content:space-between;gap:8px}.r b{white-space:nowrap}.mac{margin:6px 0}.tk{font-weight:700}.k{font-size:11px;color:#333}.ist-k{padding-left:5px;border-left:2px solid #000;margin-top:2px}.buyuk{font-size:15px;font-weight:800}.not{font-size:11px}.barkod{height:34px;margin:8px 6px 2px;-webkit-print-color-adjust:exact;print-color-adjust:exact}small{color:#333}</style></head>
<body>${fisHtml(SON, true)}<script>setTimeout(function(){print()},300)<\/script></body></html>`);
        w.document.close();
    }

    // ---------- Yazıcı penceresi ----------
    let SON = null, SON_ISTEK = null, HARIC = [];
    function modal() {
        let m = document.getElementById('yzModal'); if (m) return m;
        m = document.createElement('div'); m.id = 'yzModal'; m.className = 'yz-modal';
        m.innerHTML = `<div class="yz-kutu"><div class="yz-yazici" id="yzYazici"><div class="ust"><i class="yz-led"></i><span>BOT-PRINT · 1000</span><button id="yzSes" title="Ses">${A.ses ? '🔊' : '🔈'}</button><button id="yzKapat" title="Kapat">✕</button></div><div class="yz-agiz"></div></div>
<div class="yz-cikis"><div class="yz-fis" id="yzFis"></div></div>
<div id="yzDen"></div>
<div class="yz-yat">Yatırım <input class="yz-in" id="yzYatir" type="number" min="1" value="${+A.yatir || 100}"> TL</div>
<div class="yz-dg"><button class="ana" id="yzKopya">📋 Resim kopyala</button><button id="yzYazdir">🖨️ Yazdır</button><button id="yzBaska">🔁 Başka kupon ver</button><button id="yzMd">🪜 1000 Merdiven</button><button class="ist-tum" id="yzIst">📊 Bütün maçların istatistiğini aç</button></div></div>`;
        document.body.appendChild(m);
        m.addEventListener('click', e => { if (e.target === m) kapat(); });
        m.querySelector('#yzKapat').onclick = kapat;
        m.querySelector('#yzSes').onclick = e => { A.ses = !A.ses; kaydet(); e.target.textContent = A.ses ? '🔊' : '🔈'; };
        m.querySelector('#yzKopya').onclick = resimKopyala;
        m.querySelector('#yzYazdir').onclick = yazdir;
        m.querySelector('#yzBaska').onclick = () => { if (SON) HARIC.push(...SON.kupon.bacak.map(b => b.id)); yaziciAc(SON_ISTEK, true); };
        m.querySelector('#yzMd').onclick = () => { kapat(); window.switchMainTab && window.switchMainTab('merdiven'); };
        m.querySelector('#yzYatir').oninput = e => { A.yatir = Math.max(1, +e.target.value || 100); kaydet(); if (SON) { const f = document.getElementById('yzFis'); f.innerHTML = fisHtml(SON); window.istat && window.istat.yenile(f); } };
        m.querySelector('#yzIst').onclick = () => { const f = document.getElementById('yzFis'); if (!window.istat || !SON) return; window.istat.hepsi(f, !f.querySelector('.ist-panel')); istDugme(); };
        document.addEventListener('istat-degisti', istDugme);
        document.addEventListener('keydown', e => { if (e.key === 'Escape') kapat(); });
        return m;
    }
    function kapat() { const m = document.getElementById('yzModal'); if (m) m.classList.remove('acik'); }
    async function denetle(V) {
        const el = document.getElementById('yzDen'); if (!el) return; el.innerHTML = '';
        if (V.hata || !V.kupon || !window.istat) return;
        const hedef = SON, K = await window.istat.denetimKart(V.kupon.bacak, el);
        if (K && !K.hata && SON === hedef) { SON.denetim = K; const f = document.getElementById('yzFis'); if (f) { f.innerHTML = fisHtml(SON); window.istat.yenile(f); } }
    }
    function istDugme() { const b = document.getElementById('yzIst'), f = document.getElementById('yzFis'); if (!b || !f) return; b.style.display = SON && window.istat ? '' : 'none'; b.textContent = f.querySelector('.ist-panel') ? '📊 İstatistik pencerelerini kapat' : '📊 Bütün maçların istatistiğini aç'; }
    function bas(V) {
        const fis = document.getElementById('yzFis'), yz = document.getElementById('yzYazici');
        fis.classList.remove('cik'); void fis.offsetWidth;
        fis.innerHTML = V.hata ? `<div class="bas c"><b>⚽ FUTBOL ANALİZ BOTU</b></div><div class="cz"></div><div>${esc(V.hata)}</div><div class="cz"></div><div class="c"><small>KUPON BASILAMADI</small></div>` : fisHtml(V);
        if (!V.hata && window.istat) window.istat.yenile(fis);
        istDugme(); denetle(V);
        const sure = Math.min(4200, 1400 + (V.kupon ? V.kupon.bacak.length : 1) * 320);
        fis.style.setProperty('--sure', sure + 'ms'); fis.classList.add('cik'); yz.classList.add('bas'); sesCal(sure);
        setTimeout(() => yz.classList.remove('bas'), sure);
        document.getElementById('yzBaska').style.display = V.mod === 'basamak' || V.mod === 'liderler' || V.hata ? 'none' : '';
    }
    async function yaziciAc(istek, baska) {
        istek = istek || { hedef: A.hedef, gun: A.gun };
        if (!baska) HARIC = [];
        SON_ISTEK = istek; const m = modal(); m.classList.add('acik');
        const fis = document.getElementById('yzFis'); fis.classList.remove('cik'); fis.style.transform = 'translateY(0)';
        fis.innerHTML = '<div class="bas c"><b>⚽ FUTBOL ANALİZ BOTU</b></div><div class="cz"></div><div class="c">Bot bütün analizleri tarıyor…<br><small>Betnano oranları ilk seferde 20-30 sn sürebilir</small></div>';
        document.getElementById('yzYazici').classList.add('bas');
        if (istek.hazir) { fis.style.transform = ''; SON = { ...istek.hazir, no: fisNo() }; return bas(SON); }
        const q = new URLSearchParams(istek.mod === 'basamak' ? { mod: 'basamak' } : istek.mod === 'liderler' ? { mod: 'liderler', tur: istek.tur || 'en3' } : { hedef: istek.hedef, gun: istek.gun, minOran: A.minOran, minP: A.banko ? '' : A.minP || '', yalnizBn: A.yalnizBn ? 1 : 0, banko: A.banko ? 1 : 0, haric: HARIC.join(',') });
        let V = null;
        for (let d = 0; d < 25; d++) { try { V = await al('/api/yazici?' + q); } catch (e) { V = { hata: 'Sunucuya ulaşılamadı: ' + e.message }; } if (!V.hazirlaniyor) break; fis.querySelector('.c').innerHTML = 'Bot verileri hazırlanıyor… (ilk açılışta 1-2 dk)'; await new Promise(r => setTimeout(r, 6000)); }
        fis.style.transform = '';
        SON = V && !V.hata && V.kupon ? { ...V, no: fisNo() } : null;
        bas(V && !V.hazirlaniyor ? (SON || V) : { hata: 'Bot hâlâ hazırlanıyor, biraz sonra tekrar dene.' });
    }
    window.yaziciAc = yaziciAc;

    // ---------- Ana sayfa kartı ----------
    function kartCiz() {
        const yer = document.getElementById('yzKart') || (() => { const col = document.querySelector('#homeMain .home-main-column'); if (!col) return null; const d = document.createElement('div'); d.id = 'yzKart'; col.prepend(d); return d; })();
        if (!yer) return;
        const hedefler = [2, 3, 5];
        yer.innerHTML = `<section class="yz-kart"><div class="yz-ikon"><b></b><i></i><u></u></div>
<div><h3>🖨️ Hazır Kupon Ver</h3><p>Bot, Bot Tahmin analizlerinden (gol, korner, kart) hedef orana ulaşan ve tutma ihtimali en yüksek kuponu fiş gibi basar. Oranlar Betnano'dan.</p>
<div class="yz-sec">${hedefler.map(h => `<button class="yz-cip ${A.hedef === h && A.mod !== 'basamak' ? 'on' : ''}" data-h="${h}">${h} oran</button>`).join('')}
<input class="yz-in" id="yzElle" type="number" step="0.1" min="1.3" placeholder="elle" value="${hedefler.includes(A.hedef) ? '' : A.hedef}">
<button class="yz-cip ${A.mod === 'basamak' ? 'on' : ''}" data-h="basamak">🪜 Merdivenin sıradaki basamağı</button>
<button class="yz-cip ${A.mod === 'liderler' ? 'on' : ''}" data-h="liderler">👑 Liderler</button>${A.mod === 'liderler' ? `<select class="yz-sel" id="yzLTur"><option value="en3">En sağlam 3 lider</option><option value="en5">En sağlam 5 lider</option><option value="hepsi">10 lider</option></select>` : ''}
<select class="yz-sel" id="yzGun"><option value="hafta">Bu hafta</option><option value="bugun">Bugün</option><option value="yarin">Yarın</option><option value="7">7 gün</option></select>
<button class="yz-cip ${A.banko ? 'on' : ''}" id="yzBanko" title="Galatasaray gol atar 1,04 gibi bankolar">🛡️ Banko modu ${A.banko ? 'açık' : 'kapalı'}</button></div>
${A.banko ? '<p style="margin-top:6px;color:#e9dcb5">🛡️ Banko modu: yalnız ana takımlar (10 ana ligin ilk 3\'ü) ve onların lehine, Betnano oranı olan, maç başı 1,03\'ten başlayan, botun en az %85 dediği bahisler (ör. Galatasaray gol atar). Hedefe yetmezse en büyük banko kupon basılır. Kupon uzun olur; çok maç yan yana geldiği için toplam tutma ihtimali düşer.</p>' : ''}</div>
<button class="yz-ver" id="yzVer">🖨️ KUPON VER</button></section>`;
        yer.querySelector('#yzGun').value = A.gun;
        yer.querySelectorAll('.yz-cip[data-h]').forEach(b => b.onclick = () => { if (b.dataset.h === 'basamak' || b.dataset.h === 'liderler') A.mod = b.dataset.h; else { A.mod = ''; A.hedef = +b.dataset.h; } kaydet(); kartCiz(); });
        const lt = yer.querySelector('#yzLTur'); if (lt) { lt.value = A.lTur; lt.onchange = e => { A.lTur = e.target.value; kaydet(); }; }
        yer.querySelector('#yzElle').onchange = e => { const v = parseFloat(String(e.target.value).replace(',', '.')); if (v >= 1.3) { A.hedef = v; A.mod = ''; kaydet(); kartCiz(); } };
        yer.querySelector('#yzGun').onchange = e => { A.gun = e.target.value; kaydet(); };
        yer.querySelector('#yzBanko').onclick = () => { A.banko = !A.banko; kaydet(); kartCiz(); };
        yer.querySelector('#yzVer').onclick = () => yaziciAc(A.mod === 'basamak' ? { mod: 'basamak' } : A.mod === 'liderler' ? { mod: 'liderler', tur: A.lTur } : { hedef: A.hedef, gun: A.gun });
    }

    // ---------- 1000 Merdiven sekmesi ----------
    let MV = null, MT = null, MG = null, mYuk = false;
    const kok = () => document.getElementById('merdivenMain');
    function bacakTablo(l, durumlu) {
        return `<table class="md-t"><tr><th>Saat</th><th>Lig</th><th>Maç</th><th>Bahis</th><th>Oran</th><th>Bot</th>${durumlu ? '<th></th>' : ''}</tr>${l.map(b => `<tr><td>${esc(saat(b.t))}</td><td class="m">${esc(b.lig)}</td><td>${esc(b.ev)} - ${esc(b.dep)}${b.skor ? ` <span class="m">(${esc(b.skor)})</span>` : ''}${window.istat ? window.istat.dugme(b, { kucuk: 1 }) : ''}</td>
<td>${esc(b.bahis)}</td><td class="o" title="${esc(KAYNAK[b.kaynak] || '')}">${isaret(b.kaynak)}${o2(b.oran)}</td><td>${yuzde(b.p)}</td>${durumlu ? `<td title="${esc(DURUM_AD[b.durum] || '')}">${b.o != null ? (b.o ? '✅' : '❌') : DURUM[b.durum] || ''}</td>` : ''}</tr>`).join('')}</table>`;
    }
    function kayitHtml(k) {
        if (!k) return '';
        const sonraki = k.basamak.find(s => s.durum === 'bekliyor');
        return `<div class="md-kayit ${k.kirildi ? 'kirik' : ''}"><h4><span>📌 Bu haftanın kayıtlı merdiveni <small style="color:var(--muted)">(${k.tur === 'otomatik' ? 'bot kendi kaydetti' : 'senin kaydın'}, ${esc(tarih(k.tarih))})</small></span>
<span>${okunur(k.toplamOran)} oran · bot ${yuzde(k.p)}</span></h4>
<div class="md-serit">${k.basamak.map(s => `<span title="${esc(DURUM_AD[s.durum])}">${DURUM[s.durum]} ${s.no}. ${o2(s.oran)}</span>`).join('')}</div>
<div style="margin-top:7px;font-size:.86rem">${k.kirildi ? `❌ Merdiven ${k.kirildi}. basamakta yattı${k.ulasilan > 1 ? ` (o ana kadar ${okunur(k.ulasilan)} orana gelmişti)` : ''}. <button class="md-b" id="mdYeniden">🔁 Kalan maçlarla yeniden kur ve kaydet</button>`
            : `Şu ana kadar ulaşılan: <b>${okunur(k.ulasilan)} oran</b>${sonraki ? ` · sıradaki: ${sonraki.no}. basamak (${esc(saat(sonraki.bas))})` : ''}`}</div>
<details class="md-hf"><summary>Kayıtlı basamakları ve maç sonuçlarını göster</summary><div>${k.basamak.map(s => `<div style="margin-top:8px"><b>${DURUM[s.durum]} ${s.no}. basamak · ${o2(s.oran)} oran · bot ${yuzde(s.p)}</b>${bacakTablo(s.bacak, true)}</div>`).join('')}</div></details></div>`;
    }
    function planHtml(V) {
        const pl = V.plan;
        if (!pl) return `<div class="md-bos">Bu zaman aralığında merdiven kurulamadı (${V.macSay} maç). "7 gün" seç ya da maç başı en düşük oranı değiştir.</div>`;
        const kil = pl.kilometre.map(z => `<div>${Math.round(z.x).toLocaleString('tr-TR')} oran: <b>${yuzde(z.p)}</b> <small>(${z.basamak}. basamak)</small></div>`).join('');
        const dz = (V.esik ? `<br>🎯 Maç başına en az %${Math.round(V.minP * 100)} ihtimalli bahisler alındı${!A.minP && V.esik.oto ? ' (bot bu eşiği geçmiş testte kendisi seçti: bu eşikte söylediği ile tutan arasındaki fark en fazla 2 puan)' : ''}.` : '')
            + (V.duzeltme ? `<br>📏 Geçmiş testte bot merdivene seçtiği bahislere ortalama %${String(V.duzeltme.tahmin).replace('.', ',')} dedi, %${String(V.duzeltme.gercek).replace('.', ',')} tuttu; buradaki yüzdeler buna göre düzeltildi.` : '');
        return `${pl.tam ? '' : `<div class="md-not">⚠️ Bu aralıkta ${okunur(V.hedef)} orana yetecek kadar uygun maç yok; bot ulaşabileceği en yüksek merdiveni (${okunur(pl.ulasilan)} hedef) kurdu. "7 gün" seçmeyi dene.</div>`}
<div class="md-ozet"><div class="md-k altin"><span>Toplam oran</span><b>${okunur(pl.toplamOran)}</b><small>${pl.basamak.length} basamak · ${pl.bacakSay} maç</small></div>
<div class="md-k"><span>Tutma ihtimali (bot)</span><b>${yuzde(pl.p)}</b><small>yaklaşık ${kerede(pl.p)} haftada 1</small></div>
<div class="md-k"><span>Adil hesap (1 / oran)</span><b>${yuzde(pl.adilP)}</b><small>bot / adil: ${(pl.p / pl.adilP).toFixed(2).replace('.', ',')} kat</small></div>
<div class="md-k"><span>Maç havuzu</span><b>${V.macSay}</b><small>${V.bnSay} maçta Betnano oranı${V.betnanoAcik ? '' : ' (servis kapalı)'}</small></div></div>
<div class="md-kil">${kil}</div>
<div class="md-not">💡 1000 oranı kaç basamağa bölersen böl, tutma ihtimali bütün maçların ihtimallerinin çarpımıdır. Merdivenin artısı: her saat diliminde en verimli bahisleri seçmesi ve ara hedeflere (10, 30, 100 oran) ulaşma ihtimalini göstermesi.${dz}</div>
<div class="md-adimlar">${pl.basamak.map(s => `<div class="md-adim" style="--n:${Math.min(9, s.no - 1)}"><div class="md-ah"><h4><span class="md-no">${s.no}</span>${esc(saat(s.bas))} → ${esc(sadeceSaat(s.bit))}</h4>
<div class="sag"><span>basamak <b>${o2(s.oran)}</b></span><span>tutma ${yuzde(s.p)}</span><span>buraya kadar: <b>${okunur(s.kumOran)}</b> · ${yuzde(s.kumP)}</span><button class="md-b" data-yz="${s.no}">🖨️ Yazıcıya gönder</button></div></div>${bacakTablo(s.bacak)}</div>`).join('')}</div>
<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:6px"><button class="md-kur" id="mdKaydet">💾 Bu merdiveni kaydet ve takip et</button><small style="color:var(--muted)">Kaydedilen merdivenin maçları bitince ✅/❌ kendiliğinden işaretlenir. ≈ tahmini, ~ Betnano maç sonucundan hesaplanmış oran. Güncellendi: ${esc(tarih(V.guncel))}</small></div>`;
    }
    function testHtml(T) {
        if (!T) return '<div class="md-bos">Geçmiş test yükleniyor…</div>';
        if (T.hazirlaniyor) return '<div class="md-bos">Geçmiş test hazırlanıyor (bot bu sezonun her hafta sonunu tek tek deniyor)…</div>';
        if (T.hata) return `<div class="md-bos">Geçmiş test hatası: ${esc(T.hata)}</div>`;
        const ok = (t, g) => t == null ? '–' : `${String(t).replace('.', ',')} / <span class="${g >= t - 2 ? 'md-iyi' : 'md-kotu'}">${String(g).replace('.', ',')}</span>`;
        const rows = T.stiller.map(s => `<tr><td><b>${esc(s.ad)}</b></td><td>${s.hafta}</td><td>${s.ortBasamak ?? '–'}</td><td>${s.ortBacak ?? '–'}</td><td>${ok(s.adim.tahmin, s.adim.gercek)}</td><td>${ok(s.bacak.tahmin, s.bacak.gercek)}</td>
${s.kilometre.map(z => `<td>${z.gercek} <small style="color:var(--muted)">/ ${String(z.beklenen).replace('.', ',')}</small></td>`).join('')}<td>${s.medyanUlasilan != null ? o2(s.medyanUlasilan) : '–'}</td></tr>`).join('');
        const yz = T.yazici.map(z => `<tr><td><b>${z.banko ? '🛡️ Banko kupon' : 'Hazır kupon'} ${z.hedef} oran</b></td><td>${z.n}</td><td>${z.ortOran ? o2(z.ortOran) : '–'}</td><td>${z.ortMac ?? '–'}</td><td>${ok(z.tahmin, z.gercek)}</td></tr>`).join('');
        const hf = T.haftalar.map(h => `<details class="md-hf"><summary>${esc(gunAy(h.hafta))} hafta sonu · ${h.basamak} basamak · ${h.bacak} maç · ${okunur(h.toplamOran)} oran (bot ${yuzde(h.p)}) · ${h.adimlar.map(a => a.tuttu ? '✅' : '❌').join('')} → ${h.ulasilan > 1 ? `${okunur(h.ulasilan)} orana kadar geldi` : '1. basamakta yattı'}</summary>
<div>${h.adimlar.map(a => `<div style="margin-top:8px"><b>${a.tuttu ? '✅' : '❌'} ${a.no}. basamak · ${o2(a.oran)} oran · bot ${yuzde(a.p)}</b>${bacakTablo(a.bacak)}</div>`).join('')}</div></details>`).join('');
        const et = T.esik && T.esik.tablo.length ? `<div style="overflow-x:auto;margin-bottom:10px"><table class="md-tt"><tr><th>Güven eşiği (maç başı en az)</th><th>Hafta</th><th>1000'e yetti</th><th>Ort. maç</th><th>Maç tuttu (bot / gerçek %)</th><th>Basamak tuttu (bot / gerçek %)</th></tr>
${T.esik.tablo.map(x => `<tr${x.minP === T.esik.secili ? ' style="background:#1a2a14"' : ''}><td><b>%${Math.round(x.minP * 100)}</b>${x.minP === T.esik.secili ? ' ✔ seçildi' : ''}</td><td>${x.hafta}</td><td>${x.tam}</td><td>${x.ortBacak ?? '–'}</td><td>${ok(x.tahmin, x.gercek)}</td><td>${ok(x.adimTahmin, x.adimGercek)}</td></tr>`).join('')}</table></div>` : '';
        return `${et}<p style="color:var(--muted);font-size:.84rem;margin:0 0 8px">Seçilen eşikte bu sezon ${T.haftaSay} hafta sonu (${T.ilk ? esc(gunAy(T.ilk)) : ''} – ${T.son ? esc(gunAy(T.son)) : ''}). ${esc(T.varsayim)}</p>
<div style="overflow-x:auto"><table class="md-tt"><tr><th>Basamak tipi</th><th>Hafta</th><th>Ort. basamak</th><th>Ort. maç</th><th>Basamak tuttu<br>(bot dedi / gerçek %)</th><th>Maç tuttu<br>(bot / gerçek %)</th><th>10 oran<br>(ulaşan / bot bekl.)</th><th>30 oran</th><th>100 oran</th><th>1000 oran</th><th>Medyan ulaşılan</th></tr>${rows}</table></div>
<div style="overflow-x:auto;margin-top:10px"><table class="md-tt"><tr><th>Yazıcı (hafta sonu tek kupon)</th><th>Hafta</th><th>Ort. oran</th><th>Ort. maç</th><th>Tuttu (bot dedi / gerçek %)</th></tr>${yz}</table></div>
${T.duzeltme ? `<div class="md-not">📏 Bot merdivende seçtiği ${T.duzeltme.n} bahiste ortalama %${String(T.duzeltme.tahmin).replace('.', ',')} dedi, %${String(T.duzeltme.gercek).replace('.', ',')} tuttu. Canlı merdiven ve yazıcıdaki yüzdeler bu farka göre düzeltiliyor; test her veri yenilenişinde baştan çalışır.</div>` : ''}
<h3 style="font-size:1.15rem;margin:12px 0 4px">Hafta hafta (Bot seçsin)</h3>${hf || '<div class="md-bos">Hafta yok.</div>'}`;
    }
    function gecmisHtml(G) {
        if (!G || !G.length) return '<div class="md-bos">Henüz kayıtlı merdiven yok. Bot her haftanın ilk 1000 oran merdivenini kendisi kaydeder.</div>';
        return G.map(k => `<details class="md-hf"><summary>${esc(gunAy(k.tarih))} – ${esc(gunAy(k.hafta - 864e5))} · ${k.tur === 'otomatik' ? 'bot' : 'sen'} · ${okunur(k.toplamOran)} oran (bot ${yuzde(k.p)}) · ${k.basamak.map(s => DURUM[s.durum]).join('')} · ${k.kirildi ? `${k.kirildi}. basamakta yattı` : `ulaşılan ${okunur(k.ulasilan)}`}</summary>
<div>${k.basamak.map(s => `<div style="margin-top:8px"><b>${DURUM[s.durum]} ${s.no}. basamak · ${o2(s.oran)} oran</b>${bacakTablo(s.bacak, true)}</div>`).join('')}</div></details>`).join('');
    }
    function mCiz() {
        const k = kok(); if (!k) return;
        k.innerHTML = `<div class="md-w"><div class="md-bas"><div><h2>🪜 <span>${okunur(A.mHedef)} Oran</span> Merdiveni</h2>
<p>Bot haftanın maçlarını saat sırasına dizer ve 2-5 oranlık basamaklar kurar. Bir basamağın maçları bitmeden sonrakinin maçı başlamaz; kazanç bir sonraki basamağa geçer. Bahisler Bot Tahmin'den (gol, korner, kart), oranlar Betnano'dan.</p></div>
<button class="yz-ver" id="mdYz" style="font-size:1.05rem;padding:11px 16px">🖨️ Sıradaki basamağı bas</button></div>
<div class="md-ayar"><label>Hedef <select class="yz-sel" id="mdHedef">${[100, 300, 500, 1000, 2000, 5000].map(h => `<option value="${h}">${okunur(h)}</option>`).join('')}</select></label>
<label>Basamaklar <select class="yz-sel" id="mdStil"><option value="karisik">Bot seçsin (2-5 oran)</option><option value="iki">Hep 2 oran</option><option value="uc">Hep 3 oran</option><option value="bes">Hep 5 oran</option></select></label>
<label>Zaman <select class="yz-sel" id="mdGun"><option value="hafta">Bu hafta (Salı'ya kadar)</option><option value="7">7 gün</option></select></label>
<label>Maç başı en az ihtimal <select class="yz-sel" id="mdMinP"><option value="">Otomatik${MV && MV.esik ? ` (%${Math.round(MV.esik.secili * 100)})` : ''}</option>${[0.7, 0.75, 0.78, 0.8].map(x => `<option value="${x}">%${x * 100}</option>`).join('')}</select></label>
<label>Maç başı en düşük oran <input class="yz-in" id="mdMin" type="number" step="0.05" min="1.05" max="1.6" value="${A.minOran}"></label>
<label><input type="checkbox" id="mdBn" ${A.yalnizBn ? 'checked' : ''}> Yalnız Betnano oranı olanlar</label>
<button class="md-kur" id="mdKur" ${mYuk ? 'disabled' : ''}>${mYuk ? '⏳ Kuruluyor…' : '🔁 Yeniden kur'}</button></div>
<div id="mdKayit">${MV && MV.kayit ? kayitHtml(MV.kayit) : ''}</div>
<div id="mdPlan">${MV ? (MV.hata ? `<div class="md-bos">${esc(MV.hata)}</div>` : MV.hazirlaniyor ? '<div class="md-bos">Bot verileri hazırlanıyor (ilk açılışta 1-2 dk)…</div>' : planHtml(MV)) : '<div class="md-bos">⏳ Bot haftanın maçlarını tarıyor ve basamakları kuruyor… (Betnano oranları ilk seferde 20-30 sn)</div>'}</div>
<div class="md-sec"><h3>📜 Geçmiş test: merdiven bu sezon tutar mıydı?</h3><div id="mdTest">${testHtml(MT)}</div></div>
<div class="md-sec"><h3>🗂️ Kayıtlı merdivenler</h3><div id="mdGecmis">${MG ? gecmisHtml(MG) : '<div class="md-bos">Yükleniyor…</div>'}</div></div></div>`;
        const $ = s => k.querySelector(s);
        $('#mdHedef').value = String(A.mHedef); $('#mdStil').value = A.mStil; $('#mdGun').value = A.mGun; $('#mdMinP').value = String(A.minP || '');
        const degis = () => { A.mHedef = +$('#mdHedef').value; A.mStil = $('#mdStil').value; A.mGun = $('#mdGun').value; A.minOran = Math.min(1.6, Math.max(1.05, +$('#mdMin').value || 1.15)); A.minP = $('#mdMinP').value; A.yalnizBn = $('#mdBn').checked; kaydet(); mYukle(false); };
        ['#mdHedef', '#mdStil', '#mdGun', '#mdMinP', '#mdMin', '#mdBn'].forEach(s => $(s).onchange = degis);
        $('#mdKur').onclick = () => mYukle(true);
        $('#mdYz').onclick = () => yaziciAc({ mod: 'basamak' });
        k.querySelectorAll('[data-yz]').forEach(b => b.onclick = () => {
            const s = MV.plan.basamak[+b.dataset.yz - 1], once = MV.plan.basamak.filter(x => x.no < s.no).reduce((t, x) => t * x.oran, 1);
            yaziciAc({ hazir: { guncel: Date.now(), mod: 'basamak', baslik: `${okunur(MV.hedef)} MERDİVEN · ${s.no}/${MV.plan.basamak.length}. BASAMAK`, kupon: { bacak: s.bacak, oran: s.oran, p: s.p, bas: s.bas, bit: s.bit }, merdiven: { oncekiOran: once, kumOran: s.kumOran, kumP: s.kumP } } });
        });
        const kb = $('#mdKaydet'); if (kb) kb.onclick = async () => {
            kb.disabled = true; kb.textContent = '⏳ Kaydediliyor…';
            try { const r = await fetch('/api/merdiven/kaydet', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(istekQ()) }); const j = await r.json();
                if (j.hata) bildir(j.hata); else { bildir('Merdiven kaydedildi, maçlar bitince işaretlenecek.'); MV.kayit = j.kayit; gYukle(); mCiz(); } } catch (e) { bildir('Kaydedilemedi: ' + e.message); }
        };
        const yb = $('#mdYeniden'); if (yb) yb.onclick = async () => { await mYukle(true); const kb2 = kok().querySelector('#mdKaydet'); if (kb2 && MV && MV.plan) kb2.click(); };
    }
    const istekQ = () => ({ hedef: A.mHedef, stil: A.mStil, gun: A.mGun, minOran: A.minOran, minP: A.minP || '', yalnizBn: A.yalnizBn ? '1' : '0' });
    async function mYukle(yeni) {
        if (mYuk) return; mYuk = true; if (yeni || !MV) { MV = null; } mCiz();
        try {
            for (let d = 0; d < 30; d++) { MV = await al('/api/merdiven?' + new URLSearchParams({ ...istekQ(), ...(yeni ? { yeni: 1 } : {}) })); if (!MV.hazirlaniyor) break; mCiz(); await new Promise(r => setTimeout(r, 6000)); }
        } catch (e) { MV = { hata: 'Sunucuya ulaşılamadı: ' + e.message }; }
        mYuk = false; mCiz(); gYukle();
    }
    async function tYukle() { for (let d = 0; d < 40; d++) { try { MT = await al('/api/merdiven/test'); } catch (e) { MT = { hata: e.message }; } const el = document.getElementById('mdTest'); if (el) el.innerHTML = testHtml(MT); if (!MT.hazirlaniyor) break; await new Promise(r => setTimeout(r, 8000)); } }
    async function gYukle() { try { MG = await al('/api/merdiven/gecmis'); } catch (e) { MG = []; } const el = document.getElementById('mdGecmis'); if (el) el.innerHTML = gecmisHtml(MG); }
    window.merdivenAc = function () { mCiz(); mYukle(false); if (!MT || MT.hazirlaniyor || MT.hata) tYukle(); };

    // ---------- 👑 Liderler sekmesi ----------
    let LV = null, LT = null;
    const lkok = () => document.getElementById('liderlerMain');
    const TUR_AD = { en3: 'En sağlam 3 lider', en5: 'En sağlam 5 lider', hepsi: '10 lider' };
    function liderCiz() {
        const k = lkok(); if (!k) return;
        if (!LV || LV.hazirlaniyor || LV.hata) { k.innerHTML = `<div class="md-w"><div class="md-bos">${LV && LV.hata ? esc(LV.hata) : 'Bot liderleri ve bu sezonun tablosunu hazırlıyor…'}</div></div>`; return; }
        const B = LV.buHafta, G = LV.gecmis, ok = (t, g) => t == null ? '–' : `${String(t).replace('.', ',')} / <span class="${g >= t - 2 ? 'md-iyi' : 'md-kotu'}">${String(g).replace('.', ',')}</span>`;
        const sezon = tur => G.turler.find(x => x.tur === tur);
        const kart = tur => { const c = B && B.kuponlar[tur], z = sezon(tur); if (!c) return '';
            return `<div class="md-adim" style="--n:0"><div class="md-ah"><h4><span class="md-no">👑</span>${TUR_AD[tur]}</h4><div class="sag"><span>oran <b>${o2(c.oran)}</b></span><span>bot ${yuzde(c.p)}</span>${z ? `<span>bu sezon: <b>${z.tuttu}/${z.hafta}</b> tuttu</span>` : ''}<button class="md-b" data-lyz="${tur}">🖨️ Yazıcıya gönder</button></div></div>${bacakTablo(c.bacak)}</div>`; };
        const tablolar = LV.tablolar.map(t => `<div class="md-k"><span>${esc(t.lig)}</span>${t.ilk.slice(0, 5).map((x, i) => `<div style="display:flex;justify-content:space-between;font-size:.84rem;${i < LV.anaSay ? 'color:#ffd45e;font-weight:700' : 'color:var(--muted)'}"><span>${i + 1}. ${esc(x.ad)}</span><span>${x.p} p · ${x.o} m</span></div>`).join('')}</div>`).join('');
        const yzSatir = LT && LT.yazici ? LT.yazici.filter(z => !z.banko).map(z => `<tr><td>🖨️ Botun hazır kuponu ${z.hedef} oran</td><td>${z.n}</td><td>${z.ortMac ?? '–'}</td><td>${z.ortOran ? o2(z.ortOran) : '–'}</td><td colspan="2">${ok(z.tahmin, z.gercek)}</td></tr>`).join('') : '';
        const hf = G.haftalar.map(h => `<details class="md-hf"><summary>${esc(gunAy(h.hafta))} haftası · ${['en3', 'en5', 'hepsi'].map(t => `${TUR_AD[t]}: ${h.kuponlar[t].tuttu ? '✅' : '❌'} ${o2(h.kuponlar[t].oran)}`).join(' · ')}</summary><div>${bacakTablo(h.kuponlar.hepsi.bacak.map(b => ({ ...b, ev: b.evAd, dep: b.depAd, bahis: `${b.takim} kazanır`, o: b.kaz ? 1 : 0, kaynak: 'betnano' })))}</div></details>`).join('');
        k.innerHTML = `<div class="md-w"><div class="md-bas"><div><h2>👑 <span>Liderler</span> ve ana takımlar</h2><p>10 ana ligin bu sezonki tablosu. Ana takım = her ligin ilk ${LV.anaSay}'ü (sarı). Banko kuponlar yalnız ana takımların maçlarından ve onların lehine bahislerden kurulur. Her hafta liderlerin "MS kazanır" kuponu Kuponlarım'a da kaydedilir.</p></div></div>
<h3 style="font-family:var(--display);font-size:1.4rem;margin:6px 0">Bu haftanın lider kuponları</h3>${B && B.bacak.length ? ['en3', 'en5', 'hepsi'].map(kart).join('') : '<div class="md-bos">Bu hafta (Salı\'ya kadar) liderlerin oynanacak maçı kalmadı.</div>'}
<div class="md-sec"><h3>📊 Bu sezon: hangi kupon daha çok tuttu?</h3><div style="overflow-x:auto"><table class="md-tt"><tr><th>Kupon</th><th>Hafta</th><th>Ort. maç</th><th>Medyan oran</th><th colspan="2">Tuttu (bot dedi / gerçek %)</th></tr>
${G.turler.map(t => `<tr><td><b>👑 ${esc(t.ad)}</b></td><td>${t.hafta}</td><td>${t.ortMac ?? '–'}</td><td>${t.medyanOran ? o2(t.medyanOran) : '–'}</td><td colspan="2">${ok(t.tahmin, t.gercek)} <small style="color:var(--muted)">(${t.tuttu} hafta)</small></td></tr>`).join('')}${yzSatir}</table></div>
<div style="overflow-x:auto;margin-top:10px"><table class="md-tt"><tr><th>Tek maç: takım MS kazanır</th><th>Maç</th><th>Ort. oran</th><th>Piyasa dedi</th><th>Bot dedi</th><th>Gerçek</th></tr>${G.sira.map(x => `<tr><td><b>${x.sira}. sıradaki takım</b></td><td>${x.n}</td><td>${x.ortOran ? o2(x.ortOran) : '–'}</td><td>%${String(x.piyasa).replace('.', ',')}</td><td>%${String(x.bot).replace('.', ',')}</td><td class="md-iyi">%${String(x.gercek).replace('.', ',')}</td></tr>`).join('')}</table></div>
<div class="md-not">📏 Bu sezon ilk 3 takımlar piyasanın dediğinden sık kazandı (${G.duz.n} maç: piyasa %${String(G.duz.piyasa).replace('.', ',')}, gerçek %${String(G.duz.gercek).replace('.', ',')}; botun kendi modeli %${String(G.duz.bot).replace('.', ',')} diyordu). Ana takımların MS kazanır bahsi buna göre düzeltiliyor; veri yenilendikçe yeniden hesaplanır. Oranlar football-data maç öncesi ortalaması; Betnano oranı genelde biraz daha düşüktür. 12 hafta az örnektir.</div></div>
<div class="md-sec"><h3>🏆 Ana takımlar (bu sezonun tablosu)</h3><div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px">${tablolar}</div></div>
<div class="md-sec"><h3>🗂️ Hafta hafta lider kuponları</h3>${hf}</div></div>`;
        k.querySelectorAll('[data-lyz]').forEach(b => b.onclick = () => yaziciAc({ mod: 'liderler', tur: b.dataset.lyz }));
    }
    window.liderlerAc = async function () {
        liderCiz();
        for (let d = 0; d < 30; d++) { try { LV = await al('/api/liderler'); } catch (e) { LV = { hata: e.message }; } liderCiz(); if (!LV.hazirlaniyor) break; await new Promise(r => setTimeout(r, 6000)); }
        if (!LT) { try { LT = await al('/api/merdiven/test'); } catch (e) {} liderCiz(); }
    };

    // ---------- Bot kuponlarını Kuponlarım'a kaydet (liderler) ----------
    const SKEY = 'futbol_analiz_saved_coupons_list', SILKEY = 'yzSilinenBot';
    let BOT = null;
    const silinen = () => { try { return new Set(JSON.parse(localStorage.getItem(SILKEY) || '[]')); } catch (e) { return new Set(); } };
    function botBirlestir() {
        if (!BOT || !BOT.length) return false;
        let l; try { l = JSON.parse(localStorage.getItem(SKEY) || '[]'); } catch (e) { l = []; }
        const sil = silinen(), idx = new Map(l.map((c, i) => [c.id, i])); let degisti = false;
        for (const b of BOT) {
            if (sil.has(b.id)) continue;
            if (idx.has(b.id)) { const c = l[idx.get(b.id)]; const yeni = JSON.stringify(b.matches.map(m => m.resultStatus)) !== JSON.stringify(c.matches.map(m => m.resultStatus)) || c.matches.length !== b.matches.length;
                if (yeni) { l[idx.get(b.id)] = { ...b, cat: c.cat }; degisti = true; } }
            else { l.push(b); degisti = true; }
        }
        if (degisti) { l.sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt))); try { localStorage.setItem(SKEY, JSON.stringify(l)); } catch (e) {} }
        return degisti;
    }
    async function botSenk() {
        try { BOT = await al('/api/liderler/kuponlar'); } catch (e) { return; }
        if (!Array.isArray(BOT)) { BOT = null; return; }
        if (botBirlestir()) { try { window.updateSavedIndicator && window.updateSavedIndicator(); if (document.body.dataset.tab === 'saved' && window.renderSavedCoupons) window.renderSavedCoupons(); } catch (e) {} }
    }
    function sarmala() {
        const r = window.renderSavedCoupons; if (r && !r.__bot) { const f = function () { botBirlestir(); return r.apply(this, arguments); }; f.__bot = true; window.renderSavedCoupons = f; }
        const d = window.deleteSavedCoupon; if (d && !d.__bot) { const f = function (id) { const out = d.apply(this, arguments); try { const l = JSON.parse(localStorage.getItem(SKEY) || '[]'); if (BOT && BOT.some(b => b.id === id) && !l.some(c => c.id === id)) { const s = silinen(); s.add(id); localStorage.setItem(SILKEY, JSON.stringify([...s])); } } catch (e) {} return out; }; f.__bot = true; window.deleteSavedCoupon = f; }
    }
    function basla() { kartCiz(); sarmala(); botSenk(); setInterval(botSenk, 10 * 60e3); }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', basla); else basla();
})();
