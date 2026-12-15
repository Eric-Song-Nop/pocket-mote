/* Matrix-layer renderer adapted from Mosaico model3d. Each lit vertex
 * supplies one of the four corner texels. EPIC interpolates the 2x2 patch. */
#include "scene.h"

#include <math.h>
#include <rtthread.h>
#include <string.h>

#include "bf0_hal.h"
#include "ll/ll_epic.h"

#define BUCKETS 512u
#define GROW 0.5f
#define NONE 0xFFFFu

static uint16_t g_buckets[BUCKETS], g_next[MAX_FACES];

static void wait_epic(stats *info) {
  uint32_t start = HAL_DBG_DWT_GetCycles();
  while (ll_epic_is_busy(hwp_epic)) {
  }
  info->wait_cycles += HAL_DBG_DWT_GetCycles() - start;
}

/* Mean reciprocal depth orders a closed surface without a depth buffer.
 * Intersecting faces can still occlude one another in the wrong order. */
static void sort_faces(const projected *screen, const mesh_quad *faces, unsigned count) {
  const float distance = DISTANCE;
  const float far = 1.0f / (distance + 1.0f),
              scale = (BUCKETS - 1) / (1.0f / (distance - 1.0f) - far) / 4.0f;
  memset(g_buckets, 0xFF, sizeof(g_buckets));
  for (uint32_t i = 0; i < count; i++) {
    const uint16_t *q = faces[i].index;
    const projected *a = &screen[q[0]], *b = &screen[q[1]], *c = &screen[q[2]], *d = &screen[q[3]];
    /* Faces that look away, and those under a quarter pixel thick. */
    const float acx = c->x - a->x, acy = c->y - a->y, bdx = d->x - b->x, bdy = d->y - b->y;
    const float area = bdx * acy - acx * bdy; /* twice the face's */
    if (area <= 0 || area * area < 0.12f * (acx * acx + acy * acy + bdx * bdx + bdy * bdy))
      continue;
    const int32_t at = (int32_t)((a->w + b->w + c->w + d->w - 4.0f * far) * scale);
    const uint32_t bucket = at < 0 ? 0 : at >= (int32_t)BUCKETS ? BUCKETS - 1 : (uint32_t)at;
    g_next[i] = g_buckets[bucket];
    g_buckets[bucket] = (uint16_t)i;
  }
}

/* Move the corners toward the parallelogram with the same middle and mean sides. */
static void flatten(float v[4], float amount) {
  const float middle = (v[0] + v[1] + v[2] + v[3]) * 0.25f;
  const float a = (v[1] - v[0] + v[2] - v[3]) * 0.25f, b = (v[3] - v[0] + v[2] - v[1]) * 0.25f;
  v[0] += (middle - a - b - v[0]) * amount;
  v[1] += (middle + a - b - v[1]) * amount;
  v[2] += (middle + a + b - v[2]) * amount;
  v[3] += (middle - a + b - v[3]) * amount;
}

/* Make a face convex, keep the map's horizon away from it, and push its sides
 * out by GROW pixels so that it covers the seams to its neighbors. */
static int shape_face(float x[4], float y[4]) {
  for (int attempt = 0;; attempt++) {
    const float dx1 = x[1] - x[2], dx2 = x[3] - x[2], sx = x[0] - x[1] + x[2] - x[3];
    const float dy1 = y[1] - y[2], dy2 = y[3] - y[2], sy = y[0] - y[1] + y[2] - y[3];
    const float i = dx1 * dy2 - dx2 * dy1, g = sx * dy2 - dx2 * sy, h = dx1 * sy - sx * dy1;
    const float low = 0.25f * i, high = 4.0f * i, b = i + g, d = i + h, c = i + g + h;
    if (i > 0 && b > low && d > low && c > low && b < high && d < high && c < high)
      break;
    if (attempt == 5)
      return 0;
    flatten(x, 0.5f);
    flatten(y, 0.5f);
  }
  const float ux = (x[1] - x[0] + x[2] - x[3]) * 0.5f, uy = (y[1] - y[0] + y[2] - y[3]) * 0.5f;
  const float vx = (x[3] - x[0] + x[2] - x[1]) * 0.5f, vy = (y[3] - y[0] + y[2] - y[1]) * 0.5f;
  const float u = sqrtf(ux * ux + uy * uy), v = sqrtf(vx * vx + vy * vy), area = fabsf(ux * vy - vx * uy);
  if (!(u > 0.01f && v > 0.01f))
    return 0;
  /* Along each side; an acute corner moves at most 2 pixels. */
  const float reach = fminf(GROW * u * v / fmaxf(area, 0.001f), 2.0f);
  const float ax = ux * reach / u, ay = uy * reach / u, bx = vx * reach / v, by = vy * reach / v;
  x[0] -= ax + bx, y[0] -= ay + by;
  x[1] += ax - bx, y[1] += ay - by;
  x[2] += ax + bx, y[2] += ay + by;
  x[3] += bx - ax, y[3] += by - ay;
  return 1;
}

/* The map from canvas pixels to texels for a face whose corners are at (x, y),
 * measured in pixel indices. False when its horizon crosses the canvas. */
static int texel_matrix(const float x[4], const float y[4], float width, float height, int32_t out[9]) {
  const float middle_x = width * 0.5f, middle_y = height * 0.5f;
  /* From the unit square to the quad, times `i`. */
  const float dx1 = x[1] - x[2], dx2 = x[3] - x[2], sx = x[0] - x[1] + x[2] - x[3];
  const float dy1 = y[1] - y[2], dy2 = y[3] - y[2], sy = y[0] - y[1] + y[2] - y[3];
  const float i = dx1 * dy2 - dx2 * dy1, g = sx * dy2 - dx2 * sy, h = dx1 * sy - sx * dy1;
  const float a = i * (x[1] - x[0]) + g * x[1], b = i * (x[3] - x[0]) + h * x[3], c = i * x[0];
  const float d = i * (y[1] - y[0]) + g * y[1], e = i * (y[3] - y[0]) + h * y[3], f = i * y[0];
  /* Its inverse, then scaled to texels; the corners are the middles of the corner texels. */
  const float w0 = d * h - e * g, w1 = b * g - a * h, w2 = a * e - b * d;
  const float weight = w0 * middle_x + w1 * middle_y + w2;
  if (!(fabsf(weight) > 1e-6f))
    return 0;
  for (int corner = 0; corner < 4; corner++) /* the horizon crosses the box */
    if ((w0 * (corner & 1 ? width : 0) + w1 * (corner & 2 ? height : 0) + w2) / weight < 0.1f)
      return 0;
  const float k = 1.0f / weight;
  const float m[9] = {(e * i - f * h) * k,
                      (c * h - b * i) * k,
                      (b * f - c * e) * k,
                      (f * g - d * i) * k,
                      (a * i - c * g) * k,
                      (c * d - a * f) * k,
                      w0 * k,
                      w1 * k,
                      w2 * k};
  for (int j = 0; j < 9; j++) {
    const float scaled = m[j] * (j % 3 == 2 ? 65536.0f : 1048576.0f);
    if (!(fabsf(scaled) < 2.1e9f))
      return 0;
    out[j] = (int32_t)scaled;
  }
  return 1;
}

static void draw_face(uint16_t *target, const projected *screen, const uint32_t *colors,
                      const uint16_t *q, stats *info) {
  float x[4], y[4], left = SCREEN, top = SCREEN, right = 0, bottom = 0;
  int32_t matrix[9];
  for (int i = 0; i < 4; i++) {
    const projected *v = &screen[q[i]];
    x[i] = v->x;
    y[i] = v->y;
  }
  if (!shape_face(x, y))
    return;
  for (int i = 0; i < 4; i++) {
    left = fminf(left, x[i]);
    right = fmaxf(right, x[i]);
    top = fminf(top, y[i]);
    bottom = fmaxf(bottom, y[i]);
  }
  /* The pixels whose middles are in the face's box. */
  int32_t x0 = (int32_t)ceilf(left - 0.5f), y0 = (int32_t)ceilf(top - 0.5f);
  int32_t x1 = (int32_t)ceilf(right - 0.5f), y1 = (int32_t)ceilf(bottom - 0.5f);
  x0 = x0 > 0 ? x0 : 0;
  y0 = y0 > 0 ? y0 : 0;
  x1 = x1 < SCREEN ? x1 : SCREEN;
  y1 = y1 < SCREEN ? y1 : SCREEN;
  if (x0 >= x1 || y0 >= y1)
    return;
  for (int i = 0; i < 4; i++) {
    x[i] -= (float)x0 + 0.5f;
    y[i] -= (float)y0 + 0.5f;
  }
  const float canvas_width = (float)(x1 - x0), canvas_height = (float)(y1 - y0);
  if (!texel_matrix(x, y, canvas_width, canvas_height, matrix)) {
    flatten(x, 1.0f); /* a parallelogram's map has no horizon */
    flatten(y, 1.0f);
    if (!texel_matrix(x, y, canvas_width, canvas_height, matrix))
      return;
  }
  /* Write the idle patch while the preceding command reads the other. */
  ALIGN(32) static uint32_t patches[2][4];
  uint32_t *texels = patches[info->faces++ & 1u];
  texels[0] = colors[q[0]];
  texels[1] = colors[q[1]];
  texels[2] = colors[q[3]];
  texels[3] = colors[q[2]];
  const uint32_t width = (uint32_t)(x1 - x0), height = (uint32_t)(y1 - y0);
  uint16_t *const at = target + y0 * SCREEN + x0;
  ll_epic_layer_config_t layer = {.address = (uint32_t)at,
                                  .stride = SCREEN * 2,
                                  .format = LL_EPIC_FORMAT_RGB565,
                                  .alpha = 255,
                                  .width = width,
                                  .height = height};
  wait_epic(info);
  ll_epic_set_canvas(hwp_epic, 0, 0, width, height);
  ll_epic_set_output(hwp_epic, LL_EPIC_OUTPUT_FORMAT_RGB565, (uint32_t)at, (SCREEN - width) * 2);
  ll_epic_config_layer(hwp_epic, 0, &layer, 0);
  layer.address = (uint32_t)texels;
  layer.stride = 2 * sizeof(uint32_t);
  layer.format = LL_EPIC_FORMAT_ARGB8888;
  ll_epic_config_matrix_layer(hwp_epic, &layer, 1, 1, matrix);
  __DSB();
  ll_epic_start(hwp_epic);
}

stats quads_draw(uint16_t *pixels, const projected *screen, const uint32_t *colors,
                 const mesh_quad *faces, unsigned count) {
  stats info = {0};
  ll_epic_disable_layer(hwp_epic, 0);
  ll_epic_disable_video_layer(hwp_epic);
  ll_epic_disable_matrix_layer(hwp_epic);
  ll_epic_set_canvas(hwp_epic, 0, 0, SCREEN, SCREEN);
  ll_epic_set_canvas_color(hwp_epic, BACKGROUND);
  ll_epic_set_output(hwp_epic, LL_EPIC_OUTPUT_FORMAT_RGB565, (uint32_t)pixels, 0);
  ll_epic_start(hwp_epic);
  sort_faces(screen, faces, count);
  for (uint32_t bucket = 0; bucket < BUCKETS; bucket++)
    for (uint32_t i = g_buckets[bucket]; i != NONE; i = g_next[i])
      draw_face(pixels, screen, colors, faces[i].index, &info);
  wait_epic(&info);
  return info;
}
