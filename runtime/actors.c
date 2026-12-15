#include "actors.h"
#include <math.h>

#define MAX_BONES 32
#define UNITS (1.0f / 4096)
#define TAU 6.283185307f
_Static_assert(sizeof(skinned_vertex) == 16 && sizeof(joint) == 8 && sizeof(keyframe) == 14,
               "skin ABI");
#ifndef MOTE_LIBRARY
#include "actors.inc"

const actor *const scenes[ACTORS] = {
#ifdef MOTE_DEMO
    &fox, &orca,
#endif
    &app};
#endif

typedef struct {
  float r[3][3], t[3];
} affine;
typedef struct {
  float p[3], n[3];
} transformed;

static inline float dot(const float *row, const float *v) {
  return row[0] * v[0] + row[1] * v[1] + row[2] * v[2];
}

/* Shortest-arc nlerp, including the last-to-first interval. */
static affine interpolate(const keyframe *a, const keyframe *b, float f) {
  float q[4], sign = 0, length = 0;
  for (int i = 0; i < 4; ++i)
    sign += (float)a->q[i] * b->q[i];
  for (int i = 0; i < 4; ++i) {
    q[i] = (1 - f) * a->q[i] + (sign < 0 ? -f : f) * b->q[i];
    length += q[i] * q[i];
  }
  const float k = 2 / length, x = q[0], y = q[1], z = q[2], w = q[3];
  affine m = {.r = {{1 - k * (y * y + z * z), k * (x * y - z * w), k * (x * z + y * w)},
                    {k * (x * y + z * w), 1 - k * (x * x + z * z), k * (y * z - x * w)},
                    {k * (x * z - y * w), k * (y * z + x * w), 1 - k * (x * x + y * y)}}};
  for (int i = 0; i < 3; ++i)
    m.t[i] = UNITS * (a->translation[i] + f * (b->translation[i] - a->translation[i]));
  return m;
}

/* Rest rotations are identity, so inverse bind subtracts the mesh-space pivot.
 * Parent indices precede their children. Keep one skinning matrix per joint. */
static void palette(const actor *a, float phase, affine *matrices) {
  float frame = (phase - floorf(phase)) * a->key_count;
  if (frame >= a->key_count)
    frame = 0;
  const unsigned i = (unsigned)frame, next = (i + 1) % a->key_count;
  const keyframe *first = a->keys + i * a->joint_count, *second = a->keys + next * a->joint_count;
  for (unsigned j = 0; j < a->joint_count; ++j) {
    const affine local = interpolate(first + j, second + j, frame - i);
    affine *dst = matrices + j;
    if (!a->joints) {
      *dst = local; /* .mote keys are already rest-world to posed-world transforms. */
      continue;
    }
    const joint *bind = a->joints + j;
    float pivot[3];
    for (int k = 0; k < 3; ++k)
      pivot[k] = UNITS * bind->pivot[k];
    if (bind->parent < 0) {
      *dst = local;
    } else {
      const affine *parent = matrices + bind->parent;
      float origin[3];
      for (int k = 0; k < 3; ++k)
        origin[k] = local.t[k] + UNITS * a->joints[bind->parent].pivot[k];
      for (int k = 0; k < 3; ++k) {
        const float *p = parent->r[k];
        for (int c = 0; c < 3; ++c)
          dst->r[k][c] = p[0] * local.r[0][c] + p[1] * local.r[1][c] + p[2] * local.r[2][c];
        dst->t[k] = dot(p, origin) + parent->t[k];
      }
    }
    for (int k = 0; k < 3; ++k)
      dst->t[k] -= dot(dst->r[k], pivot);
  }
}

static inline transformed skin(const skinned_vertex *v, const affine *bones) {
  transformed base, out;
  for (int k = 0; k < 3; ++k) {
    base.p[k] = v->base.position[k] * UNITS;
    base.n[k] = v->base.normal[k] * (1.0f / 127);
  }
  if (!v->a && !v->weight)
    return base; /* scenery */
  const affine *a = bones + v->a, *b = bones + v->b;
  for (int k = 0; k < 3; ++k) {
    out.p[k] = dot(a->r[k], base.p) + a->t[k];
    out.n[k] = dot(a->r[k], base.n);
    if (v->weight) {
      float w = v->weight * (1.0f / 255);
      out.p[k] += (dot(b->r[k], base.p) + b->t[k] - out.p[k]) * w;
      out.n[k] += (dot(b->r[k], base.n) - out.n[k]) * w;
    }
  }
  return out;
}

/* Compose the author camera with the optional touch orbit around world zero.
 * Shading uses world-space normals, so moving a camera leaves the light fixed. */
static void project_scene(const actor *a, const affine *bones, float pitch, float yaw,
                          projected *screen) {
  const scene_view *camera = a->view;
  const float *lens = camera->lens;
  float m[16], view[3][3];
  rotate(m, (pose){pitch, yaw, 0, 0});
  for (int k = 0; k < 3; ++k)
    for (int j = 0; j < 3; ++j)
      view[k][j] = dot(camera->view[k], m + j * 4);
  for (unsigned i = 0; i < a->point_count; ++i) {
    const transformed v = skin(a->points + i, bones);
    const float d = -(dot(view[2], v.p) + camera->view[2][3]);
    if (d < lens[2] || d > lens[3]) {
      screen[i] = (projected){0};
      continue;
    }
    const float w = 1 / d;
    const float x = SCREEN * 0.5f + (SCREEN / 480.0f) * lens[0] * w * (dot(view[0], v.p) + camera->view[0][3]);
    const float y = SCREEN * 0.5f - (SCREEN / 480.0f) * lens[1] * w * (dot(view[1], v.p) + camera->view[1][3]);
    if (fabsf(x) > 1e6f || fabsf(y) > 1e6f) {
      screen[i] = (projected){0};
      continue;
    }
    screen[i] = (projected){x, y, 0.49f * lens[2] * w,
                            m[0] * v.n[0] + m[4] * v.n[1] + m[8] * v.n[2],
                            m[1] * v.n[0] + m[5] * v.n[1] + m[9] * v.n[2],
                            m[2] * v.n[0] + m[6] * v.n[1] + m[10] * v.n[2]};
  }
}

void actor_transform(const actor *a, float phase, float pitch, float yaw, projected *screen) {
  affine bones[MAX_BONES];
  palette(a, phase, bones);
  if (a->view) {
    project_scene(a, bones, pitch, yaw, screen);
    return;
  }
#ifdef MOTE_DEMO
  const bool land = a == &fox;
  const float orbit = sinf(TAU * phase), focal = land ? 870 : 805;
  float m[16];
  rotate(m, (pose){pitch + (land ? 0.185f : 0.171f) + 0.034f * orbit,
                   yaw + (land ? 0.41f : 0.39f) + 0.18f * orbit, 0, focal});
  const float camera[3][3] = {{m[0], m[4], m[8]}, {m[1], m[5], m[9]}, {m[2], m[6], m[10]}};
  for (unsigned i = 0; i < a->point_count; ++i) {
    const transformed v = skin(a->points + i, bones);
    const float w = 1 / (5.65f - dot(camera[2], v.p));
    screen[i] = (projected){240 + focal * w * dot(camera[0], v.p),
                            (land ? 244 : 229) - focal * w * dot(camera[1], v.p),
                            w,
                            dot(camera[0], v.n),
                            dot(camera[1], v.n),
                            dot(camera[2], v.n)};
  }
#endif
}

static inline unsigned channel(float v) { return (unsigned)fminf(255, v); }

void actor_light(const actor *a, const projected *screen, uint32_t *colors) {
  if (a->view) {
    const scene_view *v = a->view;
    for (unsigned i = 0; i < a->point_count; ++i) {
      const skinned_vertex *point = a->points + i;
      const uint8_t *rgb = point->base.rgb;
      if (point->unlit) {
        colors[i] = (rgb[0] << 16) | (rgb[1] << 8) | rgb[2];
        continue;
      }
      const float n[] = {screen[i].nx, screen[i].ny, screen[i].nz};
      const float diffuse = fmaxf(0, dot(v->direction, n));
      unsigned color = 0;
      for (int k = 0; k < 3; ++k) {
        /* Lambert diffuse in linear space, approximate gamma 2 for sRGB. */
        float light = fmaxf(0, v->ambient[k] + v->sun[k] * diffuse) * (1.0f / 3.14159265f);
        color = (color << 8) | channel(rgb[k] * sqrtf(light));
      }
      colors[i] = color;
    }
    return;
  }
#ifdef MOTE_DEMO
  const bool land = a == &fox;
  for (unsigned i = 0; i < a->point_count; ++i) {
    const uint8_t *c = a->points[i].base.rgb;
    float x = screen[i].nx, y = screen[i].ny, z = screen[i].nz;
    float diffuse = 0.67f + 0.46f * fmaxf(0, -0.55f * x + 0.68f * y + 0.48f * z) +
                    0.19f * fmaxf(0, 0.63f * x - 0.4f * y + 0.2f * z);
    float rim = fmaxf(0, 0.89f * y - 0.42f * x - 0.14f * z);
    rim *= rim;
    float spec = fmaxf(0, -0.35f * x + 0.55f * y + 0.75f * z);
    spec *= spec;
    spec *= spec;
    spec *= spec;
    spec = (land ? 19 : 58) * spec * spec;
    colors[i] = (channel(diffuse * c[0] + spec + (land ? 60 : 4) * rim) << 16) |
                (channel(diffuse * c[1] + spec + (land ? 47 : 74) * rim) << 8) |
                channel(diffuse * c[2] + spec + (land ? 28 : 115) * rim);
  }
#endif
}
