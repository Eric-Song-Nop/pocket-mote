/* Emit consecutive little-endian RGB565 frames for ffmpeg. */
#include "actors.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main(int argc, char **argv) {
  if (argc != 3) {
    fprintf(stderr, "usage: preview app|fox|orca frame-count\n");
    return 1;
  }
  const actor *a = NULL;
  for (int i = 0; i < ACTORS; ++i)
    if (!strcmp(argv[1], scenes[i]->name))
      a = scenes[i];
  if (a && !strcmp(argv[2], "duration")) {
    printf("%f\n", a->seconds);
    return 0;
  }
  const int frames = atoi(argv[2]);
  if (!a || frames < 1)
    return 1;
  static projected screen[MAX_POINTS];
  static uint32_t colors[MAX_POINTS];
  static uint16_t pixels[SCREEN * SCREEN];
  for (int i = 0; i < frames; ++i) {
    actor_transform(a, (float)i / frames, 0, 0, screen);
    actor_light(a, screen, colors);
    raster_draw(pixels, screen, colors, a->cells, a->cell_count, a->sky, true);
    if (fwrite(pixels, sizeof(pixels), 1, stdout) != 1)
      return 1;
  }
  return 0;
}
