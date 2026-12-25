const int ledPin = 3;
const int buttonPin = 4;

bool isOn = false;
bool lastButtonState = LOW;
unsigned long lastPressTime = 0;
const unsigned long debounceDelay = 200;

int step = 0;
unsigned long lastUpdate = 0;
const int fadeInterval = 8;

void setup() {
  Serial.begin(9600);
  pinMode(ledPin, OUTPUT);
  pinMode(buttonPin, INPUT);
}

void loop() {
  bool currentButtonState = digitalRead(buttonPin);

  if (currentButtonState == HIGH && lastButtonState == LOW) {
    if (millis() - lastPressTime > debounceDelay) {
      isOn = !isOn;
      lastPressTime = millis();
      Serial.println(isOn ? "ON" : "OFF");

      if (isOn && step < 25) {
        step = 25;
      }
    }
  }
  lastButtonState = currentButtonState;

  if (millis() - lastUpdate >= fadeInterval) {
    lastUpdate = millis();

    if (isOn && step < 255) {
      step++;
      int pwm = ((long)step * step) / 255;
      analogWrite(ledPin, pwm);
    } else if (!isOn && step > 0) {
      step--;
      int pwm = ((long)step * step) / 255;
      analogWrite(ledPin, pwm);
    }
  }
}
