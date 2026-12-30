/* Host timings for .mote files. Time the transform stage and the complete
 * PocketJS draw call. No LCD transfer, JS scheduling or disk I/O in timed loops. */
#define _POSIX_C_SOURCE 200809L
#include "mote_asset.h"
#include <stdio.h>
#include <stdlib.h>
#include <time.h>

enum { ROUNDS = 11, FRAMES = 192 };
static projected points[MAX_POINTS];
static uint16_t pixels[SCREEN * SCREEN];

static double micros(void) {
  struct timespec now;
  clock_gettime(CLOCK_MONOTONIC, &now);
  return now.tv_sec * 1e6 + now.tv_nsec * 1e-3;
}

static int compare(const void *a, const void *b) {
  const double x = *(const double *)a, y = *(const double *)b;
  return (x > y) - (x < y);
}

static double median(double samples[ROUNDS]) {
  qsort(samples, ROUNDS, sizeof(double), compare);
  return samples[ROUNDS / 2];
}

int main(int argc, char **argv) {
  if (argc < 2) {
    fprintf(stderr, "usage: %s scene.mote [scene.mote ...]\n", argv[0]);
    return 1;
  }
  for (int n = 1; n < argc; ++n) {
    static _Alignas(4) unsigned char data[128 * 1024];
    mote_asset asset;
    FILE *file = fopen(argv[n], "rb");
    if (!file) {
      perror(argv[n]);
      return 1;
    }
    size_t bytes = fread(data, 1, sizeof(data), file);
    fclose(file);
    if (!mote_open(&asset, data, bytes)) {
      fprintf(stderr, "Invalid asset: %s\n", argv[n]);
      return 1;
    }
    const actor *a = &asset.scene;
    unsigned fixed = 0, mixed = 0;
    for (unsigned i = 0; i < a->point_count; i++) {
      if (a->points[i].weight)
        mixed++;
      else if (!a->points[i].a)
        fixed++;
    }
    double transform[ROUNDS], draw[ROUNDS];
    // One warmup round, then sweep the whole loop each round.
    for (int r = -1; r < ROUNDS; ++r) {
      const double start = micros();
      for (int i = 0; i < FRAMES; ++i)
        actor_transform(a, (float)i / FRAMES, 0, 0, points);
      const double middle = micros();
      for (int i = 0; i < FRAMES; ++i)
        mote_draw(&asset, (float)i / FRAMES, 0, 0, true, pixels);
      const double end = micros();
      if (r >= 0) {
        transform[r] = (middle - start) / FRAMES;
        draw[r] = (end - middle) / FRAMES;
      }
    }
    printf("%s: %zu B, %u vertices (%u static, %u blended), %u cells, %u transforms, "
           "%u keys, transform %.2f us, total %.2f us/frame\n",
           argv[n], bytes, a->point_count, fixed, mixed, a->cell_count, a->joint_count,
           a->key_count, median(transform), median(draw));
  }
  return 0;
}
