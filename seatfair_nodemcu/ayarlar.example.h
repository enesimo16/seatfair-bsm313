// ORNEK DOSYA: ayarlar.example.h -> ayarlar.h olarak kopyalayin ve degerleri doldurun (ayarlar.h git'e konmaz)
// SeatFair ayarlari: Wi-Fi, bulut anahtarlari ve pinler
#pragma once
#include <Arduino.h>

#define WLAN_SSID   "WIFI_ADI_VEYA_SIFRESI"
#define WLAN_PASS   "WIFI_ADI_VEYA_SIFRESI"

// ThingSpeak yazma anahtari
const char* THINGSPEAK_KEY = "THINGSPEAK_VEYA_TALKBACK_ANAHTARI";

// ThingSpeak TalkBack (uzaktan komut kuyrugu): BUZZER, BOSALT
const char* TALKBACK_ID  = "THINGSPEAK_VEYA_TALKBACK_ANAHTARI";
const char* TALKBACK_KEY = "THINGSPEAK_VEYA_TALKBACK_ANAHTARI";
// ThingSpeak alanlari: Field2 doluluk, Field3 basinc, Field4 masa durumu

// Telegram bildirimi icin doldurun, bos kalirsa bildirim gonderilmez
const char* TG_TOKEN = "";
const char* TG_CHAT  = "";

const char* DB   = "https://lab1-ba775-default-rtdb.firebaseio.com";
const char* MASA = "/seatfair/masa1";

const int SENSOR_PIN  = A0;
const int BUZZER_PIN  = D5;
const int LED_SARI    = D1;
const int LED_KIRMIZI = D2;
const int BUZZER_ACIK = HIGH;   // buzzer ters calisiyorsa LOW yap

// ThingSpeak MQTT (ThingSpeak > Devices > MQTT > Add a new device; kanal 3588724'e yayin izni).
// Uc alani doldurun; bos kalirsa veri HTTP ile gonderilir.
const char* TS_MQTT_ID   = "";      // Client ID
const char* TS_MQTT_USER = "";      // Username
const char* TS_MQTT_PASS = "";      // Password
const char* TS_KONU      = "channels/3588724/publish";
