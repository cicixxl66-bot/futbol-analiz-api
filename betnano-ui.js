// Betnano sekmesi: "Tara" ile seçili liglerde Betnano oranlarını çeker; her lig kendi içinde küçük bir blok
// (ör. 1,06 x 1,09 x 1,12 ... = 2 oran), bloklar birleşip hedef orana (ör. 15) ulaşır. Kupon oynanmaz.
(function () {
    const ANA = new Set(['Türkiye|1', 'Türkiye|2', 'İngiltere|1', 'İngiltere|2', 'İspanya|1', 'İspanya|2', 'İtalya|1', 'İtalya|2', 'Almanya|1', 'Almanya|2',
        'Fransa|1', 'Hollanda|1', 'Portekiz|1', 'Belçika|1', 'Yunanistan|1', 'İskoçya|1']);
    const MOD = { guvenli: ['🛡️ Güvenli', 1.5], dengeli: ['⚖️ Dengeli', 2], cesur: ['🔥 Cesur', 3] };
    const VARS = { hedef: 15, ligOran: 2, minMac: 3, maxMac: 4, gun: '', mod: 'dengeli', piyasa: true, ligler: null, ozel: {}, yatir: 100 };
    let A = { ...VARS };
    try { A = { ...VARS, ...JSON.parse(localStorage.getItem('bnAyar') || '{}') }; } catch (e) {}
    const kaydet = () => { try { localStorage.setItem('bnAyar', JSON.stringify(A)); } catch (e) {} };
    let V = null, yukleniyor = false, hata = '';
    const kok = () => document.getElementById('betnanoMain');
    const ligKey = m => `${m.ulke}|${m.kademe}`;
    const ligAd = m => `${m.ulke} · ${m.lig}`;
    const gunKey = t => new Date(t).toLocaleDateString('tr-TR');
    const gunAd = t => new Date(t).toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' });
    const saat = t => new Date(t).toLocaleString('tr-TR', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
    const o2 = x => x.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const yuzde = p => '%' + (p * 100).toLocaleString('tr-TR', { maximumSignificantDigits: 3 });

    const stil = document.createElement('style');
    stil.textContent = `.bn-w{max-width:1100px;margin:0 auto;color:var(--text)}
.bn-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.bn-in{background:var(--pit);color:var(--text);border:1px solid var(--border);border-radius:8px;padding:6px 8px;width:80px}
.bn-tara{background:#16a34a;color:#fff;border:0;border-radius:10px;padding:10px 22px;font-weight:800;font-size:15px;cursor:pointer}
.bn-tara:disabled{opacity:.6;cursor:wait}
.bn-grid{display:grid;grid-template-columns:minmax(0,1fr) 380px;gap:12px;align-items:start}@media(max-width:900px){.bn-grid{grid-template-columns:1fr}}
.bn-lig{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:6px}
.bn-lc{border:1px solid var(--border);border-radius:8px;padding:6px 8px;display:flex;justify-content:space-between;align-items:center;gap:6px;font-size:13px}
.bn-lc input[type=number]{width:58px}
.bn-slip{background:#14171c;border:1px solid #2a2f37;border-radius:12px;overflow:hidden;position:sticky;top:10px;color:#e6e6e6}
.bn-sh{background:#f5b400;color:#111;padding:10px 12px;font-weight:800;display:flex;justify-content:space-between}
.bn-sg{padding:6px 12px 2px;font-size:11px;font-weight:700;color:#f5b400;text-transform:uppercase;letter-spacing:.3px;border-top:1px solid #2a2f37}
.bn-si{padding:7px 12px;border-top:1px solid #1f242b;display:grid;grid-template-columns:1fr auto;gap:2px 8px;font-size:13px}
.bn-si small{grid-column:1/3;opacity:.6;font-size:11px}.bn-si .o{font-weight:800;color:#f5b400;align-self:center}
.bn-sm{color:#9fb3a5;font-size:12px}
.bn-sf{padding:10px 12px;border-top:1px solid #2a2f37;background:#0f1216}.bn-sf div{display:flex;justify-content:space-between;margin:3px 0}
.bn-big{font-size:18px;font-weight:900;color:#f5b400}
.bn-blk{border:1px solid var(--border);border-radius:10px;padding:8px;margin:6px 0}
.bn-blk.var{border-color:#4ade80}.bn-blk h4{margin:0 0 4px;display:flex;justify-content:space-between;font-size:14px}
.bn-t{width:100%;font-size:12px;border-collapse:collapse}.bn-t td{padding:3px 4px;border-top:1px solid var(--border)}
.bn-dg{color:#4ade80;font-weight:700}`;
    document.head.appendChild(stil);

    // ---------- Hesap ----------
    // Bir ligin bloğu: en az A.minMac, en fazla A.maxMac maç, her maçtan en çok 1 bahis; toplam oran >= hedef, birlikte tutma olasılığı en yüksek
    function blok(maclar, hedef) {
        const lT = Math.log(hedef), sec = maclar.map(m => m.bahis.filter(b => A.piyasa || b.kaynak === 'bot'))
            .map((l, i) => ({ m: maclar[i], l: l.sort((a, b) => b.p - a.p).slice(0, 4) })).filter(x => x.l.length);
        let en = null;
        const ara = (i, lo, lp, secim) => {
            if (en && lp <= en.lp) return;                       // olasılık yalnızca düşer
            if (lo >= lT - 1e-9 && secim.length >= Math.min(A.minMac, A.maxMac)) { en = { lo, lp, secim: secim.slice() }; return; }
            if (i >= sec.length || secim.length >= A.maxMac) return;
            for (const b of sec[i].l) { secim.push({ m: sec[i].m, b }); ara(i + 1, lo + Math.log(b.oran), lp + Math.log(b.p), secim); secim.pop(); }
            ara(i + 1, lo, lp, secim);
        };
        ara(0, 0, 0, []);
        return en && { oran: Math.exp(en.lo), p: Math.exp(en.lp), secim: en.secim };
    }
    function kuponKur() {
        const havuz = V.maclar.filter(m => (!A.gun || gunKey(m.t) === A.gun) && seciliMi(m));
        const gr = new Map(); for (const m of havuz) { const k = ligKey(m); if (!gr.has(k)) gr.set(k, { k, ad: ligAd(m), maclar: [] }); gr.get(k).maclar.push(m); }
        const bloklar = [];
        for (const g of gr.values()) {
            const h = +A.ozel[g.k] || +A.ligOran || 2, b = blok(g.maclar, h);
            bloklar.push({ ...g, hedef: h, b });
        }
        const iyi = bloklar.filter(x => x.b).sort((a, b) => b.b.p - a.b.p);
        // Blokları birleştir: toplam oran >= hedef, olasılık en yüksek
        const lH = Math.log(+A.hedef || 15); let en = null;
        const ara = (i, lo, lp, s) => {
            if (en && lp <= en.lp) return;
            if (lo >= lH - 1e-9) { en = { lo, lp, s: s.slice() }; return; }
            if (i >= iyi.length) return;
            s.push(iyi[i]); ara(i + 1, lo + Math.log(iyi[i].b.oran), lp + Math.log(iyi[i].b.p), s); s.pop();
            ara(i + 1, lo, lp, s);
        };
        ara(0, 0, 0, []);
        let kupon = en ? en.s : iyi, eksik = !en;   // hedefe ulaşılamıyorsa elde olan hepsi
        kupon = kupon.slice().sort((a, b) => b.b.p - a.b.p);
        const oran = kupon.reduce((t, x) => t * x.b.oran, 1), p = kupon.reduce((t, x) => t * x.b.p, 1);
        return { bloklar, kupon, oran, p, eksik, havuzMac: havuz.length };
    }
    const seciliMi = m => A.ligler ? A.ligler.includes(ligKey(m)) : ANA.has(ligKey(m));

    // ---------- Çizim ----------
    function slip(k) {
        if (!k.kupon.length) return `<div class="bn-slip"><div class="bn-sh"><span>🎟 Kupon</span></div><div class="bn-si">Seçili liglerde uygun maç yok. Lig oranını düşür ya da başka lig/gün seç.</div></div>`;
        const satir = k.kupon.map(x => `<div class="bn-sg">${escH(x.ad)} · blok ${o2(x.b.oran)}</div>` + x.b.secim.map(({ m, b }) =>
            `<div class="bn-si"><span><b>${escH(m.ev)} - ${escH(m.dep)}</b><br><span class="bn-sm">${escH(b.ad)}</span></span><span class="o">${o2(b.oran)}</span><small>${saat(m.t)} · bot ${yuzde(b.p)}${b.kaynak === 'piyasa' ? ' (piyasa)' : ''}${b.deger > 0.03 ? ' · <span class="bn-dg">💰 değerli</span>' : ''}</small></div>`).join('')).join('');
        const n = k.kupon.reduce((t, x) => t + x.b.secim.length, 0), y = +A.yatir || 0;
        return `<div class="bn-slip"><div class="bn-sh"><span>🎟 Kupon · ${n} maç</span><span>${A.gun ? escH(A.gun) : 'Tüm hafta'}</span></div>${satir}
<div class="bn-sf">${k.eksik ? `<div style="color:#f87171">⚠️ Hedef ${o2(+A.hedef)} oran tutmadı, en fazla bu kadar çıkıyor.</div>` : ''}
<div><span>Toplam oran</span><span class="bn-big">${o2(k.oran)}</span></div>
<div><span>Yatırım</span><span><input class="bn-in" type="number" min="1" value="${y}" onchange="bnAyar('yatir',this.value)"> TL</span></div>
<div><span>Olası kazanç</span><b>${(k.oran * y).toLocaleString('tr-TR', { maximumFractionDigits: 2 })} TL</b></div>
<div class="bn-sm"><span>Bot: hepsinin tutma ihtimali</span><span>${yuzde(k.p)}</span></div>
<div class="bn-sm"><span>Bota göre uzun vadede dönüş</span><span>${o2(k.oran * k.p)} x</span></div>
<button class="filter-btn" style="width:100%;margin-top:6px" onclick="bnKopyala()">📋 Kuponu kopyala</button></div></div>`;
    }
    function ciz() {
        const el = kok(); if (!el) return;
        const ust = `<div class="hd-panel"><div class="bn-row" style="justify-content:space-between"><div><div class="hd-ptitle" style="margin:0">🎰 Betnano kupon botu</div>
<div class="hd-note">Tara'ya bas: seçili liglerin oranları Betnano'dan o an çekilir. Her lig kendi bloğunu kurar (ör. 1,06 × 1,09 × 1,12 = 2 oran), bloklar birleşip hedef orana ulaşır. Bot oynamaz, kuponu sen oynarsın.</div></div>
<button class="bn-tara" ${yukleniyor ? 'disabled' : ''} onclick="bnTara()">${yukleniyor ? '⏳ Taranıyor…' : '🔍 Tara'}</button></div>
${V ? `<div class="hd-note" style="margin-top:6px">Son tarama: ${new Date(V.guncel).toLocaleTimeString('tr-TR')} · ${V.macSayisi} maç, ${V.botlu} tanesinde botun kendi tahmini var</div>` : ''}${hata ? `<div class="error">⚠️ ${escH(hata)}</div>` : ''}</div>`;
        if (!V) { el.innerHTML = `<div class="bn-w">${ust}</div>`; return; }
        const gunler = [...new Map(V.maclar.map(m => [gunKey(m.t), gunAd(m.t)])).entries()];
        const ligler = [...new Map(V.maclar.map(m => [ligKey(m), { k: ligKey(m), ad: ligAd(m), n: V.maclar.filter(x => ligKey(x) === ligKey(m) && (!A.gun || gunKey(x.t) === A.gun)).length }])).values()]
            .sort((a, b) => a.k.split('|')[1] - b.k.split('|')[1] || a.ad.localeCompare(b.ad, 'tr'));
        const k = kuponKur();
        const ayar = `<div class="hd-panel">
<div class="bn-row">${[['', 'Tüm hafta'], ...gunler].map(([g, a]) => `<button class="filter-btn ${A.gun === g ? 'active' : ''}" onclick="bnAyar('gun','${escH(g)}')">${escH(a)}</button>`).join('')}</div>
<div class="bn-row" style="margin-top:8px"><b>Hedef oran</b>${[5, 15, 30, 100].map(h => `<button class="filter-btn ${+A.hedef === h ? 'active' : ''}" onclick="bnAyar('hedef',${h})">${h}</button>`).join('')}
<input class="bn-in" type="number" step="0.5" min="1.1" value="${A.hedef}" onchange="bnAyar('hedef',this.value)"></div>
<div class="bn-row" style="margin-top:8px"><b>Lig başına oran</b>${Object.entries(MOD).map(([m, [ad, o]]) => `<button class="filter-btn ${A.mod === m ? 'active' : ''}" onclick="bnMod('${m}')">${ad} (${String(o).replace('.', ',')})</button>`).join('')}
<input class="bn-in" type="number" step="0.1" min="1.05" value="${A.ligOran}" onchange="bnAyar('ligOran',this.value)">
<label class="hd-note">Ligden en az <input class="bn-in" style="width:50px" type="number" min="1" max="6" value="${A.minMac}" onchange="bnAyar('minMac',this.value)"> en fazla <input class="bn-in" style="width:50px" type="number" min="1" max="6" value="${A.maxMac}" onchange="bnAyar('maxMac',this.value)"> maç</label>
<label class="hd-note"><input type="checkbox" ${A.piyasa ? 'checked' : ''} onchange="bnAyar('piyasa',this.checked)"> Botun verisi olmayan maçlarda Betnano'nun kendi oranından tahmin kullan</label></div></div>`;
        const ligPanel = `<div class="hd-panel"><div class="bn-row" style="justify-content:space-between"><div class="hd-ptitle" style="margin:0">Ligler</div>
<div class="bn-row"><button class="filter-btn" onclick="bnLigHepsi('ana')">Ana ligler</button><button class="filter-btn" onclick="bnLigHepsi('hepsi')">Hepsi</button><button class="filter-btn" onclick="bnLigHepsi('hic')">Hiçbiri</button></div></div>
<div class="hd-note">Kutucuk: lig kupona girsin mi. Sağdaki kutu: o lige özel blok oranı (boşsa genel lig oranı).</div>
<div class="bn-lig" style="margin-top:6px">${ligler.map(l => { const ac = A.ligler ? A.ligler.includes(l.k) : ANA.has(l.k);
            return `<div class="bn-lc"><label><input type="checkbox" ${ac ? 'checked' : ''} onchange="bnLig('${escH(l.k)}',this.checked)"> ${escH(l.ad)} <span class="hd-note">(${l.n})</span></label><input class="bn-in" type="number" step="0.1" min="1.05" placeholder="${String(A.ligOran).replace('.', ',')}" value="${A.ozel[l.k] || ''}" onchange="bnOzel('${escH(l.k)}',this.value)"></div>`; }).join('')}</div></div>`;
        const kuponda = new Set(k.kupon.map(x => x.k));
        const bloklar = `<div class="hd-panel"><div class="hd-ptitle">Lig blokları</div><div class="hd-note">Yeşil olanlar kuponda. Her blokta botun en garanti gördüğü kombinasyon seçildi.</div>${k.bloklar.sort((a, b) => (b.b ? b.b.p : -1) - (a.b ? a.b.p : -1)).map(x => `<div class="bn-blk ${kuponda.has(x.k) ? 'var' : ''}"><h4><span>${kuponda.has(x.k) ? '✅ ' : ''}${escH(x.ad)}</span><span>${x.b ? `${o2(x.b.oran)} oran · ${yuzde(x.b.p)}` : `<span class="hd-note">${o2(x.hedef)} oran tutmuyor (${x.maclar.length} maç)</span>`}</span></h4>
${x.b ? `<table class="bn-t">${x.b.secim.map(({ m, b }) => `<tr><td>${saat(m.t)}</td><td>${escH(m.ev)} - ${escH(m.dep)}</td><td>${escH(b.ad)}</td><td>${yuzde(b.p)}</td><td><b>${o2(b.oran)}</b></td></tr>`).join('')}</table>` : ''}</div>`).join('') || '<div class="hd-note">Seçili gün ve liglerde maç yok.</div>'}</div>`;
        el.innerHTML = `<div class="bn-w">${ust}${ayar}<div class="bn-grid"><div>${ligPanel}${bloklar}</div><div>${slip(k)}</div></div></div>`;
        window.__bnKupon = k;
    }

    // ---------- Olaylar ----------
    window.bnTara = async function (zorla = true) {
        yukleniyor = true; hata = ''; ciz();
        try {
            const v = await (await apiFetch(`${API_URL}/betnano-tara${zorla ? '?zorla=1' : ''}`)).json();
            if (v.hata) throw new Error(v.hata);
            V = v; if (A.gun && !V.maclar.some(m => gunKey(m.t) === A.gun)) A.gun = '';
        } catch (e) { hata = e.message || 'Bağlantı hatası'; }
        yukleniyor = false; ciz();
    };
    window.bnAyar = (k, v) => { A[k] = typeof v === 'boolean' ? v : k === 'gun' ? v : +v; if (k === 'ligOran') A.mod = ''; kaydet(); ciz(); };
    window.bnMod = m => { A.mod = m; A.ligOran = MOD[m][1]; kaydet(); ciz(); };
    window.bnOzel = (k, v) => { if (+v > 1) A.ozel[k] = +v; else delete A.ozel[k]; kaydet(); ciz(); };
    window.bnLig = (k, ac) => { const s = new Set(A.ligler || V.maclar.map(ligKey).filter(x => ANA.has(x))); ac ? s.add(k) : s.delete(k); A.ligler = [...s]; kaydet(); ciz(); };
    window.bnLigHepsi = t => { A.ligler = t === 'ana' ? null : t === 'hepsi' ? [...new Set(V.maclar.map(ligKey))] : []; kaydet(); ciz(); };
    window.bnKopyala = function () {
        const k = window.__bnKupon; if (!k || !k.kupon.length) return;
        const txt = k.kupon.flatMap(x => x.b.secim.map(({ m, b }) => `${saat(m.t)} | ${m.ev} - ${m.dep} | ${b.ad} | ${o2(b.oran)}`)).join('\n') + `\nToplam oran: ${o2(k.oran)}`;
        (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => alert('Kupon kopyalandı'), () => prompt('Kuponu kopyala:', txt));
    };
    window.betnanoAc = function () { if (!V && !yukleniyor) bnTara(false); else ciz(); };
})();
