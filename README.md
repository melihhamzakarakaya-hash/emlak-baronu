# 🎩 BARON – Emlak & Ticaret Oyunları

Tarayıcıda çalışan, mobil uyumlu, çok oyunculu üç oyun:

| Oyun | Tür | Oyuncu |
|---|---|---|
| 🎲 **Emlak Baronu** | Klasik tahta oyunu: 40 kare, arsa al, ev/otel dik, kira topla, açık artırma, takas, ipotek | 2–6 |
| 🎨 **Çiz Bil** | Biri çizer, diğerleri tahmin eder; canlı çizim, ipucu harfleri, kendi kelimeleriniz | 2–8 |
| 🃏 **Kart Baronu** | Hızlı kart oyunu: 106 kart, mülk setleri topla, kira iste, set çal; 3 farklı renkte seti ilk tamamlayan kazanır | 2–5 |

- Üyelik yok: **6 haneli oda kodu + takma ad** yeter. Davet bağlantısı (`?oda=123456`) da çalışır.
- Boş yerler **bot** ile doldurulabilir (Kolay / Orta).
- **Aynı cihazda oyna**: tek telefonda sırayla; kart oyununda sıra değişince "Telefonu X'e ver" ekranı çıkar, eller gizli kalır.
- **Hile yapılamaz**: oyun durumu ve tüm kurallar sunucuda. İstemci yalnızca hamle gönderir ve sadece kendi görmesi gereken durumu alır (rakiplerin eli istemciye hiç gönderilmez).
- **Kopma/yeniden bağlanma**: aynı takma adla aynı odaya katılınca kaldığın yerden devam edersin (sayfa yenilenirse otomatik döner). Kopan oyuncu 30 sn içinde dönmezse sırası geldiğinde yerine kolay bot oynar.
- Oyun içi **sohbet** ve **hamle geçmişi** paneli.

> Oyun adları, kart adları ve tahta (Türkiye şehirleri) bu projeye özgüdür; bilinen ticari oyunların adı/görseli kullanılmaz.

---

## 📁 Klasör yapısı

```
emlak-baronu/
├── shared/                 # Kural motorları (sunucu + "aynı cihaz" modu ortak kullanır)
│   ├── src/
│   │   ├── types.ts        # Ortak tipler, Engine arayüzü, ayarlar
│   │   ├── host.ts         # GameHost: motoru çalıştırır, botlar + zamanlayıcılar
│   │   ├── rooms.ts        # Odalar, koltuklar, botlar, yeniden bağlanma, sohbet (sunucu + eşler arası)
│   │   ├── util.ts         # Karıştırma, tohumlu RNG, log
│   │   ├── deal/           # Kart Baronu
│   │   │   ├── cards.ts    #   106 kartlık deste, renkler, kira tabloları
│   │   │   ├── engine.ts   #   Kurallar: oynama, kira, Hayır! zinciri, ödeme, kazanma
│   │   │   └── bot.ts      #   Kolay / Orta bot
│   │   ├── ciz/            # Çiz Bil
│   │   │   ├── words.ts    #   ~250 Türkçe kelime
│   │   │   └── engine.ts   #   Kelime seçimi, tahmin kontrolü, puan, ipucu, süre
│   │   └── board/          # Emlak Baronu
│   │       ├── data.ts     #   40 kare, Şans / Kamu Fonu kartları
│   │       ├── engine.ts   #   Kurallar: zar, kira, ev/otel, ipotek, takas, açık artırma, iflas
│   │       └── bot.ts      #   Kolay / Orta bot (orta bot grup tamamlamak için takas teklif eder)
│   └── test/               # Vitest birim testleri + bot simülasyonları
├── server/                 # Node.js + Express + Socket.io
│   └── src/
│       └── index.ts        # Socket olayları, tick döngüsü, derlenmiş istemciyi servis eder
├── client/                 # React + Vite + TypeScript
│   └── src/
│       ├── App.tsx         # Ekran akışı (ana sayfa → oyun menüsü → lobi → oyun)
│       ├── net/            # online.ts (Socket.io) · p2p.ts (sunucusuz WebRTC) · local.ts (aynı cihaz) · conn.ts
│       ├── components/     # Home, Lobby, DealGame, DealCard, BoardGame, common
│       └── styles.css
├── render.yaml             # Render (tek servis: oyun + site)
├── vercel.json             # Vercel (sadece site)
└── .github/workflows/pages.yml  # GitHub Pages
```

## 🚀 Yerelde çalıştırma

Gereken: **Node.js 20+**

```bash
npm install        # tüm paketler (shared, server, client)
npm run dev        # sunucu :3001 + site :5173 birlikte açılır
```

Tarayıcıda **http://localhost:5173** aç. Aynı Wi‑Fi'daki telefonlarla oynamak için terminalde Vite'in yazdığı `Network: http://192.168.x.x:5173` adresini kullan.

Diğer komutlar:

```bash
npm test           # kural testleri (vitest)
npm run typecheck  # tüm projede TypeScript kontrolü
npm run build      # istemciyi client/dist'e derle
npm start          # üretim: sunucu hem oyunu hem client/dist'i servis eder (PORT ortam değişkeni)
```

## 🧪 Testler

`shared/test/` altında:

- **deal.test.ts** – deste (106 kart), kira hesabı (ev/otel, İkiye Katla), para üstü verilmeyen ödeme, mülkle ödeme, **Hayır! zinciri** (Hayır → Hayır'a hayır → Hayır), karar süresi dolunca otomatik kabul, Doğum Günü'nde hedef başına Hayır!, **3 set kazanma** (aynı renkte 2 set sayılmaz, sadece gökkuşağı jokerden set olmaz, Set Kapan ile kazanma), 3 kart / 7 kart sınırı, gizli eller.
- **board.test.ts** – arsa/istasyon/şirket **kira hesabı**, üst üste 3 çift → hapis, hapisten ceza ile çıkış, eşit inşa ve 4 evden sonra otel, ipotek kuralları, **iflas** (alacaklıya / bankaya), takas, açık artırma, süre sınırı.
- **sim.test.ts** – botlarla onlarca tam oyun: hiçbir oyun kilitlenmemeli, kart sayısı hep 106 kalmalı, para negatife düşmemeli.

## 🌍 Ücretsiz yayına alma

### Sunucusuz çevrim içi mod (varsayılan, hiçbir kurulum gerekmez)

Site bir oyun sunucusuna bağlı değilse (ör. sadece GitHub Pages), "Oda Oluştur / Odaya Katıl" **eşler arası (WebRTC)** çalışır:
oda kuranın tarayıcısı sunucu görevi görür (sunucudaki `RoomManager` + `GameHost` kodu aynen orada çalışır), diğerleri ona doğrudan bağlanır.
Eşleşme için ücretsiz PeerJS sinyal sunucusu kullanılır. Üç oyunun hepsi, botlar, sohbet ve yeniden bağlanma bu modda da çalışır.

- Oda kuran kişi oyun bitene kadar sayfayı açık tutmalı (ekranı kilitlemesin); kapatırsa oda kapanır.
- Kurallar oda sahibinin tarayıcısında işler; tam hile koruması için aşağıdaki gerçek sunucuyu (Render) kullan.
- Bazı mobil operatör ağlarında doğrudan bağlantı kurulamayabilir; o durumda Wi‑Fi dene veya Render kur.

Render sunucusu kurulup `VITE_SERVER_URL` verildiğinde site otomatik olarak gerçek sunucuyu kullanır.

### Seçenek A (önerilen): Render – tek servis

Sunucu derlenmiş siteyi de servis ettiği için tek bir ücretsiz servis yeter.

1. Bu repoyu GitHub'a koy (zaten konmuş olabilir).
2. [render.com](https://render.com) → **New → Blueprint** → repoyu seç. `render.yaml` otomatik okunur.
   - Elle kurmak istersen: **New → Web Service**, Build: `npm install --include=dev && npm run build`, Start: `npm start`, Instance: Free.
3. Birkaç dakika sonra `https://emlak-baronu.onrender.com` gibi bir adres alırsın. Bitti! 🎉

> Not: Render'ın ücretsiz planı 15 dk boşta kalınca uyur; ilk açılış ~1 dk sürebilir. Odalar bellekte tutulur, sunucu yeniden başlarsa açık odalar kapanır.

### Seçenek B: Vercel (site) + Render (sunucu)

1. Sunucuyu yukarıdaki gibi Render'a kur. (İstersen `CLIENT_ORIGIN=https://senin-site.vercel.app` ortam değişkeni ile CORS'u kısıtla.)
2. [vercel.com](https://vercel.com) → **Add New → Project** → repoyu seç. `vercel.json` hazır.
3. Vercel'de **Settings → Environment Variables**: `VITE_SERVER_URL = https://emlak-baronu.onrender.com` ekle ve yeniden deploy et.

### Seçenek C: GitHub Pages

`.github/workflows/pages.yml` her `main` push'unda testleri çalıştırır ve siteyi yayınlar.

1. Repo → **Settings → Pages → Source: GitHub Actions**.
2. Sunucu yoksa site "Aynı Cihazda" modunda çalışır (botlara karşı veya tek telefonda arkadaşlarla).
3. Çevrim içi odalar için sunucuyu Render'a kur, sonra **Settings → Secrets and variables → Actions → Variables** altında `VITE_SERVER_URL` değişkenini ekleyip workflow'u yeniden çalıştır.

## 📜 Kurallar (özet)

### 🎨 Çiz Bil
- Sırası gelen 3 kelimeden birini seçer (20 sn) ve çizer; diğerleri tahmin yazar. Çizgiler karşı tarafa canlı akar.
- Tahminler sunucuda kontrol edilir; büyük/küçük harf ve Türkçe karakter fark etmez ("cilek" = "çilek"), 1 harf hatalıya "çok yakın!" denir.
- Erken bilen daha çok puan alır (ilk bilene +50 bonus); her bilen için çizen +60 alır. Sürenin yarısında ve dörtte üçünde ipucu harf açılır.
- Ayarlar: tur sayısı, çizim süresi ve **kendi kelimeleriniz** (her turda seçeneklerden biri bu listeden gelir 💕).
- Aynı cihazda: çizen kelimeyi basılı tutarak görür, tahmini sesli söyleyen için "✅ X bildi" butonuna basar. Bu oyunda bot yoktur.

### 🃏 Kart Baronu
- Herkese 5 kart. Sıran gelince 2 kart çek (elin boşsa 5), **en fazla 3 kart oyna**, tur sonunda elinde en fazla 7 kart kalsın.
- Kartlar **bankaya** (para), **mülk alanına** ya da **aksiyon** olarak oynanır. Mülkler bankaya konamaz.
- **Para üstü yok.** Ödeyeceğin kartları sen seçersin; paran yetmezse mülklerin de ödeme olur.
- Jokerlerin rengini kendi sıranda istediğin kadar değiştirebilirsin (hak harcamaz).
- Aksiyonlar: **Set Kapan** (tam set çal), **Hayır!** (aksiyonu iptal et; Hayır!'a karşı da oynanır), **Kapkaç** (tam sette olmayan mülkü çal), **Zorla Takas**, **Tahsildar** (5M), **Doğum Günüm** (herkesten 2M), **Çifte Çek** (2 kart çek), **Kirayı İkiye Katla**, **Ev** (+3M), **Otel** (+4M).
- Sana aksiyon yapıldığında elinde Hayır! varsa karar için süren var (varsayılan 15 sn).
- **3 farklı renkte tam seti** ilk tamamlayan kazanır.

### 🎲 Emlak Baronu
- 2 zar at; **çift** gelirse tekrar at, **üst üste 3 çift** → hapis. Başlangıç'tan geçince 200₺.
- Boş arsaya gelince satın al ya da **açık artırmaya** çıkar.
- Kira: tam renk grubu → arsa kirası 2 kat; ev/otel sayısına göre artar; istasyonlar sahip olunan sayıya (25/50/100/200), idareler zara (×4 / ×10) göre.
- Evler gruba **eşit** dikilir, 4 evden sonra otel. Satışta da eşitlik geçerli (yarı fiyatına).
- **İpotek**: fiyatın yarısı; kurtarmak %10 faizli. Grupta bina varken ipotek alınamaz.
- **Takas**: arsa + para + Hapisten Çık kartı; kabul / ret / karşı teklif.
- **Hapisten çıkış**: çift at (3 hak), 50₺ ceza öde veya kart kullan.
- Borcunu ödeyemeyen **iflas eder**, varlıkları alacaklıya (ya da bankaya) geçer. **Son kalan kazanır.**
- Ayarlar: başlangıç parası, **süre sınırı** (süre bitince en zengin kazanır), Otopark'ta para birikmesi.

## 🔌 Socket olayları (geliştiriciler için)

| İstemci → Sunucu | Açıklama |
|---|---|
| `room:create {game, name}` | Oda kur → `{code, seatId, token}` |
| `room:join {code, name, token?}` | Katıl / aynı adla geri dön |
| `room:addBot {level}` · `room:removeSeat` · `room:settings` · `room:start {fillBots?}` · `room:rematch` | Oda sahibi işlemleri |
| `game:action {...}` | Hamle (sunucu doğrular) |
| `chat:send text` | Sohbet |

Sunucu her değişiklikte her oyuncuya kendine özel `room:state` gönderir.
