// Bot Tahmin sekmesi: bütün bahis türleri, bu sezonun sonuçları ve isabet karnesi (veri: pazar.js)
(function () {
    const eskiTabs = window.btTabs, eskiLoad = window.btLoad;
    const S = { oran: '1.2', gun: '3', lig: '', bas: 0 };
    const YENI = [['pz', '🎯 Tahminler'], ['pzb', '🎰 Betnano kuponu'], ['pzs', '✅ Bu sezon sonuçları'], ['pzk', '📊 İsabet karnesi']];
    const eskiMi = () => ['up', 'past', 'rep'].includes(btView);
    btView = 'pz';
    const stil = document.createElement('style');
    stil.textContent = `.pz-m{background:var(--pit);border:1px solid var(--border);border-radius:12px;padding:10px;margin:8px 0;color:var(--text)}
.pz-u{display:flex;justify-content:space-between;gap:8px;font-size:12px;opacity:.7}.pz-t{font-weight:700;margin:4px 0 8px}
.pz-g{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:6px}
.pz-b{border:1px solid var(--border);border-radius:8px;padding:6px 8px;font-size:13px}.pz-b small{display:block;opacity:.6;font-size:11px}
.pz-b b{display:block}.pz-b.banko{border-color:#4ade80;background:rgba(74,222,128,.10)}.pz-b.yok{border-color:#f87171;background:rgba(248,113,113,.10)}
.pz-b.var{border-color:#4ade80;background:rgba(74,222,128,.10)}
.pz-d{margin-top:8px}.pz-d summary{cursor:pointer;font-size:13px;opacity:.8}.pz-d h4{margin:10px 0 4px}
.pz-s{background:var(--pit);color:var(--text);border:1px solid var(--border);border-radius:8px;padding:6px;max-width:100%}`;
    document.head.appendChild(stil);

    window.btTabs = function () {
        const t = document.getElementById('btTabs'); if (!t) return;
        const d = (k, l) => `<button class="filter-btn ${btView === k ? 'active' : ''}" onclick="btSetView('${k}')">${l}</button>`;
        t.innerHTML = YENI.map(([k, l]) => d(k, l)).join(' ') + ' ' + (eskiMi() ? [['up', 'Dünya: yaklaşan'], ['past', 'Dünya: geçmiş'], ['rep', 'Dünya: rapor']].map(([k, l]) => d(k, l)).join(' ') : d('up', '🌍 Diğer ligler (yalnız gol)'));
    };
    const sec = (ad, deger, liste, fn) => `<label class="hd-note">${ad} <select class="pz-s" onchange="${fn}(this.value)">${liste.map(([k, l]) => `<option value="${escH(k)}" ${String(k) === deger ? 'selected' : ''}>${escH(l)}</option>`).join('')}</select></label>`;
    const oranSec = () => sec('En düşük oran', S.oran, [['1.1', '1.10'], ['1.2', '1.20'], ['1.35', '1.35'], ['1.5', '1.50'], ['1.7', '1.70']], 'pzOran');
    window.pzOran = v => { S.oran = v; S.bas = 0; btLoad(); };
    window.pzGun = v => { S.gun = v; btLoad(); };
    window.pzLig = v => { S.lig = v; S.bas = 0; btLoad(); };
    window.pzSayfa = n => { S.bas = Math.max(0, S.bas + n); btLoad(); };
    const tarih = t => new Date(t).toLocaleString('tr-TR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    const kutu = (b, sinif) => `<div class="pz-b ${sinif}"><small>${escH(b.kat)}</small><b>${b.tuttu == null ? '' : b.tuttu ? '✅ ' : '❌ '}${escH(b.ad)}</b>%${b.p} · adil oran ${b.oran.toFixed(2)}</div>`;
    const atarlar = m => `<div class="pz-g" style="margin-bottom:6px">${(m.atar || []).map(b => `<div class="pz-b ${b.tuttu === true ? 'var' : b.tuttu === false ? 'yok' : ''}"><b>${b.tuttu == null ? '' : b.tuttu ? '✅ ' : '❌ '}${escH(b.ad)}</b>%${b.p} · adil oran ${b.oran.toFixed(2)}</div>`).join('')}</div>`;
    const kutular = m => { const bk = new Set(m.banko.map(b => b.ad)); return `<div class="pz-g">${m.secim.map(b => kutu(b, b.tuttu === true ? 'var' : b.tuttu === false ? 'yok' : bk.has(b.ad) ? 'banko' : '')).join('')}</div>`; };

    window.pzTum = async function (el, id) {
        const hedef = el.querySelector('div'); if (!el.open || hedef.dataset.tamam) return;
        hedef.textContent = 'Yükleniyor…';
        try {
            const v = await (await apiFetch(`${API_URL}/pazar/mac/${encodeURIComponent(id)}`)).json();
            const g = {}; (v.bahisler || []).forEach(b => (g[b.kat] = g[b.kat] || []).push(b));
            hedef.innerHTML = Object.entries(g).map(([k, l]) => `<h4>${escH(k)}</h4><div class="pz-g">${l.sort((a, b) => b.p - a.p).map(b => kutu(b, '')).join('')}</div>`).join('') || escH(v.hata || 'Veri yok');
            hedef.dataset.tamam = '1';
        } catch (e) { hedef.textContent = 'Alınamadı: ' + e.message; }
    };

    // Betnano kuponu: her maçta 4 bahisten (ev gol atar, deplasman gol atar, MS 1/2 ve 1,5 Üst) en garantisi, Betnano oranıyla
    const B4 = { cikar: new Set(), v: null, hedef: null, gun: '' };
    const b4Hesap = () => {
        const v = B4.v; if (!v) return;
        const l = v.maclar.filter(m => m.secim && m.secim.oran && !B4.cikar.has(m.id));
        const oran = l.reduce((t, m) => t * m.secim.oran, 1), p = l.reduce((t, m) => t * m.secim.p / 100, 1);
        const el = document.getElementById('b4Top');
        if (el) el.innerHTML = l.length ? `<b>${l.length} maç · toplam oran ${oran.toLocaleString('tr-TR', { maximumFractionDigits: 2 })}</b> <span class="hd-note">(bot: hepsinin tutma ihtimali %${(p * 100).toLocaleString('tr-TR', { maximumSignificantDigits: 3 })})</span>` : 'Kupona maç seçilmedi.';
    };
    window.b4Sec = (id, acik) => { acik ? B4.cikar.delete(id) : B4.cikar.add(id); b4Hesap(); };
    window.b4Hepsi = acik => { B4.cikar.clear(); if (!acik) B4.v.maclar.forEach(m => B4.cikar.add(m.id)); btLoad(); };
    const gunAd = t => new Date(t).toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' });
    const gunKey = t => new Date(t).toLocaleDateString('tr-TR');
    const oranYaz = o => o.toLocaleString('tr-TR', { maximumFractionDigits: 2 });
    // Hedef orana göre kupon: en garanti maçtan başlayıp toplam oran hedefe ulaşınca durur
    function b4Kupon() {
        const el = document.getElementById('b4Kupon'); if (!el || !B4.v) return;
        if (!B4.hedef) { el.innerHTML = ''; return; }
        const havuz = B4.v.maclar.filter(m => m.secim && m.secim.oran && (!B4.gun || gunKey(m.t) === B4.gun)).sort((a, b) => b.secim.p - a.secim.p);
        const k = []; let o = 1, p = 1;
        for (const m of havuz) { if (o >= B4.hedef) break; k.push(m); o *= m.secim.oran; p *= m.secim.p / 100; }
        el.innerHTML = `<div class="hd-panel" style="border:2px solid #4ade80"><div class="hd-ptitle">🎯 ${oranYaz(B4.hedef)} oranlık kupon${B4.gun ? ' · ' + escH(B4.gun) : ''}</div>
${o < B4.hedef ? `<div class="hd-note">⚠️ Seçilen günde yeterli maç yok, en fazla ${oranYaz(o)} oran çıkıyor.</div>` : ''}
<table class="fm-tbl"><tr><th>#</th><th>Maç</th><th>Bahis</th><th>Bot %</th><th>Oran</th></tr>${k.map((m, i) => `<tr><td>${i + 1}</td><td>${escH(m.ev)} - ${escH(m.dep)}${window.istat ? window.istat.dugme({ ev: m.ev, dep: m.dep, bk: m.secim && m.secim.kod, p: m.secim && m.secim.p / 100, oran: m.secim && m.secim.oran }, { kucuk: 1 }) : ''}<br><small style="opacity:.6">${tarih(m.t)} · ${escH(m.lig)}</small></td><td>${escH(m.secim.ad)}</td><td>%${m.secim.p}</td><td><b>${m.secim.oran.toFixed(2)}</b></td></tr>`).join('')}</table>
<div style="margin-top:6px"><b>${k.length} maç · toplam oran ${oranYaz(o)}</b> <span class="hd-note">(bot: hepsinin tutma ihtimali %${(p * 100).toLocaleString('tr-TR', { maximumSignificantDigits: 3 })})</span></div><div style="margin-top:8px"><button class="filter-btn" style="border-color:#b8862b;color:#ffe08a" id="b4Dn">🔍 Kuponu denetle: oynanır mı?</button></div><div id="b4DnKart"></div></div>`;
        const dn = document.getElementById('b4Dn'); if (dn) dn.onclick = () => window.istat && window.istat.denetimKart(k.filter(m => m.secim && m.secim.kod).map(m => ({ ev: m.ev, dep: m.dep, bk: m.secim.kod, p: m.secim.p / 100, oran: m.secim.oran, bahis: m.secim.ad })), document.getElementById('b4DnKart'));
        if (window.istat) window.istat.yenile(el);
    }
    window.b4Hedef = v => { const n = parseFloat(String(v).replace(',', '.')); B4.hedef = n > 1 ? n : null; b4Kupon(); };
    window.b4Gun = v => { B4.gun = v; b4Kupon(); };
    async function b4Yukle(body) {
        const v = await (await apiFetch(`${API_URL}/betnano-kupon`)).json();
        if (v.hata) throw new Error(v.hata);
        B4.v = v;
        const sirali = [...v.maclar].sort((a, b) => ((b.secim && b.secim.oran ? 1 : 0) - (a.secim && a.secim.oran ? 1 : 0)) || ((b.secim ? b.secim.p : 0) - (a.secim ? a.secim.p : 0)));
        const gunler = [...new Map(v.maclar.map(m => [gunKey(m.t), gunAd(m.t)])).entries()];
        const satir = m => {
            const s = m.secim, ok = s && s.oran;
            return `<tr style="${ok ? '' : 'opacity:.45'}"><td>${ok ? `<input type="checkbox" ${B4.cikar.has(m.id) ? '' : 'checked'} onchange="b4Sec('${escH(m.id)}',this.checked)">` : ''}</td>
<td>${s ? `<b>%${s.p}</b>` : '-'}</td><td>${escH(m.ev)} - ${escH(m.dep)}${window.istat ? window.istat.dugme({ ev: m.ev, dep: m.dep, bk: s && s.kod, p: s && s.p / 100, oran: s && s.oran }, { kucuk: 1 }) : ''}<br><small style="opacity:.6">${tarih(m.t)} · ${escH(m.lig)}</small></td>
<td>${s ? escH(s.ad) : '-'}</td><td><b>${ok ? s.oran.toFixed(2) : m.betnano ? 'Uygun oran yok' : "Betnano'da yok"}</b></td></tr>`;
        };
        body.innerHTML = `<div class="hd-panel"><div class="hd-ptitle">Hedef oran seç</div>
<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">${[15, 30, 100, 1000].map(h => `<button class="filter-btn ${B4.hedef === h ? 'active' : ''}" onclick="b4Hedef(${h});this.parentNode.querySelectorAll('button').forEach(b=>b.classList.remove('active'));this.classList.add('active')">${h} oran</button>`).join('')}
<label class="hd-note">ya da yaz: <input class="pz-s" style="width:80px" inputmode="decimal" placeholder="ör. 50" onchange="b4Hedef(this.value)"></label>
<label class="hd-note">Gün <select class="pz-s" onchange="b4Gun(this.value)"><option value="">Tüm günler</option>${gunler.map(([k, a]) => `<option value="${escH(k)}" ${B4.gun === k ? 'selected' : ''}>${escH(a)}</option>`).join('')}</select></label></div>
<div class="hd-note" style="margin-top:6px">Bot en garanti maçtan başlar, toplam oran hedefe ulaşınca durur.</div></div>
<div id="b4Kupon"></div>
<div class="hd-panel"><div id="b4Top"></div>
<div class="hd-note" style="margin-top:6px">Bu haftanın maçları (${new Date(v.bitis - 1).toLocaleDateString('tr-TR')} tarihine kadar), botun tutma yüzdesine göre sıralı. Her maçta 4 bahis bakılır: ev gol atar, deplasman gol atar, MS 1 ve 1,5 Üst, MS 2 ve 1,5 Üst. Betnano oranı ${v.minOran.toFixed(2)} ve üstü olanlardan en garantisi seçilir. Kutucuğu kaldırınca maç alttaki toplamdan çıkar. Kupon oynanmaz.</div>
<div style="display:flex;gap:8px;margin-top:6px"><button class="filter-btn" onclick="b4Hepsi(true)">Hepsini seç</button><button class="filter-btn" onclick="b4Hepsi(false)">Hepsini kaldır</button></div></div>
<div class="hd-panel" style="overflow-x:auto"><table class="fm-tbl"><tr><th></th><th>Bot %</th><th>Maç</th><th>Botun seçimi</th><th>Betnano oranı</th></tr>${sirali.map(satir).join('')}</table></div>`;
        b4Hesap(); b4Kupon();
        if (window.istat) window.istat.yenile(body);
    }

    window.btLoad = async function () {
        if (eskiMi()) return eskiLoad();
        const body = document.getElementById('btBody'), alt = document.getElementById('btFoot'); if (!body) return;
        const gorunum = btView;
        body.innerHTML = '<div class="hd-note">Yükleniyor…</div>'; alt.textContent = '';
        if (gorunum === 'pzb') { try { await b4Yukle(body); } catch (e) { body.innerHTML = `<div class="error">⚠️ ${escH(e.message || 'Bağlantı hatası')}</div>`; } return; }
        const url = gorunum === 'pz' ? `yaklasan?oran=${S.oran}&gun=${S.gun}` : gorunum === 'pzs' ? `sonuclar?oran=${S.oran}&bas=${S.bas}&lig=${encodeURIComponent(S.lig)}` : `karne?oran=${S.oran}`;
        try {
            const v = await (await apiFetch(`${API_URL}/pazar/${url}`)).json();
            if (btView !== gorunum) return;
            if (v.hata) throw new Error(v.hata);
            if (v.hazirlaniyor) { body.innerHTML = '<div class="hd-panel">🔄 Bot bu sezonun maçlarında kendini test ediyor, birazdan hazır.</div>'; setTimeout(() => { if (btView === gorunum) btLoad(); }, 8000); return; }
            if (gorunum === 'pz') {
                body.innerHTML = `<div class="hd-panel" style="display:flex;gap:10px;flex-wrap:wrap">${oranSec()}${sec('Gün', S.gun, [['1', '24 saat'], ['3', '3 gün'], ['7', '7 gün']], 'pzGun')}</div>
<div class="hd-note">${v.maclar.length} maç. Her kutu o kategorinin en olası bahsi; yeşil olanlar maçın en güvenli 3'ü.</div>` +
                    v.maclar.map(m => `<div class="pz-m"><div class="pz-u"><span>${escH(m.lig)}</span><span>${tarih(m.t)}</span></div><div class="pz-t">${escH(m.ev)} - ${escH(m.dep)}</div>${atarlar(m)}${kutular(m)}<details class="pz-d" ontoggle="pzTum(this,'${escH(m.id)}')"><summary>Bütün bahisleri göster</summary><div></div></details></div>`).join('');
            } else if (gorunum === 'pzs') {
                body.innerHTML = `<div class="hd-panel" style="display:flex;gap:10px;flex-wrap:wrap">${oranSec()}${sec('Lig', S.lig, [['', 'Tüm ligler'], ...v.ligler.map(l => [l, l])], 'pzLig')}</div>
<div class="hd-note">${v.toplam} maç. Her tahmin yalnızca o maçtan önceki verilerle yapıldı.</div>` +
                    v.maclar.map(m => `<div class="pz-m"><div class="pz-u"><span>${escH(m.lig)}</span><span>${new Date(m.t).toLocaleDateString('tr-TR')}</span></div><div class="pz-t">${escH(m.ev)} ${m.skor} ${escH(m.dep)}</div><div class="pz-u"><span>${m.iy ? 'İlk yarı ' + m.iy : ''}${m.korner ? ' · Korner ' + m.korner : ''}${m.kart ? ' · Sarı kart ' + m.kart : ''}</span></div>${atarlar(m)}${kutular(m)}</div>`).join('') +
                    `<div style="display:flex;gap:8px">${S.bas ? '<button class="filter-btn" onclick="pzSayfa(-40)">← Yeni maçlar</button>' : ''}${S.bas + 40 < v.toplam ? '<button class="filter-btn" onclick="pzSayfa(40)">Eski maçlar →</button>' : ''}</div>`;
            } else {
                const tablo = (bas, l) => `<div class="hd-panel"><div class="hd-ptitle">${bas}</div><table class="fm-tbl"><tr><th>Bahis</th><th>Tahmin sayısı</th><th>Bot dedi</th><th>Tuttu</th></tr>${l.map(x => `<tr><td>${escH(x.ad)}</td><td>${x.n}</td><td>%${x.tahmin}</td><td><b>%${x.gercek}</b></td></tr>`).join('')}</table></div>`;
                body.innerHTML = `<div class="hd-panel">${oranSec()}<div class="hd-note" style="margin-top:6px">${v.mac} maçlık test. Veri yenilendikçe kendiliğinden tekrar çalışır.</div></div>` + tablo('Gol atar (0.5 Üst) ne kadar tuttu', v.atar || []) + tablo('Kategoriye göre', [v.banko, ...v.kategoriler]) + tablo('En sık seçilen bahisler', v.turler);
            }
        } catch (e) { body.innerHTML = `<div class="error">⚠️ ${escH(e.message || 'Bağlantı hatası')}</div>`; }
    };
})();
