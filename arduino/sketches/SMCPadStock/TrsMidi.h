// MIDI OUT on the 3.5 mm TRS jack: UART1 TX on PC5, 31250 baud, transmit only.
// Pin and routing setup copied from the factory firmware's (at 0x1E11DE6).
#pragma once
#include <Arduino.h>

#define TRS_REG(a) (*(volatile uint32_t *)(a))

#define TRS_PORTC      0x1E5080UL            // OUT +0, DIR +8, DIE +0xC, PU +0x10, PD +0x14
#define TRS_PC5        (1UL << 5)
#define TRS_IOMAP_CON3 0x1E5124UL            // bits 23..20: which pins UART1 uses
#define TRS_CLK_CON1   0x1E0010UL            // bits 11..10: UART clock, 0 = PLL 48 MHz
#define TRS_UT1_CON0   0x1E2100UL
#define TRS_UT1_CON1   0x1E2104UL
#define TRS_UT1_BAUD   0x1E2108UL
#define TRS_UT1_BUF    0x1E210CUL

#define TRS_CLEAR      0x3400UL              // clear the pending flags
#define TRS_CLEAR_TX   (1UL << 13)
#define TRS_ENABLE     (1UL << 0)
#define TRS_TX_DONE    (1UL << 15)

static void trsBegin() {
  TRS_REG(TRS_IOMAP_CON3) = (TRS_REG(TRS_IOMAP_CON3) & 0xFF0FFF7FUL) | 0x00100000UL;
  TRS_REG(TRS_PORTC + 0x10) |= TRS_PC5;
  TRS_REG(TRS_PORTC + 0x14) |= TRS_PC5;
  TRS_REG(TRS_PORTC + 0x00) &= ~TRS_PC5;
  TRS_REG(TRS_PORTC + 0x08) &= ~TRS_PC5;     // output
  TRS_REG(TRS_PORTC + 0x0C) |= TRS_PC5;

  TRS_REG(TRS_CLK_CON1) &= ~(3UL << 10);
  TRS_REG(TRS_UT1_CON0) = TRS_CLEAR;
  TRS_REG(TRS_UT1_CON1) = 0;
  TRS_REG(TRS_UT1_BAUD) = 48000000UL / 4 / 31250 - 1;    // 383
  TRS_REG(TRS_UT1_CON0) = TRS_CLEAR | TRS_ENABLE;
}

static void trsByte(uint8_t b) {
  TRS_REG(TRS_UT1_CON0) |= TRS_CLEAR_TX;
  TRS_REG(TRS_UT1_BUF) = b;
  uint32_t start = micros();                  // a byte takes 320 us; never hang on it
  while (!(TRS_REG(TRS_UT1_CON0) & TRS_TX_DONE) && micros() - start < 1000) {
  }
  TRS_REG(TRS_UT1_CON0) |= TRS_CLEAR_TX;
}

static void trsSend(uint8_t status, uint8_t d1, uint8_t d2) {
  uint8_t kind = status & 0xF0;
  int length = 3;
  if (kind == 0xC0 || kind == 0xD0 || status == 0xF1 || status == 0xF3) length = 2;
  if (status >= 0xF4) length = 1;
  trsByte(status);
  if (length > 1) trsByte(d1);
  if (length > 2) trsByte(d2);
}
