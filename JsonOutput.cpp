#include "JsonOutput.h"

#include "CloudUploader.h"
#include "DeviceConfig.h"
#include "DpsFormatter.h"

namespace {

void appendJsonString(String& output, const char* value) {
  output += '"';
  while (*value != '\0') {
    const uint8_t c = static_cast<uint8_t>(*value++);
    switch (c) {
      case '"':
        output += "\\\"";
        break;
      case '\\':
        output += "\\\\";
        break;
      case '\b':
        output += "\\b";
        break;
      case '\f':
        output += "\\f";
        break;
      case '\n':
        output += "\\n";
        break;
      case '\r':
        output += "\\r";
        break;
      case '\t':
        output += "\\t";
        break;
      default:
        if (c < 0x20) {
          static const char hex[] = "0123456789abcdef";
          output += "\\u00";
          output += hex[c >> 4];
          output += hex[c & 0x0f];
        } else {
          output += static_cast<char>(c);
        }
        break;
    }
  }
  output += '"';
}

String makeDevicePayload(const TuyaDeviceConfig& device,
                         const String& formattedStatus) {
  const String ip = device.ip.toString();
  String payload = "{\"device\":";
  appendJsonString(payload, device.name);
  payload += ",\"ip\":";
  appendJsonString(payload, ip.c_str());
  payload += ",\"status\":";
  payload += formattedStatus;
  payload += "}";
  return payload;
}

String makeDeviceErrorPayload(const TuyaDeviceConfig& device,
                              const char* error) {
  const String ip = device.ip.toString();
  String payload = "{\"device\":";
  appendJsonString(payload, device.name);
  payload += ",\"ip\":";
  appendJsonString(payload, ip.c_str());
  payload += ",\"error\":";
  appendJsonString(payload, error);
  payload += "}";
  return payload;
}

void appendRecord(String& deviceRecords, bool& firstRecord,
                  const String& payload) {
  if (!firstRecord) {
    deviceRecords += ",";
  }
  deviceRecords += payload;
  firstRecord = false;
}

}  // namespace

void appendStatusJson(String& deviceRecords, bool& firstRecord,
                      const TuyaDeviceConfig& device,
                      const String& statusJson) {
  String formattedStatus;
  if (!formatTuyaStatus(statusJson, device.formatter, formattedStatus)) {
    appendStatusError(deviceRecords, firstRecord, device,
                      "status_format_failed");
    return;
  }

  const String payload = makeDevicePayload(device, formattedStatus);
  Serial.println(payload);
  appendRecord(deviceRecords, firstRecord, payload);
}

void appendStatusError(String& deviceRecords, bool& firstRecord,
                       const TuyaDeviceConfig& device, const char* error) {
  const String payload = makeDeviceErrorPayload(device, error);
  Serial.println(payload);
  appendRecord(deviceRecords, firstRecord, payload);
}

void uploadDeviceSnapshot(const String& deviceRecords) {
  String payload = "{\"devices\":[";
  payload += deviceRecords;
  payload += "]}";

  String responseBody;
  const int statusCode = uploadCloudPayload(payload, responseBody);
  if (statusCode != 200) {
    String escapedResponse;
    appendJsonString(escapedResponse, responseBody.c_str());
    Serial.print("{\"error\":\"cloud_upload_failed\",\"http_code\":");
    Serial.print(statusCode);
    Serial.print(",\"response\":");
    Serial.print(escapedResponse);
    Serial.println('}');
  }
}
