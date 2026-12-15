#include "mosaico.h"
#include <rtdevice.h>
#include <rthw.h>
#include <stdlib.h>
#include <rtthread.h>

#include "panel.h"
#include "board.h"
#include "drv_io.h"
#include "drv_lcd.h"
#include "drv_touch.h"

static struct rt_semaphore g_presented;
static rt_device_t g_lcd, g_touch;
static volatile uint32_t g_touch_pending;

static rt_err_t presented(rt_device_t device, void *buffer) {
  return rt_sem_release(&g_presented);
}

static rt_err_t touched(rt_device_t device, rt_size_t size) {
  g_touch_pending++;
  return RT_EOK;
}

static bool touch_down;

bool panel_input(pose *angles) {
  static struct {
    int moved, x, y, start_x, start_y;
  } touch;
  int tap = 0, dx = 0, dy = 0;
  while (g_touch_pending > 0) {
    struct touch_message message;
    const rt_base_t level = rt_hw_interrupt_disable();
    g_touch_pending--;
    rt_hw_interrupt_enable(level);
    if (rt_device_read(g_touch, 0, &message, 1) != 1)
      continue;
    const int down = message.event == TOUCH_EVENT_DOWN || message.event == TOUCH_EVENT_MOVE;
    if (down && !touch_down) {
      touch.start_x = touch.x = message.x;
      touch.start_y = touch.y = message.y;
      touch.moved = 0;
    }
    if (down) {
      dx += message.x - touch.x;
      dy += message.y - touch.y;
      touch.x = message.x;
      touch.y = message.y;
      touch.moved |= abs(touch.x - touch.start_x) > 12 || abs(touch.y - touch.start_y) > 12;
    } else if (touch_down && !touch.moved) {
      tap = 1;
    }
    touch_down = down;
  }
  angles->pitch += dy * 0.009f;
  angles->yaw += dx * 0.009f;
  return tap;
}

bool panel_down(void) {
  return touch_down;
}

bool panel_key(void) {
  static bool down;
  static rt_tick_t changed;
  const bool pressed = rt_pin_read(BSP_KEY1_PIN) == PIN_HIGH;
  rt_tick_t now = rt_tick_get();
  if (pressed == down || now - changed < RT_TICK_PER_SECOND / 25)
    return false;
  changed = now;
  down = pressed;
  return down;
}

bool panel_open(void) {
  uint16_t format = RTGRAPHIC_PIXEL_FORMAT_RGB565;
  uint8_t brightness = 80;
  rt_sem_init(&g_presented, "present", 1, RT_IPC_FLAG_FIFO);
  if (!mosaico_power_on())
    return false;
  g_lcd = rt_device_find("lcd");
  g_touch = rt_device_find("touch");
  if (g_lcd == RT_NULL || rt_device_open(g_lcd, RT_DEVICE_OFLAG_RDWR) != RT_EOK)
    return false;
  rt_device_control(g_lcd, RTGRAPHIC_CTRL_SET_BUF_FORMAT, &format);
  rt_graphix_ops(g_lcd)->set_window(0, 0, SCREEN - 1, SCREEN - 1);
  rt_device_set_tx_complete(g_lcd, presented);
  rt_device_control(g_lcd, RTGRAPHIC_CTRL_SET_BRIGHTNESS, &brightness);
  if (g_touch != RT_NULL && rt_device_open(g_touch, RT_DEVICE_FLAG_RDONLY) == RT_EOK)
    rt_device_set_rx_indicate(g_touch, touched);
  mosaico_rotate_panel();
  /* The LCD and touch threads run while this one waits for EPIC. */
  rt_uint8_t priority = RT_THREAD_PRIORITY_MAX - 4;
  rt_thread_control(rt_thread_self(), RT_THREAD_CTRL_CHANGE_PRIORITY, &priority);
  rt_pin_mode(BSP_KEY1_PIN, PIN_MODE_INPUT);
  HAL_RCC_EnableModule(RCC_MOD_EPIC);
  return true;
}

void panel_present(const uint16_t *pixels) {
  rt_sem_take(&g_presented, RT_WAITING_FOREVER);
  rt_graphix_ops(g_lcd)->set_window(0, 0, SCREEN - 1, SCREEN - 1);
  rt_graphix_ops(g_lcd)->draw_rect_async((const char *)pixels, 0, 0, SCREEN - 1, SCREEN - 1);
}

void panel_wait(void) {
  rt_sem_take(&g_presented, RT_WAITING_FOREVER);
  rt_sem_release(&g_presented);
}
