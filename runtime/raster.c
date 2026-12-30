/* CPU comparison: the original two triangles of each Three.js cell, with
 * Gouraud shading and 16-bit reciprocal depth. The CPU or EPIC copies completed strips. */
#include "scene.h"

#include <math.h>
#include <string.h>
#if defined(MOTE_LIBRARY) && !defined(MOTE_HOST)
#define MOTE_HOST
#endif
#ifdef MOTE_HOST
#define ALIGN(n) _Alignas(n)
#else
#include "bf0_hal.h"
#include "ll/ll_epic.h"
#include <rtthread.h>
#endif

#if defined(MOTE_USE_MVE)
#if !defined(__ARM_FEATURE_MVE) || !(__ARM_FEATURE_MVE & 1)
#error "MOTE_USE_MVE needs integer Helium instructions"
#endif
#include "span_mve.h"
#endif

#if SCREEN % 24 == 0
#define ROWS 24
#else
#define ROWS 16
#endif
_Static_assert(SCREEN % ROWS == 0, "full strips");
#define WORDS ((MAX_CELLS * 2 + 31) / 32)
static uint32_t bins[SCREEN / ROWS][WORDS];
ALIGN(32) static uint16_t tiles[2][SCREEN * ROWS], depth[SCREEN * ROWS];

typedef struct {
  float x, y, w, r, g, b;
} sample;
static sample point(const projected *p, uint32_t color) {
  return (sample){p->x, p->y, p->w * 131072, (color >> 16) & 255, (color >> 8) & 255, color & 255};
}

/* First pixel whose center is at or beyond this edge. Xtensa GCC otherwise
 * emits a libm call and a second float-to-int conversion on every scanline. */
static inline int pixel_boundary(float edge) {
#if defined(__XTENSA__) && __XCHAL_HAVE_FP
  int pixel;
  __asm__("ceil.s %0, %1, 0" : "=a"(pixel) : "f"(edge - 0.5f));
  return pixel;
#else
  return (int)ceilf(edge - 0.5f);
#endif
}

static void triangle(uint16_t *tile, int top, sample a, sample b, sample c) {
  if (a.y > b.y) {
    sample t = a;
    a = b;
    b = t;
  }
  if (b.y > c.y) {
    sample t = b;
    b = c;
    c = t;
  }
  if (a.y > b.y) {
    sample t = a;
    a = b;
    b = t;
  }
  const int first = pixel_boundary(a.y), end = pixel_boundary(c.y);
  if (end <= top || first >= top + ROWS || first == end)
    return;
  /* For a plane over a triangle, the horizontal gradients are constant.
   * Find them at the widest span (the line through b). The edge a-c is
   * the reference for every row, including rows below b. */
  const float ac = 1 / (c.y - a.y);
  const float ab = b.y > a.y ? (b.x - a.x) / (b.y - a.y) : 0;
  const float bc = c.y > b.y ? (c.x - b.x) / (c.y - b.y) : 0;
  const float middle = (b.y - a.y) * ac;
  const float width = b.x - (a.x + (c.x - a.x) * middle);
  if (fabsf(width) < 0.0001f)
    return;
  const float inv = 1 / width;
  const float zw = (b.w - (a.w + (c.w - a.w) * middle)) * inv;
  const float zr = (b.r - (a.r + (c.r - a.r) * middle)) * inv;
  const float zg = (b.g - (a.g + (c.g - a.g) * middle)) * inv;
  const float zb = (b.b - (a.b + (c.b - a.b) * middle)) * inv;

  /* Depth has 14 fractional bits and RGB has 20. A subpixel triangle
   * cannot span two samples in a row, so its gradients need no integer
   * conversion (and could overflow if converted). */
  const bool wide = fabsf(width) >= 1;
  const int dw = wide ? (int)(zw * 16384) : 0;
  const int dr = wide ? (int)(zr * 1048576) : 0;
  const int dg = wide ? (int)(zg * 1048576) : 0;
  const int db = wide ? (int)(zb * 1048576) : 0;
  for (int y = first > top ? first : top; y < end && y < top + ROWS; ++y) {
    const float line = y + 0.5f, t = (line - a.y) * ac;
    const float x1 = a.x + (c.x - a.x) * t;
    const float x2 = line < b.y ? a.x + (line - a.y) * ab : b.x + (line - b.y) * bc;
    const int left = pixel_boundary(fminf(x1, x2)), right = pixel_boundary(fmaxf(x1, x2));
    const int start = left < 0 ? 0 : left, stop = right > SCREEN ? SCREEN : right;
    if (start >= stop)
      continue;
    const float dx = start + 0.5f - x1;
    unsigned at = (y - top) * SCREEN + start;
    const unsigned limit = at + stop - start;
    int w = (int)((a.w + (c.w - a.w) * t + zw * dx) * 16384);
    int r = (int)((a.r + (c.r - a.r) * t + zr * dx) * 1048576);
    int g = (int)((a.g + (c.g - a.g) * t + zg * dx) * 1048576);
    int blue = (int)((a.b + (c.b - a.b) * t + zb * dx) * 1048576);
#ifdef MOTE_USE_MVE
    const unsigned count = (limit - at) & ~3u;
    if (count) {
      span4(tile + at, depth + at, count, w, r, g, blue, dw, dr, dg, db);
      at += count;
      w += count * dw;
      r += count * dr;
      g += count * dg;
      blue += count * db;
    }
#endif
    for (; at < limit; ++at, w += dw, r += dr, g += dg, blue += db) {
      uint16_t z = (uint16_t)(w >> 14);
      if (z > depth[at]) {
        depth[at] = z;
        tile[at] = ((r >> 12) & 0xf800) | ((g >> 17) & 0x7e0) | ((blue >> 23) & 31);
      }
    }
  }
}

#ifndef MOTE_HOST
static void wait_copy(stats *info) {
  uint32_t t = HAL_DBG_DWT_GetCycles();
  while (ll_epic_is_busy(hwp_epic)) {
  }
  info->wait_cycles += HAL_DBG_DWT_GetCycles() - t;
}

#endif

stats raster_draw(uint16_t *pixels, const projected *screen, const uint32_t *colors,
                  const mesh_quad *faces, unsigned count, const uint16_t *runs, bool cpu_copy) {
  stats info = {0};
  /* One bit per triangle per strip, including triangles spanning many strips. */
  memset(bins, 0, sizeof(bins));
  for (unsigned i = 0; i < count * 2; i++) {
    const uint16_t *q = faces[i / 2].index;
    const projected *a = &screen[q[i & 1]], *b = &screen[q[1 + (i & 1)]], *c = &screen[q[3]];
    /* Zero reciprocal depth marks a vertex outside the camera depth range. */
    if (a->w <= 0 || b->w <= 0 || c->w <= 0)
      continue;
    if ((b->x - a->x) * (c->y - a->y) >= (c->x - a->x) * (b->y - a->y))
      continue;
    if (fmaxf(a->x, fmaxf(b->x, c->x)) < 0 || fminf(a->x, fminf(b->x, c->x)) >= SCREEN)
      continue;
    unsigned first = (unsigned)fmaxf(0, fminf(a->y, fminf(b->y, c->y))) / ROWS;
    unsigned last = (unsigned)fminf(SCREEN - 1, fmaxf(0, fmaxf(a->y, fmaxf(b->y, c->y)))) / ROWS;
    for (unsigned s = first; s <= last; ++s)
      bins[s][i / 32] |= 1u << (i % 32);
    info.faces++;
  }
#ifndef MOTE_HOST
  if (!cpu_copy) {
    ll_epic_disable_video_layer(hwp_epic);
    ll_epic_disable_matrix_layer(hwp_epic);
    ll_epic_set_canvas(hwp_epic, 0, 0, SCREEN, ROWS);
  }
#else
  cpu_copy = true;
#endif
  for (int s = 0; s < SCREEN / ROWS; ++s) {
    uint16_t *tile = tiles[s & 1];
    memset(depth, 0, sizeof(depth));
    if (runs) {
      /* Host emits complete scanlines, so a run never crosses a tile. */
      uint16_t *dst = tile;
      while (dst < tile + SCREEN * ROWS) {
        unsigned length = *runs++;
        uint16_t color = *runs++;
        while (length >= 4) {
          dst[0] = dst[1] = dst[2] = dst[3] = color;
          dst += 4;
          length -= 4;
        }
        while (length--)
          *dst++ = color;
      }
    } else {
      for (int i = 0; i < SCREEN * ROWS; ++i)
        tile[i] =
            ((BACKGROUND >> 8) & 0xf800) | ((BACKGROUND >> 5) & 0x7e0) | ((BACKGROUND >> 3) & 0x1f);
    }
    for (int word = 0; word < (int)((count * 2 + 31) / 32); ++word) {
      for (uint32_t bits = bins[s][word]; bits; bits &= bits - 1) {
        unsigned i = word * 32 + __builtin_ctz(bits);
        const uint16_t *q = faces[i / 2].index;
        unsigned a = q[i & 1], b = q[1 + (i & 1)], c = q[3];
        triangle(tile, s * ROWS, point(screen + a, colors[a]), point(screen + b, colors[b]),
                 point(screen + c, colors[c]));
      }
    }
    if (cpu_copy) {
#ifndef MOTE_HOST
      uint32_t start = HAL_DBG_DWT_GetCycles();
#endif
      memcpy(pixels + s * ROWS * SCREEN, tile, sizeof(tiles[0]));
#ifndef MOTE_HOST
      __DSB();
      info.copy_cycles += HAL_DBG_DWT_GetCycles() - start;
#endif
      continue;
    }
#ifndef MOTE_HOST
    wait_copy(&info);
    const ll_epic_layer_config_t layer = {.address = (uint32_t)tile,
                                          .stride = SCREEN * 2,
                                          .format = LL_EPIC_FORMAT_RGB565,
                                          .alpha = 255,
                                          .width = SCREEN,
                                          .height = ROWS};
    ll_epic_set_output(hwp_epic, LL_EPIC_OUTPUT_FORMAT_RGB565, (uint32_t)(pixels + s * ROWS * SCREEN),
                       0);
    ll_epic_config_layer(hwp_epic, 0, &layer, 1);
    __DSB();
    ll_epic_start(hwp_epic);
#endif
  }
#ifndef MOTE_HOST
  if (!cpu_copy)
    wait_copy(&info);
#endif
  return info;
}
