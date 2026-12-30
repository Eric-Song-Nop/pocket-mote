// Opt-in USB measurements for the 256px Sugarat gallery. Never dump a frame
// inside a timing window. A normal release does not link this translation unit.
#include "mote_quickjs.h"
#include "esp_heap_caps.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "sdkconfig.h"
#include <stdio.h>
#include <stdlib.h>

enum { WIDTH = MOTE_SIZE, CAPACITY = 360, WARMUP_US = 1000000, WINDOW_US = 4000000 };

static int by_time(const void *a, const void *b) {
  unsigned x = *(const unsigned *)a, y = *(const unsigned *)b;
  return (x > y) - (x < y);
}

// Emit the exact BGR565 texture, skipping only the solid background at
// the ends of each scanline. The host verifies all pixels before encoding.
static void snapshot(const pocket_mote_stats *frame) {
  static const char hex[] = "0123456789abcdef";
  static char row[WIDTH * 4 + 1];
  const uint16_t bg = frame->pixels[0];
  unsigned hash = 2166136261u;
  printf("MOTE_POSE keys=%u slots=%u phase=%.9g pitch=%.9g yaw=%.9g\n",
         frame->keys, frame->slots, frame->phase, frame->pitch, frame->yaw);
  printf("MOTE_BEGIN %u %u %04x\n", frame->points, frame->cells, bg);
  for (int y = 0; y < WIDTH; y++) {
    const uint16_t *p = frame->pixels + y * WIDTH;
    for (int x = 0; x < WIDTH; x++) hash = (hash ^ p[x]) * 16777619u;
    int left = 0, end = WIDTH;
    while (left < end && p[left] == bg) ++left;
    while (end > left && p[end - 1] == bg) --end;
    if (left == end) continue;
    int n = 0;
    for (int x = left; x < end; x++) {
      for (int k = 12; k >= 0; k -= 4) row[n++] = hex[(p[x] >> k) & 15];
    }
    row[n] = 0;
    printf("MOTE_ROW %d %d %s\n", y, left, row);
    vTaskDelay(2);
  }
  printf("MOTE_END %08x\n", hash);
  fflush(stdout);
}

void mote_profile_frame(const pocket_mote_stats *frame) {
  static unsigned points, cells, keys, slots, count, reports, captures;
  static unsigned draw[CAPACITY], intervals[CAPACITY];
  static int64_t previous, start, warm_until;
  static uint64_t draw_cycles, upload_cycles;
  int64_t now = esp_timer_get_time();
  // A still and its animated counterpart share the same vertex and cell counts.
  if (points != frame->points || cells != frame->cells || keys != frame->keys || slots != frame->slots) {
    points = frame->points;
    cells = frame->cells;
    keys = frame->keys;
    slots = frame->slots;
    reports = count = 0;
    draw_cycles = upload_cycles = 0;
    warm_until = now + WARMUP_US;
    printf("MOTE_OPEN %u %u keys=%u slots=%u\n", points, cells, keys, slots);
    // A still may never become dirty again. Capture the first frame while
    // it is available and start the warmup after the serial transfer.
    if (keys == 1 && captures < 6) {
      ++captures;
      snapshot(frame);
      warm_until = esp_timer_get_time() + WARMUP_US;
      return;
    }
  }
  if (now < warm_until || reports >= 2) return;
  if (warm_until) {
    previous = start = now;
    warm_until = 0;
    return;
  }
  unsigned mhz = CONFIG_ESP_DEFAULT_CPU_FREQ_MHZ;
  intervals[count] = (unsigned)(now - previous);
  previous = now;
  draw[count++] = frame->draw_cycles / mhz;
  draw_cycles += frame->draw_cycles;
  upload_cycles += frame->upload_cycles;
  if (count < CAPACITY && now - start < WINDOW_US) return;
  qsort(draw, count, sizeof(unsigned), by_time);
  qsort(intervals, count, sizeof(unsigned), by_time);
  unsigned p95 = (count * 95 + 99) / 100 - 1;
  printf("MOTE_STAT points=%u cells=%u frames=%u elapsed_us=%u draw_us=%u draw95_us=%u "
         "upload_us=%u gap95_us=%u max_gap_us=%u internal=%u psram=%u\n", points, cells, count,
         (unsigned)(now - start), (unsigned)(draw_cycles / mhz / count), draw[p95],
         (unsigned)(upload_cycles / mhz / count), intervals[p95], intervals[count - 1],
         (unsigned)heap_caps_get_free_size(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT),
         (unsigned)heap_caps_get_free_size(MALLOC_CAP_SPIRAM));
  if (++reports == 2 && keys > 1 && captures < 6) {
    ++captures;
    snapshot(frame);
  }
  start = now;
  count = 0;
  draw_cycles = upload_cycles = 0;
}
