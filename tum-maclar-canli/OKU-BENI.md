# Tüm Maçlar Canlı

Betnano'daki **bütün maçları** (Avrupa kupaları + büyük ligler ve bir alt ligleri) canlı izleyen ayrı bot.
FutbolAnaliz ana sitesinden ve ESPN'li Canlı Bot'tan bağımsız çalışır.

- `/betnano` — tüm maçlar: canlı oranlar, oran geçmişi, volatilite, baskı endeksi, uyarılar (ekran + ses + Telegram)
- `/kupon-bb` — site oranlarıyla Bet Builder kuponları

## Bilgisayarda
`tum-maclar-canli.bat` dosyasına çift tıkla → http://localhost:3200/betnano açılır.

## Ayarlar (.env)
Telegram anahtarları; Betnano adresi https://nanoadres.link üzerinden kendiliğinden bulunur.

## Not
Betnano zaman zaman bot doğrulaması (kod 38) istiyor. O sırada panel boş kalır, bot 5 sn – 2 dk arası
artan aralıklarla yeniden dener ve engel kalkınca kendiliğinden bağlanır.
