#pragma once
#include <stddef.h>
#include "actors.h"

/* .mote v1 borrows immutable, four-byte aligned storage for the lifetime of
 * the asset. Keep the asset itself at a fixed address after opening it. */
typedef struct {
  actor scene;
  uint16_t sky[2 * SCREEN];
} mote_asset;

bool mote_open(mote_asset *asset, const void *data, size_t length);
/* The rasterizer shares scratch storage. Serialize draws on the render thread.
 * out has SCREEN * SCREEN pixels. Phase is in cycles, angles are in radians. */
void mote_draw(const mote_asset *asset, float phase, float pitch, float yaw, bool bgr565,
               uint16_t *out);
