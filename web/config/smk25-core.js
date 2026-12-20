// SMK-25 settings format and SINCO service protocol, shared by smk25.html and monitor.html
"use strict";
// ---- settings sector (flash 0x7E000): 8 presets of 474 bytes, then "usrdata" -----------------
const BASE = 0x7E000, SECTOR = 4096, PRESET = 474, PRESETS = 8, MARK = 0xED0;
const BUTTON = 30, RECORD = 70, KNOB = 241, PAD = 336;   // button: kind ch num ? ? length data[64]                     // knob: kind ch num min max; pad: kind ch num min max r g b
const NOTE = 0, CC = 2;

const isSector = s => s.length === SECTOR && String.fromCharCode(...s.slice(MARK, MARK + 7)) === "usrdata";

function decode(s, n) {
  const p = s.slice(PRESET * n, PRESET * (n + 1));
  return {
    buttons: [0, 1, 2].map(i => [...p.slice(BUTTON + RECORD * i, BUTTON + RECORD * (i + 1))]),
    pads: Array.from({ length: 16 }, (_, i) => {
      const [kind, ch, num, min, max, r, g, b] = p.slice(PAD + 8 * i, PAD + 8 * i + 8);
      return { kind, ch: ch + 1, num, min, max, rgb: [r, g, b] };
    }),
    knobs: Array.from({ length: 16 }, (_, i) => {
      const [kind, ch, num, min, max] = p.slice(KNOB + 6 * i, KNOB + 6 * i + 5);
      return { kind, ch: ch + 1, num, min, max };
    }),
  };
}

// a copy of the sector with preset n's pads and knobs replaced; every other byte is kept
function encode(s, n, preset) {
  const out = Uint8Array.from(s);
  const put = (at, values) => values.forEach((v, i) => {
    if (!Number.isInteger(v) || v < 0 || v > 255) throw new Error("value out of range: " + v);
    out[PRESET * n + at + i] = v;
  });
  const midi = (o) => {
    if (o.ch < 1 || o.ch > 16 || o.num < 0 || o.num > 127) throw new Error("channel is 1-16, note / CC is 0-127");
    return [o.kind, o.ch - 1, o.num, o.min, o.max];
  };
  preset.buttons.forEach((record, i) => put(BUTTON + RECORD * i, record));
  preset.pads.forEach((p, i) => put(PAD + 8 * i, [...midi(p), ...p.rgb]));
  preset.knobs.forEach((k, i) => put(KNOB + 6 * i, midi(k)));
  return out;
}

// what a transport button can be set to send (experimental: kind 4 is what sends the message as is)
const MESSAGES = { start: ["MIDI Start", [0xFA]], stop: ["MIDI Stop", [0xFC]], cont: ["MIDI Continue", [0xFB]],
  mmcPlay: ["MMC Play", [0xF0, 0x7F, 0x7F, 6, 2, 0xF7]], mmcStop: ["MMC Stop", [0xF0, 0x7F, 0x7F, 6, 1, 0xF7]],
  mmcRec: ["MMC Record", [0xF0, 0x7F, 0x7F, 6, 6, 0xF7]] };
const BUTTONS = ["Play", "Stop", "Record"];
function button(record, key) {
  const data = MESSAGES[key][1], out = new Array(RECORD).fill(0);
  [4, record[1], record[2], 0, 0, data.length, ...data].forEach((v, i) => { out[i] = v; });
  return out;
}
const describe = record => record[0] + ": " + record.slice(6, 6 + record[5]).map(v => v.toString(16).padStart(2, "0")).join(" ");

// ---- presets --------------------------------------------------------------------------------
const RED = [255, 0, 0], ORANGE = [255, 100, 0], YELLOW = [255, 220, 0], GREEN = [0, 255, 0],
      CYAN = [0, 200, 200], BLUE = [0, 0, 255], PURPLE = [170, 0, 255];
function apply(preset, notes, ch, colors, ccs) {
  preset.pads.forEach((p, i) => Object.assign(p, { kind: NOTE, ch, num: notes[i], min: 0, max: 127, rgb: colors[i] }));
  preset.knobs.forEach((k, i) => Object.assign(k, { kind: CC, ch: 1, num: ccs[i], min: 0, max: 127 }));
}
const PROFILES = {
  shrubDrums: ["SHRUB drums", pre => (pre.buttons = [button(pre.buttons[0], "start"),
    button(pre.buttons[1], "stop"), button(pre.buttons[2], "mmcRec")], apply)(pre,
    [36, 38, 42, 46, 35, 40, 39, 37, 41, 47, 56, 49, 43, 45, 48, 50], 10,
    [RED, ORANGE, YELLOW, YELLOW, RED, ORANGE, ORANGE, ORANGE,
     GREEN, GREEN, CYAN, PURPLE, GREEN, GREEN, GREEN, GREEN],
    [16, 17, 18, 19, 74, 71, 70, 7, 73, 75, 78, 72, 91, 94, 92, 93])],
  shrubBass: ["SHRUB bass (set BASS CH to 2 on the FM-1)", pre => apply(pre,
    Array.from({ length: 16 }, (_, i) => 36 + i), 2,
    Array.from({ length: 16 }, (_, i) => (i % 12 === 0 ? RED : GREEN)),
    [115, 116, 117, 118, 119, 13, 12, 89, 16, 17, 18, 19, 91, 94, 92, 103])],
};

// ---- SINCO service protocol (docs/sinco-protocol.md) -----------------------------------------
function frame(cmd, payload) {
  const sum = payload.reduce((a, b) => a + b, 0);
  const n = payload.length;
  const bytes = [0, 0x59, cmd, n & 255, (n >> 8) & 255, (n >> 16) & 255, ...payload, ~sum & 255];
  const out = [0xF0];
  let acc = 0, bits = 0;
  for (const b of bytes) {
    acc |= b << bits;
    bits += 8;
    while (bits >= 7) { out.push(acc & 127); acc >>= 7; bits -= 7; }
  }
  if (bits) out.push(acc & 127);
  out.push(0xF7);
  return out;
}
function unframe(sysex) {
  const bytes = [];
  let acc = 0, bits = 0;
  for (const b of sysex.slice(1, -1)) {
    acc |= (b & 127) << bits;
    bits += 7;
    while (bits >= 8) { bytes.push(acc & 255); acc >>= 8; bits -= 8; }
  }
  if (bytes[0] !== 0 || bytes[1] !== 0x59) return null;
  const n = bytes[3] | bytes[4] << 8 | bytes[5] << 16;
  const body = bytes.slice(6, 6 + n);
  if (bytes[6 + n] !== (~body.reduce((a, b) => a + b, 0) & 255)) return null;
  return { cmd: bytes[2], body };
}
const le = (v, n) => Array.from({ length: n }, (_, i) => (v >> (8 * i)) & 255);

function flash(send) {                    // send(cmd, payload) -> Promise<{cmd, body}>
  async function read() {
    const out = new Uint8Array(SECTOR);
    for (let at = 0; at < SECTOR; at += 256) {
      const r = await send(0x23, [0, ...le(BASE + at, 4), ...le(256, 3)]);
      if (r.cmd !== 0x23 || r.body.length !== 264) throw new Error("the keyboard refused a read");
      out.set(r.body.slice(8), at);
    }
    return out;
  }
  async function ok(cmd, payload) {
    const r = await send(cmd, payload);
    if (r.body[0] !== 0 || (r.cmd !== 0 && r.cmd !== cmd)) throw new Error("the keyboard refused command " + cmd);
  }
  async function program(data) {
    await ok(0x21, [0, ...le(BASE, 4)]);
    for (let at = 0; at < SECTOR; at += 256)
      await ok(0x22, [0, ...le(BASE + at, 4), ...le(256, 3), ...data.slice(at, at + 256)]);
    const back = await read();
    if (back.some((v, i) => v !== data[i])) throw new Error("read-back does not match");
  }
  async function replace(data, previous) {      // write; on failure put the previous bytes back
    if (!isSector(data) || !isSector(previous)) throw new Error("not an SMK-25 settings sector");
    try {
      await program(data);
    } catch (e) {
      try { await program(previous); }
      catch (again) { throw new Error(e.message + "; RESTORING FAILED - leave the keyboard on and use Restore backup"); }
      throw new Error(e.message + "; the previous settings were restored");
    }
  }
  return { read, replace };
}

if (typeof module !== "undefined")
  module.exports = { decode, encode, isSector, frame, unframe, flash, PROFILES, BASE, SECTOR, PRESET, button };
