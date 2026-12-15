const int BUZZER_PIN = D5;

void setup() {
  Serial.begin(115200);
  pinMode(BUZZER_PIN, OUTPUT);
}

void loop() {
  Serial.println("1) HIGH");
  digitalWrite(BUZZER_PIN, HIGH);
  delay(2000);

  Serial.println("2) LOW");
  digitalWrite(BUZZER_PIN, LOW);
  delay(2000);

  Serial.println("3) TON");
  tone(BUZZER_PIN, 2000);
  delay(2000);
  noTone(BUZZER_PIN);
  delay(1000);
}
