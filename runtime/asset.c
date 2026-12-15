#include "mote_asset.h"
#include <math.h>
#include <string.h>

#if __BYTE_ORDER__ != __ORDER_LITTLE_ENDIAN__
#error "The zero-copy Mote reader requires a little-endian target"
#endif

typedef struct {
  char magic[4];
  uint16_t version, header;
  uint32_t bytes;
  uint16_t points, cells, slots, keys;
  float seconds;
  uint16_t background, flags;
  scene_view camera;
} file_header;
_Static_assert(sizeof(file_header) == 128 && offsetof(file_header, camera) == 28, "Mote v1");

bool mote_open(mote_asset *asset, const void *data, size_t length) {
  if (!asset || !data || ((uintptr_t)data & 3u) || length < sizeof(file_header))
    return false;
  const file_header *h = data;
  if (memcmp(h->magic, "MOTE", 4) || h->version != 1 || h->flags || h->header != sizeof(*h) ||
      h->bytes != length || !h->points || h->points > MAX_POINTS || !h->cells ||
      h->cells > MAX_CELLS || !h->slots || h->slots > 32 || (h->keys != 1 && h->keys != 48) ||
      !isfinite(h->seconds) || h->seconds < 0.001f ||
      length != sizeof(*h) + h->points * sizeof(skinned_vertex) + h->cells * sizeof(mesh_quad) +
                    h->slots * h->keys * sizeof(keyframe))
    return false;
  float values[25];
  memcpy(values, &h->camera, sizeof(values));
  for (unsigned i = 0; i < 25; ++i)
    if (!isfinite(values[i]) || fabsf(values[i]) > 1e8f)
      return false;
  const float *lens = h->camera.lens;
  if (lens[0] <= 0 || lens[1] <= 0 || lens[2] < 1e-6f || lens[3] <= lens[2])
    return false;
  const skinned_vertex *points = (const void *)(h + 1);
  const mesh_quad *cells = (const void *)(points + h->points);
  const keyframe *keys = (const void *)(cells + h->cells);
  for (unsigned i = 0; i < h->points; ++i)
    if (points[i].a >= h->slots || points[i].b >= h->slots || points[i].unlit > 1)
      return false;
  for (unsigned i = 0; i < h->cells; ++i)
    for (unsigned k = 0; k < 4; ++k)
      if (cells[i].index[k] >= h->points)
        return false;
  for (unsigned i = 0; i < h->keys * h->slots; ++i) {
    float norm = 0;
    for (int k = 0; k < 4; ++k)
      norm += (float)keys[i].q[k] * keys[i].q[k];
    if (norm < 1.07e9f || norm > 1.08e9f)
      return false;
  }
  for (unsigned i = 0; i < SCREEN; ++i) {
    asset->sky[2 * i] = SCREEN;
    asset->sky[2 * i + 1] = h->background;
  }
  asset->scene = (actor){"app",     points,   cells,    NULL,    keys,       asset->sky,
                         h->points, h->cells, h->slots, h->keys, h->seconds, &h->camera};
  return true;
}

void mote_draw(const mote_asset *asset, float phase, float pitch, float yaw, bool bgr565,
               uint16_t *out) {
  static projected screen[MAX_POINTS];
  static uint32_t colors[MAX_POINTS];
  static uint16_t swapped[2 * SCREEN];
  const actor *a = &asset->scene;
  actor_transform(a, phase, pitch, yaw, screen);
  actor_light(a, screen, colors);
  if (bgr565) {
    /* Swap once per vertex instead of once per pixel. */
    for (unsigned i = 0; i < a->point_count; ++i) {
      uint32_t c = colors[i];
      colors[i] = ((c & 255) << 16) | (c & 0xff00) | (c >> 16);
    }
    const unsigned bg = asset->sky[1];
    for (unsigned i = 0; i < SCREEN; ++i) {
      swapped[2 * i] = SCREEN;
      swapped[2 * i + 1] = (bg >> 11) | (bg & 0x7e0) | ((bg & 31) << 11);
    }
  }
  raster_draw(out, screen, colors, a->cells, a->cell_count, bgr565 ? swapped : a->sky, true);
}
