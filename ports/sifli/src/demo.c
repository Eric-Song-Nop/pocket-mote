/* A fixed trajectory for comparisons, a free-running one for touch. */
#include "actors.h"
#include "bf0_hal.h"
#include "mem_section.h"
#include "panel.h"
#include <math.h>
#include <rtthread.h>
#include <stdatomic.h>
#include <stdlib.h>
#include <string.h>
#ifndef MOTE_NATIVE_ONLY
#include "heap.h"
#endif
#include "models.inc"

#define FRAMES 60
#define BENCH_ACTORS APP
#define WARMUP 6
#define TAU 6.2831853f

enum mode {
  MODE_NATIVE,
  MODE_CPU,
#ifndef MOTE_NATIVE_ONLY
  MODE_MATRIX,
  MODE_VERTICES,
#endif
  MODES
};
static const char *const names[MODES] = {
    "native",
    "cpu",
#ifndef MOTE_NATIVE_ONLY
    "matrix",
    "vertices",
#endif
};

L2_NON_RET_BSS_SECT_BEGIN(frambuf)
L2_NON_RET_BSS_SECT(frambuf, ALIGN(64) static uint16_t pixels[2][SCREEN * SCREEN]);
L2_NON_RET_BSS_SECT_END

static vertex vertices[MAX_FACES];
static mesh_quad faces[MAX_FACES];
static projected screen[MAX_POINTS];
static uint32_t colors[MAX_POINTS];
static float matrix[16];
static unsigned count, back, mhz;

static void select_model(const model *m) {
  count = m->count;
  memcpy(vertices, m->vertices, count * sizeof(*vertices));
  memcpy(faces, m->faces, count * sizeof(*faces));
}

/* Only MODE_CPU uses the alternative strip copies. CPU_RAM never submits
 * a panel transfer. All three paths produce the same PSRAM frame layout. */
enum output { EPIC_LCD, CPU_LCD, CPU_RAM };
static const char *const outputs[] = {"epic-lcd", "cpu-lcd", "cpu-ram"};

typedef struct {
  uint64_t transform, light, draw, wait, copy, present;
  unsigned primitives, worst;
} timings;

static bool frame(enum mode mode, pose angles, const actor *scene, float phase, enum output path,
                  timings *sum) {
  uint32_t t0 = HAL_DBG_DWT_GetCycles();
  if (scene) {
    actor_transform(scene, phase, angles.pitch, angles.yaw, screen);
  }
#ifndef MOTE_NATIVE_ONLY
  else if (mode == MODE_MATRIX || mode == MODE_VERTICES) {
    if (!js_frame(angles, mode == MODE_MATRIX ? 0 : count))
      return false;
    if (mode == MODE_MATRIX)
      project(vertices, screen, count, matrix, angles.focal);
  }
#endif
  else {
    rotate(matrix, angles);
    project(vertices, screen, count, matrix, angles.focal);
  }
  uint32_t t1 = HAL_DBG_DWT_GetCycles();
  if (scene)
    actor_light(scene, screen, colors);
  else
    illuminate(vertices, screen, count, colors);
  uint32_t t2 = HAL_DBG_DWT_GetCycles();
  stats info;
  if (scene)
    info = raster_draw(pixels[back], screen, colors, scene->cells, scene->cell_count, scene->sky,
                       path != EPIC_LCD);
  else if (mode == MODE_CPU)
    info = raster_draw(pixels[back], screen, colors, faces, count, NULL, path != EPIC_LCD);
  else
    info = quads_draw(pixels[back], screen, colors, faces, count);
  uint32_t t3 = HAL_DBG_DWT_GetCycles();
  if (path != CPU_RAM)
    panel_present(pixels[back]);
  back ^= 1;
  uint32_t t4 = HAL_DBG_DWT_GetCycles();
  if (sum) {
    sum->transform += t1 - t0;
    sum->light += t2 - t1;
    sum->draw += t3 - t2;
    sum->wait += info.wait_cycles;
    sum->copy += info.copy_cycles;
    if (path != CPU_RAM)
      sum->present += t4 - t3;
    sum->primitives += info.faces;
    if (t4 - t0 > sum->worst)
      sum->worst = t4 - t0;
  }
  return true;
}

static unsigned mean_us(uint64_t cycles) { return (unsigned)(cycles / FRAMES / mhz); }

static pose trajectory(float phase) {
  return (pose){0.27f + 0.58f * sinf(phase), 0.34f + phase, -0.22f + 0.24f * sinf(2 * phase), FOCAL};
}

static bool sample_frame(enum mode mode, const actor *scene, enum output path, int i, timings *sum) {
  float phase = (float)i / FRAMES;
  return frame(mode, scene ? (pose){0} : trajectory(TAU * phase), scene, phase, path, sum);
}

static uint32_t frame_hash(const uint16_t *image) {
  uint32_t hash = 2166136261u;
  for (unsigned i = 0; i < SCREEN * SCREEN; ++i)
    hash = (hash ^ image[i]) * 16777619u;
  return hash;
}

static bool benchmark(enum mode mode, const actor *scene, enum output path) {
  const char *name = scene ? scene->name : names[mode];
  const unsigned cells = scene ? scene->cell_count : count;
  timings sum = {0};
  rt_kprintf("[three] begin %s %u\n", name, cells);
  /* Drain a live frame before starting an offscreen run. */
  panel_wait();
  for (int i = -WARMUP; i < 0; i++)
    if (!sample_frame(mode, scene, path, i, NULL))
      return false;
  panel_wait();
  const rt_tick_t start = rt_tick_get();
  for (int i = 0; i < FRAMES; ++i)
    if (!sample_frame(mode, scene, path, i, &sum))
      return false;
  if (path != CPU_RAM)
    panel_wait();
  const unsigned ms = (rt_tick_get() - start) * 1000u / RT_TICK_PER_SECOND;
  const unsigned rate = FRAMES * 10000u / ms;
  /* Check the final pose after timing, including the CPU-only framebuffer. */
  rt_kprintf("[three] mode=%s mesh=%u frames=%u ms=%u fps=%u.%u prim=%u path=%s hash=%08x\n", name,
             cells, FRAMES, ms, rate / 10, rate % 10, sum.primitives / FRAMES, outputs[path],
             (unsigned)frame_hash(pixels[back ^ 1]));
  rt_kprintf("[us] transform=%u light=%u draw=%u epic_wait=%u submit=%u worst=%u copy=%u\n",
             mean_us(sum.transform), mean_us(sum.light), mean_us(sum.draw), mean_us(sum.wait),
             mean_us(sum.present), sum.worst / mhz, mean_us(sum.copy));
  return true;
}

/* Read back the completed RGB565 buffer. Skip solid background blocks.
 * A rolling checksum covers all pixels, including those skipped. */
static void dump(const uint16_t *image) {
  static const char hex[] = "0123456789abcdef";
  uint32_t hash = frame_hash(image);
  rt_kprintf("RGB565 %u %04x\n", SCREEN, image[0]);
  for (unsigned at = 0; at < SCREEN * SCREEN; at += 24) {
    char line[24 * 4 + 1];
    bool solid = true;
    for (int j = 0; j < 24; j++) {
      uint16_t v = image[at + j];
      solid &= v == image[0];
      for (int k = 0; k < 4; k++)
        line[4 * j + k] = hex[(v >> (12 - k * 4)) & 15];
    }
    line[96] = 0;
    if (!solid)
      rt_kprintf("P%06x%s\n", at, line);
    if ((at / 24) % 32 == 31)
      rt_thread_mdelay(1);
  }
  rt_kprintf("END %08x\n", (unsigned)hash);
}

/* FinSH and the render loop run on separate threads. A single word
 * carries the action and its mode, including on a slow vertex frame. */
enum {
  NONE,
  BENCH,
  SKIN,
  SOFT,
  HEART,
  CHANGE,
  SNAP = CHANGE + MODES,
  PLAY = SNAP + MODES,
  STILL = PLAY + ACTORS
};
static atomic_int pending;
static int three(int argc, char **argv) {
  if (argc == 2 && !strcmp(argv[1], "bench")) {
    pending = BENCH;
    return 0;
  }
  if (argc == 2 && !strcmp(argv[1], "soft")) {
    pending = SOFT;
    return 0;
  }
  if (argc == 2 && !strcmp(argv[1], "skin")) {
    pending = SKIN;
    return 0;
  }
  for (int i = 0; i < ACTORS; i++) {
    if (argc == 2 && !strcmp(argv[1], scenes[i]->name)) {
      pending = PLAY + i;
      return 0;
    }
    if ((argc == 3 || argc == 4) && !strcmp(argv[1], "snap") && !strcmp(argv[2], scenes[i]->name)) {
      char *end;
      long index = argc == 4 ? strtol(argv[3], &end, 10) : 0;
      if (index < 0 || index >= (long)scenes[i]->key_count || (argc == 4 && (*end || end == argv[3])))
        break;
      pending = STILL + (int)index * ACTORS + i;
      return 0;
    }
  }
  if (argc == 3 && !strcmp(argv[1], "snap") && !strcmp(argv[2], "heart")) {
    pending = HEART;
    return 0;
  }
  if (argc == 2 || (argc == 3 && !strcmp(argv[1], "snap"))) {
    for (int i = 0; i < MODES; ++i) {
      if (!strcmp(argv[argc - 1], names[i])) {
        pending = (argc == 3 ? SNAP : CHANGE) + i;
        return 0;
      }
    }
  }
  rt_kprintf(
      "three bench|skin|soft | three [snap] <mode> | three snap heart | three [snap] app|fox|orca [key]\n");
  return -1;
}
MSH_CMD_EXPORT(three, compare Three.js transforms and renderers);

int main(void) {
  HAL_DBG_DWT_Init();
  mhz = HAL_RCC_GetHCLKFreq(CORE_ID_HCPU) / 1000000u;
  if (!panel_open()) {
    rt_kprintf("[three] panel failed\n");
    return -1;
  }
  select_model(&fine);
  rt_kprintf("[three] HCLK=%uMHz mesh=%u bytes\n", mhz, count * (sizeof(vertex) + sizeof(mesh_quad)));
#ifndef MOTE_NATIVE_ONLY
  const rt_tick_t start = rt_tick_get();
  if (!js_start(vertices, matrix, screen, MAX_FACES)) {
    rt_kprintf("[three] JS init failed\n");
    return -1;
  }
  mote_heap_stats heap;
  mote_heap_stats_get(&heap);
  rt_kprintf("[three] JS init=%u ms heap=%u peak=%u bytes\n",
             (unsigned)((rt_tick_get() - start) * 1000u / RT_TICK_PER_SECOND), (unsigned)heap.used,
             (unsigned)heap.max_used);
#endif
  static const model *const meshes[] = {&fine, &heart, &coarse};
  unsigned selected = 0;
#ifdef MOTE_NATIVE_ONLY
  enum mode mode = MODE_NATIVE;
#else
  enum mode mode = MODE_MATRIX;
#endif
  float phase = 0;
  const actor *scene = scenes[APP];
  bool paused = false;
  pose angles = {0};
  rt_tick_t previous = rt_tick_get();
  rt_kprintf("[three] ready\n");
  for (;;) {
    int cmd = atomic_exchange(&pending, NONE);
    if (cmd == SOFT) {
      for (int i = 0; i < BENCH_ACTORS + 2; ++i) {
        const actor *a = i < BENCH_ACTORS ? scenes[i] : NULL;
        if (!a)
          select_model(i == BENCH_ACTORS ? &coarse : &fine);
        for (enum output path = EPIC_LCD; path <= CPU_RAM; ++path)
          if (!benchmark(MODE_CPU, a, path))
            return -1;
      }
      select_model(meshes[selected]);
      rt_kprintf("[three] done\n");
    } else if (cmd == SKIN) {
      for (int i = 0; i < BENCH_ACTORS; ++i)
        if (!benchmark(MODE_CPU, scenes[i], EPIC_LCD))
          return -1;
      rt_kprintf("[three] done\n");
    } else if (cmd == BENCH) {
      for (int level = 0; level < 2; ++level) {
        select_model(level ? &fine : &coarse);
        for (int i = 0; i < MODES; ++i)
          if (!benchmark(i, NULL, EPIC_LCD))
            return -1;
      }
      select_model(meshes[selected]);
#ifndef MOTE_NATIVE_ONLY
      mote_heap_stats_get(&heap);
      rt_kprintf("[three] heap=%u peak=%u bytes\n", (unsigned)heap.used, (unsigned)heap.max_used);
#endif
      rt_kprintf("[three] done\n");
    } else if (cmd >= STILL) {
      const actor *a = scenes[(cmd - STILL) % ACTORS];
      const float key = (cmd - STILL) / ACTORS;
      frame(MODE_CPU, (pose){0}, a, key / a->key_count, EPIC_LCD, NULL);
      panel_wait();
      dump(pixels[back ^ 1]);
    } else if (cmd >= PLAY) {
      scene = scenes[cmd - PLAY];
      angles = (pose){0};
      phase = 0;
      paused = false;
      rt_kprintf("[three] %s\n", scene->name);
    } else if (cmd >= SNAP || cmd == HEART) {
      select_model(cmd == HEART ? &heart : &fine);
      pose fixed = cmd == HEART ? (pose){0.17f, -0.24f, 0.08f, FOCAL} : trajectory(0);
      if (!frame(cmd == HEART ? MODE_NATIVE : cmd - SNAP, fixed, NULL, 0, EPIC_LCD, NULL))
        return -1;
      panel_wait();
      dump(pixels[back ^ 1]);
      select_model(meshes[selected]);
    } else if (cmd >= CHANGE) {
      if (scene) {
        scene = NULL;
        selected = 0;
        select_model(meshes[selected]);
        angles = trajectory(0);
        phase = 0;
      }
      mode = cmd - CHANGE;
      rt_kprintf("[three] %s\n", names[mode]);
    }
    rt_tick_t now = rt_tick_get();
    float dt = fminf(0.2f, (float)(now - previous) / RT_TICK_PER_SECOND);
    previous = now;
    if (panel_input(&angles)) {
      if (scene == scenes[APP]) {
        scene = scenes[FOX];
      } else if (scene == scenes[FOX]) {
        scene = scenes[ORCA];
      } else if (scene) {
        scene = NULL;
        selected = 0;
      } else if (++selected == sizeof(meshes) / sizeof(meshes[0])) {
        selected = 0;
        scene = scenes[APP];
      }
      angles = scene ? (pose){0} : (pose){0.17f, -0.24f, 0.08f, FOCAL};
      phase = 0;
      paused = false;
      if (scene)
        rt_kprintf("[three] %s\n", scene->name);
      else {
        select_model(meshes[selected]);
        rt_kprintf("[three] mesh=%u\n", count);
      }
    }
    if (scene) {
      if (panel_key())
        paused = !paused;
      if (!paused)
        phase = fmodf(phase + dt / scene->seconds, 1.0f);
      angles.pitch = fmaxf(-0.24f, fminf(0.5f, angles.pitch));
      angles.yaw = fmodf(angles.yaw, TAU);
      frame(MODE_CPU, angles, scene, phase, EPIC_LCD, NULL);
      continue;
    }
    if (panel_key()) {
      mode = (mode + 1) % MODES;
      rt_kprintf("[three] %s\n", names[mode]);
    }
    if (!panel_down()) {
      angles.yaw = fmodf(angles.yaw + 0.68f * dt, TAU);
      if (meshes[selected] == &heart) {
        phase = fmodf(phase + 1.14f * TAU * dt, TAU);
        float pulse = fmaxf(0, sinf(phase)) * sinf(2 * phase);
        angles.focal = FOCAL * (0.94f + 0.13f * pulse * pulse);
      }
    }
    if (!frame(mode, angles, NULL, 0, EPIC_LCD, NULL))
      return -1;
  }
}
