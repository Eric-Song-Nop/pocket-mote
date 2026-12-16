/* PocketJS and Mote run on core 1. The LCD presenter copies the changed
 * windows to the CO5300 through two internal DMA strips on core 0.
 * IMU/battery polling, haptic pulses and chime audio run on core 0 so I2C/I2S
 * never stall the render loop. */
#include "driver/gpio.h"
#include "driver/usb_serial_jtag.h"
#include "esp_cpu.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/task.h"
#include "m5_stopwatch/bsp.h"
#include "pocket/display_esp_lcd.h"
#include "pocket/guest_idf.h"
#include "pocket/input_touch.h"
#include "pocket/mote_quickjs.h"
#include "pocket/package_source.h"
#include "pocket_profile.h"
#include <math.h>
#include <quickjs.h>
#include <stdlib.h>
#include <string.h>

#define SIDE POCKET_PROFILE_WIDTH
#define FRAMES 90u
#define MHZ CONFIG_ESP_DEFAULT_CPU_FREQ_MHZ
#define BTN_KEYA_BIT 0x0100u /* BTN.LTRIGGER */
#define BTN_KEYB_BIT 0x0200u /* BTN.RTRIGGER */
#define AUDIO_RATE M5_STOPWATCH_AUDIO_SAMPLE_RATE
#include "../../probe.h"

_Static_assert(SIDE == M5_STOPWATCH_LCD_H_RES && SIDE == M5_STOPWATCH_LCD_V_RES &&
               SIDE == POCKET_PROFILE_HEIGHT, "profile and panel must match");
extern const uint8_t _binary_app_pkb_start[], _binary_app_pkb_end[];
static m5_stopwatch_handles_t board;
static pocket_guest_idf *guest;

/* ---------------- Core 0 async hardware services (IMU / Haptics / Audio) ---------------- */

typedef struct {
  bool imu_ready;
  m5_stopwatch_imu_sample_t imu;
  uint8_t battery_level;
  bool charging;
  int64_t synthetic_shake_until_us;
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
    ESP_LOGW("mote", "BMI270 IMU init failed");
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

static void sw_services_start(void) {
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
    ESP_LOGW("mote", "ES8311 audio init failed");
  }
  xTaskCreatePinnedToCore(sw_sensor_task, "sensors", 4096, NULL, 4, NULL, 0);
}

/* ---------------- QuickJS globalThis.__stopwatch bridge ---------------- */

static JSValue js_sw_imu(JSContext *ctx, JSValueConst self, int argc, JSValueConst *argv) {
  (void)self;
  (void)argc;
  (void)argv;
  sw_sensors_t snap;
  portENTER_CRITICAL(&sw_lock);
  snap = sw_state;
  portEXIT_CRITICAL(&sw_lock);
  const int64_t now_us = esp_timer_get_time();
  if (now_us < snap.synthetic_shake_until_us) {
    snap.imu_ready = true;
    snap.imu.accel_x = 2.8f;
    snap.imu.accel_y = -1.6f;
    snap.imu.accel_z = 1.1f;
  }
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
  if (ms < 0) ms = 0;
  if (ms > 300) ms = 300;
  if (strength < 0) strength = 0;
  if (strength > 100) strength = 100;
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
  if (freq < 120) freq = 120;
  if (freq > 4200) freq = 4200;
  if (ms < 15) ms = 15;
  if (ms > 450) ms = 450;
  if (sw_audio_ready && sw_audio_queue) {
    const sw_fx_job_t job = {.kind = 1, .a = (uint16_t)freq, .b = (uint16_t)ms};
    xQueueReset(sw_audio_queue);
    xQueueSend(sw_audio_queue, &job, 0);
  }
  return JS_UNDEFINED;
}

static void sw_attach_js(JSContext *ctx) {
  JSValue global = JS_GetGlobalObject(ctx);
  JSValue api = JS_NewObject(ctx);
  if (!JS_IsException(api)) {
    JS_SetPropertyStr(ctx, api, "imu", JS_NewCFunction(ctx, js_sw_imu, "imu", 0));
    JS_SetPropertyStr(ctx, api, "battery", JS_NewCFunction(ctx, js_sw_battery, "battery", 0));
    JS_SetPropertyStr(ctx, api, "vibrate", JS_NewCFunction(ctx, js_sw_vibrate, "vibrate", 2));
    JS_SetPropertyStr(ctx, api, "tone", JS_NewCFunction(ctx, js_sw_tone, "tone", 2));
    JS_SetPropertyStr(ctx, global, "__stopwatch", JS_DupValue(ctx, api));
  }
  JS_FreeValue(ctx, api);
  JS_FreeValue(ctx, global);
}

/* ---------------- Physical front keys + USB probe input ---------------- */

typedef struct {
  unsigned synth_key_frames;
  uint32_t synth_key_mask;
} sw_buttons_t;

static uint32_t btn_classes(void *ctx) {
  (void)ctx;
  return POCKET_INPUT_CLASS_BUTTONS;
}

static int32_t poll_buttons(void *ctx, pocket_input_frame_builder *builder) {
  sw_buttons_t *b = ctx;
  uint32_t mask = 0;
  if (gpio_get_level(M5_STOPWATCH_PIN_BUTTON_A) == 0) {
    mask |= BTN_KEYA_BIT;
  }
  if (gpio_get_level(M5_STOPWATCH_PIN_BUTTON_B) == 0) {
    mask |= BTN_KEYB_BIT;
  }
  if (b->synth_key_frames > 0) {
    mask |= b->synth_key_mask;
    if (--b->synth_key_frames == 0) {
      b->synth_key_mask = 0;
    }
  }
  pocket_input_frame frame = {.struct_size = sizeof(frame), .buttons = mask};
  return builder->append(builder->context, &frame);
}

static const pocket_input_source_v1 hw_buttons = {
    .struct_size = sizeof(hw_buttons), .classes = btn_classes, .poll = poll_buttons};

typedef struct {
  bool down;
  float x, y;
} custom_tap_t;

static custom_tap_t custom_tap;

static uint32_t custom_tap_classes(void *ctx) {
  (void)ctx;
  return POCKET_INPUT_CLASS_CONTACT;
}

static int32_t poll_custom_tap(void *ctx, pocket_input_frame_builder *builder) {
  custom_tap_t *t = ctx;
  pocket_contact contact = {.struct_size = sizeof(contact), .id = 2, .x = t->x, .y = t->y};
  pocket_input_frame frame = {.struct_size = sizeof(frame),
                              .contacts = t->down ? &contact : NULL,
                              .contact_count = t->down ? 1 : 0};
  t->down = false;
  return builder->append(builder->context, &frame);
}

static const pocket_input_source_v1 custom_tap_src = {
    .struct_size = sizeof(custom_tap_src), .classes = custom_tap_classes, .poll = poll_custom_tap};

/* ---------------- Core runtime, console commands, and display loop ---------------- */

static void check(int32_t status, const char *where) {
  if (status != POCKET_STATUS_OK) {
    ESP_LOGE("mote", "%s status=%d guest=%s", where, (int)status,
             pocket_guest_idf_error(guest));
    abort();
  }
}
#define CHECK(call) check((call), #call)

static uint32_t millis(void) { return (uint32_t)(esp_timer_get_time() / 1000); }
static uint32_t cycles(void) { return esp_cpu_get_cycle_count(); }
static bool refresh(void *context, uint32_t timeout, pocket_display_esp_lcd_refresh *out) {
  (void)context;
  return m5_stopwatch_display_wait_refresh(timeout, &out->start_us, &out->period_us);
}

static void emit(const char *line) {
  usb_serial_jtag_write_bytes(line, strlen(line), pdMS_TO_TICKS(500));
}

static int read_command(sw_buttons_t *btns) {
  static const char *const names[] = {"", "mote bench", "mote snap", "mote tap",
                                       "mote drag", "mote reset", "mote status"};
  static char line[64];
  static size_t length;
  char c;
  while (usb_serial_jtag_read_bytes(&c, 1, 0) == 1) {
    if (c == '\r' || c == '\n') {
      line[length] = 0;
      length = 0;
      for (int i = BENCH; i <= STATUS; i++) {
        if (!strcmp(line, names[i])) {
          return i;
        }
      }
      int tx = 0, ty = 0;
      if (sscanf(line, "mote tapxy %d %d", &tx, &ty) == 2 && tx >= 0 && tx < SIDE && ty >= 0 &&
          ty < SIDE) {
        custom_tap = (custom_tap_t){.down = true, .x = (float)tx, .y = (float)ty};
      } else if (!strcmp(line, "mote key a")) {
        btns->synth_key_mask = BTN_KEYA_BIT;
        btns->synth_key_frames = 3;
      } else if (!strcmp(line, "mote key b")) {
        btns->synth_key_mask = BTN_KEYB_BIT;
        btns->synth_key_frames = 3;
      } else if (!strcmp(line, "mote shake")) {
        portENTER_CRITICAL(&sw_lock);
        sw_state.synthetic_shake_until_us = esp_timer_get_time() + 180000;
        portEXIT_CRITICAL(&sw_lock);
      }
    } else if (length + 1 < sizeof(line)) {
      line[length++] = c;
    }
  }
  return IDLE;
}

/* Capture a requested full repaint at flush, before the presenter owns it.
 * Other frames only contain changed windows. Never copy them for profiling. */
static uint16_t *snapshot;
static const void *source;
static int32_t acquire(void *ctx, const pocket_rect *region, pocket_target *out) {
  int32_t rc = pocket_display_esp_lcd_vtable()->acquire(ctx, region, out);
  if (snapshot && rc == POCKET_STATUS_OK && region->height == SIDE)
    source = out->surface->pixels;
  return rc;
}
static int32_t flush(void *ctx, const pocket_rect *regions, size_t n, uint64_t *token) {
  if (snapshot && source)
    memcpy(snapshot, source, SIDE * SIDE * sizeof(uint16_t));
  return pocket_display_esp_lcd_vtable()->flush(ctx, regions, n, token);
}

static pocket_display_esp_lcd_stats settle(pocket_runtime *runtime,
                                            pocket_display_esp_lcd *lcd) {
  CHECK(pocket_runtime_complete_presentation(runtime));
  pocket_display_esp_lcd_drain(lcd);
  pocket_display_esp_lcd_stats stats = {.struct_size = sizeof(stats)};
  ESP_ERROR_CHECK(pocket_display_esp_lcd_get_stats(lcd, &stats) ? ESP_OK : ESP_FAIL);
  return stats;
}

static void run(void *arg) {
  (void)arg;
  const pocket_display_esp_lcd_config dc = {
      .struct_size = sizeof(dc), .panel = board.lcd, .io = board.lcd_io,
      .width = SIDE, .height = SIDE, .strip_rows = SIDE, .buffer_count = 2,
      .frame_buffer_budget = 2 * SIDE * SIDE * sizeof(uint16_t),
      .byte_swap = true, .transfer_rows = 32, .buffer_caps = MALLOC_CAP_SPIRAM,
      .wait_refresh = refresh, .presenter_core = 0, .column_alignment = 2};
  pocket_display_esp_lcd *lcd = pocket_display_esp_lcd_create(&dc);
  ESP_ERROR_CHECK(lcd ? ESP_OK : ESP_ERR_NO_MEM);
  pocket_display_output_v1 display = *pocket_display_esp_lcd_vtable();
  display.acquire = acquire;
  display.flush = flush;

  const pocket_guest_idf_config gc = {
      .heap_limit = 6 * 1024 * 1024, .stack_limit = 48 * 1024, .prefer_psram = true};
  guest = pocket_guest_idf_create(&gc);
  ESP_ERROR_CHECK(guest ? ESP_OK : ESP_ERR_NO_MEM);
  JSContext *js_ctx = pocket_guest_idf_context(guest);
  pocket_mote *mote = pocket_mote_attach(js_ctx, millis, cycles);
  ESP_ERROR_CHECK(mote ? ESP_OK : ESP_FAIL);
  sw_attach_js(js_ctx);

  pocket_runtime_config cfg = {
      .struct_size = sizeof(cfg), .host_abi = pocket_profile.host_abi,
      .tick_hz = pocket_profile.tick_hz, .heap_limit = 4 * 1024 * 1024,
      .frame_buffer_budget = dc.frame_buffer_budget, .profile = pocket_profile.facts};
  memcpy(cfg.profile_hash, pocket_profile.profile_hash, sizeof(cfg.profile_hash));
  pocket_runtime *runtime = pocket_runtime_create(&cfg);
  ESP_ERROR_CHECK(runtime ? ESP_OK : ESP_ERR_NO_MEM);
  pocket_memory_package pkg = {.data = _binary_app_pkb_start,
                                .size = _binary_app_pkb_end - _binary_app_pkb_start};
  CHECK(pocket_runtime_add_display(runtime, &display, lcd, POCKET_RENDERER_SOFTWARE));
  CHECK(pocket_runtime_set_package_source(runtime, pocket_memory_package_vtable(), &pkg));
  CHECK(pocket_runtime_set_guest(runtime, pocket_guest_idf_vtable(), guest));
  const pocket_input_touch_config tc = {
      .struct_size = sizeof(tc), .touch = board.touch, .scale_x = 1, .scale_y = 1};
  pocket_input_touch *touch = pocket_input_touch_create(&tc);
  if (touch)
    CHECK(pocket_runtime_add_input_source(runtime, pocket_input_touch_vtable(), touch));
  sw_buttons_t btns = {0};
  CHECK(pocket_runtime_add_input_source(runtime, &hw_buttons, &btns));
  probe_input input = {0};
  CHECK(pocket_runtime_add_input_source(runtime, &probe, &input));
  CHECK(pocket_runtime_add_input_source(runtime, &custom_tap_src, &custom_tap));
  CHECK(pocket_runtime_boot_deferred(runtime));
  CHECK(pocket_mote_draw(mote, runtime, NULL));
  CHECK(pocket_runtime_present(runtime));
  pocket_display_esp_lcd_stats first = settle(runtime, lcd);
  ESP_LOGI("mote", "ready lcd=%u touch=%d", (unsigned)first.frames, !!touch);

  unsigned remaining = 0, worst = 0;
  int64_t start = 0;
  uint64_t ui = 0, present = 0;
  pocket_mote_stats stats = {0};
  char line[200];
  for (;;) {
    int cmd = remaining ? IDLE : read_command(&btns);
    if (cmd == BENCH) {
      first = settle(runtime, lcd);
      stats = (pocket_mote_stats){0};
      ui = present = worst = 0;
      remaining = FRAMES;
      start = esp_timer_get_time();
    } else if (cmd == SNAP) {
      CHECK(pocket_runtime_complete_presentation(runtime));
      snapshot = heap_caps_malloc(SIDE * SIDE * sizeof(uint16_t), MALLOC_CAP_SPIRAM);
      if (snapshot)
        pocket_display_esp_lcd_invalidate(lcd);
      else
        emit("[mote] capture allocation failed\n");
    } else if (cmd == STATUS) {
      pocket_display_esp_lcd_stats s = settle(runtime, lcd);
      snprintf(line, sizeof(line),
               "[mote] lcd=%u late=%u unsynced=%u internal=%u psram=%u stack=%u touch=%d\n",
               (unsigned)s.frames, (unsigned)s.late, (unsigned)s.unsynced,
               (unsigned)heap_caps_get_free_size(MALLOC_CAP_INTERNAL),
               (unsigned)heap_caps_get_free_size(MALLOC_CAP_SPIRAM),
               (unsigned)uxTaskGetStackHighWaterMark(NULL),
               touch ? (int)pocket_input_touch_last_error(touch) : -1);
      emit(line);
    } else if (cmd != IDLE) {
      input = (probe_input){.command = cmd};
    }
    unsigned before = stats.frames;
    uint32_t a = cycles();
    CHECK(pocket_runtime_advance(runtime));
    uint32_t b = cycles();
    CHECK(pocket_mote_draw(mote, runtime, &stats));
    uint32_t c = cycles();
    CHECK(pocket_runtime_present(runtime));
    uint32_t d = cycles();
    if (snapshot) {
      settle(runtime, lcd);
      if (source)
        dump(snapshot, emit);
      else
        emit("[mote] no full surface\n");
      free(snapshot);
      snapshot = NULL;
      source = NULL;
    }
    vTaskDelay(pdMS_TO_TICKS(before == stats.frames ? 16 : 1));
    if (remaining) {
      ui += b - a;
      present += d - c;
      if (d - a > worst)
        worst = d - a;
      if (!--remaining) {
        pocket_display_esp_lcd_stats end = settle(runtime, lcd);
        unsigned elapsed = (unsigned)(esp_timer_get_time() - start);
        snprintf(line, sizeof(line),
                 "[mote] frames=%u lcd=%u draws=%u elapsed_us=%u MHz=%u late=%u unsynced=%u\n"
                 "[us] ui=%u draw=%u upload=%u present=%u worst=%u\n",
                 FRAMES, (unsigned)(end.frames - first.frames), (unsigned)stats.frames,
                 elapsed, MHZ, (unsigned)(end.late - first.late),
                 (unsigned)(end.unsynced - first.unsynced),
                 (unsigned)(ui / FRAMES / MHZ), (unsigned)(stats.draw_cycles / FRAMES / MHZ),
                 (unsigned)(stats.upload_cycles / FRAMES / MHZ),
                 (unsigned)(present / FRAMES / MHZ), worst / MHZ);
        emit(line);
      }
    }
  }
}

void app_main(void) {
  usb_serial_jtag_driver_config_t serial = {.tx_buffer_size = 4096, .rx_buffer_size = 256};
  ESP_ERROR_CHECK(usb_serial_jtag_driver_install(&serial));
  const m5_stopwatch_config_t config = M5_STOPWATCH_CONFIG_DEFAULT();
  ESP_ERROR_CHECK(m5_stopwatch_init(&config, &board));
  sw_services_start();
  ESP_LOGI("mote", "startup internal=%u largest=%u psram=%u",
           (unsigned)heap_caps_get_free_size(MALLOC_CAP_INTERNAL),
           (unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_INTERNAL),
           (unsigned)heap_caps_get_free_size(MALLOC_CAP_SPIRAM));
  ESP_ERROR_CHECK(xTaskCreatePinnedToCore(run, "ocean", 64 * 1024, NULL, 5, NULL, 1)
                      == pdPASS ? ESP_OK : ESP_ERR_NO_MEM);
}
