#include "scene.h"
#ifndef MOTE_NATIVE_ONLY
#include <rtthread.h>
#include "allocator.h"
#include "bytecode.inc"
static JSContext *ctx;
static JSValue tick;

static bool check(JSValue result) {
  if (!JS_IsException(result))
    return true;
  JSValue ex = JS_GetException(ctx);
  const char *message = JS_ToCString(ctx, ex);
  rt_kprintf("[three] QuickJS: %s\n", message ? message : "exception");
  if (message)
    JS_FreeCString(ctx, message);
  JS_FreeValue(ctx, ex);
  return false;
}

/* All three arrays have static storage in SRAM. QuickJS borrows them for
 * the lifetime of the program. The only per-frame call is tick(). */
bool js_start(vertex *vertices, float *matrix, projected *screen, unsigned capacity) {
  if (mote_heap_init() != 0)
    return false;
  JSRuntime *rt = JS_NewRuntime2(&GUEST_ALLOCATOR, NULL);
  if (!rt)
    return false;
  JS_SetMaxStackSize(rt, 72 * 1024);
  ctx = JS_NewContext(rt);
  if (!ctx)
    return false;
  JSValue code = JS_ReadObject(ctx, bytecode, sizeof(bytecode), JS_READ_OBJ_BYTECODE);
  if (!check(code))
    return false;
  JSValue value = JS_EvalFunction(ctx, code);
  if (!check(value))
    return false;
  JS_FreeValue(ctx, value);
  JSValue global = JS_GetGlobalObject(ctx);
  JSValue mount = JS_GetPropertyStr(ctx, global, "mountThree");
  JS_FreeValue(ctx, global);
  if (!check(mount) || !JS_IsFunction(ctx, mount))
    return false;
  JSValue args[] = {
      JS_NewArrayBuffer(ctx, (uint8_t *)vertices, capacity * sizeof(vertex), NULL, NULL, false),
      JS_NewArrayBuffer(ctx, (uint8_t *)matrix, 16 * sizeof(float), NULL, NULL, false),
      JS_NewArrayBuffer(ctx, (uint8_t *)screen, capacity * sizeof(projected), NULL, NULL, false),
      JS_NewInt32(ctx, SCREEN / 2),
      JS_NewFloat64(ctx, DISTANCE),
  };
  for (int i = 0; i < 3; ++i)
    if (!check(args[i]))
      return false;
  tick = JS_Call(ctx, mount, JS_UNDEFINED, 5, args);
  for (int i = 0; i < 3; ++i)
    JS_FreeValue(ctx, args[i]);
  JS_FreeValue(ctx, mount);
  return check(tick) && JS_IsFunction(ctx, tick);
}

bool js_frame(pose angles, unsigned count) {
  JSValue args[] = {JS_NewFloat64(ctx, angles.pitch), JS_NewFloat64(ctx, angles.yaw),
                    JS_NewFloat64(ctx, angles.roll), JS_NewInt32(ctx, count),
                    JS_NewFloat64(ctx, angles.focal)};
  JSValue value = JS_Call(ctx, tick, JS_UNDEFINED, 5, args);
  if (!check(value))
    return false;
  JS_FreeValue(ctx, value);
  return true;
}
#endif
