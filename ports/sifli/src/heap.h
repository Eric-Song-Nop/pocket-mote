#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

typedef struct {
  size_t total, used, max_used;
} mote_heap_stats;

int32_t mote_heap_init(void);
void mote_heap_stats_get(mote_heap_stats *out);
void *mote_alloc(size_t size, size_t align);
void mote_free(void *pointer);
