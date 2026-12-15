#include "actors.h"
#include <string.h>
static int semihost(int op, const void *s) {
  register int x __asm__("r0") = op;
  register const void *p __asm__("r1") = s;
  __asm__ volatile("bkpt 0xab" : "+r"(x) : "r"(p) : "memory");
  return x;
}
static void fail(void) {
  semihost(4, "FAULT\n");
  semihost(0x18, (void *)0x20023);
  for (;;) {
  }
}
static projected screen[MAX_POINTS];
static uint32_t colors[MAX_POINTS];
static uint16_t ref[SCREEN * SCREEN], dst[SCREEN * SCREEN];
stats simd_draw(uint16_t *, const projected *, const uint32_t *, const mesh_quad *, unsigned,
                const uint16_t *, bool);
__attribute__((noinline)) static void compare(void);
void reset(void) {
  *(volatile unsigned *)0xE000ED88 = 0xf00000;
  __asm__ volatile("dsb\nisb" ::: "memory");
  compare();
}
static void compare(void) {
  semihost(4, "Running M55 MVE compare\n");
  for (int i = 0; i < ACTORS; i++) {
    const actor *a = scenes[i];
    semihost(4, a->name);
    for (int f = 0; f < 60; f++) {
      actor_transform(a, (float)f / 60, 0, 0, screen);
      actor_light(a, screen, colors);
      raster_draw(ref, screen, colors, a->cells, a->cell_count, a->sky, true);
      simd_draw(dst, screen, colors, a->cells, a->cell_count, a->sky, true);
      if (memcmp(ref, dst, sizeof dst)) {
        semihost(4, " pixel mismatch\n");
        fail();
      }
    }
    semihost(4, " 60/60 identical RGB565 frames\n");
  }
  semihost(0x18, (void *)0x20026);
  for (;;) {
  }
}
__attribute__((section(".vectors"), used))
const uintptr_t vectors[] = {0x3007fff0,       (uintptr_t)&reset, (uintptr_t)&fail, (uintptr_t)&fail,
                             (uintptr_t)&fail, (uintptr_t)&fail,  (uintptr_t)&fail, (uintptr_t)&fail};
