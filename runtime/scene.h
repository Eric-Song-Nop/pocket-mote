#pragma once
#include <stdbool.h>
#include <stdint.h>

#ifndef MOTE_SIZE
#define MOTE_SIZE 480
#endif
#define SCREEN MOTE_SIZE
#define MAX_FACES 1536
/* The rigid models share projection buffers with the larger scenes. A port
 * whose scenes are smaller may lower both: the projection, colour and bin
 * buffers scale with them (about 27 bytes per point and 1.5 per cell at 256
 * px), and asset.c rejects a scene above them. */
#ifndef MAX_POINTS
#define MAX_POINTS 2816
#endif
#ifndef MAX_CELLS
#define MAX_CELLS 3072
#endif
#define BACKGROUND 0x080c18u
#define FOCAL 640.0f
#define DISTANCE 3.2f

/* Baked by bake.ts. The packed vertex is also read by device.ts. */
typedef struct {
  int16_t position[3];
  int8_t normal[3];
  uint8_t rgb[3];
} vertex;
typedef struct {
  uint16_t index[4];
} mesh_quad;
/* A closed grid has one quad per welded vertex. */
typedef struct {
  const vertex *vertices;
  const mesh_quad *faces;
  uint16_t count;
} model;
typedef struct {
  float x, y, w; /* screen position and reciprocal camera distance */
  float nx, ny, nz;
} projected;
typedef struct {
  float pitch, yaw, roll, focal;
} pose;
typedef struct {
  uint32_t faces, wait_cycles, copy_cycles;
} stats;

_Static_assert(sizeof(vertex) == 12 && sizeof(projected) == 24 && sizeof(mesh_quad) == 8, "mesh ABI");

#ifndef MOTE_NATIVE_ONLY
bool js_start(vertex *vertices, float *matrix, projected *screen, unsigned capacity);
bool js_frame(pose angles, unsigned count);
#endif
void project(const vertex *vertices, projected *screen, unsigned count, const float m[16], float focal);
void rotate(float m[16], pose angles);
void illuminate(const vertex *vertices, const projected *screen, unsigned count, uint32_t *colors);
stats quads_draw(uint16_t *pixels, const projected *screen, const uint32_t *colors,
                 const mesh_quad *faces, unsigned count);
stats raster_draw(uint16_t *pixels, const projected *screen, const uint32_t *colors,
                  const mesh_quad *faces, unsigned count, const uint16_t *runs, bool cpu_copy);
