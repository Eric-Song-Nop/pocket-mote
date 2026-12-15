/* QuickJS allocation from the SiFli host heap in cached PSRAM. */
#pragma once
#include <stddef.h>
#include <string.h>
#include "heap.h"
#include "quickjs.h"

typedef union {
  size_t size;
  max_align_t alignment;
} allocation_header;

static void *heap_alloc(size_t size) {
  if (size == 0U || size > SIZE_MAX - sizeof(allocation_header))
    return NULL;
  allocation_header *header =
      mote_alloc(sizeof(allocation_header) + size, _Alignof(allocation_header));
  if (header == NULL)
    return NULL;
  header->size = size;
  return header + 1;
}

static size_t heap_usable_size(const void *pointer) {
  return pointer == NULL ? 0U : (((const allocation_header *)pointer) - 1)->size;
}

static void heap_free(void *pointer) {
  if (pointer != NULL) {
    allocation_header *header = ((allocation_header *)pointer) - 1;
    mote_free(header);
  }
}

static void *heap_realloc(void *pointer, size_t size) {
  if (pointer == NULL)
    return heap_alloc(size);
  if (size == 0U) {
    heap_free(pointer);
    return NULL;
  }
  const size_t previous = heap_usable_size(pointer);
  void *next = heap_alloc(size);
  if (next == NULL)
    return NULL;
  memcpy(next, pointer, previous < size ? previous : size);
  heap_free(pointer);
  return next;
}

static void *guest_malloc(void *opaque, size_t size) {
  (void)opaque;
  return heap_alloc(size);
}
static void *guest_calloc(void *opaque, size_t count, size_t size) {
  (void)opaque;
  if (count != 0U && size > SIZE_MAX / count)
    return NULL;
  void *memory = heap_alloc(count * size);
  if (memory != NULL)
    memset(memory, 0, count * size);
  return memory;
}
static void guest_free(void *opaque, void *pointer) {
  (void)opaque;
  heap_free(pointer);
}
static void *guest_realloc(void *opaque, void *pointer, size_t size) {
  (void)opaque;
  return heap_realloc(pointer, size);
}
static const JSMallocFunctions GUEST_ALLOCATOR = {
    .js_calloc = guest_calloc,
    .js_malloc = guest_malloc,
    .js_free = guest_free,
    .js_realloc = guest_realloc,
    .js_malloc_usable_size = heap_usable_size,
};
