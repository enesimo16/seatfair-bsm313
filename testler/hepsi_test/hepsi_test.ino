const int SENSOR_PIN  = A0;
const int BUZZER_PIN  = D5;
const int LED_YESIL   = D1;   // sende sari olan
const int LED_KIRMIZI = D2;

void sensorIzle(unsigned long sure) {
  unsigned long basla = millis();
  while (millis() - basla < sure) {
    Serial.print("   basinc = ");
    Serial.println(analogRead(SENSOR_PIN));
    delay(250);
  }
}

void ses(int frekans) {
  Serial.print("TON ");
  Serial.println(frekans);
  tone(BUZZER_PIN, frekans);
  delay(1500);
  noTone(BUZZER_PIN);
  digitalWrite(BUZZER_PIN, LOW);
  delay(500);
}

void setup() {
  Serial.begin(115200);
  pinMode(BUZZER_PIN, OUTPUT);
  pinMode(LED_YESIL, OUTPUT);
  pinMode(LED_KIRMIZI, OUTPUT);
  digitalWrite(BUZZER_PIN, LOW);

  // iki LED surekli yanik
  digitalWrite(LED_YESIL, HIGH);
  digitalWrite(LED_KIRMIZI, HIGH);
}

void loop() {
  Serial.println("BUZZER HIGH (duz ses)");
  digitalWrite(BUZZER_PIN, HIGH);
  delay(1500);
  digitalWrite(BUZZER_PIN, LOW);
  delay(500);

  ses(500);
  ses(1500);
  ses(3000);

  Serial.println("SENSOR: bastir ve birak");
  sensorIzle(6000);
}
