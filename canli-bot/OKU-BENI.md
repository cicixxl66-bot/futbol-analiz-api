# Canlı Bot

FutbolAnaliz'den **ayrı** çalışan bot. Betnano'nun canlı veri akışından okur:
canlı maç baskı analizi, oran hareketleri, uyarılar (ekran + ses + Telegram) ve
site oranlı Bet Builder kuponları.

## Bilgisayarda çalıştırma
1. `canli-bot.bat` dosyasına çift tıkla.
2. İlk seferde gerekli paketler kurulur, sonra panel tarayıcıda açılır: http://localhost:3100/canli
3. Ayarlar `.env` dosyasında (Telegram vb.). Betnano'nun güncel adresi https://nanoadres.link üzerinden otomatik bulunur.

## Sayfalar
- `/canli` — canlı panel
- `/kupon-bb` — site oranlı Bet Builder kuponları

## Durum (7 Aralık 2026)
Betnano veri akışına bot doğrulaması (reCAPTCHA) ekledi; doğrulanmamış bağlantıları
"Swarm auth bot has not verified" (kod 38) ile reddediyor. Bu engel kalkana kadar bot
bağlanamaz. Panelin sağ üstündeki durum yazısı bağlantı durumunu gösterir; bot hata
alınca 5 sn'den 2 dakikaya kadar artan aralıklarla yeniden dener.
