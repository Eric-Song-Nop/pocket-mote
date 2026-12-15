/* Four adjacent RGB565 pixels with predicated depth and color writes.
 * The rasterizer passes a multiple of four and handles the tail in C. */
#pragma once
#include <arm_mve.h>
static inline void span4(uint16_t *tile, uint16_t *depth, unsigned n, uint32_t w, uint32_t r,
                         uint32_t g, uint32_t b, uint32_t dw, uint32_t dr, uint32_t dg, uint32_t db) {
  const uint32x4_t index = vidupq_n_u32(0, 1);
  uint32x4_t W = vmlaq_n_u32(vdupq_n_u32(w), index, dw);
  uint32x4_t R = vmlaq_n_u32(vdupq_n_u32(r), index, dr);
  uint32x4_t G = vmlaq_n_u32(vdupq_n_u32(g), index, dg);
  uint32x4_t B = vmlaq_n_u32(vdupq_n_u32(b), index, db);
  for (unsigned i = 0; i < n; i += 4) {
    uint32x4_t z = vshrq_n_u32(W, 14);
    mve_pred16_t vis = vcmphiq_u32(z, vldrhq_u32(depth + i));
    uint32x4_t rgb = ((R >> 12) & 0xf800u) | ((G >> 17) & 0x7e0u) | ((B >> 23) & 31u);
    vstrhq_p_u32(depth + i, z, vis);
    vstrhq_p_u32(tile + i, rgb, vis);
    W += dw * 4;
    R += dr * 4;
    G += dg * 4;
    B += db * 4;
  }
}
