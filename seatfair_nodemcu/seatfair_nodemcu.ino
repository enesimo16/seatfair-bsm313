/*
  SeatFair - NodeMCU (ESP8266) masa birimi
  Sensor      : FSR402 + 10k direnc -> A0
  Buzzer      : D5
  Sari LED    : D1   (masa bos)
  Kirmizi LED : D2   (masa dolu / molada / rezerve)

  Durumlar: bos, bekliyor (oturmasi bekleniyor), dolu, mola, bekleme (habersiz kalkti)
*/
#include <ESP8266WiFi.h>
#include <ESP8266HTTPClient.h>
#include <WiFiClientSecure.h>
#include <time.h>
#include <Adafruit_MQTT.h>
#include <Adafruit_MQTT_Client.h>

#include "ayarlar.h"

// yonetici ayarlari (web panelinden degisir)
int   esik = 300;               // bu degerin ustu = oturuyor
float beklemeSure = 3;          // dk, habersiz kalkinca
float rezTolerans = 2;          // dk, rezervasyonda gec kalma hakki
int   molaHakki = 3;

String durum = "bos";
String kullanici = "";
String rezId = "";
long   bitis = 0;               // gecerli surenin bitis zamani (epoch sn)
long   rezBit = 0;              // rezervasyonun bitis zamani
bool   kalkti = false;          // moladayken sandalyeden kalkti mi

bool   oturuyor = false;
int    basinc = 0;
bool   oncekiTalep = false;
bool   sonUyariVerildi = false;
unsigned long sonUst = 0;
unsigned long sonSenk = 0, sonAyar = 0, sonThingSpeak = 0, sonKomut = 0;
unsigned long izinsizBaslangic = 0, sonIzinsizBip = 0;
bool   izinsizKaydedildi = false;

WiFiClientSecure tls;
HTTPClient https;               // tek baglanti acik tutulur (her istekte yeniden el sikisma yok)

// ---------- donanim ----------
void ledGuncelle() {
  digitalWrite(LED_SARI,    durum == "bos" ? HIGH : LOW);
  digitalWrite(LED_KIRMIZI, durum == "bos" ? LOW : HIGH);
}
void bip(int ms) {
  digitalWrite(BUZZER_PIN, BUZZER_ACIK);
  delay(ms);
  digitalWrite(BUZZER_PIN, !BUZZER_ACIK);
}
// ---- ses dili: aktif buzzer ton degistiremez, bu yuzden anlam RITIMDEN gelir ----
// desen: {acik_ms, kapali_ms, acik_ms, ...}
void sesDesen(const int* d, int n) {
  // kisa vuruslar buzzer'da zayif duyulur: acik sureler 2 kat, en az 200 ms
  for (int i = 0; i < n; i += 2) { bip(max(d[i] * 2, 200)); if (i + 1 < n) delay(d[i + 1] + 60); }
}
void sesHazir()     { const int d[] = {80, 60, 80, 60, 250};           sesDesen(d, 5); }  // acilis tamam
void sesOnay()      { const int d[] = {100, 80, 300};                  sesDesen(d, 3); }  // oturum / rezervasyon basladi
void sesUyari()     { const int d[] = {150, 150, 150};                 sesDesen(d, 3); }  // oturumsuz oturma
void sesSonUyari()  { const int d[] = {120, 100, 120, 100, 120};       sesDesen(d, 5); }  // son 1 dk / 30 sn
void sesHabersiz()  { const int d[] = {300, 100, 300};                 sesDesen(d, 3); }  // habersiz ayrildin
void sesIstek()     { const int d[] = {100, 100, 100, 100, 100};       sesDesen(d, 5); }  // baskasi masayi istiyor
void sesBitis()     { const int d[] = {500, 100, 250, 100, 120};       sesDesen(d, 5); }  // masa bosaldi
void sesCagri()     { const int d[] = {250, 150, 250, 150, 250, 150, 250}; sesDesen(d, 7); }  // yonetici cagrisi

// oturuyor : baski gorulunce hemen true, 30 sn hic baski yoksa false (habersiz kalkma icin)
// baskiVar : son 3 sn icinde baski var mi (oturdu / geri dondu kararlari icin)
// sensor dongude ve her internet isteginden once/sonra okunur
int tepe = 0;          // son rapordan beri gorulen en yuksek deger

bool baskiVar() { return sonUst != 0 && millis() - sonUst < 3000; }

void sensorOku() {
  int deger = analogRead(SENSOR_PIN);
  if (deger > tepe) tepe = deger;
  if (deger > esik) {
    sonUst = millis();
    oturuyor = true;
  } else if (millis() - sonUst >= 30000) {
    oturuyor = false;
  }
}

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
  i += anahtar.length() + 3;
  return j.substring(i).toFloat();
}
long jsonTam(const String& j, const String& anahtar) {
  int i = j.indexOf("\"" + anahtar + "\":");
  if (i < 0) return 0;
  i += anahtar.length() + 3;
  return j.substring(i).toInt();
}
bool jsonDogru(const String& j, const String& anahtar) {
  return j.indexOf("\"" + anahtar + "\":true") >= 0;
}

// ---------- Firebase ----------
String fbGet(const String& yol) {
  sensorOku();
  https.begin(tls, String(DB) + yol + ".json");
  int kod = https.GET();
  String cevap = (kod == 200) ? https.getString() : "";
  https.end();
  sensorOku();
  return cevap;
}
void fbYaz(const char* yontem, const String& yol, const String& govde) {
  https.begin(tls, String(DB) + yol + ".json");
  https.addHeader("Content-Type", "application/json");
  int kod = https.sendRequest(yontem, govde);
  if (kod > 0) https.getString();      // cevabi bosalt ki baglanti tekrar kullanilsin
  https.end();
  if (kod != 200) Serial.printf("Firebase %s hata: %d\n", yontem, kod);
  sensorOku();
}
// kullaniciya ozel duyuru (web sayfasinda ilgili ogrenciye gorunur)
void duyuruYaz(const String& kim, const String& baslik, const String& metin, const char* seviye) {
  if (kim.length() == 0) return;
  fbYaz("POST", "/seatfair/duyurular",
        "{\"baslik\":\"" + baslik + "\",\"metin\":\"" + metin + "\",\"hedef\":\"" + kim +
        "\",\"seviye\":\"" + seviye + "\",\"zaman\":{\".sv\":\"timestamp\"}}");
}
void olayDuyurusu(const String& olay, const String& kim) {
  if (olay == "habersiz_ayrildi")
    duyuruYaz(kim, "Habersiz ayrılma", "Mola vermeden masadan kalktınız. Süre bitmeden dönmezseniz masa boşaltılır. Bu bir ihlal olarak kaydedildi.", "ceza");
  else if (olay == "gelmedi")
    duyuruYaz(kim, "Masaya oturulmadı", "Süre içinde masaya oturmadığınız için oturum veya rezervasyon iptal edildi. Bu bir ihlal olarak kaydedildi.", "ceza");
  else if (olay == "sure_doldu")
    duyuruYaz(kim, "Süre doldu", "Mola veya bekleme süreniz dolduğu için masa boşaltıldı.", "uyari");
}
void kayitEkle(const String& olay, const String& kim) {
  fbYaz("POST", "/seatfair_kayit",
        "{\"olay\":\"" + olay + "\",\"kim\":\"" + kim +
        "\",\"zaman\":{\".sv\":\"timestamp\"}}");
  olayDuyurusu(olay, kim);
}

// ---------- Telegram ----------
void bildirim(const String& metin) {
  if (strlen(TG_TOKEN) == 0 || strlen(TG_CHAT) == 0) return;
  tls.stop();
  WiFiClientSecure tg;
  tg.setInsecure();
  HTTPClient http;
  http.begin(tg, String("https://api.telegram.org/bot") + TG_TOKEN + "/sendMessage");
  http.addHeader("Content-Type", "application/json");
  int kod = http.POST("{\"chat_id\":\"" + String(TG_CHAT) + "\",\"text\":\"" + metin + "\"}");
  http.end();
  Serial.printf("Telegram: %d\n", kod);
}

// ---------- ThingSpeak ----------
// ayarlar.h'de MQTT bilgileri doluysa MQTT ile, bossa HTTP ile gonderir
bool mqttGonder(const String& veri) {
  if (strlen(TS_MQTT_ID) == 0) return false;
  WiFiClient duz;
  Adafruit_MQTT_Client mqtt(&duz, "mqtt3.thingspeak.com", 1883, TS_MQTT_ID, TS_MQTT_USER, TS_MQTT_PASS);
  int8_t sonuc = mqtt.connect();
  if (sonuc != 0) { Serial.printf("MQTT baglanamadi: %d\n", sonuc); return false; }
  bool tamam = mqtt.publish(TS_KONU, veri.c_str());
  mqtt.disconnect();
  Serial.printf("ThingSpeak (MQTT): %s\n", tamam ? "gonderildi" : "gonderilemedi");
  return tamam;
}
void thingSpeakGonder() {
  int durumKodu = durum == "bekliyor" ? 1 : durum == "dolu" ? 2 : durum == "mola" ? 3 : durum == "bekleme" ? 4 : 0;
  String veri = String("field2=") + (oturuyor ? "1" : "0") + "&field3=" + String(basinc) +
                "&field4=" + String(durumKodu);
  if (mqttGonder(veri)) return;
  WiFiClient duz;
  HTTPClient http;
  http.begin(duz, String("http://api.thingspeak.com/update?api_key=") + THINGSPEAK_KEY + "&" + veri);
  int kod = http.GET();
  http.end();
  Serial.printf("ThingSpeak (HTTP): %d\n", kod);
}

// ThingSpeak TalkBack: kuyruktaki komutu al ve uygula (BUZZER / BOSALT)
void talkbackKontrol() {
  WiFiClient duz;
  HTTPClient http;
  http.begin(duz, String("http://api.thingspeak.com/talkbacks/") + TALKBACK_ID + "/commands/execute");
  http.addHeader("Content-Type", "application/x-www-form-urlencoded");
  int kod = http.POST(String("api_key=") + TALKBACK_KEY);
  String komut = kod == 200 ? http.getString() : String("");
  http.end();
  komut.trim();
  komut.toUpperCase();
  if (komut == "BUZZER") {
    sesCagri();
  } else if (komut == "BOSALT" && durum != "bos") {
    masayiBosalt("ayrildi");
    sesBitis();
  }
  if (komut.length()) Serial.println("TalkBack komutu: " + komut);
}

// ---------- durum gecisleri ----------
void masayiBosalt(const String& olay) {
  kayitEkle(olay, kullanici);
  if (rezId.length()) fbYaz("DELETE", "/seatfair/rez/" + rezId, "");
  durum = "bos"; kullanici = ""; rezId = ""; rezBit = 0; bitis = 0; kalkti = false;
  ledGuncelle();
  fbYaz("PATCH", MASA,
        "{\"durum\":\"bos\",\"kullanici\":\"\",\"talep\":false,\"bitis\":0,"
        "\"kalkti\":false,\"rezId\":\"\",\"rezBit\":0}");
  Serial.println("Masa bosaldi: " + olay);
}
void doluYap(const String& olay) {
  durum = "dolu"; bitis = 0; kalkti = false;
  ledGuncelle();
  fbYaz("PATCH", MASA, "{\"durum\":\"dolu\",\"bitis\":0,\"kalkti\":false}");
  kayitEkle(olay, kullanici);
  Serial.println("Dolu: " + olay);
}

// ---------- rezervasyonlar ----------
void rezervasyonKontrol(long simdi) {
  String liste = fbGet("/seatfair/rez");
  if (liste.length() < 5) return;              // "null"
  int i = 1;
  while (true) {
    int ac = liste.indexOf('{', i);
    if (ac < 0) break;
    int kapa = liste.indexOf('}', ac);
    if (kapa < 0) break;
    int t2 = liste.lastIndexOf('"', ac);
    int t1 = liste.lastIndexOf('"', t2 - 1);
    String id = liste.substring(t1 + 1, t2);
    String r = liste.substring(ac, kapa + 1);
    i = kapa + 1;

    long bas = jsonTam(r, "bas");
    long bit = jsonTam(r, "bit");
    bool aktif = jsonDogru(r, "aktif");
    String kim = jsonMetin(r, "kim");
    long sonGiris = bas + (long)(rezTolerans * 60);

    if (simdi >= bit || (!aktif && simdi >= sonGiris)) {
      if (id != rezId) {
        fbYaz("DELETE", "/seatfair/rez/" + id, "");
        if (!aktif) kayitEkle("gelmedi", kim);
      }
    } else if (!aktif && simdi >= bas) {       // rezervasyon saati geldi
      durum = "bekliyor"; kullanici = kim; rezId = id; rezBit = bit; bitis = sonGiris;
      sonUyariVerildi = false;
      ledGuncelle();
      fbYaz("PATCH", MASA,
            "{\"durum\":\"bekliyor\",\"kullanici\":\"" + kim + "\",\"talep\":false,\"kalkti\":false,"
            "\"bitis\":" + String(sonGiris) + ",\"rezId\":\"" + id + "\",\"rezBit\":" + String(bit) +
            ",\"molaHakki\":" + String(molaHakki) + "}");
      fbYaz("PATCH", "/seatfair/rez/" + id, "{\"aktif\":true}");
      kayitEkle("rez_basladi", kim);
      sesOnay();
      bildirim("SeatFair: Rezervasyon saatin geldi, hemen otur.");
    }
  }
}

// bos masada oturum acmadan oturan (ya da esya koyan) icin uyari
void izinsizKontrol() {
  if (durum != "bos" || !baskiVar()) {
    izinsizBaslangic = 0;
    izinsizKaydedildi = false;
    return;
  }
  unsigned long simdi = millis();
  if (izinsizBaslangic == 0) izinsizBaslangic = simdi;
  if (simdi - izinsizBaslangic > 15000UL && simdi - sonIzinsizBip > 10000UL) {
    sonIzinsizBip = simdi;
    sesUyari();
    if (!izinsizKaydedildi) {
      izinsizKaydedildi = true;
      kayitEkle("izinsiz_oturma", "");
    }
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(BUZZER_PIN, OUTPUT);
  digitalWrite(BUZZER_PIN, !BUZZER_ACIK);
  pinMode(LED_SARI, OUTPUT);
  pinMode(LED_KIRMIZI, OUTPUT);

  // acilis testi: iki LED yanar, kisa bip
  digitalWrite(LED_SARI, HIGH);
  digitalWrite(LED_KIRMIZI, HIGH);
  sesHazir();

  WiFi.begin(WLAN_SSID, WLAN_PASS);
  Serial.print("WiFi baglaniyor");
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.println();
  Serial.print("Baglandi, IP: ");
  Serial.println(WiFi.localIP());

  configTime(0, 0, "pool.ntp.org", "time.google.com");
  Serial.print("Saat aliniyor");
  while (time(nullptr) < 1600000000) {
    delay(500);
    Serial.print(".");
  }
  Serial.println(" tamam");

  tls.setInsecure();            // ders projesi: sertifika dogrulamasi kapali
  tls.setBufferSizes(1024, 512);
  https.setReuse(true);
  ledGuncelle();
}

void loop() {
  sensorOku();
  izinsizKontrol();
  delay(50);
  if (millis() - sonSenk < 1500) return;
  sonSenk = millis();
  long simdi = time(nullptr);

  // 1) ayarlar (10 sn'de bir)
  if (sonAyar == 0 || millis() - sonAyar > 10000UL) {
    sonAyar = millis();
    String a = fbGet("/seatfair/ayar");
    esik        = jsonSayi(a, "esik", esik);
    beklemeSure = jsonSayi(a, "beklemeSure", beklemeSure);
    rezTolerans = jsonSayi(a, "rezTolerans", rezTolerans);
    molaHakki   = jsonSayi(a, "molaHakki", molaHakki);
  }

  // 2) masanin buluttaki hali
  String veri = fbGet(MASA);
  if (veri.length() == 0) { Serial.println("Firebase okunamadi"); return; }
  String onceki = durum;
  String uzak = jsonMetin(veri, "durum");
  if (uzak.length()) durum = uzak;
  kullanici = jsonMetin(veri, "kullanici");
  rezId     = jsonMetin(veri, "rezId");
  rezBit    = jsonTam(veri, "rezBit");
  bitis     = jsonTam(veri, "bitis");
  kalkti    = jsonDogru(veri, "kalkti");
  if (durum != onceki) {
    sonUyariVerildi = false;
    if (onceki == "bos" && durum == "bekliyor") sesOnay();   // oturum onayi
  }
  ledGuncelle();

  // 3) rezervasyon saati geldi mi
  rezervasyonKontrol(simdi);

  // 4) kurallar
  if (durum != "bos" && rezBit > 0 && simdi >= rezBit) {
    masayiBosalt("rez_bitti");
    sesBitis();
  } else if (durum == "bekliyor") {
    if (baskiVar()) doluYap("oturdu");
    else if (bitis > 0 && simdi >= bitis) {
      masayiBosalt("gelmedi");
      sesBitis();
    } else if (!sonUyariVerildi && bitis - simdi <= 60) {
      sonUyariVerildi = true;
      sesSonUyari();
      bildirim("SeatFair: Oturman icin son 1 dakika.");
    }
  } else if (durum == "dolu" && !oturuyor) {
    durum = "bekleme";
    bitis = simdi + (long)(beklemeSure * 60);
    sonUyariVerildi = false;
    fbYaz("PATCH", MASA, "{\"durum\":\"bekleme\",\"bitis\":" + String(bitis) + "}");
    kayitEkle("habersiz_ayrildi", kullanici);
    sesHabersiz();
    bildirim("SeatFair: Masadan haber vermeden ayrildin. Geri don ya da molaya al.");
  } else if (durum == "bekleme") {
    if (baskiVar()) doluYap("geri_dondu");
    else if (simdi >= bitis) { masayiBosalt("sure_doldu"); sesBitis(); }
  } else if (durum == "mola") {
    if (!kalkti && millis() - sonUst >= 5000) {
      kalkti = true;
      fbYaz("PATCH", MASA, "{\"kalkti\":true}");
    }
    if (kalkti && baskiVar()) doluYap("geri_dondu");
    else if (simdi >= bitis) {
      bildirim("SeatFair: Mola suresi doldu, masa bosaltildi.");
      masayiBosalt("sure_doldu");
      sesBitis();
    } else if (!sonUyariVerildi && bitis - simdi <= 30) {
      sonUyariVerildi = true;
      sesSonUyari();
      bildirim("SeatFair: Molanin bitmesine 30 saniye kaldi.");
    }
  }

  // 5) baska ogrenci masayi istiyor mu
  bool talep = jsonDogru(veri, "talep") && durum != "bos";
  if (talep && !oncekiTalep) {
    sesIstek();
    bildirim("SeatFair: Baska bir ogrenci Masa 1'i kullanmak istiyor.");
  }
  oncekiTalep = talep;

  // 6) yonetici buzzer komutu
  if (jsonDogru(veri, "buzzer")) {
    sesCagri();
    fbYaz("PATCH", MASA, "{\"buzzer\":false}");
  }

  // 7) canli bilgiler
  basinc = tepe;
  tepe = 0;
  fbYaz("PATCH", MASA,
        "{\"oturuyor\":" + String(oturuyor ? "true" : "false") +
        ",\"basinc\":" + String(basinc) +
        ",\"nabiz\":" + String(millis() / 1000) + "}");

  // 8) ThingSpeak: 15 sn'de bir uzaktan komut, 30 sn'de bir olcum
  if (millis() - sonKomut > 15000UL) {
    sonKomut = millis();
    talkbackKontrol();
  }
  if (millis() - sonThingSpeak > 30000UL) {
    sonThingSpeak = millis();
    thingSpeakGonder();
  }

  Serial.printf("basinc=%d oturuyor=%d durum=%s kalan=%lds\n",
                basinc, oturuyor, durum.c_str(),
                bitis > simdi ? bitis - simdi : 0L);
}
