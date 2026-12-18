# SeatFair – IoT Tabanlı Akıllı Kütüphane Oturma Yönetim Sistemi

Sakarya Üniversitesi · Bilgisayar Mühendisliği · **BSM313 Nesnelerin İnterneti ve Uygulamaları** dönem projesi
Hazırlayanlar: Enes YEL (B251210406), Hakan TOSUN (B231210018) · Dersin öğretim üyesi: Prof. Dr. Cüneyt BAYILMIŞ

> Bu bir ders projesidir ve **resmî bir üniversite sistemi değildir**.

SeatFair, kütüphanelerde kullanılmayan masaların eşyayla tutulması sorununu çözer. Sandalyedeki basınç sensörü masanın dolu olup olmadığını algılar; öğrenci masayı web arayüzünden ya da kartını okutarak ayırır, molaya çıkarsa süre başlar, süresinde dönmezse masa kendiliğinden boşalır.

![Mimari](rapor/sekiller/drawio_mimari.png)

## Özellikler

- Sandalye doluluğunun FSR402 ile algılanması; sarı (boş) ve kırmızı (dolu/mola/rezerve) LED ve buzzer
- Okul e-postasıyla doğrulanan hesap (Firebase Authentication), yönetici için aynı ekrandan giriş
- Oturum açma, mola, ayrılma, rezervasyon (7 güne kadar), erteleme, "masayı istiyorum" ve sıra
- Habersiz ayrılma ve gelmeme için otomatik ihlal, adalet puanı, kişiye özel duyuru
- **Masadaki RC522 kart okuyucu** ile kartla oturum açma/kapatma; kart seri numarası açık saklanmaz (HMAC özeti)
- İsteğe bağlı telefondan Web NFC ve QR kodla giriş
- Yönetici paneli: süre/eşik ayarları, buzzer, masayı boşaltma, istatistik
- ThingSpeak ile ölçüm grafiği ve TalkBack ile uzaktan komut; isteğe bağlı MQTT yayını
- Büyük veri örneği: PySpark/MapReduce (Colab defteri, yapay veri)

## Klasörler

| Klasör | İçerik |
|---|---|
| [`web/`](web) | Web arayüzü (HTML/CSS/JS) ve Cloudflare `_worker.js` |
| [`seatfair_nodemcu/`](seatfair_nodemcu) | Sandalye birimi kodu (NodeMCU + FSR402) |
| [`seatfair_kart/`](seatfair_kart) | Masa okuyucu kodu (NodeMCU + RC522) |
| [`buyuk_veri/`](buyuk_veri) | PySpark / MapReduce Colab defteri |
| [`rapor/`](rapor) | Dönem raporu (DOCX, PDF), çalışma kâğıdı, diyagramlar ve devre çizimleri |
| [`testler/`](testler) | Buzzer ve LED donanım test taslakları |

## Donanım ve bağlantılar

Sandalye birimi (NodeMCU ESP8266):

| Parça | Pin |
|---|---|
| FSR402 (10 kΩ ile gerilim bölücü) | A0 |
| Sarı LED / Kırmızı LED (dirençle) | D1 / D2 |
| Aktif buzzer | D5 |

Okuyucu birimi (ikinci NodeMCU + RC522, **yalnızca 3,3 V**):

| RC522 | NodeMCU |
|---|---|
| 3.3V | 3V3 |
| GND | GND |
| RST | D1 |
| SDA | D2 |
| SCK | D5 |
| MISO | D6 |
| MOSI | D7 |
| IRQ | bağlanmaz |

İki birim birbirine bağlanmaz; ikisi de aynı Firebase veritabanını kullanır.

![RC522 bağlantısı](rapor/sekiller/drawio_okuyucu.png)

## Kurulum

### 1. Firebase
1. Realtime Database oluşturun, **Authentication → E-posta/Şifre** sağlayıcısını açın.
2. `web/uygulama.js` içindeki `FB_ANAHTAR` (web API anahtarı) ve veritabanı adresini kendi projenizle değiştirin. Web API anahtarı gizli değildir; yetkiyi veritabanı kuralları verir.
3. Kurallar:

```json
{
  "rules": {
    ".read": true,
    "seatfair": {
      "uyeler": { "$no": { ".write": "auth != null && auth.token.email_verified == true && auth.token.email == $no.toLowerCase() + '@sakarya.edu.tr'" } },
      "kartlar": { "$kart": { ".write": "auth != null && auth.token.email_verified == true && (data.exists() ? auth.token.email == data.val().toLowerCase() + '@sakarya.edu.tr' && (!newData.exists() || newData.val() == data.val()) : auth.token.email == newData.val().toLowerCase() + '@sakarya.edu.tr')" } },
      "$diger": { ".write": true }
    },
    "$kok": { ".write": true }
  }
}
```

Hesap ve kart kayıtlarını yalnızca e-postası doğrulanmış sahibi yazabilir. Masa, rezervasyon ve olay kayıtları cihazlar kimliksiz yazdığı için açıktır (bkz. Sınırlılıklar).

### 2. Cloudflare Pages
`web/` klasörünü Pages projesine yükleyin (çıktı klasörü `web`, derleme komutu yok). Proje ayarlarında şu **ortam değişkenlerini** tanımlayın:

- `ADMIN_USER` (düz metin) ve `ADMIN_PASS` (gizli): yönetici girişi ve kart özet anahtarı için kullanılır, depoda tutulmaz.

Not: Mevcut yayın doğrudan yükleme (direct upload) ile yapılmıştır. GitHub deposundan otomatik yayın için Cloudflare'de **Git bağlantılı yeni bir Pages projesi** oluşturup `web` klasörünü ve aynı ortam değişkenlerini girmek gerekir; mevcut doğrudan yükleme projesi sonradan Git'e çevrilemez.

### 3. Donanım yazılımları
Arduino IDE veya `arduino-cli`, kart: **NodeMCU 1.0 (ESP-12E Module)** (`esp8266:esp8266:nodemcuv2`).

Kütüphaneler: ESP8266 çekirdeği, **MFRC522** (okuyucu), **Adafruit MQTT** (sandalye, isteğe bağlı MQTT).

Gizli dosyalar depoda yoktur; örnekten kopyalayın:

```
seatfair_nodemcu/ayarlar.example.h  ->  seatfair_nodemcu/ayarlar.h
seatfair_kart/wifi.example.h        ->  seatfair_kart/wifi.h
```

`ayarlar.h` içine Wi-Fi bilgisi, ThingSpeak yazma/TalkBack anahtarları (ve istenirse Telegram bot belirteci) yazılır. **Bu dosyaları asla paylaşmayın.**

### 4. ThingSpeak
Kanal alanları: Field2 doluluk, Field3 basınç, Field4 masa durum kodu. Uzaktan komut için TalkBack kuyruğu: `BUZZER`, `BOSALT`.

## Nasıl çalışır?

Üç parça (sandalye, okuyucu, web) birbirleriyle doğrudan değil, Firebase üzerinden haberleşir. Kartla giriş akışı:

![Kartla giriş](rapor/sekiller/drawio_kart.png)

1. Kart okutulur; okuyucu seri numarasını Cloudflare'deki `/api/kart-ozet` adresine yollar ve HMAC-SHA-256 özeti alır.
2. `kartlar/<özet>` kaydı varsa öğrenci bulunur; yoksa kart reddedilir (2 uzun bip).
3. Masa boşsa durum `bekliyor` yazılır; sandalye birimi bunu okur, LED ve onay bipi verir; oturulunca `dolu` olur.
4. Yeni kart yalnızca sitede doğrulanmış hesabın başlattığı 90 saniyelik tanımlama penceresinde eklenebilir.

Buzzer ses dili (aktif buzzer ton değiştirmez, anlam ritimden gelir): oturum açıldı = kısa+uzun · ayrıldı = uzun+kısa · masa istendi = 5 kısa · tanımsız kart = 2 uzun · ağ hatası = 1 çok uzun.

## Sandalye ve kart eşleştirme

Kart yalnızca kimliği bildirir; sandalyeyi o sandalyenin kendi basınç sensörü belirler. Okuyucu ve sandalye birimi birbirini aramaz: ikisi de kodda aynı masa kimliğine (`MASA = "/seatfair/masa1"`) yazar ve yalnızca o kayda erişir. Eşleştirme kurulumda sabittir (bir okuyucu, bir sandalye); kızılötesi ya da ek yakınlık sensörü kullanılmamıştır. RC522 menzili 2–3 cm olduğundan yandaki sandalye karışmaz. Başka sandalyeye oturulursa o sandalyenin sensörü oturumsuz oturma uyarısı verir, kartın açtığı kayıt ise süre dolunca "gelmedi" ile kapanır. Çok sandalyeli kullanım için her sandalyeye bir sensör kiti ve okuyucu ya da sayfadan sandalye seçip kartla onaylama gerekir (tasarım, uygulanmadı).

## Test durumu ve sınırlılıklar

Denenenler: sensör ve durum geçişleri, web oturum/rezervasyon/rol akışları, e-posta doğrulama, ThingSpeak veri akışı, RC522 ile kart okuma, Spark/MapReduce (yapay veri).

**Henüz denenmeyenler:** tanımsız kartın reddi, telefonla kart okuma, telefona kurulum ve bildirim, cihazda mola süresinin dolması, TalkBack komutları, MQTT yayını.

Bilinen sınırlılıklar:
- Tek sandalye ve tek okuyucu pilot olarak kurulmuştur; tek okuyucu birden çok sandalyeyi ayıramaz.
- FSR402 eşyayı insandan ayıramaz; gerçek üründe yük hücresi önerilir.
- Kart seri numarası kopyalanabilir ve kartın kuruma ait olduğunu göstermez; kimliği kart değil okul e-postası kanıtlar.
- Masa, rezervasyon ve olay kayıtları kimliksiz yazılabilir; ThingSpeak'e veri şifresiz HTTP ile gider; NodeMCU TLS sertifikasını doğrulamaz.
- Yoğunluk haritası ve büyük veri çıktıları simülasyon verisidir.

## Rapor ve çalışma kâğıdı

- [`rapor/SeatFair_Rapor.pdf`](rapor/SeatFair_Rapor.pdf) – dönem raporu
- [`rapor/SeatFair_Calisma_Kagidi.pdf`](rapor/SeatFair_Calisma_Kagidi.pdf) – "neyi neden kullandık" soru-cevap ve kod anlatımı
- [`rapor/SeatFair_Teknik_Sorular.pdf`](rapor/SeatFair_Teknik_Sorular.pdf) – buzzer, basınç sensörü, RFID, web ve veri saklama soru-cevap

## Kaynaklar (kısa)

Atzori vd. (2010), Al-Fuqaha vd. (2015), Gubbi vd. (2013), Finkenzeller (2010), Bellare vd. (1996), Fielding (2000), Hunkeler vd. (2008), Dean ve Ghemawat (2008), Zaharia vd. (2016). Tam liste raporda.
