// Betnano sekmesi: "Tara" ile seçili liglerde Betnano oranlarını çeker; her lig kendi içinde küçük bir blok
// (ör. 1,06 x 1,09 x 1,12 ... = 2 oran), bloklar birleşip hedef orana (ör. 15) ulaşır. Kupon oynanmaz.
(function () {
    const ANA = new Set(['Türkiye|1', 'Türkiye|2', 'İngiltere|1', 'İngiltere|2', 'İspanya|1', 'İspanya|2', 'İtalya|1', 'İtalya|2', 'Almanya|1', 'Almanya|2',
        'Fransa|1', 'Hollanda|1', 'Portekiz|1', 'Belçika|1', 'Yunanistan|1', 'İskoçya|1']);
    const MOD = { guvenli: ['🛡️ Güvenli', 1.5], dengeli: ['⚖️ Dengeli', 2], cesur: ['🔥 Cesur', 3] };
    const VARS = { hedef: 15, ligOran: 2, minMac: 3, maxMac: 4, gun: '', mod: 'dengeli', piyasa: true, ligler: null, ozel: {}, yatir: 100, cikan: [], bb: true, bbOnce: true, bbEsik: 75, minTek: 1.15 };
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
.bn-tara{background:#19d987;color:#fff;border:0;border-radius:10px;padding:10px 22px;font-weight:800;font-size:15px;cursor:pointer}
.bn-tara:disabled{opacity:.6;cursor:wait}
.bn-grid{display:grid;grid-template-columns:minmax(0,1fr) 380px;gap:12px;align-items:start}@media(max-width:900px){.bn-grid{grid-template-columns:1fr}}
.bn-lig{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:6px}
.bn-lc{border:1px solid var(--border);border-radius:8px;padding:6px 8px;display:flex;justify-content:space-between;align-items:center;gap:6px;font-size:13px}
.bn-lc input[type=number]{width:58px}
.bn-slip{background:#14171c;border:1px solid #2a2f37;border-radius:12px;overflow:hidden;position:sticky;top:10px;color:#e6e6e6}
.bn-sh{background:#f5b942;color:#0a121b;padding:10px 12px;font-weight:800;display:flex;justify-content:space-between}
.bn-sg{padding:6px 12px 2px;font-size:11px;font-weight:700;color:#f5b942;text-transform:uppercase;letter-spacing:.3px;border-top:1px solid #2a2f37}
.bn-si{padding:7px 12px;border-top:1px solid #1f242b;display:grid;grid-template-columns:1fr auto;gap:2px 8px;font-size:13px}
.bn-si small{grid-column:1/3;opacity:.6;font-size:11px}.bn-si .o{font-weight:800;color:#f5b942;align-self:center}
.bn-sm{color:#94a3b8;font-size:12px}
.bn-sf{padding:10px 12px;border-top:1px solid #2a2f37;background:#0f1216}.bn-sf div{display:flex;justify-content:space-between;margin:3px 0}
.bn-big{font-size:18px;font-weight:900;color:#f5b942}
.bn-blk{border:1px solid var(--border);border-radius:10px;padding:8px;margin:6px 0}
.bn-blk.var{border-color:#19d987}.bn-blk h4{margin:0 0 4px;display:flex;justify-content:space-between;font-size:14px}
.bn-t{width:100%;font-size:12px;border-collapse:collapse}.bn-t td{padding:3px 4px;border-top:1px solid var(--border)}
.bn-dg{color:#19d987;font-weight:700}`;
    document.head.appendChild(stil);

    // ---------- Hesap ----------
    // Bir ligin bloğu: en az A.minMac, en fazla A.maxMac maç, her maçtan en çok 1 bahis; toplam oran >= hedef, birlikte tutma olasılığı en yüksek
    function blok(maclar, hedef) {
        const uygun = b => b.oran < (+A.minTek || 1) - 1e-9 ? false : b.kaynak === 'bb' ? (A.bb && b.p * 100 >= (+A.bbEsik || 75)) : (A.piyasa || b.kaynak === 'bot');
        const lT = Math.log(hedef), sec = maclar.map(m => { const l = m.bahis.filter(uygun); return A.bb && A.bbOnce && l.some(b => b.kaynak === 'bb') ? l.filter(b => b.kaynak === 'bb') : l; })
            .map((l, i) => ({ m: maclar[i], l: l.sort((a, b) => b.p - a.p).slice(0, 6) })).filter(x => x.l.length);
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
        // Kullanıcının ✕ ile çıkardığı maçlar: yalnızca düşülür, yerine maç konmaz
        const cik = new Set(A.cikan || []);
        const cikarilan = kupon.reduce((t, x) => t + x.b.secim.filter(s => cik.has(s.m.id)).length, 0);
        if (cikarilan) kupon = kupon.map(x => { const sc = x.b.secim.filter(s => !cik.has(s.m.id));
            return { ...x, b: { secim: sc, oran: sc.reduce((t, s) => t * s.b.oran, 1), p: sc.reduce((t, s) => t * s.b.p, 1) } }; }).filter(x => x.b.secim.length);
        const oran = kupon.reduce((t, x) => t * x.b.oran, 1), p = kupon.reduce((t, x) => t * x.b.p, 1);
        return { bloklar, kupon, oran, p, eksik: eksik && !cikarilan, cikarilan, havuzMac: havuz.length };
    }
    const seciliMi = m => A.ligler ? A.ligler.includes(ligKey(m)) : ANA.has(ligKey(m));

    const bahisAd = b => b.ad.startsWith('BB: ') ? `<span style="background:#f5b400;color:#111;border-radius:4px;padding:0 5px;font-weight:800;font-size:11px">BB</span> ${escH(b.ad.slice(4))}` : escH(b.ad);
    const gunIso = t => new Date(t + 3 * 3600e3).toISOString().slice(0, 10);
    // ---------- Çizim ----------
    function slip(k) {
        const geri = k.cikarilan ? `<button class="filter-btn" style="width:100%;margin-top:6px" onclick="bnGeri()">↺ Çıkarılanları geri al (${k.cikarilan})</button>` : '';
        if (!k.kupon.length) return `<div class="bn-slip"><div class="bn-sh"><span>🎟 Kupon</span></div><div class="bn-si">${k.cikarilan ? 'Kupondaki bütün maçları çıkardın.' : 'Seçili liglerde uygun maç yok. Lig oranını düşür ya da başka lig/gün seç.'}</div><div class="bn-sf">${geri}</div></div>`;
        const satir = k.kupon.map(x => `<div class="bn-sg">${escH(x.ad)} · blok ${o2(x.b.oran)}</div>` + x.b.secim.map(({ m, b }) =>
            `<div class="bn-si" data-ist-yer style="grid-template-columns:1fr auto auto"><span><b>${escH(m.ev)} - ${escH(m.dep)}</b><br><span class="bn-sm">${bahisAd(b)}</span>${window.istat ? window.istat.dugme({ ev: m.ev, dep: m.dep, bk: b.kod, p: b.p, oran: b.oran }, { kucuk: 1 }) : ''}</span><span class="o">${o2(b.oran)}</span><button title="Kupondan çıkar" onclick="bnCikar(${+m.id})" style="background:none;border:1px solid #3a4049;color:#f87171;border-radius:6px;cursor:pointer;font-weight:800;align-self:center;padding:2px 8px">✕</button><small style="grid-column:1/4">${saat(m.t)} · bot ${yuzde(b.p)}${b.kaynak === 'piyasa' ? ' (piyasa)' : ''}${b.deger > 0.03 ? ' · <span class="bn-dg">💰 değerli</span>' : ''}</small></div>`).join('')).join('');
        const n = k.kupon.reduce((t, x) => t + x.b.secim.length, 0), y = +A.yatir || 0;
        return `<div class="bn-slip"><div class="bn-sh"><span>🎟 Kupon · ${n} maç</span><span>${A.gun ? escH(A.gun) : 'Tüm hafta'}</span></div>${satir}
<div class="bn-sf">${k.eksik ? `<div style="color:#f87171">⚠️ Hedef ${o2(+A.hedef)} oran tutmadı, en fazla bu kadar çıkıyor.</div>` : ''}
<div><span>Toplam oran</span><span class="bn-big">${o2(k.oran)}</span></div>
<div><span>Yatırım</span><span><input class="bn-in" type="number" min="1" value="${y}" onchange="bnAyar('yatir',this.value)"> TL</span></div>
<div><span>Olası kazanç</span><b>${(k.oran * y).toLocaleString('tr-TR', { maximumFractionDigits: 2 })} TL</b></div>
<div class="bn-sm"><span>Bot: hepsinin tutma ihtimali</span><span>${yuzde(k.p)}</span></div>
<div class="bn-sm"><span>Bota göre uzun vadede dönüş</span><span>${o2(k.oran * k.p)} x</span></div>
<button class="filter-btn" style="width:100%;margin-top:6px" onclick="bnKopyala()">📋 Kuponu kopyala (resim)</button>
<button class="filter-btn" style="width:100%;margin-top:6px;border-color:#b8862b;color:#ffe08a" onclick="bnDenetle()">🔍 Kuponu denetle: oynanır mı?</button><div id="bnDen"></div>${geri}</div></div>`;
    }
    function ciz() {
        const el = kok(); if (!el) return;
        const ust = `<div class="hd-panel"><div class="bn-row" style="justify-content:space-between"><div><div class="hd-ptitle" style="margin:0">🎰 Betnano kupon botu</div>
<div class="hd-note">Tara'ya bas: seçili liglerin oranları Betnano'dan o an çekilir. Her lig kendi bloğunu kurar (ör. 1,06 × 1,09 × 1,12 = 2 oran), bloklar birleşip hedef orana ulaşır. Bot oynamaz, kuponu sen oynarsın.</div></div>
<button class="bn-tara" ${yukleniyor ? 'disabled' : ''} onclick="bnTara()">${yukleniyor ? '⏳ Taranıyor (BB oranları 1-2 dk)…' : '🔍 Tara'}</button></div>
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
<label class="hd-note"><input type="checkbox" ${A.piyasa ? 'checked' : ''} onchange="bnAyar('piyasa',this.checked)"> Botun verisi olmayan maçlarda Betnano'nun kendi oranından tahmin kullan</label></div>
<div class="bn-row" style="margin-top:8px"><label class="hd-note"><input type="checkbox" ${A.bb ? 'checked' : ''} onchange="bnAyar('bb',this.checked)"> <b>Bet Builder (BB) kombinleri</b> kullan (ör. takım gol atar + 1,5 Üst, takım 1,5 Üst + 2,5 Üst)</label>
<label class="hd-note"><input type="checkbox" ${A.bbOnce ? 'checked' : ''} onchange="bnAyar('bbOnce',this.checked)"> BB öncelikli (BB'si olan maç kupona BB ile girer)</label>
<label class="hd-note">Maç başı en düşük oran <input class="bn-in" style="width:60px" type="number" min="1" max="1.5" step="0.01" value="${A.minTek}" onchange="bnAyar('minTek',this.value)"></label>
<label class="hd-note">BB: bot en az % <input class="bn-in" style="width:56px" type="number" min="70" max="95" step="1" value="${A.bbEsik}" onchange="bnAyar('bbEsik',this.value)"> diyorsa</label>
<span class="hd-note">${V.bb ? `${V.bb} BB oranı alındı.` : 'BB oranı yok, Tara\'ya bas.'}${V.bbHata ? ' ⚠️ ' + escH(V.bbHata) : ''} BB oranları taradığın lig ve gün için alınır.</span></div></div>`;
        const ligPanel = `<div class="hd-panel"><div class="bn-row" style="justify-content:space-between"><div class="hd-ptitle" style="margin:0">Ligler</div>
<div class="bn-row"><button class="filter-btn" onclick="bnLigHepsi('ana')">Ana ligler</button><button class="filter-btn" onclick="bnLigHepsi('hepsi')">Hepsi</button><button class="filter-btn" onclick="bnLigHepsi('hic')">Hiçbiri</button></div></div>
<div class="hd-note">Kutucuk: lig kupona girsin mi. Sağdaki kutu: o lige özel blok oranı (boşsa genel lig oranı).</div>
<div class="bn-lig" style="margin-top:6px">${ligler.map(l => { const ac = A.ligler ? A.ligler.includes(l.k) : ANA.has(l.k);
            return `<div class="bn-lc"><label><input type="checkbox" ${ac ? 'checked' : ''} onchange="bnLig('${escH(l.k)}',this.checked)"> ${escH(l.ad)} <span class="hd-note">(${l.n})</span></label><input class="bn-in" type="number" step="0.1" min="1.05" placeholder="${String(A.ligOran).replace('.', ',')}" value="${A.ozel[l.k] || ''}" onchange="bnOzel('${escH(l.k)}',this.value)"></div>`; }).join('')}</div></div>`;
        const kuponda = new Set(k.kupon.map(x => x.k));
        const bloklar = `<div class="hd-panel"><div class="hd-ptitle">Lig blokları</div><div class="hd-note">Yeşil olanlar kuponda. Her blokta botun en garanti gördüğü kombinasyon seçildi.</div>${k.bloklar.sort((a, b) => (b.b ? b.b.p : -1) - (a.b ? a.b.p : -1)).map(x => `<div class="bn-blk ${kuponda.has(x.k) ? 'var' : ''}"><h4><span>${kuponda.has(x.k) ? '✅ ' : ''}${escH(x.ad)}</span><span>${x.b ? `${o2(x.b.oran)} oran · ${yuzde(x.b.p)}` : `<span class="hd-note">${o2(x.hedef)} oran tutmuyor (${x.maclar.length} maç)</span>`}</span></h4>
${x.b ? `<table class="bn-t">${x.b.secim.map(({ m, b }) => `<tr style="${(A.cikan || []).includes(m.id) ? 'text-decoration:line-through;opacity:.5' : ''}"><td>${saat(m.t)}</td><td>${escH(m.ev)} - ${escH(m.dep)}${window.istat ? window.istat.dugme({ ev: m.ev, dep: m.dep, bk: b.kod, p: b.p, oran: b.oran }, { kucuk: 1 }) : ''}</td><td>${bahisAd(b)}</td><td>${yuzde(b.p)}</td><td><b>${o2(b.oran)}</b></td></tr>`).join('')}</table>` : ''}</div>`).join('') || '<div class="hd-note">Seçili gün ve liglerde maç yok.</div>'}</div>`;
        el.innerHTML = `<div class="bn-w">${ust}${ayar}<div class="bn-grid"><div>${ligPanel}${bloklar}</div><div>${slip(k)}</div></div></div>`;
        if (window.istat) window.istat.yenile(el);
        window.__bnKupon = k;
    }

    // ---------- Olaylar ----------
    window.bnDenetle = function () {
        const k = window.__bnKupon; if (!k || !window.istat) return;
        const l = k.kupon.flatMap(x => x.b.secim.map(({ m, b }) => ({ ev: m.ev, dep: m.dep, bk: b.kod, p: b.p, oran: b.oran, bahis: bahisAd(b) }))).filter(x => x.bk);
        window.istat.denetimKart(l, document.getElementById('bnDen'));
    };
    window.bnTara = async function (zorla = true) {
        yukleniyor = true; hata = ''; ciz();
        try {
            let q = zorla ? '?zorla=1' : '';
            if (zorla && V) {   // BB oranları yalnızca seçili lig ve gün için sorulur (tarama kısa sürsün)
                const lg = [...new Set(V.maclar.map(ligKey))].filter(k => A.ligler ? A.ligler.includes(k) : ANA.has(k));
                const g = A.gun ? V.maclar.find(m => gunKey(m.t) === A.gun) : null;
                q += `&ligler=${encodeURIComponent(lg.join(','))}${g ? '&gun=' + gunIso(g.t) : ''}`;
            } else if (zorla) q += `&ligler=${encodeURIComponent((A.ligler || [...ANA]).join(','))}`;
            const v = await (await apiFetch(`${API_URL}/betnano-tara${q}`)).json();
            if (v.hata) throw new Error(v.hata);
            V = v; if (A.gun && !V.maclar.some(m => gunKey(m.t) === A.gun)) A.gun = '';
        } catch (e) { hata = e.message || 'Bağlantı hatası'; }
        yukleniyor = false; ciz();
    };
    window.bnAyar = (k, v) => { A[k] = typeof v === 'boolean' ? v : k === 'gun' ? v : +v; if (k === 'ligOran') A.mod = ''; kaydet(); ciz(); };
    window.bnCikar = id => { A.cikan = [...new Set([...(A.cikan || []), id])]; kaydet(); ciz(); };
    window.bnGeri = () => { A.cikan = []; kaydet(); ciz(); };
    window.bnMod = m => { A.mod = m; A.ligOran = MOD[m][1]; kaydet(); ciz(); };
    window.bnOzel = (k, v) => { if (+v > 1) A.ozel[k] = +v; else delete A.ozel[k]; kaydet(); ciz(); };
    window.bnLig = (k, ac) => { const s = new Set(A.ligler || V.maclar.map(ligKey).filter(x => ANA.has(x))); ac ? s.add(k) : s.delete(k); A.ligler = [...s]; kaydet(); ciz(); };
    window.bnLigHepsi = t => { A.ligler = t === 'ana' ? null : t === 'hepsi' ? [...new Set(V.maclar.map(ligKey))] : []; kaydet(); ciz(); };
    // Kuponu resim olarak çiz (sağdaki kupon kutusunun aynısı)
    function kuponResmi(k) {
        const W = 640, P = 18, satirH = 52, grupH = 30, ustH = 54, altH = 150;
        const n = k.kupon.reduce((t, x) => t + x.b.secim.length, 0);
        const H = ustH + k.kupon.length * grupH + n * satirH + altH;
        const c = document.createElement('canvas'), r = 2; c.width = W * r; c.height = H * r;
        const g = c.getContext('2d'); g.scale(r, r);
        const yaz = (t, x, y, font, renk, hiza = 'left', maxW) => {
            g.font = font; g.fillStyle = renk; g.textAlign = hiza; t = String(t);
            if (maxW && g.measureText(t).width > maxW) { while (t.length > 3 && g.measureText(t + '…').width > maxW) t = t.slice(0, -1); t += '…'; }
            g.fillText(t, x, y);
        };
        const F = 'Arial, Helvetica, sans-serif';
        g.fillStyle = '#14171c'; g.fillRect(0, 0, W, H);
        g.fillStyle = '#f5b400'; g.fillRect(0, 0, W, ustH);
        yaz(`🎟 Kupon · ${n} maç`, P, 34, `bold 20px ${F}`, '#111');
        yaz(A.gun || 'Tüm hafta', W - P, 34, `bold 16px ${F}`, '#111', 'right');
        let y = ustH;
        for (const x of k.kupon) {
            g.fillStyle = '#1b2027'; g.fillRect(0, y, W, grupH);
            yaz(`${x.ad}  ·  blok ${o2(x.b.oran)}`.toLocaleUpperCase('tr-TR'), P, y + 20, `bold 12px ${F}`, '#f5b400');
            y += grupH;
            for (const { m, b } of x.b.secim) {
                g.fillStyle = '#1f242b'; g.fillRect(0, y, W, 1);
                yaz(`${m.ev} - ${m.dep}`, P, y + 21, `bold 15px ${F}`, '#e6e6e6', 'left', W - 140);
                yaz(`${saat(m.t)}  ·  ${b.ad}`, P, y + 41, `13px ${F}`, '#9fb3a5', 'left', W - 140);
                yaz(o2(b.oran), W - P, y + 32, `bold 18px ${F}`, '#f5b400', 'right');
                y += satirH;
            }
        }
        g.fillStyle = '#0f1216'; g.fillRect(0, y, W, altH); g.fillStyle = '#2a2f37'; g.fillRect(0, y, W, 1);
        const yt = +A.yatir || 0;
        yaz('Toplam oran', P, y + 34, `15px ${F}`, '#e6e6e6'); yaz(o2(k.oran), W - P, y + 36, `bold 26px ${F}`, '#f5b400', 'right');
        yaz('Yatırım', P, y + 66, `15px ${F}`, '#e6e6e6'); yaz(`${yt.toLocaleString('tr-TR')} TL`, W - P, y + 66, `bold 15px ${F}`, '#e6e6e6', 'right');
        yaz('Olası kazanç', P, y + 94, `15px ${F}`, '#e6e6e6'); yaz(`${(k.oran * yt).toLocaleString('tr-TR', { maximumFractionDigits: 2 })} TL`, W - P, y + 94, `bold 17px ${F}`, '#4ade80', 'right');
        yaz(`Bot: hepsinin tutma ihtimali ${yuzde(k.p)}`, P, y + 128, `12px ${F}`, '#9fb3a5');
        yaz(new Date().toLocaleString('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }), W - P, y + 128, `12px ${F}`, '#9fb3a5', 'right');
        return c;
    }
    const bildir = (t, iyi = true) => {
        const d = document.createElement('div'); d.textContent = t;
        d.style.cssText = `position:fixed;left:50%;bottom:30px;transform:translateX(-50%);z-index:9999;padding:10px 18px;border-radius:10px;font-weight:700;color:#fff;background:${iyi ? '#16a34a' : '#b45309'};box-shadow:0 4px 16px rgba(0,0,0,.4)`;
        document.body.appendChild(d); setTimeout(() => d.remove(), 2600);
    };
    window.bnKopyala = async function () {
        const k = window.__bnKupon; if (!k || !k.kupon.length) return;
        const c = kuponResmi(k);
        const blob = new Promise(res => c.toBlob(res, 'image/png'));
        try {
            if (!navigator.clipboard || !window.ClipboardItem) throw new Error('pano yok');
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
            bildir('✅ Kupon resmi kopyalandı. WhatsApp\'ta Ctrl+V ile yapıştır.');
        } catch (e) {   // tarayıcı resmi panoya almıyorsa indir
            const a = document.createElement('a'); a.href = URL.createObjectURL(await blob); a.download = `kupon-${o2(k.oran).replace(',', '_')}-oran.png`;
            document.body.appendChild(a); a.click(); a.remove();
            bildir('Tarayıcı resmi panoya almadı, resim indirildi.', false);
        }
    };
    window.betnanoAc = function () { if (!V && !yukleniyor) bnTara(false); else ciz(); };
})();
