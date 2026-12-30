#include "mote_plugin.h"
#include "esp_cpu.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "mote_quickjs.h"

static const char *TAG = "mote_plugin";
static pocket_mote *g_mote;
#ifdef MOTE_SUGARAT_PROFILE
void mote_profile_frame(const pocket_mote_stats *frame);
#endif

static uint32_t mote_millis(void) {
  return (uint32_t)(esp_timer_get_time() / 1000);
}

static uint32_t mote_cycles(void) {
  return (uint32_t)esp_cpu_get_cycle_count();
}

void mote_plugin_on_guest_ready(void *context, struct JSContext *js_ctx) {
  (void)context;
  g_mote = pocket_mote_attach(js_ctx, mote_millis, mote_cycles);
  if (!g_mote) {
    ESP_LOGE(TAG, "pocket_mote_attach failed");
  }
}

int32_t mote_plugin_before_present(void *context, pocket_runtime *runtime) {
  (void)context;
  if (!g_mote) {
    return POCKET_STATUS_FAILED;
  }
#ifdef MOTE_SUGARAT_PROFILE
  pocket_mote_stats frame = {0};
  int32_t status = pocket_mote_draw(g_mote, runtime, &frame);
  if (status == POCKET_STATUS_OK && frame.frames)
    mote_profile_frame(&frame);
  return status;
#else
  return pocket_mote_draw(g_mote, runtime, NULL);
#endif
}
