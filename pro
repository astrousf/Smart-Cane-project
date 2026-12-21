#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <Wire.h>
#include <math.h>
#include <time.h>

// =================================================
//                   WIFI SETTINGS
// =================================================

const char* WIFI_SSID = "O";
const char* WIFI_PASSWORD = "12345678";

// =================================================
//                  WEBSITE SETTINGS
// =================================================

const char* API_URL =
  "https://smart-cane-project-pi.vercel.app/api/telemetry";

const char* API_KEY = "YOUR_API_KEY";

const char* DEVICE_ID = "smart-cane-01";

const char* ROOT_CA = R"EOF(
-----BEGIN CERTIFICATE-----
PASTE_ROOT_CA_CERTIFICATE_HERE
-----END CERTIFICATE-----
)EOF";

const unsigned long SEND_INTERVAL = 1000;

// =================================================
//                   PIN CONNECTIONS
// =================================================

const int trigPins[3] = {32, 26, 14};
const int echoPins[3] = {33, 25, 13};

#define BUZZER 27
#define VIBRATOR 23
#define WATER_SENSOR 34

#define SDA_PIN 18
#define SCL_PIN 19

// =================================================
//                     SETTINGS
// =================================================

const float MAX_DISTANCE = 150.0;
const float TILT_LIMIT = 60.0;
const int WATER_THRESHOLD = 500;

float distances[3] = {-1, -1, -1};

int waterValue = 0;
int mpuAddress = 0;

float ax = 0, ay = 0, az = 0;
float refX = 0, refY = 0, refZ = 0;
float tiltAngle = 0;

bool waterDetected = false;
bool tiltDetected = false;
bool tiltTiming = false;
bool mpuReady = false;
bool mpuReadingOK = false;
bool alertActive = false;

unsigned long tiltStart = 0;
unsigned long lastSensor = 0;
unsigned long lastMPU = 0;
unsigned long lastWater = 0;
unsigned long lastSerial = 0;

int currentSensor = 0;

// =================================================
//                   SHARED TELEMETRY
// =================================================

struct Telemetry {

  float distance[3];

  float x;
  float y;
  float z;
  float tilt;

  int water;

  bool wet;
  bool abnormalTilt;
  bool mpuOK;
  bool alert;

  unsigned long uptime;
};

Telemetry telemetry = {};

portMUX_TYPE telemetryLock =
  portMUX_INITIALIZER_UNLOCKED;

void updateTelemetry() {

  portENTER_CRITICAL(&telemetryLock);

  for (int i = 0; i < 3; i++) {
    telemetry.distance[i] = distances[i];
  }

  telemetry.x = ax;
  telemetry.y = ay;
  telemetry.z = az;
  telemetry.tilt = tiltAngle;

  telemetry.water = waterValue;
  telemetry.wet = waterDetected;
  telemetry.abnormalTilt = tiltDetected;
  telemetry.mpuOK = mpuReady && mpuReadingOK;
  telemetry.alert = alertActive;

  telemetry.uptime = millis();

  portEXIT_CRITICAL(&telemetryLock);
}

// =================================================
//                 BUZZER & VIBRATION
// =================================================

void alertON() {

  digitalWrite(BUZZER, HIGH);
  digitalWrite(VIBRATOR, HIGH);

  alertActive = true;
}

void alertOFF() {

  digitalWrite(BUZZER, LOW);
  digitalWrite(VIBRATOR, LOW);

  alertActive = false;
}

// =================================================
//                   ULTRASONIC
// =================================================

float readDistance(int trig, int echo) {

  digitalWrite(trig, LOW);
  delayMicroseconds(2);

  digitalWrite(trig, HIGH);
  delayMicroseconds(10);
  digitalWrite(trig, LOW);

  unsigned long duration =
    pulseIn(echo, HIGH, 25000);

  if (duration == 0) {
    return -1;
  }

  return duration * 0.0343 / 2.0;
}

float getNearestDistance() {

  float nearest = 9999;

  for (int i = 0; i < 3; i++) {

    if (distances[i] > 0 &&
        distances[i] < nearest) {

      nearest = distances[i];
    }
  }

  return nearest;
}

// =================================================
//                    WATER SENSOR
// =================================================

void checkWater() {

  long total = 0;

  for (int i = 0; i < 8; i++) {
    total += analogRead(WATER_SENSOR);
  }

  waterValue = total / 8;

  if (waterValue >= WATER_THRESHOLD) {
    waterDetected = true;
  }

  if (waterValue < WATER_THRESHOLD - 100) {
    waterDetected = false;
  }
}

// =================================================
//                  MPU6050 INITIALIZATION
// =================================================

bool initializeMPU() {

  for (int address = 0x68; address <= 0x69; address++) {

    Wire.beginTransmission(address);

    if (Wire.endTransmission() != 0) {
      continue;
    }

    Wire.beginTransmission(address);
    Wire.write(0x6B);
    Wire.write(0x01);

    if (Wire.endTransmission() != 0) {
      continue;
    }

    Wire.beginTransmission(address);
    Wire.write(0x1C);
    Wire.write(0x00);

    if (Wire.endTransmission() != 0) {
      continue;
    }

    mpuAddress = address;

    delay(100);

    Serial.print("MPU6050 FOUND AT: 0x");
    Serial.println(address, HEX);

    return true;
  }

  return false;
}

// =================================================
//                  MPU6050 DATA
// =================================================

int16_t readRaw() {

  uint8_t high = Wire.read();
  uint8_t low = Wire.read();

  return (int16_t)((high << 8) | low);
}

bool readAcceleration() {

  if (mpuAddress == 0) {
    return false;
  }

  Wire.beginTransmission(mpuAddress);
  Wire.write(0x3B);

  if (Wire.endTransmission(false) != 0) {
    return false;
  }

  if (Wire.requestFrom(
      (uint8_t)mpuAddress,
      (uint8_t)6) != 6) {

    return false;
  }

  ax = readRaw() / 16384.0;
  ay = readRaw() / 16384.0;
  az = readRaw() / 16384.0;

  return true;
}

// =================================================
//                  MPU CALIBRATION
// =================================================

bool calibrateMPU() {

  refX = refY = refZ = 0;

  int samples = 0;

  for (int i = 0; i < 50; i++) {

    if (readAcceleration()) {

      refX += ax;
      refY += ay;
      refZ += az;

      samples++;
    }

    delay(20);
  }

  if (samples < 40) {
    return false;
  }

  float magnitude = sqrt(
    refX * refX +
    refY * refY +
    refZ * refZ
  );

  if (magnitude < 0.1) {
    return false;
  }

  refX /= magnitude;
  refY /= magnitude;
  refZ /= magnitude;

  return true;
}

// =================================================
//                   TILT DETECTION
// =================================================

void checkTilt() {

  if (!mpuReady) {
    return;
  }

  mpuReadingOK = readAcceleration();

  if (!mpuReadingOK) {

    tiltTiming = false;
    return;
  }

  float magnitude = sqrt(
    ax * ax +
    ay * ay +
    az * az
  );

  if (magnitude < 0.8 || magnitude > 1.2) {

    tiltTiming = false;
    return;
  }

  float dot = (
    ax * refX +
    ay * refY +
    az * refZ
  ) / magnitude;

  dot = constrain(dot, -1.0f, 1.0f);

  tiltAngle = acos(dot) * 180.0 / PI;

  if (tiltAngle > TILT_LIMIT) {

    if (!tiltTiming) {

      tiltStart = millis();
      tiltTiming = true;
    }

    if (millis() - tiltStart >= 1500) {

      tiltDetected = true;
    }

  } else {

    tiltTiming = false;

    if (tiltAngle < 40.0) {

      tiltDetected = false;
    }
  }
}

// =================================================
//                    ALERT LOGIC
// =================================================

void updateAlert(float distance) {

  unsigned long now = millis();

  // Critical obstacle or abnormal tilt
  if (tiltDetected || distance <= 20) {

    alertON();
    return;
  }

  // Water detected: double pulse
  if (waterDetected) {

    unsigned long phase = now % 1000;

    if (phase < 150 ||
       (phase >= 300 && phase < 450)) {

      alertON();

    } else {

      alertOFF();
    }

    return;
  }

  // No nearby obstacle echo
  if (distance > MAX_DISTANCE) {

    alertOFF();
    return;
  }

  unsigned long interval;

  if (distance <= 50) {

    interval = 200;

  } else if (distance <= 100) {

    interval = 500;

  } else {

    interval = 1000;
  }

  if (now % interval < interval / 2) {

    alertON();

  } else {

    alertOFF();
  }
}

// =================================================
//                     JSON HELPERS
// =================================================

String distanceJSON(float value) {

  if (value < 0) {
    return "null";
  }

  return String(value, 2);
}

String booleanJSON(bool value) {

  return value ? "true" : "false";
}

// =================================================
//                 WEBSITE COMMUNICATION
// =================================================

void websiteTask(void* parameter) {

  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);

  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  unsigned long lastReconnect = millis();

  bool clockStarted = false;

  while (true) {

    if (WiFi.status() != WL_CONNECTED) {

      if (millis() - lastReconnect >= 10000) {

        lastReconnect = millis();

        Serial.println("[WiFi] Reconnecting...");

        WiFi.reconnect();
      }

      vTaskDelay(pdMS_TO_TICKS(1000));
      continue;
    }

    if (!clockStarted) {

      configTime(
        0,
        0,
        "pool.ntp.org",
        "time.nist.gov"
      );

      clockStarted = true;

      Serial.print("[WiFi] CONNECTED: ");
      Serial.println(WiFi.localIP());
    }

    time_t currentTime = time(nullptr);

    if (currentTime < 1700000000) {

      vTaskDelay(pdMS_TO_TICKS(1000));
      continue;
    }

    // Copy sensor data
    Telemetry data;

    portENTER_CRITICAL(&telemetryLock);
    data = telemetry;
    portEXIT_CRITICAL(&telemetryLock);

    // Timestamp
    struct tm utcTime;

    gmtime_r(&currentTime, &utcTime);

    char timestamp[30];

    strftime(
      timestamp,
      sizeof(timestamp),
      "%Y-%m-%dT%H:%M:%SZ",
      &utcTime
    );

    // Prepare JSON
    String json = "{";

    json += "\"device_id\":\"";
    json += DEVICE_ID;
    json += "\",";

    json += "\"ultrasonic_1\":";
    json += distanceJSON(data.distance[0]);
    json += ",";

    json += "\"ultrasonic_2\":";
    json += distanceJSON(data.distance[1]);
    json += ",";

    json += "\"ultrasonic_3\":";
    json += distanceJSON(data.distance[2]);
    json += ",";

    json += "\"accel_x\":";
    json += data.mpuOK ? String(data.x, 3) : "null";
    json += ",";

    json += "\"accel_y\":";
    json += data.mpuOK ? String(data.y, 3) : "null";
    json += ",";

    json += "\"accel_z\":";
    json += data.mpuOK ? String(data.z, 3) : "null";
    json += ",";

    json += "\"tilt_angle\":";
    json += data.mpuOK ? String(data.tilt, 2) : "null";
    json += ",";

    json += "\"mpu_connected\":";
    json += booleanJSON(data.mpuOK);
    json += ",";

    json += "\"water_value\":";
    json += String(data.water);
    json += ",";

    json += "\"water_detected\":";
    json += booleanJSON(data.wet);
    json += ",";

    json += "\"abnormal_tilt\":";
    json += booleanJSON(data.abnormalTilt);
    json += ",";

    json += "\"buzzer_active\":";
    json += booleanJSON(data.alert);
    json += ",";

    json += "\"vibration_motor_1\":";
    json += booleanJSON(data.alert);
    json += ",";

    json += "\"vibration_motor_2\":false,";

    json += "\"wifi_rssi\":";
    json += String(WiFi.RSSI());
    json += ",";

    json += "\"uptime_ms\":";
    json += String(data.uptime);
    json += ",";

    json += "\"timestamp\":\"";
    json += timestamp;
    json += "\"}";

    // HTTPS connection
    WiFiClientSecure client;

    client.setCACert(ROOT_CA);

    HTTPClient https;

    https.setConnectTimeout(5000);
    https.setTimeout(5000);

    if (https.begin(client, API_URL)) {

      https.addHeader(
        "Content-Type",
        "application/json"
      );

      https.addHeader(
        "Authorization",
        String("Bearer ") + API_KEY
      );

      int httpCode = https.POST(json);

      if (httpCode >= 200 && httpCode < 300) {

        Serial.print("[Website] DATA SENT: ");
        Serial.println(httpCode);

      } else {

        Serial.print("[Website] ERROR: ");
        Serial.println(httpCode);
      }

      https.end();

    } else {

      Serial.println("[Website] CONNECTION FAILED");
    }

    vTaskDelay(pdMS_TO_TICKS(SEND_INTERVAL));
  }
}

// =================================================
//                    SERIAL MONITOR
// =================================================

void printReadings() {

  Serial.println();
  Serial.println("------ SENSOR READINGS ------");

  for (int i = 0; i < 3; i++) {

    Serial.print("ULTRASONIC ");
    Serial.print(i + 1);
    Serial.print(": ");

    if (distances[i] < 0) {

      Serial.println("NO ECHO");

    } else {

      Serial.print(distances[i]);
      Serial.println(" cm");
    }
  }

  Serial.print("WATER SENSOR: ");
  Serial.println(waterValue);

  Serial.print("WATER STATUS: ");
  Serial.println(waterDetected ? "DETECTED" : "DRY");

  if (mpuReady && mpuReadingOK) {

    Serial.print("MPU6050 | X: ");
    Serial.print(ax);

    Serial.print(" | Y: ");
    Serial.print(ay);

    Serial.print(" | Z: ");
    Serial.println(az);

    Serial.print("TILT: ");
    Serial.print(tiltAngle);
    Serial.println(" deg");

  } else {

    Serial.println("MPU6050: CONNECTION ERROR");
  }

  Serial.print("BUZZER: ");
  Serial.println(alertActive ? "ON" : "OFF");

  Serial.print("VIBRATOR: ");
  Serial.println(alertActive ? "ON" : "OFF");

  Serial.print("WIFI: ");
  Serial.println(
    WiFi.status() == WL_CONNECTED ?
    "CONNECTED" : "OFFLINE"
  );

  Serial.print("ALERT: ");

  if (tiltDetected) {

    Serial.println("ABNORMAL TILT");

  } else if (getNearestDistance() <= 20) {

    Serial.println("CRITICAL OBSTACLE");

  } else if (waterDetected) {

    Serial.println("WATER DETECTED");

  } else if (getNearestDistance() <= MAX_DISTANCE) {

    Serial.println("OBSTACLE DETECTED");

  } else {

    Serial.println("NO NEARBY OBSTACLE ECHO");
  }

  Serial.println("-----------------------------");
}

// =================================================
//                        SETUP
// =================================================

void setup() {

  Serial.begin(115200);

  for (int i = 0; i < 3; i++) {

    pinMode(trigPins[i], OUTPUT);
    pinMode(echoPins[i], INPUT);

    digitalWrite(trigPins[i], LOW);
  }

  pinMode(BUZZER, OUTPUT);
  pinMode(VIBRATOR, OUTPUT);
  pinMode(WATER_SENSOR, INPUT);

  analogReadResolution(12);

  alertOFF();

  Wire.begin(SDA_PIN, SCL_PIN);

  Serial.println("============================");
  Serial.println("SMART BLIND CANE SYSTEM");
  Serial.println("============================");

  Serial.println("Keep the cane upright...");

  delay(2000);

  mpuReady = initializeMPU();

  if (mpuReady) {

    mpuReady = calibrateMPU();
  }

  if (mpuReady) {

    Serial.println("MPU6050 CALIBRATED");

  } else {

    Serial.println("MPU6050 CONNECTION ERROR");
  }

  // Startup buzzer and motor test
  alertON();
  delay(300);
  alertOFF();

  Serial.println("LOCAL SYSTEM READY");

  updateTelemetry();

  bool websiteConfigured =

    !String(WIFI_SSID).startsWith("YOUR_") &&

    !String(WIFI_PASSWORD).startsWith("YOUR_") &&

    !String(API_KEY).startsWith("YOUR_") &&

    String(ROOT_CA).indexOf("PASTE_ROOT") == -1;

  if (websiteConfigured) {

    BaseType_t result = xTaskCreatePinnedToCore(

      websiteTask,
      "WebsiteTask",
      12288,
      NULL,
      1,
      NULL,
      0
    );

    if (result != pdPASS) {

      Serial.println("WEBSITE TASK FAILED");
    }

  } else {

    Serial.println("WEBSITE SETTINGS INCOMPLETE");
    Serial.println("RUNNING IN OFFLINE MODE");
  }
}

// =================================================
//                       MAIN LOOP
// =================================================

void loop() {

  unsigned long now = millis();

  if (now - lastSensor >= 65) {

    lastSensor = now;

    distances[currentSensor] = readDistance(

      trigPins[currentSensor],
      echoPins[currentSensor]
    );

    currentSensor = (currentSensor + 1) % 3;
  }

  if (millis() - lastMPU >= 100) {

    lastMPU = millis();
    checkTilt();
  }

  if (millis() - lastWater >= 100) {

    lastWater = millis();
    checkWater();
  }

  updateAlert(getNearestDistance());

  updateTelemetry();

  if (millis() - lastSerial >= 500) {

    lastSerial = millis();
    printReadings();
  }

  delay(1);
}
