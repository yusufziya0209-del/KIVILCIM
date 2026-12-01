# Kıvılcım – Orman yangını erken uyarı sitesi

AGÜ GLB300 Societal Impact projesi. Site, Seydikemer–Fethiye için saatlik yangın riskini hesaplar,
kayıt olan kişilere riskli günlerde SMS gönderir ve final sunumu için bir **demo paneli** içerir.

Site adresi: **https://kivilcimuyari.org** (yedek: https://kivilcim-uyari.yusufziya0209.workers.dev)

Site **Cloudflare Workers** üzerinde çalışır (Netlify Türkiye'den erişilemediği için taşındı).

## Kurulum
1. Cloudflare panelinde **Workers & Pages → Create → Import a repository** → GitHub → `KIVILCIM`.
2. Proje adı **`kivilcim-uyari`** olmalı (wrangler.toml'daki isimle aynı). Diğer ayarlar varsayılan kalsın → **Deploy**.
3. **Settings → Variables and Secrets → Add**: `ADMIN_PASSWORD` (tür: Secret).
4. SMS için (İleti Merkezi hesabı onaylanınca) aynı yerden: `ILETIMERKEZI_KEY`, `ILETIMERKEZI_HASH`, `SMS_SENDER`.
   Bunlar yokken site **deneme modunda** çalışır: her şey işler ama gerçek SMS gitmez.

GitHub'a yapılan her değişiklik Cloudflare'da otomatik olarak yayına alınır.

## Final günü demo akışı
1. `/admin.html` → şifre → **Geçmiş bir gün** (örn. 2021-07-29) ya da **Senaryo** → **Önizle**.
2. **Siteyi demo moduna al** → ana sayfa Kırmızı'ya döner, üstte "DEMO MODU" yazar.
3. Jüri QR kodla siteye girip numarasını kaydeder.
4. **SMS gönder** → riskli köylerdeki kayıtlılara mesaj gider.
5. Bitince **Demo modunu kapat** (2 saat sonra kendiliğinden de kapanır).

## Dosyalar

| Dosya | Ne işe yarar | Kim düzenler |
|---|---|---|
| `public/index.html` | Ana sayfa | İremnaz / Yusuf |
| `public/admin.html` | Demo paneli | – |
| `public/ne-yapmali.html` | Yakmadan değerlendirme yolları, önlemler, yangın anında yapılacaklar | Yusuf |
| `public/daha-yanmadan.html` | Benzer kampanya ve projeler (TEMA, OGM, EFFIS) | Yusuf |
| `public/biz-kimiz.html` | Ekip ve projenin amacı | – |
| `public/site.css` | Alt sayfaların ortak görünümü | – |
| `public/muhtar.html` | Muhtarlar için yazdırılabilir günlük köy duyurusu | Yusuf |
| `public/kvkk.html` | Aydınlatma metni (köşeli parantezleri doldurun) | Yusuf |
| `src/kivilcim.js` | Köyler, koordinatlar, **risk eşikleri**, hava verisi, SMS | Selen / Emirhan |
| `src/mesajlar.js` | **SMS metinleri** | Yusuf |
| `src/index.js` | API adresleri (`/api/risk`, `/api/signup`, `/api/unsubscribe`, `/api/admin`) ve saatlik kontrol | – |
| `wrangler.toml` | Cloudflare ayarları (KV deposu, her saat başı çalışma) | – |

## Risk kuralları (Aralık 2026 kalibrasyonu, "C + %10 pay")
Rüzgâr olarak **saatlik rüzgâr hamlesi** kullanılır.
- **Kırmızı:** nem < %22 ve hamle > 40 km/s
- **Sarı:** sıcaklık > 29 °C, nem < %33 ve hamle > 36 km/s
- **Yeşil:** diğer tüm durumlar

Önerideki ilk kurallar (nem < %20 ve ortalama rüzgâr > 30; OGM 30-30-30) 2026 sezonunda hiç uyarı vermedi,
çünkü ortalama rüzgâr bölgede neredeyse hiç 30 km/s'yi geçmiyor. Yeni eşikler 2026 Haziran–Eylül verisiyle,
bir gün önceki tahmin kullanılarak test edildi: Bayır ve Yeşilüzümlü yangın günlerinin (29 Temmuz) ikisinde de
uyarı verdi, gerçekte riskli günlerin ~%66'sını yakaladı, sezonun ~%25'inde uyarı gitti.

SMS'teki zaman ifadesi riskin saatine göre değişir: "bugün", "bu gece" (21:00–06:00) ya da "yarın".
Gece riskinde eylem "Bugün yakmayın, yaktıysanız akşamdan önce tam söndürün" olur.

Hava verisi: Open-Meteo (ücretsiz, anahtar gerekmez). Kayıtlar Cloudflare D1 veritabanında saklanır; yalnızca telefon,
köy ve onay zamanı tutulur. Otomatik SMS yalnızca 07:00–20:00 arasında, aynı gün aynı köye bir kez gider
(risk Sarı'dan Kırmızı'ya çıkarsa yeniden gider).
