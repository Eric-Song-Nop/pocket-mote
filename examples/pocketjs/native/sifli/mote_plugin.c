#include "mote_plugin.h"
#include "bf0_hal.h"
#include "mote_quickjs.h"
#include <rtthread.h>

static pocket_mote *g_mote;

static uint32_t mote_millis(void) {
  return (uint32_t)((uint64_t)rt_tick_get() * 1000 / RT_TICK_PER_SECOND);
}

static uint32_t mote_cycles(void) {
  return HAL_DBG_DWT_GetCycles();
}

void mote_plugin_on_guest_ready(void *context, struct JSContext *js_ctx) {
  (void)context;
  g_mote = pocket_mote_attach(js_ctx, mote_millis, mote_cycles);
  if (!g_mote) {
    rt_kprintf("[mote] pocket_mote_attach failed\n");
  }
}

int32_t mote_plugin_before_present(void *context, pocket_runtime *runtime) {
  (void)context;
  if (!g_mote) {
    return POCKET_STATUS_FAILED;
  }
  return pocket_mote_draw(g_mote, runtime, NULL);
}
