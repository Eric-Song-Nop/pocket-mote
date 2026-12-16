#pragma once
#include <stdint.h>

struct JSContext;

#ifdef __cplusplus
extern "C" {
#endif

void stopwatch_dial_init(void);
void stopwatch_dial_on_guest_ready(void *context, struct JSContext *js_ctx);
uint32_t stopwatch_dial_buttons(void *context);

#ifdef __cplusplus
}
#endif
