/* Single-scene player. The benchmark UI and interpreter live in the demo build. */
#include "actors.h"
#include "bf0_hal.h"
#include "mem_section.h"
#include "panel.h"
#include <math.h>
#include <rtthread.h>

L2_NON_RET_BSS_SECT_BEGIN(frambuf)
L2_NON_RET_BSS_SECT(frambuf, ALIGN(64) static uint16_t pixels[2][SCREEN * SCREEN]);
L2_NON_RET_BSS_SECT_END

static projected screen[MAX_POINTS];
static uint32_t colors[MAX_POINTS];

int main(void) {
  HAL_DBG_DWT_Init();
  if (!panel_open()) {
    rt_kprintf("[mote] panel failed\n");
    return -1;
  }
  const actor *a = scenes[APP];
  rt_kprintf("[mote] ready vertices=%u cells=%u keys=%u\n", a->point_count, a->cell_count, a->key_count);
  pose angles = {0};
  float phase = 0;
  unsigned back = 0;
  bool paused = false;
  rt_tick_t previous = rt_tick_get();
  for (;;) {
    rt_tick_t now = rt_tick_get();
    if (panel_key())
      paused = !paused;
    if (panel_input(&angles)) {
      angles = (pose){0};
      phase = 0;
    }
    angles.pitch = fmaxf(-1.57f, fminf(1.57f, angles.pitch));
    angles.yaw = fmodf(angles.yaw, 6.2831853f);
    if (!paused)
      phase = fmodf(phase + (float)(now - previous) / RT_TICK_PER_SECOND / a->seconds, 1.0f);
    previous = now;

    actor_transform(a, phase, angles.pitch, angles.yaw, screen);
    actor_light(a, screen, colors);
    raster_draw(pixels[back], screen, colors, a->cells, a->cell_count, a->sky, false);
    panel_present(pixels[back]);
    back ^= 1;
  }
}
