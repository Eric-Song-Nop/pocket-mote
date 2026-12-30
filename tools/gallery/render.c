/* Use the board's actual .mote reader, transform and RGB565 rasterizer. */
#include "mote_asset.h"
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static _Alignas(4) unsigned char data[128 * 1024];
static projected points[MAX_POINTS];
static uint16_t pixels[SCREEN * SCREEN];

static void sweep(const actor *a) {
  float peak = 0;
  unsigned outside = 0, poses = 0, clipped = 0;
  for (int p = -4; p <= 4; ++p)
    for (int y = 0; y < 24; ++y)
      for (unsigned k = 0; k < a->key_count; ++k) {
        actor_transform(a, (float)k / a->key_count, p / 4.f, y * 6.28318530718f / 24, points);
        float far = 0;
        for (unsigned i = 0; i < a->point_count; ++i) {
          if (points[i].w == 0) ++clipped;
          far = fmaxf(far, fmaxf(fabsf(points[i].x - SCREEN / 2), fabsf(points[i].y - SCREEN / 2)));
        }
        if (far >= SCREEN / 2 - .5f) ++outside;
        peak = fmaxf(peak, far);
        ++poses;
      }
  printf("%.6f %u %u %u\n", peak, outside, poses, clipped);
}

int main(int argc, char **argv) {
  if (argc != 3) return 1;
  FILE *f = fopen(argv[1], "rb");
  if (!f) return 2;
  size_t size = fread(data, 1, sizeof(data), f);
  int invalid = ferror(f) || fgetc(f) != EOF;
  fclose(f);
  mote_asset asset;
  if (invalid || !mote_open(&asset, data, size)) return 3;
  if (!strcmp(argv[2], "sweep")) {
    sweep(&asset.scene);
    return 0;
  }
  int orbit = !strcmp(argv[2], "orbit");
  int frames = orbit ? 8 : atoi(argv[2]);
  if (frames < 1 || frames > 600) return 4;
  for (int i = 0; i < frames; ++i) {
    float t = (float)i / frames;
    mote_draw(&asset, orbit ? 0 : t, 0, orbit ? 6.28318530718f * t : 0, false, pixels);
    if (fwrite(pixels, sizeof(pixels), 1, stdout) != 1) return 5;
  }
  return 0;
}
