/*
 * PWA64 — Emscripten glue around floooh/chips systems/c64.h
 *
 * zlib chips core + this thin host bridge. No Commodore ROMs are embedded;
 * JS passes KERNAL/BASIC/CHARGEN buffers at boot.
 *
 * Media:
 *  - PRG/BIN → c64_quickload (+ optional c64_basic_run from JS)
 *  - TAP/T64 → c64_insert_tape (c1530); JS converts T64→TAP; never auto-play here
 *  - D64 → host retains image + optional c1541_insert_disc when drive enabled
 *    (chips insert_disc is still a FIXME stub). JS extracts "*" PRG and quickloads.
 */
#include <emscripten.h>
#include <stdint.h>
#include <stdbool.h>
#include <string.h>
#include <stdlib.h>

#define CHIPS_IMPL
#include "chips/chips_common.h"
#include "chips/m6502.h"
#include "chips/m6526.h"
#include "chips/m6569.h"
#include "chips/m6581.h"
#include "chips/kbd.h"
#include "chips/mem.h"
#include "chips/clk.h"
#include "chips/m6522.h"
#include "systems/c1530.h"
#include "systems/c1541.h"
#include "systems/c64.h"

#define AUDIO_RING (8192)

static c64_t g_c64;
static bool g_ready = false;

static uint8_t g_rom_chars[4096];
static uint8_t g_rom_basic[8192];
static uint8_t g_rom_kernal[8192];

/* Optional host-side D64 hold when c1541 is not enabled / insert_disc is stubbed. */
static uint8_t* g_disc_image = NULL;
static int g_disc_size = 0;

static float g_audio_ring[AUDIO_RING];
static int g_audio_w = 0;
static int g_audio_r = 0;

static void audio_push(const float* samples, int num_samples, void* user_data) {
  (void)user_data;
  for (int i = 0; i < num_samples; i++) {
    int next = (g_audio_w + 1) % AUDIO_RING;
    if (next == g_audio_r) {
      /* drop oldest on overrun */
      g_audio_r = (g_audio_r + 1) % AUDIO_RING;
    }
    g_audio_ring[g_audio_w] = samples[i];
    g_audio_w = next;
  }
}

static void clear_disc_image(void) {
  free(g_disc_image);
  g_disc_image = NULL;
  g_disc_size = 0;
}

EMSCRIPTEN_KEEPALIVE
int pwa64_boot(const uint8_t* kernal, int kernal_len,
               const uint8_t* basic, int basic_len,
               const uint8_t* chars, int chars_len,
               int enable_tape) {
  if (kernal_len != 8192 || basic_len != 8192 || chars_len != 4096) {
    return 0;
  }
  memcpy(g_rom_kernal, kernal, 8192);
  memcpy(g_rom_basic, basic, 8192);
  memcpy(g_rom_chars, chars, 4096);

  if (g_ready) {
    c64_discard(&g_c64);
    g_ready = false;
  }
  clear_disc_image();
  g_audio_w = g_audio_r = 0;

  c64_desc_t desc = {0};
  desc.joystick_type = C64_JOYSTICKTYPE_DIGITAL_2;
  /* Datasette only when mounting TAP/T64. PRG/D64 boot with it off — matches the
     pre-branching path and avoids datasette tick/assert surface during quickload.
     C1541 left off: Open ROMs have no 1541 dumps; c1541_insert_disc is still a
     FIXME stub (no GCR/floppy). Playable D64 path is host "*" PRG extract + quickload. */
  desc.c1530_enabled = enable_tape != 0;
  desc.c1541_enabled = false;
  desc.audio = (chips_audio_desc_t){
    .callback = { .func = audio_push, .user_data = 0 },
    .num_samples = 128,
    .sample_rate = 44100,
    .volume = 1.0f,
  };
  desc.roms.chars = (chips_range_t){ .ptr = g_rom_chars, .size = sizeof(g_rom_chars) };
  desc.roms.basic = (chips_range_t){ .ptr = g_rom_basic, .size = sizeof(g_rom_basic) };
  desc.roms.kernal = (chips_range_t){ .ptr = g_rom_kernal, .size = sizeof(g_rom_kernal) };

  c64_init(&g_c64, &desc);
  g_ready = true;
  return 1;
}

EMSCRIPTEN_KEEPALIVE
uint8_t pwa64_mem_read(uint16_t addr) {
  if (!g_ready) return 0;
  return mem_rd(&g_c64.mem_cpu, addr);
}

EMSCRIPTEN_KEEPALIVE
void pwa64_reset(void) {
  if (g_ready) c64_reset(&g_c64);
}

EMSCRIPTEN_KEEPALIVE
uint32_t pwa64_exec(uint32_t micro_seconds) {
  if (!g_ready) return 0;
  return c64_exec(&g_c64, micro_seconds);
}

EMSCRIPTEN_KEEPALIVE
void pwa64_key_down(int key_code) {
  if (g_ready) c64_key_down(&g_c64, key_code);
}

EMSCRIPTEN_KEEPALIVE
void pwa64_key_up(int key_code) {
  if (g_ready) c64_key_up(&g_c64, key_code);
}

EMSCRIPTEN_KEEPALIVE
void pwa64_set_joystick_type(int type) {
  if (g_ready) c64_set_joystick_type(&g_c64, (c64_joystick_type_t)type);
}

EMSCRIPTEN_KEEPALIVE
void pwa64_joystick(uint8_t joy1_mask, uint8_t joy2_mask) {
  if (g_ready) c64_joystick(&g_c64, joy1_mask, joy2_mask);
}

EMSCRIPTEN_KEEPALIVE
int pwa64_quickload(const uint8_t* data, int size) {
  if (!g_ready || !data || size < 2) return 0;
  return c64_quickload(&g_c64, (chips_range_t){ .ptr = (void*)data, .size = (size_t)size }) ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE
void pwa64_basic_run(void) {
  if (g_ready) c64_basic_run(&g_c64);
}

/* Insert a .TAP image (C64-TAPE-RAW v1). Does not press Play. */
EMSCRIPTEN_KEEPALIVE
int pwa64_insert_tape(const uint8_t* data, int size) {
  if (!g_ready || !data || size <= 0) return 0;
  if (!g_c64.c1530.valid) return 0;
  return c64_insert_tape(&g_c64, (chips_range_t){ .ptr = (void*)data, .size = (size_t)size }) ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE
void pwa64_remove_tape(void) {
  if (g_ready && g_c64.c1530.valid) c64_remove_tape(&g_c64);
}

EMSCRIPTEN_KEEPALIVE
int pwa64_tape_inserted(void) {
  if (!g_ready || !g_c64.c1530.valid) return 0;
  return c64_tape_inserted(&g_c64) ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE
void pwa64_tape_play(void) {
  if (g_ready && g_c64.c1530.valid) c64_tape_play(&g_c64);
}

EMSCRIPTEN_KEEPALIVE
void pwa64_tape_stop(void) {
  if (g_ready && g_c64.c1530.valid) c64_tape_stop(&g_c64);
}

/*
 * Mount a .D64 image.
 * Returns 1 if we retained the image (and called chips insert when the drive is on).
 * Upstream c1541_insert_disc is currently a no-op FIXME; without drive ROMs we also
 * keep c1541 disabled. JS still mounts here, then extracts "*" and quickloads.
 */
EMSCRIPTEN_KEEPALIVE
int pwa64_insert_disc(const uint8_t* data, int size) {
  if (!g_ready || !data || size <= 0) return 0;
  clear_disc_image();
  g_disc_image = (uint8_t*)malloc((size_t)size);
  if (!g_disc_image) return 0;
  memcpy(g_disc_image, data, (size_t)size);
  g_disc_size = size;
  if (g_c64.c1541.valid) {
    c1541_insert_disc(&g_c64.c1541, (chips_range_t){ .ptr = g_disc_image, .size = (size_t)size });
  }
  return 1;
}

EMSCRIPTEN_KEEPALIVE
void pwa64_remove_disc(void) {
  if (g_ready && g_c64.c1541.valid) {
    c1541_remove_disc(&g_c64.c1541);
  }
  clear_disc_image();
}

EMSCRIPTEN_KEEPALIVE
int pwa64_disc_inserted(void) {
  return g_disc_size > 0 ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE
uintptr_t pwa64_fb_ptr(void) {
  if (!g_ready) return 0;
  chips_display_info_t info = c64_display_info(&g_c64);
  return (uintptr_t)info.frame.buffer.ptr;
}

EMSCRIPTEN_KEEPALIVE
int pwa64_fb_width(void) {
  return M6569_FRAMEBUFFER_WIDTH;
}

EMSCRIPTEN_KEEPALIVE
int pwa64_fb_height(void) {
  return M6569_FRAMEBUFFER_HEIGHT;
}

EMSCRIPTEN_KEEPALIVE
int pwa64_screen_x(void) {
  if (!g_ready) return 0;
  return c64_display_info(&g_c64).screen.x;
}

EMSCRIPTEN_KEEPALIVE
int pwa64_screen_y(void) {
  if (!g_ready) return 0;
  return c64_display_info(&g_c64).screen.y;
}

EMSCRIPTEN_KEEPALIVE
int pwa64_screen_w(void) {
  if (!g_ready) return 392;
  return c64_display_info(&g_c64).screen.width;
}

EMSCRIPTEN_KEEPALIVE
int pwa64_screen_h(void) {
  if (!g_ready) return 272;
  return c64_display_info(&g_c64).screen.height;
}

EMSCRIPTEN_KEEPALIVE
uintptr_t pwa64_palette_ptr(void) {
  chips_range_t pal = m6569_dbg_palette();
  return (uintptr_t)pal.ptr;
}

EMSCRIPTEN_KEEPALIVE
int pwa64_audio_read(float* out, int max_samples) {
  int n = 0;
  while (n < max_samples && g_audio_r != g_audio_w) {
    out[n++] = g_audio_ring[g_audio_r];
    g_audio_r = (g_audio_r + 1) % AUDIO_RING;
  }
  return n;
}

EMSCRIPTEN_KEEPALIVE
int pwa64_ready(void) {
  return g_ready ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE
uintptr_t pwa64_malloc(int size) {
  return (uintptr_t)malloc((size_t)size);
}

EMSCRIPTEN_KEEPALIVE
void pwa64_free(uintptr_t ptr) {
  free((void*)ptr);
}
