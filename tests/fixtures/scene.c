/* Compare the firmware's x, y, depth and color with the Three.js source. */
#include "actors.h"
#include <stdio.h>

int main(void) {
  static projected points[MAX_POINTS];
  static uint32_t colors[MAX_POINTS];
  const actor *a = scenes[APP];
  for (unsigned i = 0; i <= 48; ++i) {
    actor_transform(a, (float)i / 48, 0, 0, points);
    actor_light(a, points, colors);
    for (unsigned j = 0; j < a->point_count; ++j) {
      fwrite(&points[j], sizeof(float), 3, stdout);
      fwrite(&colors[j], sizeof(uint32_t), 1, stdout);
    }
  }
  return ferror(stdout);
}
