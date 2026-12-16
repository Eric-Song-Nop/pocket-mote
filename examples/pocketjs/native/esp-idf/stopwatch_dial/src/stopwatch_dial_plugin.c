/* Core-0 hardware services (BMI270 IMU, battery, haptics, ES8311 chime audio)
 * and `globalThis.__stopwatch` QuickJS bindings for Mote Dial. */
#include "stopwatch_dial_plugin.h"
#include "driver/gpio.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/task.h"
#include "m5_stopwatch/bsp.h"
#include "pocket_spec.h"
#include <math.h>
#include <quickjs.h>
#include <stdbool.h>

static const char *TAG = "sw_dial";

#define AUDIO_RATE M5_STOPWATCH_AUDIO_SAMPLE_RATE

typedef struct {
  bool imu_ready;
  m5_stopwatch_imu_sample_t imu;
  uint8_t battery_level;
  bool charging;
} sw_sensors_t;

static portMUX_TYPE sw_lock = portMUX_INITIALIZER_UNLOCKED;
static sw_sensors_t sw_state = {.battery_level = 100};

typedef struct {
  uint8_t kind; /* 0 = vibrate, 1 = tone */
  uint16_t a;   /* duration_ms or freq_hz */
  uint16_t b;   /* strength or duration_ms */
} sw_fx_job_t;

static QueueHandle_t sw_vibe_queue;
static QueueHandle_t sw_audio_queue;
static bool sw_audio_ready;

static void sw_sensor_task(void *arg) {
  (void)arg;
  const bool imu_ok = (m5_stopwatch_imu_init() == ESP_OK);
  if (!imu_ok) {
    ESP_LOGW(TAG, "BMI270 IMU init failed");
  }
  int64_t last_batt_us = -3000000;
  TickType_t wake = xTaskGetTickCount();
  for (;;) {
    m5_stopwatch_imu_sample_t sample = {0};
    bool got_imu = imu_ok && (m5_stopwatch_imu_read(&sample) == ESP_OK);
    const int64_t now_us = esp_timer_get_time();
    m5_stopwatch_battery_t batt = {0};
    bool got_batt = false;
    if (now_us - last_batt_us >= 2000000) {
      last_batt_us = now_us;
      got_batt = (m5_stopwatch_battery_read(&batt) == ESP_OK);
    }
    portENTER_CRITICAL(&sw_lock);
    if (got_imu) {
      sw_state.imu_ready = true;
      sw_state.imu = sample;
    }
    if (got_batt) {
      sw_state.battery_level = batt.level;
      sw_state.charging = batt.external_power;
    }
    portEXIT_CRITICAL(&sw_lock);
    vTaskDelayUntil(&wake, pdMS_TO_TICKS(20));
  }
}

static void sw_vibe_task(void *arg) {
  (void)arg;
  sw_fx_job_t job;
  for (;;) {
    if (xQueueReceive(sw_vibe_queue, &job, portMAX_DELAY) == pdTRUE) {
      (void)m5_stopwatch_vibrate(job.a, (uint8_t)job.b);
    }
  }
}

/* Soft bell-like chime (fundamental + gentle 2nd harmonic with smooth attack/decay). */
static void sw_play_tone(float freq_hz, uint16_t ms) {
  static int16_t chunk[256];
  const size_t total = ((size_t)ms * AUDIO_RATE) / 1000u;
  const size_t attack = 120u;
  const float base_amp = 4200.0f;
  const float w = 2.0f * (float)M_PI * freq_hz / (float)AUDIO_RATE;
  for (size_t done = 0; done < total;) {
    const size_t n = (total - done > 256u) ? 256u : (total - done);
    for (size_t i = 0; i < n; i++) {
      const size_t idx = done + i;
      float env = 1.0f;
      if (idx < attack) {
        env = (float)idx / (float)attack;
      } else {
        float rem = (float)(total - idx) / (float)(total - attack + 1u);
        env = rem * rem;
      }
      float s = sinf(w * (float)idx) * 0.82f + sinf(2.0f * w * (float)idx) * 0.18f;
      chunk[i] = (int16_t)(base_amp * env * s);
    }
    (void)m5_stopwatch_audio_write(chunk, n);
    done += n;
    if (uxQueueMessagesWaiting(sw_audio_queue) > 0) {
      return;
    }
  }
}

static void sw_audio_task(void *arg) {
  (void)arg;
  sw_fx_job_t job;
  for (;;) {
    if (xQueueReceive(sw_audio_queue, &job, portMAX_DELAY) == pdTRUE) {
      sw_play_tone((float)job.a, job.b);
    }
  }
}

static JSValue js_sw_imu(JSContext *ctx, JSValueConst self, int argc, JSValueConst *argv) {
  (void)self;
  (void)argc;
  (void)argv;
  sw_sensors_t snap;
  portENTER_CRITICAL(&sw_lock);
  snap = sw_state;
  portEXIT_CRITICAL(&sw_lock);
  if (!snap.imu_ready) {
    return JS_NULL;
  }
  JSValue arr = JS_NewArray(ctx);
  if (JS_IsException(arr)) {
    return arr;
  }
  const double vals[6] = {snap.imu.accel_x, snap.imu.accel_y, snap.imu.accel_z,
                          snap.imu.gyro_x,  snap.imu.gyro_y,  snap.imu.gyro_z};
  for (uint32_t i = 0; i < 6; i++) {
    JS_SetPropertyUint32(ctx, arr, i, JS_NewFloat64(ctx, vals[i]));
  }
  return arr;
}

static JSValue js_sw_battery(JSContext *ctx, JSValueConst self, int argc, JSValueConst *argv) {
  (void)self;
  (void)argc;
  (void)argv;
  uint8_t level;
  bool charging;
  portENTER_CRITICAL(&sw_lock);
  level = sw_state.battery_level;
  charging = sw_state.charging;
  portEXIT_CRITICAL(&sw_lock);
  JSValue obj = JS_NewObject(ctx);
  if (JS_IsException(obj)) {
    return obj;
  }
  JS_SetPropertyStr(ctx, obj, "level", JS_NewInt32(ctx, level));
  JS_SetPropertyStr(ctx, obj, "charging", JS_NewBool(ctx, charging));
  return obj;
}

static JSValue js_sw_vibrate(JSContext *ctx, JSValueConst self, int argc, JSValueConst *argv) {
  (void)self;
  int32_t ms = 25, strength = 60;
  if (argc >= 1 && JS_ToInt32(ctx, &ms, argv[0])) {
    return JS_EXCEPTION;
  }
  if (argc >= 2 && JS_ToInt32(ctx, &strength, argv[1])) {
    return JS_EXCEPTION;
  }
  if (ms < 0)
    ms = 0;
  if (ms > 300)
    ms = 300;
  if (strength < 0)
    strength = 0;
  if (strength > 100)
    strength = 100;
  if (sw_vibe_queue) {
    const sw_fx_job_t job = {.kind = 0, .a = (uint16_t)ms, .b = (uint16_t)strength};
    xQueueOverwrite(sw_vibe_queue, &job);
  }
  return JS_UNDEFINED;
}

static JSValue js_sw_tone(JSContext *ctx, JSValueConst self, int argc, JSValueConst *argv) {
  (void)self;
  int32_t freq = 880, ms = 60;
  if (argc >= 1 && JS_ToInt32(ctx, &freq, argv[0])) {
    return JS_EXCEPTION;
  }
  if (argc >= 2 && JS_ToInt32(ctx, &ms, argv[1])) {
    return JS_EXCEPTION;
  }
  if (freq < 120)
    freq = 120;
  if (freq > 4200)
    freq = 4200;
  if (ms < 15)
    ms = 15;
  if (ms > 450)
    ms = 450;
  if (sw_audio_ready && sw_audio_queue) {
    const sw_fx_job_t job = {.kind = 1, .a = (uint16_t)freq, .b = (uint16_t)ms};
    xQueueReset(sw_audio_queue);
    xQueueSend(sw_audio_queue, &job, 0);
  }
  return JS_UNDEFINED;
}

void stopwatch_dial_init(void) {
  sw_vibe_queue = xQueueCreate(1, sizeof(sw_fx_job_t));
  if (sw_vibe_queue) {
    xTaskCreatePinnedToCore(sw_vibe_task, "vibe", 3072, NULL, 4, NULL, 0);
  }
  if (m5_stopwatch_audio_init() == ESP_OK) {
    (void)m5_stopwatch_audio_set_volume(68);
    (void)m5_stopwatch_audio_speaker_enable(true);
    sw_audio_queue = xQueueCreate(1, sizeof(sw_fx_job_t));
    if (sw_audio_queue) {
      xTaskCreatePinnedToCore(sw_audio_task, "audio", 4096, NULL, 5, NULL, 0);
      sw_audio_ready = true;
    }
  } else {
    ESP_LOGW(TAG, "ES8311 audio init failed");
  }
  xTaskCreatePinnedToCore(sw_sensor_task, "sensors", 4096, NULL, 4, NULL, 0);
}

void stopwatch_dial_on_guest_ready(void *context, struct JSContext *js_ctx) {
  (void)context;
  JSValue global = JS_GetGlobalObject(js_ctx);
  JSValue api = JS_NewObject(js_ctx);
  if (!JS_IsException(api)) {
    JS_SetPropertyStr(js_ctx, api, "imu", JS_NewCFunction(js_ctx, js_sw_imu, "imu", 0));
    JS_SetPropertyStr(js_ctx, api, "battery",
                      JS_NewCFunction(js_ctx, js_sw_battery, "battery", 0));
    JS_SetPropertyStr(js_ctx, api, "vibrate",
                      JS_NewCFunction(js_ctx, js_sw_vibrate, "vibrate", 2));
    JS_SetPropertyStr(js_ctx, api, "tone", JS_NewCFunction(js_ctx, js_sw_tone, "tone", 2));
    JS_SetPropertyStr(js_ctx, global, "__stopwatch", JS_DupValue(js_ctx, api));
  }
  JS_FreeValue(js_ctx, api);
  JS_FreeValue(js_ctx, global);
}

uint32_t stopwatch_dial_buttons(void *context) {
  (void)context;
  uint32_t mask = 0;
  if (gpio_get_level(M5_STOPWATCH_PIN_BUTTON_A) == 0) {
    mask |= POCKET_BTN_LTRIGGER;
  }
  if (gpio_get_level(M5_STOPWATCH_PIN_BUTTON_B) == 0) {
    mask |= POCKET_BTN_RTRIGGER;
  }
  return mask;
}
