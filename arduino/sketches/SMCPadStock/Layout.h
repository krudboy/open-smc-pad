// Custom layouts: presets 3..8 (SHIFT + pads 3..8), written from web/config/index.html.
//
// USB SysEx, F0 7D 53 4D <command> ... F7 (every byte below 0x80):
//   01                  identify         -> 41 <version> <active preset 0..7>
//   02 <slot>           read a slot      -> 42 <slot> <valid> [layout]
//   03 <slot> [layout]  write and select -> 43 <slot> <ok>
// slot 0..5 is preset 3..8. The layout is the struct below, byte for byte.
#pragma once
#include <EEPROM.h>

enum { LAYOUT_SLOTS = 6, LAYOUT_VERSION = 1, LAYOUT_FIRST_PRESET = 2, PALETTE_SIZE = 8 };
enum { LAYOUT_AFTERTOUCH = 1, LAYOUT_CLOCK_OUT = 2 };
enum { ACT_OFF = 0, ACT_CC, ACT_NOTE, ACT_REALTIME, ACT_CC_STEP, ACT_COUNT };

struct ButtonAction {
  uint8_t type;       // ACT_*
  uint8_t channel;    // 0..15
  uint8_t number;     // CC or note; ACT_REALTIME: 0 start, 1 continue, 2 stop
  uint8_t step;       // ACT_CC_STEP: 0..63 up by that much, 64..127 down by (step - 64)
};

struct Layout {
  uint8_t version;
  uint8_t flags;              // LAYOUT_*
  uint8_t padNote[32];        // bank A pads 1..16, then bank B
  uint8_t padChannel[32];     // 0..15
  uint8_t padColor[32];       // palette index
  uint8_t knobCc[16];         // bank A knobs 1..8, then bank B
  uint8_t knobChannel[16];
  ButtonAction button[5];     // < > play stop rec
  char name[12];
};
static_assert(sizeof(Layout) == 162, "web/config/index.html assumes 162 bytes");

static const int LAYOUT_EEPROM = 128;                 // settings live at 0
static const uint32_t palette[PALETTE_SIZE] = {0x000000, 0xF00000, 0xF07800, 0xF0F000,
                                               0x00F000, 0x00F0F0, 0x0000F0, 0xF000F0};
static Layout layout;
static bool layoutLoaded;                             // the active preset is a written slot

static bool layoutValid(const Layout &l) {
  const uint8_t *b = (const uint8_t *)&l;
  for (size_t i = 0; i < sizeof(Layout); i++) if (b[i] > 127) return false;
  if (l.version != LAYOUT_VERSION) return false;
  for (int i = 0; i < 32; i++) if (l.padChannel[i] > 15 || l.padColor[i] >= PALETTE_SIZE) return false;
  for (int i = 0; i < 16; i++) if (l.knobChannel[i] > 15) return false;
  for (int i = 0; i < 5; i++) if (l.button[i].type >= ACT_COUNT || l.button[i].channel > 15) return false;
  return true;
}

static bool layoutRead(int slot, Layout &out) {
  EEPROM.get(LAYOUT_EEPROM + slot * sizeof(Layout), out);
  return layoutValid(out);
}

static void layoutSelect(int preset) {
  int slot = preset - LAYOUT_FIRST_PRESET;
  layoutLoaded = slot >= 0 && slot < LAYOUT_SLOTS && layoutRead(slot, layout);
}

static void sysexReply(const uint8_t *data, int n) {      // data: without F0 / F7
  int total = n + 2;
  for (int i = 0; i < total; i += 3) {
    int left = total - i;
    uint8_t p[4] = {(uint8_t)(left > 3 ? 4 : 4 + left), 0, 0, 0};   // USB-MIDI code index
    for (int k = 0; k < 3 && k < left; k++) {
      int at = i + k;
      p[1 + k] = at == 0 ? 0xF0 : at == total - 1 ? 0xF7 : data[at - 1];
    }
    uint32_t start = millis();                            // wait for room, never hang
    while (!smcpad_usbmidi_write(p) && millis() - start < 50) smcpad_usbmidi_flush();
  }
  smcpad_usbmidi_flush();
}
