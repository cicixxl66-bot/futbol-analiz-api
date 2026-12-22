// FutbolAnaliz arayüz kabuğu: simgeler, menü, üst çubuk durumu, Günün Analiz Merkezi, Canlı Maçlar ve Telegram sayfaları.
// index.html ve app.html (/yeni) ikisi de yükler; app.html'de yalnız simge bölümü çalışır.
(function () {
    'use strict';
    const SV = '/varlik/ikon.svg#';
    const ik = (n, c) => `<svg class="ik${c ? ' ' + c : ''}" aria-hidden="true"><use href="${SV}${n}"/></svg>`;
    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    // ---------- Emoji -> Lucide ----------
    // Sekmelerin hepsi metin içinde emoji kullanıyor. Tek tek değiştirmek yerine ekrana basılan her parçada tek takım simgeye çevrilir.
    const E = {
        '⚠': 'triangle-alert s', '✅': 'circle-check y', '❌': 'circle-x k', '✔': 'check y', '✓': 'check', '✗': 'x k', '✕': 'x', '⛔': 'ban k', '🚫': 'ban k', '🎯': 'target', '⚽': 'top', '🏆': 'trophy s', '📊': 'chart-column', '📈': 'chart-line',
        '⏳': 'hourglass', '⌛': 'hourglass', '🔥': 'flame s', '🔄': 'refresh-cw', '🔁': 'repeat', '↻': 'rotate-ccw', '↺': 'rotate-ccw', '🌍': 'globe', '📋': 'clipboard-list', '🔍': 'search', '🔎': 'search', '💾': 'save', '🛡': 'shield-check', '🔔': 'bell', '🔕': 'bell-off',
        '📅': 'calendar-days', '🗓': 'calendar-days', '🎫': 'ticket', '🎟': 'ticket', '⭐': 'star s', '★': 'star s', '⏱': 'timer', '🗑': 'trash-2', '🖨': 'printer', '📤': 'send', '📲': 'share-2', '💰': 'wallet', '🩹': 'bandage k', '📡': 'radar', '📭': 'inbox', '📬': 'inbox', '👑': 'crown s',
        '✈': 'send', '🪜': 'merdiven', '🧠': 'brain', '🔴': 'circle-dot k', '🟢': 'circle-dot y', '🟡': 'circle-dot s', '🟠': 'circle-dot s', '⚪': 'circle', '💬': 'message-circle', '🥅': 'goal', '🔊': 'volume-2', '🔈': 'volume-1', '🔇': 'volume-x', '📂': 'folder-open', '💀': 'skull k', '🎰': 'badge-percent s',
        '⚡': 'zap s', '🧤': 'hand', '🤖': 'bot', '📏': 'ruler', '🏅': 'medal s', '🎲': 'dices', '🎮': 'gamepad-2', '🎆': 'party-popper s', '🌱': 'sprout', '❓': 'circle-help', '❔': 'circle-help', '↘': 'arrow-down-right k', '↗': 'arrow-up-right y', '🧪': 'test-tube', '🗺': 'map', '🗂': 'layers', '💥': 'zap s', '💡': 'lightbulb s',
        '🏟': 'house', '🏐': 'volleyball', '🏀': 'basket', '➕': 'plus', '⚙': 'settings', '⚖': 'scale', '🧾': 'receipt', '🧹': 'brush-cleaning', '🧭': 'compass', '🙈': 'eye-off', '😬': 'frown', '😔': 'frown', '😅': 'frown', '🖼': 'image', '🖥': 'monitor', '📜': 'receipt', '📌': 'pin', '💸': 'banknote', '💎': 'gem', '🏁': 'flag', '🎽': 'shirt', '🎓': 'graduation-cap',
        '🌿': 'leaf', '☁': 'cloud', '⚔': 'swords', '☑': 'square-check', 'ℹ': 'info', '✦': 'flask-conical', '✧': 'sparkles', '📱': 'monitor'
    };
    const BAYRAK = new Set(['fr', 'es', 'de', 'it', 'eu', 'nl', 'pt', 'tr', 'be', 'no']);
    const ING = '\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}';
    const RX = new RegExp(`${ING}|[\u{1F1E6}-\u{1F1FF}]{2}|(?:${Object.keys(E).join('|')})\uFE0F?`, 'gu');
    const ATLA = /^(SCRIPT|STYLE|TEXTAREA|TITLE|svg|use|CANVAS)$/;
    const bayrak = c => { const i = document.createElement('img'); i.className = 'byr'; i.alt = ''; i.src = `/varlik/bayrak/${c}.svg`; return i; };
    function parca(e) {
        if (e === ING) return bayrak('gb-eng');
        const cp = e.codePointAt(0);
        if (cp >= 0x1F1E6 && cp <= 0x1F1FF) { const c = [...e].map(x => String.fromCharCode(x.codePointAt(0) - 0x1F1E6 + 97)).join(''); return BAYRAK.has(c) ? bayrak(c) : null; }
        const v = E[e.replace('\uFE0F', '')]; if (!v) return null;
        const [n, r] = v.split(' '), t = document.createElement('template'); t.innerHTML = ik(n, r ? 'r-' + r : ''); return t.content.firstChild;
    }
    function metin(n) {
        const s = n.nodeValue; if (!s || s.length > 5000) return; RX.lastIndex = 0; if (!RX.test(s)) return;
        const p = n.parentNode; if (!p || ATLA.test(p.nodeName)) return;
        if (p.nodeName === 'OPTION') { n.nodeValue = s.replace(RX, '').trimStart(); return; }   // açılır listede simge çizilemez
        const f = document.createDocumentFragment(); let i = 0; RX.lastIndex = 0;
        for (const m of s.matchAll(RX)) { const el = parca(m[0]); if (!el) continue; if (m.index > i) f.append(s.slice(i, m.index)); f.append(el); i = m.index + m[0].length; }
        if (!i) return; if (i < s.length) f.append(s.slice(i)); p.replaceChild(f, n);
    }
    function ikonla(kok) {
        if (kok.nodeType === 3) return metin(kok);
        if (kok.nodeType !== 1 || ATLA.test(kok.nodeName)) return;
        const w = document.createTreeWalker(kok, NodeFilter.SHOW_TEXT), l = []; while (w.nextNode()) l.push(w.currentNode); l.forEach(metin);
    }
    const basla = () => { ikonla(document.body); new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(ikonla))).observe(document.body, { childList: true, subtree: true }); };
    basla();
    if (!document.getElementById('mainNav')) return;   // app.html burada biter

    // ---------- Menü ----------
    const $ = id => document.getElementById(id), B = document.body, genis = matchMedia('(min-width:1100px)');
    const oku = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch (e) { return d; } }, yaz = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
    B.classList.toggle('nav-dar', oku('faDar', '0') === '1');
    const menuAria = () => $('navDugme').setAttribute('aria-expanded', genis.matches ? !B.classList.contains('nav-dar') : B.classList.contains('nav-open'));
    window.faMenu = () => { if (genis.matches) { B.classList.add('nav-anim'); B.classList.toggle('nav-dar'); yaz('faDar', B.classList.contains('nav-dar') ? '1' : '0'); } else B.classList.toggle('nav-open'); menuAria(); };
    menuAria(); genis.addEventListener('change', () => { B.classList.remove('nav-open'); menuAria(); });
    const kul = $('kulDugme'), km = $('kulMenu'), kulAc = a => { km.hidden = !a; kul.setAttribute('aria-expanded', a); };
    kul.onclick = e => { e.stopPropagation(); kulAc(km.hidden); };
    document.addEventListener('click', () => kulAc(false));
    document.addEventListener('keydown', e => { if (e.key === 'Escape') { kulAc(false); B.classList.remove('nav-open'); menuAria(); } });

    const BASLIK = { matches: ['Fikstür', 'Lig ve hafta seç; skorlar, saatler ve maç olasılıkları.'], basketbol: ['Basketbol', 'NBA, NBL, Euroleague ve EuroCup için bahis türü tahminleri ve bu sezonun sonuçları.'], voleybol: ['Voleybol', 'Set, sayı ve maç kazananı tahminleri, isabet karnesiyle birlikte.'], betnano: ['Betnano', 'Seçtiğin liglerin oranlarını tara, hedef orana göre kupon kur ve denetle.'] };
    // Açık sekme adreste kalır: sayfa yenilenince aynı ekran açılır
    window.addEventListener('DOMContentLoaded', () => {
        const eski = window.switchMainTab, var_ = t => !!document.querySelector(`.main-tab[data-tab="${CSS.escape(t)}"]`);
        window.switchMainTab = t => {
            const by = BASLIK[t], fb = $('faBaslik'); fb.hidden = !by; if (by) fb.innerHTML = `<div><h1>${by[0]}</h1><p>${by[1]}</p></div>`; fb.classList.toggle('dar', t !== 'matches');
            eski(t); if (!var_(t)) return;
            document.querySelectorAll('.main-tab').forEach(b => b.dataset.tab === t ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
            B.classList.remove('nav-open'); menuAria();
            const a = document.querySelector('.main-tab.active'); if (a) { document.title = a.dataset.ad + ' | FutbolAnaliz'; const n = $('mainNav'), y = a.offsetTop; if (y < n.scrollTop || y > n.scrollTop + n.clientHeight - 50) n.scrollTop = y - 120; }
            if (location.hash !== '#' + t) history.replaceState(null, '', '#' + t);
        };
        window.addEventListener('hashchange', () => { const t = location.hash.slice(1); if (var_(t) && t !== B.dataset.tab) window.switchMainTab(t); });
        const t = location.hash.slice(1); window.switchMainTab(var_(t) ? t : 'home');
    });

    // ---------- Üst çubuk ----------
    const drm = (id, d, m, ip) => { const e = $(id); e.dataset.d = d; e.querySelector('b').textContent = m; if (ip) e.title = ip; };
    const saatTik = () => { const d = new Date(); $('faTarih').dateTime = d.toISOString(); $('faTarih').innerHTML = `<b>${d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}</b><span>${d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', weekday: 'short' })}</span>`; };
    saatTik(); setInterval(saatTik, 15000);
    async function apiBak() {
        if (document.hidden) return; const t0 = performance.now();
        try { const r = await fetch('/api/health', { cache: 'no-store', signal: AbortSignal.timeout(15000) }); if (!r.ok) throw 0; const ms = Math.round(performance.now() - t0); drm('drmApi', ms > 2500 ? 'uyari' : 'iyi', ms > 2500 ? 'yavaş' : 'çalışıyor', `Sunucu ${ms} ms içinde yanıt verdi.`); }
        catch (e) { drm('drmApi', 'kotu', 'yanıt yok', 'Sunucu yanıt vermiyor. Ücretsiz sunucu uyanıyor olabilir, bir dakika içinde yeniden denenir.'); }
    }
    apiBak(); setInterval(apiBak, 60000);

    // ---------- Günün Analiz Merkezi ----------
    const kisa = d => d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
    const gunKey = d => d.toLocaleDateString('sv-SE'), gunAd = d => { const f = Math.round((new Date(gunKey(d)) - new Date(gunKey(new Date()))) / 864e5); return f === 0 ? 'Bugün' : f === 1 ? 'Yarın' : d.toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' }); };
    const arma = t => t.crest ? `<img src="${esc(t.crest)}" alt="" loading="lazy">` : ik('shield-check');
    const secili = id => coupon.some(c => c.matchId === id);
    const ekle = x => `<button class="fa-ekle${secili(x.m.id) ? ' on' : ''}" data-ekle="${x.m.id}" onclick="faEkle(${x.m.id})" aria-label="${esc(x.m.homeTeam.shortName)} - ${esc(x.m.awayTeam.shortName)} ${esc(x.best.label)} kupona ekle">${ik(secili(x.m.id) ? 'check' : 'plus')}</button>`;
    window.faEkle = id => { if (secili(id)) { coupon = coupon.filter(c => c.matchId !== id); updateCouponUI(); } else hdAdd(id); };
    const eskiKupon = window.updateCouponUI;
    window.updateCouponUI = function () {
        eskiKupon.apply(this, arguments); B.classList.toggle('kupon-bos', !coupon.length);
        document.querySelectorAll('[data-ekle]').forEach(b => { const s = secili(+b.dataset.ekle); if (s !== b.classList.contains('on')) { b.classList.toggle('on', s); b.innerHTML = ik(s ? 'check' : 'plus') + (b.dataset.yazi ? `<span>${s ? 'Kuponda' : b.dataset.yazi}</span>` : ''); } });
    };
    const form = f => `<span class="fr" aria-label="Son maçlar ${esc(f || '')}">${[...(f || '')].filter(c => 'GBM'.includes(c)).map(c => `<i class="f${c}">${c}</i>`).join('')}</span>`;
    B.classList.toggle('kupon-bos', !coupon.length);
    const uclu = p => `<div class="fa-uclu" role="img" aria-label="Ev sahibi yüzde ${p.ms1}, beraberlik yüzde ${p.msX}, deplasman yüzde ${p.ms2}"><i class="e" style="flex:${p.ms1}"></i><i class="b" style="flex:${p.msX}"></i><i class="d" style="flex:${p.ms2}"></i></div>`;
    let tumu = false, KARNE = null, karneIstek = 0, sonPool = [];
    window.faTumu = () => { tumu = !tumu; tablo(sonPool); };

    function suzgec() {
        const kodlar = LEAGUES.map(l => `<option value="${l.code}"${hdLeague === l.code ? ' selected' : ''}>${esc(l.name)}</option>`).join('');
        $('faSuz').innerHTML = `<div class="fa-seg" role="group" aria-label="Tarih aralığı">${[[1, 'Bugün'], [3, '3 gün'], [7, '7 gün']].map(([n, l]) => `<button class="${hdRange === n ? 'on' : ''}" aria-pressed="${hdRange === n}" onclick="setHd('range',${n})">${l}</button>`).join('')}</div><select class="fa-sec" aria-label="Lig" onchange="setHd('league',this.value)"><option value="all">Tüm ligler</option>${kodlar}</select>`;
    }
    function kartlar(pool, live) {
        const bugun = gunKey(new Date()), gunMac = [], ligler = Object.keys(allLeaguesCache).length;
        Object.values(allLeaguesCache).forEach(l => (l || []).forEach(m => { if (gunKey(new Date(m.utcDate)) === bugun) gunMac.push(m); }));
        const kalan = gunMac.filter(m => m.status !== 'FINISHED' && !isLiveSt(m.status)).sort((a, b) => new Date(a.utcDate) - new Date(b.utcDate));
        const sira = kalan.find(m => new Date(m.utcDate) > Date.now()), k = KARNE && KARNE.banko;
        const kart = (i, l, v, s, tab, r) => `<button class="fa-sk ${r || ''}" onclick="switchMainTab('${tab}')"><span class="u">${l}${ik(i)}</span><b>${v}</b><small>${s}</small></button>`;
        $('hdStats').innerHTML =
            kart('calendar-days', 'Bugünün maçları', gunMac.length, gunMac.length ? `${kalan.length} maç başlamadı` : 'Takip edilen liglerde maç yok', 'canli')
            + kart('flask-conical', 'Analiz edilen maç', pool.length, `${hdRange === 1 ? 'Bugün' : hdRange + ' gün'} içinde, ${ligler} ligden`, 'predictions', 'mavi')
            + kart('radio', 'Canlı maç', live.length, live.length ? live.slice(0, 2).map(m => esc(m.homeTeam.shortName)).join(', ') + ' sahada' : sira ? `Sıradaki ${kisa(new Date(sira.utcDate))} ${esc(sira.homeTeam.shortName)}` : 'Bugün sırada maç yok', 'canli', live.length ? 'canli' : '')
            + (k ? kart('target', 'Model isabeti', '%' + String(k.gercek).replace('.', ','), `${k.n.toLocaleString('tr-TR')} geçmiş tahminde, maç başı en güvenli 3 bahis`, 'oranlar', 'altin')
                : kart('target', 'Model isabeti', '%' + String(BACKTEST_STATS.guvenilir).replace('.', ','), 'Güvenilir kategori, geçmiş sezon testi', 'performance', 'altin'));
        const cs = $('canliSay'); cs.hidden = !live.length; cs.textContent = live.length;
    }
    function oneCikan(x) {
        const el = $('faOne'); if (!x) { el.innerHTML = `<div class="fa-bos">${ik('calendar-days')}<b>Bu aralıkta maç yok</b><span>Tarihi 7 güne genişlet ya da başka bir lig seç.</span><button class="fa-dug" onclick="setHd('range',7)">7 günü göster</button></div>`; return; }
        const m = x.m, p = m.prediction, d = new Date(m.utcDate);
        el.innerHTML = `<header class="kb"><h2>Günün maçı</h2><span>${m._leagueFlag} ${esc(m._leagueName)}</span></header>
        <div class="fa-vs"><div>${arma(m.homeTeam)}<b>${esc(m.homeTeam.shortName)}</b>${form(p.homeForm)}</div><div class="sa"><b>${kisa(d)}</b><span>${gunAd(d)}</span></div><div>${arma(m.awayTeam)}<b>${esc(m.awayTeam.shortName)}</b>${form(p.awayForm)}</div></div>
        <div class="fa-ol"><span><b>%${p.ms1}</b> Ev sahibi</span><span><b>%${p.msX}</b> Beraberlik</span><span><b>%${p.ms2}</b> Deplasman</span></div>${uclu(p)}
        <dl class="fa-olc"><div><dt>Beklenen gol</dt><dd>${p.expectedHomeGoals} - ${p.expectedAwayGoals}</dd></div><div><dt>2,5 Üst</dt><dd>%${p.over25}</dd></div><div><dt>KG Var</dt><dd>%${p.kgVar}</dd></div></dl>
        <p class="fa-yor">${esc(hdAiLine(m))}</p>
        <footer><button class="fa-dug ana" data-yazi="Kupona ekle: ${esc(x.best.label)}" data-ekle="${m.id}" onclick="faEkle(${m.id})">${ik('plus')}<span>Kupona ekle: ${esc(x.best.label)}</span></button><button class="fa-dug" onclick="hdOdak=${m.id};switchMainTab('analysis')">Ayrıntılı analiz</button></footer>`;
        if (secili(m.id)) { const b = el.querySelector('.ana'); b.classList.add('on'); b.innerHTML = ik('check') + '<span>Kuponda</span>'; }
    }
    function sinyaller(pool) {
        const l = pool.slice().sort((a, b) => b.best.prob - a.best.prob).slice(0, 7);
        $('faSinyal').innerHTML = `<header class="kb"><h2>En güçlü tahminler</h2></header>` + (l.length ? `<ol>${l.map(x => `<li><div class="ad"><b>${esc(x.m.homeTeam.shortName)} - ${esc(x.m.awayTeam.shortName)}</b><small>${gunAd(new Date(x.m.utcDate))} ${kisa(new Date(x.m.utcDate))}</small></div><span class="bh">${esc(x.best.label)}</span><strong>%${x.best.prob}</strong>${ekle(x)}</li>`).join('')}</ol>` : '<div class="fa-bos"><span>Seçili aralıkta tahmin yok.</span></div>');
    }
    const isi = v => `<td class="s"><span class="is" style="--v:${Math.max(0, Math.min(1, (v - 30) / 60)).toFixed(2)}">${v}</span></td>`;
    function tablo(pool) {
        sonPool = pool; const l = pool.slice().sort((a, b) => new Date(a.m.utcDate) - new Date(b.m.utcDate)), g = tumu ? l : l.slice(0, 12); let gun = '';
        $('faTablo').innerHTML = `<header class="kb"><h2>Maç tablosu</h2><span>${l.length} maç, olasılıklar yüzde</span></header>` + (l.length ? `<div class="fa-kay"><table class="fa-t"><thead><tr><th>Saat</th><th>Maç</th><th class="s">1</th><th class="s">X</th><th class="s">2</th><th class="s">2,5 Üst</th><th class="s">KG Var</th><th class="s">Bekl. gol</th><th>En güçlü tahmin</th><th class="s">Oran</th><th><span class="gz">Kupona ekle</span></th></tr></thead><tbody>${g.map(x => {
            const m = x.m, p = m.prediction, d = new Date(m.utcDate), k = gunAd(d), bas = k !== gun ? `<tr class="gn"><th colspan="11" scope="rowgroup">${k}</th></tr>` : ''; gun = k;
            return `${bas}<tr><td class="sa">${kisa(d)}</td><td class="mc"><span class="lg" title="${esc(m._leagueName)}">${m._leagueFlag}</span><span>${esc(m.homeTeam.shortName)} <em>-</em> ${esc(m.awayTeam.shortName)}</span></td>${isi(p.ms1)}${isi(p.msX)}${isi(p.ms2)}${isi(p.over25)}${isi(p.kgVar)}<td class="s bg">${(+p.expectedHomeGoals + +p.expectedAwayGoals).toFixed(1).replace('.', ',')}</td><td class="tn"><b>${esc(x.best.label)}</b> <span>%${x.best.prob}</span></td><td class="s or">${calculateBookmakerOdd(x.best.prob).toFixed(2).replace('.', ',')}</td><td class="s">${ekle(x)}</td></tr>`;
        }).join('')}</tbody></table></div>${l.length > 12 ? `<button class="fa-dug tam" onclick="faTumu()">${tumu ? 'Daha az göster' : `Kalan ${l.length - 12} maçı göster`}</button>` : ''}<p class="fa-not">Oran, modelin olasılığından hesaplanan tahmini orandır; bahis sitesinin oranı değildir.</p>` : '<div class="fa-bos"><span>Seçili tarih ve ligde maç yok.</span></div>');
    }
    function karne() {
        const el = $('faKarne');
        if (!KARNE || !KARNE.kategoriler) { el.innerHTML = `<header class="kb"><h2>Model karnesi</h2></header><div class="fa-bos"><span>${karneIstek ? 'Sunucu geçmiş testi hesaplıyor. Hazır olunca burada görünür.' : 'Yükleniyor...'}</span></div>`; return; }
        el.innerHTML = `<header class="kb"><h2>Model karnesi</h2><span>Bu sezon ${KARNE.mac.toLocaleString('tr-TR')} maç, her biri yalnız önceki maçlarla tahmin edildi</span></header><div class="fa-kr">${KARNE.kategoriler.map(k => `<div><span>${esc(k.ad)}</span><div class="cb" role="img" aria-label="Tahmin yüzde ${k.tahmin}, gerçekleşen yüzde ${k.gercek}"><i style="width:${k.gercek}%"></i><u style="left:${k.tahmin}%"></u></div><b>%${String(k.gercek).replace('.', ',')}</b></div>`).join('')}</div><p class="fa-not"><span class="ac"></span> gerçekleşen <span class="ac u"></span> modelin söylediği. İkisi ne kadar yakınsa yüzdeler o kadar güvenilir. Geçmiş sonuç geleceği garanti etmez.</p>`;
    }
    async function karneAl() {
        try { const j = await (await fetch('/api/pazar/karne')).json(); if (j && j.kategoriler && j.banko) { KARNE = j; karneIstek = 0; if ($('hdStats').children.length) window.faSon && kartlar(...window.faSon); karne(); return; } } catch (e) {}
        karne(); if (++karneIstek < 10) setTimeout(karneAl, 30000);
    }
    let ilk = true;
    window.faPano = (pool, picks, live) => {
        if (ilk) { ilk = false; if (hdRange === 3 && pool.length < 10 && hdPool(7, hdLeague, hdCat).length > pool.length) { hdRange = 7; pool = hdPool(7, hdLeague, hdCat); picks = hdPick(pool); pool.forEach(x => window.__hdMap[x.m.id] = x); } }   // hafta içi az maç varsa 7 güne genişler
        const n = Object.keys(allLeaguesCache).length;
        drm('drmVeri', n >= LEAGUES.length ? 'iyi' : n ? 'uyari' : 'kotu', `${n}/${LEAGUES.length} lig`, n < LEAGUES.length ? 'Yanıt vermeyen ligler: ' + LEAGUES.filter(l => !allLeaguesCache[l.code]).map(l => l.name).join(', ') : 'Bütün liglerin verisi yüklendi.');
        window.faSon = [pool, live]; suzgec(); kartlar(pool, live);
        if (B.dataset.tab === 'home') { oneCikan(picks[0]); sinyaller(pool); tablo(pool); if (!KARNE && !karneIstek) { karneIstek = 1; karneAl(); } }
    };
    window.faHata = e => { drm('drmVeri', 'kotu', 'alınamadı', e && e.message); $('faOne').innerHTML = errHtml(e); $('faSinyal').innerHTML = $('faTablo').innerHTML = '<div class="fa-bos"><span>Maç verisi alınamadı.</span></div>'; };
    karne(); suzgec();
    $('hdStats').innerHTML = '<div class="fa-sk"><div class="fa-isk k"></div></div>'.repeat(4);

    // ---------- Canlı Maçlar ----------
    let canliT = 0, canliSaat = null;
    const canliGor = () => B.dataset.tab === 'canli' && !document.hidden;
    function canliCiz() {
        const bugun = gunKey(new Date()), h = [];
        LEAGUES.forEach(l => (allLeaguesCache[l.code] || []).forEach(m => { if (isLiveSt(m.status) || gunKey(new Date(m.utcDate)) === bugun) h.push({ m, l }); }));
        h.sort((a, b) => new Date(a.m.utcDate) - new Date(b.m.utcDate));
        const c = h.filter(x => isLiveSt(x.m.status)), y = h.filter(x => !isLiveSt(x.m.status) && x.m.status !== 'FINISHED'), s = h.filter(x => x.m.status === 'FINISHED');
        const st = ({ m, l }) => { const f = m.score && m.score.fullTime, bas = isLiveSt(m.status) || m.status === 'FINISHED', p = m.prediction;
            return `<div class="cn-m${isLiveSt(m.status) ? ' cn' : ''}"><span class="t">${isLiveSt(m.status) ? (m.status === 'PAUSED' ? 'Devre' : 'Canlı') : m.status === 'FINISHED' ? 'Bitti' : kisa(new Date(m.utcDate))}</span><span class="e">${esc(m.homeTeam.shortName)}${arma(m.homeTeam)}</span><b>${bas && f ? `${f.home ?? 0} - ${f.away ?? 0}` : 'v'}</b><span class="d">${arma(m.awayTeam)}${esc(m.awayTeam.shortName)}</span><small>${l.flag} ${esc(l.name)}${p && !bas ? `<br><span>Ev %${p.ms1} · 2,5 Üst %${p.over25}</span>` : ''}</small></div>`; };
        const bol = (a, l, bos) => l.length || bos ? `<section class="fa-kart"><header class="kb"><h2>${a}</h2><span>${l.length} maç</span></header>${l.map(st).join('') || `<div class="fa-bos"><span>${bos}</span></div>`}</section>` : '';
        const hazir = Object.keys(allLeaguesCache).length;
        $('canliMain').innerHTML = `<div class="fa-bas"><div><h1>Canlı Maçlar</h1><p>Takip edilen 14 ligde bugünün skorları.${canliT ? ` Son güncelleme ${kisa(new Date(canliT))}, dakikada bir yenilenir.` : ''}</p></div><button class="fa-dug" onclick="faCanli(1)">${ik('refresh-cw')}Yenile</button></div>` + (hazir ? bol('Şu an oynanıyor', c, 'Şu anda canlı maç yok.') + bol('Bugün oynanacak', y) + bol('Bugün biten', s) : '<div class="fa-kart"><div class="fa-isk"></div></div>');
    }
    window.faCanli = async zorla => {
        canliCiz();
        if (!allLeaguesLoaded) { try { if (!hdLoading) hdLoading = loadAllLeagues().finally(() => { hdLoading = null; }); await hdLoading; canliT = Date.now(); renderHome(); } catch (e) { $('canliMain').innerHTML = `<div class="error">Maçlar alınamadı: ${esc(e.message)}<br><button class="filter-btn" onclick="faCanli()">Tekrar dene</button></div>`; return; } if (canliGor()) canliCiz(); }
        else if (zorla || Date.now() - canliT > 60000) await canliYenile();
        clearInterval(canliSaat); canliSaat = setInterval(() => { if (canliGor()) canliYenile(); else if (B.dataset.tab !== 'canli') clearInterval(canliSaat); }, 60000);
    };
    async function canliYenile() {
        const n = Date.now(), ks = LEAGUES.filter(l => (allLeaguesCache[l.code] || []).some(m => { const t = new Date(m.utcDate).getTime(); return isLiveSt(m.status) || (m.status !== 'FINISHED' && t < n + 6e4 && t > n - 4 * 36e5); }));
        await Promise.allSettled(ks.map(async l => { const d = await (await apiFetch(`${API_URL}/matches/${l.code}`)).json(); if (Array.isArray(d.matches)) allLeaguesCache[l.code] = d.matches; }));
        canliT = Date.now(); if (canliGor()) canliCiz();
    }

    // ---------- Telegram ----------
    window.faTelegram = () => {
        const d = window.botDurum || { d: 'bekle', m: 'kontrol ediliyor', ip: 'Bot durumu soruluyor.' }, acik = !window.botDisabled && d.d === 'iyi', tg = prefOn(PREF_TG, true);
        const bas = `<div class="fa-bas"><div><h1>Telegram</h1><p>Kuponlarını ve sonuç bildirimlerini Telegram'dan al.</p></div></div>
        <section class="fa-kart"><header class="kb"><h2>Bağlantı</h2><span class="drm" data-d="${d.d}"><i></i><b>${esc(d.m)}</b></span></header><p class="fa-yor">${esc(d.ip)}</p>`;
        const kom = `<section class="fa-kart"><header class="kb"><h2>Bota yazabileceğin komutlar</h2></header><p class="fa-yor">Komut botu çalışıyorsa Telegram sohbetinde <code>3 oran ver</code> yazman yeterli; bot hedef orana göre kupon hazırlar ve denetler. Sabahları günün analizini kendisi gönderir.</p></section>`;
        $('telegramMain').innerHTML = bas + (acik ? `<footer><button class="fa-dug ana" onclick="testNotify()">${ik('send')}Deneme mesajı gönder</button><button class="fa-dug" onclick="sendToTelegram()"${coupon.length ? '' : ' disabled'}>${ik('ticket')}Kuponu gönder</button><button class="fa-dug" onclick="setPref(PREF_TG,${!tg});faTelegram()">${ik(tg ? 'bell' : 'bell-off')}Sonuç bildirimi ${tg ? 'açık' : 'kapalı'}</button></footer></section>`
            : `<p class="fa-yor">Siteden göndermek için sunucunun .env dosyasında <code>TELEGRAM_ENABLED=true</code>, <code>TELEGRAM_BOT_TOKEN</code> ve <code>TELEGRAM_CHAT_ID</code> dolu olmalı. Herkese açık sitede kapalı kalması güvenlidir: açık olursa siteye giren herkes senin sohbetine mesaj gönderebilir. Bilgisayarındaki kopyada açık kullanabilirsin.</p></section>`) + kom;
    };
})();
