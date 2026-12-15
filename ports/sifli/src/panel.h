#pragma once
#include "scene.h"

bool panel_open(void);
bool panel_input(pose *angles);
bool panel_key(void);
bool panel_down(void);
void panel_present(const uint16_t *pixels);
void panel_wait(void);
