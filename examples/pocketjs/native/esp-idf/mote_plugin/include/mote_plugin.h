#pragma once
#include "pocket_runtime.h"
#include <stdint.h>

struct JSContext;

#ifdef __cplusplus
extern "C" {
#endif

void mote_plugin_on_guest_ready(void *context, struct JSContext *js_ctx);
int32_t mote_plugin_before_present(void *context, pocket_runtime *runtime);

#ifdef __cplusplus
}
#endif
