# Canlı Bot

FutbolAnaliz'den **ayrı** çalışan canlı maç botu.

## Ne yapar
- **/canli** — ESPN'in ücretsiz canlı verisiyle çalışır (Betnano gerekmez):
  canlı maçlar, dakika dakika maç momentumu grafiği, şut / isabetli şut / topa sahip olma / korner,
  şuttan hesaplanan yaklaşık xG, son 10 dakika baskı puanı.
- Uyarılar (ekran + ses + bildirim + Telegram):
  - 🔥 Baskı: bir takım son 10 dakikada rakibinin en az 3 katı baskı kuruyor ve en az 2 isabetli şutu var
  - 📈 Skor oyunu yansıtmıyor: 30. dakikadan sonra yaklaşık xG farkı 1.2+ ama o takım önde değil
  - ⚽ Gol (öncesinde baskı var mıydı?) ve 🟥 kırmızı kart
- **/betnano** ve **/kupon-bb** — Betnano oranlı eski panel. Betnano bot doğrulaması (kod 38) kalkana kadar boş kalır.

## Bilgisayarda çalıştırma
`canli-bot.bat` dosyasına çift tıkla → http://localhost:3100/canli açılır. Pencere açık kaldıkça maçları izler.

## Ayarlar (.env)
- `TELEGRAM_ENABLED=true`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` — Telegram uyarıları
- `ESPN_ESIK_BASKI` (varsayılan 10), `ESPN_ESIK_XG` (1.2), `ESPN_CANLI_SN` (45 sn yoklama)
- `BETNANO_AKTIF=false` — Betnano bölümünü tamamen kapatır

## Not
Momentum grafiği bot maçı izlemeye başladığı andan itibaren dolar. Render'ın ücretsiz planında
sayfa 15 dakika kimse açmazsa servis uyur ve izleme durur; kesintisiz izleme için bilgisayardaki sürümü açık tut.
