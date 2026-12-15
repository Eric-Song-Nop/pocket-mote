#pragma once
#include "scene.h"

typedef struct {
  vertex base;
  uint8_t a, b, weight, unlit;
} skinned_vertex;
typedef struct {
  int16_t pivot[3], parent;
} joint;
typedef struct {
  int16_t q[4], translation[3];
} keyframe;
typedef struct {
  float view[3][4];    /* world to camera */
  float lens[4];       /* focal X/Y in pixels, near, far */
  float ambient[3], sun[3], direction[3];
} scene_view;
typedef struct {
  const char *name;
  const skinned_vertex *points;
  const mesh_quad *cells;
  const joint *joints;
  const keyframe *keys;
  const uint16_t *sky;
  unsigned point_count, cell_count, joint_count, key_count;
  float seconds;
  const scene_view *view;
} actor;
enum {
#ifdef MOTE_DEMO
  FOX, ORCA,
#endif
  APP, ACTORS
};
extern const actor *const scenes[ACTORS];

/* phase is measured in cycles. Drag offsets are in radians. */
void actor_transform(const actor *a, float phase, float pitch, float yaw, projected *screen);
void actor_light(const actor *a, const projected *screen, uint32_t *colors);
