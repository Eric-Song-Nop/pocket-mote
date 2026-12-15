#include "scene.h"
#include <math.h>
#include <string.h>

/* Match Three's default XYZ Euler order and column-major Matrix4. */
void rotate(float m[16], pose angles) {
  float a = cosf(angles.pitch), b = sinf(angles.pitch);
  float c = cosf(angles.yaw), d = sinf(angles.yaw);
  float e = cosf(angles.roll), f = sinf(angles.roll);
  float r[16] = {c * e,
                 a * f + b * d * e,
                 b * f - a * d * e,
                 0,
                 -c * f,
                 a * e - b * d * f,
                 b * e + a * d * f,
                 0,
                 d,
                 -b * c,
                 a * c,
                 0,
                 0,
                 0,
                 0,
                 1};
  memcpy(m, r, sizeof(r));
}

void project(const vertex *vertices, projected *screen, unsigned count, const float m[16], float focal) {
  const float pos = 1.0f / 32767, norm = 1.0f / 127;
  for (unsigned i = 0; i < count; i++) {
    const vertex *v = &vertices[i];
    const float x = v->position[0] * pos, y = v->position[1] * pos, z = v->position[2] * pos;
    const float u = v->normal[0] * norm, t = v->normal[1] * norm, s = v->normal[2] * norm;
    const float w = 1 / (DISTANCE - (m[2] * x + m[6] * y + m[10] * z));
    screen[i] = (projected){SCREEN / 2 + focal * w * (m[0] * x + m[4] * y + m[8] * z),
                            SCREEN / 2 - focal * w * (m[1] * x + m[5] * y + m[9] * z),
                            w,
                            m[0] * u + m[4] * t + m[8] * s,
                            m[1] * u + m[5] * t + m[9] * s,
                            m[2] * u + m[6] * t + m[10] * s};
  }
}

static uint32_t channel(float v) {
  return (uint32_t)fminf(255, v);
}

/* Two soft lights, a white highlight and a blue rim in view space. */
void illuminate(const vertex *vertices, const projected *screen, unsigned count, uint32_t *colors) {
  for (unsigned i = 0; i < count; i++) {
    float x = screen[i].nx, y = screen[i].ny, z = screen[i].nz;
    float diffuse = 0.27f + fmaxf(0, -0.46f * x + 0.61f * y + 0.57f * z) +
                    fmaxf(0, 0.36f * x - 0.24f * y + 0.07f * z);
    float spec = fmaxf(0, -0.29f * x + 0.40f * y + 0.87f * z);
    spec *= spec;
    spec *= spec;
    spec *= spec;
    spec = 175 * spec * spec;
    float rim = fmaxf(0, 1 - fabsf(z));
    rim = 85 * rim * rim * rim;
    const uint8_t *c = vertices[i].rgb;
    colors[i] = 0xff000000u | channel(diffuse * c[0] + spec + rim * 0.25f) << 16 |
                channel(diffuse * c[1] + spec + rim * 0.75f) << 8 | channel(diffuse * c[2] + spec + rim);
  }
}
