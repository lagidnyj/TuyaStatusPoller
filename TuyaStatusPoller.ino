#include <WiFi.h>

#include "TuyaPoller.h"
#include "secrets.h"

namespace {

constexpr uint32_t kPollIntervalMs = 30000;
constexpr uint32_t kWifiRetryIntervalMs = 5000;
constexpr wifi_power_t kWifiTxPower = WIFI_POWER_11dBm;
constexpr uint8_t kStatusLedPin = 15;
constexpr uint8_t kStatusLedOnLevel = HIGH;
constexpr uint8_t kStatusLedOffLevel = LOW;
constexpr uint32_t kStatusLedHeartbeatPeriodMs = 2000;
constexpr uint32_t kStatusLedPulseMs = 80;

uint32_t lastPollMs = 0;
uint32_t lastWifiRetryMs = 0;
uint32_t lastStatusLedHeartbeatMs = 0;
bool pollImmediately = true;

void setStatusLed(bool on) {
  digitalWrite(kStatusLedPin,
               on ? kStatusLedOnLevel : kStatusLedOffLevel);
}

void updateStatusLed(uint32_t now) {
  if (now - lastStatusLedHeartbeatMs >= kStatusLedHeartbeatPeriodMs) {
    lastStatusLedHeartbeatMs = now;
  }
  setStatusLed(now - lastStatusLedHeartbeatMs < kStatusLedPulseMs);
}

}  // namespace

void setup() {
  Serial.begin(115200);

  pinMode(kStatusLedPin, OUTPUT);
  setStatusLed(false);

  WiFi.mode(WIFI_STA);
  WiFi.begin(secrets::wifiSsid, secrets::wifiPassword);
  if (!WiFi.setTxPower(kWifiTxPower)) {
    Serial.println("{\"error\":\"wifi_tx_power_set_failed\"}");
  }
  WiFi.setSleep(false);
}

void loop() {
  const uint32_t now = millis();
  updateStatusLed(now);

  if (WiFi.status() != WL_CONNECTED) {
    if (now - lastWifiRetryMs >= kWifiRetryIntervalMs) {
      lastWifiRetryMs = now;
      WiFi.reconnect();
    }
    delay(10);
    return;
  }

  if (pollImmediately || now - lastPollMs >= kPollIntervalMs) {
    pollImmediately = false;
    lastPollMs = now;
    setStatusLed(true);
    pollAllDevices();
    lastStatusLedHeartbeatMs = millis();
    setStatusLed(false);
  }

  delay(10);
}
