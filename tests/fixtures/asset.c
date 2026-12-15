#include "mote_asset.h"
#include <stdio.h>
#include <stdlib.h>

static _Alignas(4) unsigned char data[128 * 1024];
static uint16_t pixels[SCREEN * SCREEN];

int main(void) {
  size_t n = fread(data, 1, sizeof(data), stdin);
  mote_asset a;
  if (!mote_open(&a, data, n) || mote_open(&a, data, n - 1) || mote_open(&a, data + 1, n - 1))
    return 1;
  const size_t cell = (const unsigned char *)a.scene.cells - data;
  const unsigned char high = data[cell + 1];
  data[cell + 1] = 255;
  if (mote_open(&a, data, n))
    return 2;
  data[cell + 1] = high;
  if (!mote_open(&a, data, n))
    return 3;
  for (int i = 0; i < 4; i++) {
    mote_draw(&a, i * 0.25f, 0, 0, false, pixels);
    if (fwrite(pixels, sizeof(pixels), 1, stdout) != 1)
      return 4;
  }
  return 0;
}
