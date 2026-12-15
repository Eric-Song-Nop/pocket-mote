/* Feed the board's exact vertex layout and C projection to the Three.js test. */
#include "scene.h"
#include "models.inc"
#include <stdio.h>

int main(void) {
  const model *meshes[] = {&coarse, &fine, &heart};
  const pose samples[] = {{0, 0, 0, FOCAL}, {0.27f, 0.34f, -0.22f, FOCAL},
                          {-1.3f, 4.7f, 0.1f, 680}, {3.14f, -1.1f, 0.5f, 600}};
  float matrix[16];
  projected screen[MAX_FACES];
  for (unsigned m = 0; m < sizeof(meshes) / sizeof(*meshes); ++m) {
    const model *mesh = meshes[m];
    fwrite(mesh->vertices, sizeof(vertex), mesh->count, stdout);
    for (unsigned i = 0; i < sizeof(samples) / sizeof(*samples); ++i) {
      pose angles = samples[i];
      rotate(matrix, angles);
      project(mesh->vertices, screen, mesh->count, matrix, angles.focal);
      fwrite(&angles, sizeof(angles), 1, stdout);
      fwrite(matrix, sizeof(matrix), 1, stdout);
      fwrite(screen, sizeof(projected), mesh->count, stdout);
    }
  }
  return ferror(stdout) ? 1 : 0;
}
