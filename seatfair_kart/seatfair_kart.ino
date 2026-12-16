/*
  SeatFair - 2. NodeMCU (ESP8266): masadaki kart okuyucu (RC522)

  RC522        NodeMCU
  3.3V    ->   3V3   (5V'a TAKMAYIN, kart okuyucu bozulur)
  GND     ->   GND
  RST     ->   D1
  SDA     ->   D2
  SCK     ->   D5
  MOSI    ->   D7
  MISO    ->   D6
  IRQ          bos

  Buzzer (varsa): VCC -> 3V3, GND -> GND, I/O -> D0
  Kart okununca NodeMCU uzerindeki mavi isik yanar.

  Kart okutulunca (masa birimi ve web ile ayni kurallar):
    masa bos            -> oturum acilir        (kisa + uzun bip)
    kendi masasinda     -> masadan ayrilir      (uzun + kisa bip)
    baskasinin masasi   -> masa istenir         (3 kisa bip, hizli)
    mola / bekliyor     -> bir sey degismez     (1 cok kisa bip)
    tanimsiz kart/hata  -> 2 uzun bip
*/
#include <ESP8266WiFi.h>
#include <ESP8266HTTPClient.h>
#include <WiFiClientSecure.h>
#include <SPI.h>
#include <MFRC522.h>
#include <time.h>

#include "wifi.h"

const char* DB    = "https://lab1-ba775-default-rtdb.firebaseio.com";
const char* SITE  = "https://seatfair.enesyel502.workers.dev";
const char* MASA  = "/seatfair/masa1";

const int RST_PIN = D1;
const int SS_PIN  = D2;
const int BUZZER  = D0;

MFRC522 rfid(SS_PIN, RST_PIN);
WiFiClientSecure tls;
HTTPClient https;

String sonUid = "", sonOzet = "";       // ayni kart icin siteye tekrar sorma
unsigned long sonOkuma = 0, sonNabiz = 0;
bool hata = false;                      // son islemde internet hatasi oldu mu

// ---------- geri bildirim ----------
void bip(int ms) {
  digitalWrite(BUZZER, HIGH);
  digitalWrite(LED_BUILTIN, LOW);
  delay(ms);
  digitalWrite(BUZZER, LOW);
  digitalWrite(LED_BUILTIN, HIGH);
}
// ---- ses dili: aktif buzzer ton degistiremez, anlam RITIMDEN gelir (sandalye kartiyla ayni dil) ----
void sesDesen(const int* d, int n) {
  // kisa vuruslar buzzer'da zayif duyulur: acik sureler 2 kat, en az 200 ms
  for (int i = 0; i < n; i += 2) { bip(max(d[i] * 2, 200)); if (i + 1 < n) delay(d[i + 1] + 60); }
}
void sesHazir()     { const int d[] = {80, 60, 80, 60, 250};     sesDesen(d, 5); }  // acilis tamam
void sesOnay()      { const int d[] = {100, 80, 300};            sesDesen(d, 3); }  // oturum acildi
void sesAyrilma()   { const int d[] = {300, 80, 100};            sesDesen(d, 3); }  // masadan ayrildi
void sesIstek()     { const int d[] = {100, 100, 100, 100, 100}; sesDesen(d, 5); }  // masa istendi
void sesBilgi()     { const int d[] = {60};                      sesDesen(d, 1); }  // bir sey degismedi
void sesTanimlandi(){ const int d[] = {60, 60, 60, 60, 400};     sesDesen(d, 5); }  // kart tanimlamaya iletildi
void sesRed()       { const int d[] = {500, 150, 500};           sesDesen(d, 3); }  // tanimsiz kart / hesap yok
void sesAgHatasi()  { const int d[] = {900};                     sesDesen(d, 1); }  // internet / site hatasi

// ---------- basit JSON okuyucular ----------
String jsonMetin(const String& j, const String& anahtar) {
  int i = j.indexOf("\"" + anahtar + "\":\"");
  if (i < 0) return "";
  i += anahtar.length() + 4;
  return j.substring(i, j.indexOf('"', i));
}
float jsonSayi(const String& j, const String& anahtar, float varsayilan) {
  int i = j.indexOf("\"" + anahtar + "\":");
  if (i < 0) return varsayilan;
  return j.substring(i + anahtar.length() + 3).toFloat();
}

// ---------- Firebase ----------
String fbGet(const String& yol) {
  https.begin(tls, String(DB) + yol + ".json");
  int kod = https.GET();
  String cevap = (kod == 200) ? https.getString() : "";
  https.end();
  if (kod != 200) { hata = true; Serial.printf("Firebase okuma hatasi: %d\n", kod); }
  return cevap;
}
void fbYaz(const char* yontem, const String& yol, const String& govde) {
  https.begin(tls, String(DB) + yol + ".json");
  https.addHeader("Content-Type", "application/json");
  int kod = https.sendRequest(yontem, govde);
  if (kod > 0) https.getString();
  https.end();
  if (kod != 200) { hata = true; Serial.printf("Firebase yazma hatasi: %d\n", kod); }
}
void kayitEkle(const String& olay, const String& kim) {
  fbYaz("POST", "/seatfair_kayit",
        "{\"olay\":\"" + olay + "\",\"kim\":\"" + kim + "\",\"zaman\":{\".sv\":\"timestamp\"}}");
}

// Kart numarasi acik saklanmaz: ozetini sitenin sunucusu uretir
String kartOzeti(const String& uid) {
  if (uid == sonUid && sonOzet.length()) return sonOzet;
  https.end();
  tls.stop();                                   // bellek: ayni anda tek guvenli baglanti
  WiFiClientSecure site;
  site.setInsecure();
  HTTPClient http;
  http.begin(site, String(SITE) + "/api/kart-ozet");
  http.addHeader("Content-Type", "application/json");
  int kod = http.POST("{\"uid\":\"" + uid + "\"}");
  String ozet = kod == 200 ? jsonMetin(http.getString(), "ozet") : String("");
  http.end();
  if (ozet.length() == 0) { hata = true; Serial.printf("Kart ozeti alinamadi: %d\n", kod); return ""; }
  sonUid = uid;
  sonOzet = ozet;
  return ozet;
}

void kartIsle(const String& uid) {
  hata = false;
  String ozet = kartOzeti(uid);
  if (ozet.length() == 0) { sesAgHatasi(); return; }

  String no = fbGet("/seatfair/kartlar/" + ozet);       // "B251210406" ya da null
  if (hata) { sesAgHatasi(); return; }
  no.replace("\"", "");
  long simdi = time(nullptr);

  if (no.length() == 0 || no == "null") {
    // web'de "Masadaki okuyucuyla tanimla" denmisse bu kart o ogrenciye verilir
    String b = fbGet("/seatfair/bekleyen");
    int i = b.indexOf("\"zaman\":");
    long istekZamani = i < 0 ? 0 : (long)(atof(b.c_str() + i + 8) / 1000.0);
    if (istekZamani > 0 && simdi - istekZamani < 90) {
      fbYaz("PATCH", "/seatfair/bekleyen", "{\"ozet\":\"" + ozet + "\"}");
      Serial.println("Kart tanimlama icin siteye iletildi");
      sesTanimlandi();
    } else {
      Serial.println("Bu kart tanimli degil. Sitede: Masaya Giris > Masadaki okuyucuyla tanimla");
      sesRed();
    }
    return;
  }

  String uye = fbGet("/seatfair/uyeler/" + no);
  String ad = jsonMetin(uye, "ad");
  if (ad.length() == 0) { Serial.println("Hesap bulunamadi"); sesRed(); return; }
  String kim = ad + " (" + no.substring(no.length() - 3) + ")";

  String masa = fbGet(MASA);
  if (hata || masa.length() == 0) { sesAgHatasi(); return; }
  String durum = jsonMetin(masa, "durum");
  if (durum.length() == 0) durum = "bos";

  if (durum == "bos") {
    String ayar = fbGet("/seatfair/ayar");
    float sure = jsonSayi(ayar, "oturmaSure", 5);
    int hak = jsonSayi(ayar, "molaHakki", 3);
    fbYaz("PATCH", MASA,
          "{\"durum\":\"bekliyor\",\"kullanici\":\"" + kim + "\",\"talep\":false,\"kalkti\":false,"
          "\"rezId\":\"\",\"rezBit\":0,\"bitis\":" + String(simdi + (long)(sure * 60)) +
          ",\"molaHakki\":" + String(hak) + "}");
    if (hata) { sesAgHatasi(); return; }
    kayitEkle("oturum_basladi", kim);
    Serial.println("Oturum acildi");
    sesOnay();
  } else if (jsonMetin(masa, "kullanici") != kim) {
    fbYaz("PATCH", MASA, "{\"talep\":true}");
    kayitEkle("talep", kim);
    Serial.println("Masa dolu, istek iletildi");
    sesIstek();
  } else if (durum == "dolu") {
    String rezId = jsonMetin(masa, "rezId");
    if (rezId.length()) fbYaz("DELETE", "/seatfair/rez/" + rezId, "");
    fbYaz("PATCH", MASA,
          "{\"durum\":\"bos\",\"kullanici\":\"\",\"talep\":false,\"bitis\":0,"
          "\"kalkti\":false,\"rezId\":\"\",\"rezBit\":0}");
    if (hata) { sesAgHatasi(); return; }
    kayitEkle("ayrildi", kim);
    Serial.println("Masadan ayrildi");
    sesAyrilma();
  } else {
    Serial.println("Masa sizde, sandalyeye oturun");
    sesBilgi();
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(BUZZER, OUTPUT);
  digitalWrite(BUZZER, LOW);
  pinMode(LED_BUILTIN, OUTPUT);
  digitalWrite(LED_BUILTIN, HIGH);

  SPI.begin();
  rfid.PCD_Init();
  delay(50);
  byte surum = rfid.PCD_ReadRegister(MFRC522::VersionReg);
  Serial.printf("\nRC522 surumu: 0x%02X %s\n", surum,
                (surum == 0x00 || surum == 0xFF) ? "-> OKUYUCU BULUNAMADI, kablolari kontrol edin" : "(okuyucu tamam)");

  WiFi.begin(WLAN_SSID, WLAN_PASS);
  Serial.print("WiFi baglaniyor");
  while (WiFi.status() != WL_CONNECTED) { delay(500); Serial.print("."); }
  Serial.println(" tamam");
  configTime(0, 0, "pool.ntp.org", "time.google.com");
  while (time(nullptr) < 1600000000) delay(500);

  tls.setInsecure();                    // ders projesi: sertifika dogrulamasi kapali
  tls.setBufferSizes(1024, 512);
  https.setReuse(true);
  Serial.println("Hazir: karti okutun");
  sesHazir();
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) { delay(500); return; }

  // web sayfasi okuyucunun bagli oldugunu gorsun
  if (sonNabiz == 0 || millis() - sonNabiz > 30000UL) {
    sonNabiz = millis();
    fbYaz("PATCH", "/seatfair/okuyucu", "{\"zaman\":{\".sv\":\"timestamp\"}}");
  }

  if (!rfid.PICC_IsNewCardPresent() || !rfid.PICC_ReadCardSerial()) { delay(50); return; }

  String uid = "";
  for (byte i = 0; i < rfid.uid.size; i++) {
    if (rfid.uid.uidByte[i] < 0x10) uid += "0";
    uid += String(rfid.uid.uidByte[i], HEX);
  }
  rfid.PICC_HaltA();

  if (uid == sonUid && millis() - sonOkuma < 4000) return;   // ayni karti art arda isleme
  Serial.println("Kart okundu");
  digitalWrite(LED_BUILTIN, LOW);
  kartIsle(uid);
  digitalWrite(LED_BUILTIN, HIGH);
  sonOkuma = millis();
}
