#pragma once

#include <Arduino.h>

struct TuyaDeviceConfig;

void appendStatusJson(String& deviceRecords, bool& firstRecord,
                      const TuyaDeviceConfig& device,
                      const String& statusJson);
void appendStatusError(String& deviceRecords, bool& firstRecord,
                       const TuyaDeviceConfig& device, const char* error);
void uploadDeviceSnapshot(const String& deviceRecords);
