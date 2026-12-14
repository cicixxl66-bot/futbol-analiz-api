// Basketbol sekmesi (veri: basketbol.js). Kart görünümü pazar-ui.js'deki stilleri kullanır.
(function () {
    const S = { gorunum: 'y', oran: '1.2', gun: '2', lig: '', bas: 0 };
    const kok = () => document.getElementById('basketbolMain');
    const sec = (ad, deger, liste, alan) => `<label class="hd-note">${ad} <select class="pz-s" onchange="bkAyar('${alan}',this.value)">${liste.map(([k, l]) => `<option value="${escH(k)}" ${String(k) === deger ? 'selected' : ''}>${escH(l)}</option>`).join('')}</select></label>`;
    const oranSec = () => sec('En düşük oran', S.oran, [['1.05', '1.05'], ['1.1', '1.10'], ['1.2', '1.20'], ['1.35', '1.35'], ['1.5', '1.50'], ['1.7', '1.70']], 'oran');
    const tarih = t => new Date(t).toLocaleString('tr-TR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    const kutu = (b, sinif) => `<div class="pz-b ${sinif}"><small>${escH(b.kat)}</small><b>${b.tuttu == null ? '' : b.tuttu ? '✅ ' : '❌ '}${escH(b.ad)}</b>%${b.p} · adil oran ${b.oran.toFixed(2)}</div>`;
    const kutular = m => { const bk = new Set(m.banko.map(b => b.ad)); return `<div class="pz-g">${m.secim.map(b => kutu(b, b.tuttu === true ? 'var' : b.tuttu === false ? 'yok' : bk.has(b.ad) ? 'banko' : '')).join('')}</div>`; };
    window.bkAyar = (alan, v) => { S[alan] = v; if (alan !== 'bas') S.bas = 0; ciz(); };
    window.bkSayfa = n => { S.bas = Math.max(0, S.bas + n); ciz(); };
    window.bkTum = async function (el, id) {
        const hedef = el.querySelector('div'); if (!el.open || hedef.dataset.tamam) return;
        hedef.textContent = 'Yükleniyor…';
        try {
            const v = await (await apiFetch(`${API_URL}/basketbol/mac/${encodeURIComponent(id)}`)).json();
            const g = {}; (v.bahisler || []).forEach(b => (g[b.kat] = g[b.kat] || []).push(b));
            hedef.innerHTML = Object.entries(g).map(([k, l]) => `<h4>${escH(k)}</h4><div class="pz-g">${l.sort((a, b) => b.p - a.p).map(b => kutu(b, '')).join('')}</div>`).join('') || escH(v.hata || 'Veri yok');
            hedef.dataset.tamam = '1';
        } catch (e) { hedef.textContent = 'Alınamadı: ' + e.message; }
    };
    async function ciz() {
        const el = kok(); if (!el) return;
        const g = S.gorunum;
        const sekme = [['y', '🏀 Tahminler'], ['s', '✅ Bu sezon sonuçları'], ['k', '📊 İsabet karnesi']].map(([k, l]) => `<button class="filter-btn ${g === k ? 'active' : ''}" onclick="bkAyar('gorunum','${k}')">${l}</button>`).join(' ');
        el.innerHTML = `<div class="hd-panel">${sekme}</div><div id="bkGovde"><div class="hd-note">Yükleniyor…</div></div>`;
        const body = el.querySelector('#bkGovde');
        const url = g === 'y' ? `yaklasan?oran=${S.oran}&gun=${S.gun}&lig=${S.lig}` : g === 's' ? `sonuclar?oran=${S.oran}&bas=${S.bas}&lig=${S.lig}` : `karne?oran=${S.oran}`;
        try {
            const v = await (await apiFetch(`${API_URL}/basketbol/${url}`)).json();
            if (!body.isConnected) return;
            if (v.hata) throw new Error(v.hata);
            if (v.hazirlaniyor) { body.innerHTML = `<div class="hd-panel">🔄 Basketbol verisi indiriliyor, birazdan hazır.${v.not ? ' (' + escH(v.not) + ')' : ''}</div>`; setTimeout(() => { if (body.isConnected) ciz(); }, 8000); return; }
            const ligSec = () => sec('Lig', S.lig, [['', 'Tüm ligler'], ...v.ligler], 'lig');
            const ust = icerik => `<div class="hd-panel" style="display:flex;gap:10px;flex-wrap:wrap">${icerik}</div>`;
            const kart = (m, baslik, alt) => `<div class="pz-m"><div class="pz-u"><span>${escH(m.lig)}</span><span>${tarih(m.t)}</span></div><div class="pz-t">${baslik}</div>${alt ? `<div class="pz-u" style="margin-bottom:6px">${alt}</div>` : ''}${kutular(m)}${g === 'y' ? `<details class="pz-d" ontoggle="bkTum(this,'${escH(m.id)}')"><summary>Bütün bahisleri göster</summary><div></div></details>` : ''}</div>`;
            if (g === 'y') {
                body.innerHTML = ust(oranSec() + ligSec() + sec('Gün', S.gun, [['1', '24 saat'], ['2', '2 gün'], ['7', '7 gün']], 'gun')) +
                    `<div class="hd-note">${v.maclar.length} maç. Yeşil olanlar maçın en güvenli 3'ü. Sayı çizgileri botun beklentisine göre seçilir; sitedeki çizgi farklıysa "Bütün bahisleri göster"den bak.</div>` +
                    v.maclar.map(m => kart(m, `${escH(m.ev)} - ${escH(m.dep)}`, `<span>Beklenen skor ${m.beklenen[0]}-${m.beklenen[1]}</span>`)).join('');
            } else if (g === 's') {
                body.innerHTML = ust(oranSec() + ligSec()) + `<div class="hd-note">${v.toplam} maç. Her tahmin yalnızca o maçtan önceki verilerle yapıldı.</div>` +
                    v.maclar.map(m => kart(m, `${escH(m.ev)} ${m.skor} ${escH(m.dep)}`, m.iy ? `<span>İlk yarı ${m.iy}</span>` : '')).join('') +
                    `<div style="display:flex;gap:8px">${S.bas ? '<button class="filter-btn" onclick="bkSayfa(-40)">← Yeni maçlar</button>' : ''}${S.bas + 40 < v.toplam ? '<button class="filter-btn" onclick="bkSayfa(40)">Eski maçlar →</button>' : ''}</div>`;
            } else {
                body.innerHTML = ust(oranSec()) + `<div class="hd-panel"><div class="hd-ptitle">${v.mac} maçlık test</div><table class="fm-tbl"><tr><th>Bahis</th><th>Tahmin sayısı</th><th>Bot dedi</th><th>Tuttu</th></tr>${v.satirlar.map(x => `<tr><td>${escH(x.ad)}</td><td>${x.n}</td><td>%${x.tahmin}</td><td><b>%${x.gercek}</b></td></tr>`).join('')}</table></div>`;
            }
        } catch (e) { body.innerHTML = `<div class="error">⚠️ ${escH(e.message || 'Bağlantı hatası')}</div>`; }
    }
    window.basketbolAc = ciz;
})();
