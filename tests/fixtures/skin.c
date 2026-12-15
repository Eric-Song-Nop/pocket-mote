/* Inspect mesh-space vertices before projection using the device implementation. */
#include <stdio.h>
#include "actors.c"

int main(void) {
  const float phases[] = {0, 0.125f, 0.236f, 0.359375f, 0.5f, 0.63f, 0.875f, 0.991f, 1};
  affine bones[MAX_BONES];
  for (unsigned s = 0; s < APP; ++s) {
    const actor *a = scenes[s];
    for (unsigned i = 0; i < sizeof(phases) / sizeof(*phases); ++i) {
      palette(a, phases[i], bones);
      fwrite(phases + i, sizeof(float), 1, stdout);
      for (unsigned j = 0; j < a->point_count; ++j) {
        transformed v = skin(a->points + j, bones);
        fwrite(v.p, sizeof(v.p), 1, stdout);
      }
    }
  }
  return ferror(stdout);
}
