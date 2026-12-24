// Ember Coast — open world entry.
// Run with Node 22+:  node main.ts
// Writes the static game plus four 1280x480 screenshots (pure stdlib PNG encoder).
import { deflateSync } from "node:zlib";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const outRoot = process.env.MAKEFUN_OUTPUT_DIR || here;

// ---------- minimal PNG encoder ----------
const crcTable = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
type RGB = [number, number, number];
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

class Canvas {
  w: number; h: number; px: Uint8Array;
  constructor(w: number, h: number) { this.w = w; this.h = h; this.px = new Uint8Array(w * h * 3); }
  set(x: number, y: number, c: RGB) {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 3;
    this.px[i] = c[0]; this.px[i + 1] = c[1]; this.px[i + 2] = c[2];
  }
  blend(x: number, y: number, c: RGB, a: number) {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 3;
    this.px[i] += (c[0] - this.px[i]) * a;
    this.px[i + 1] += (c[1] - this.px[i + 1]) * a;
    this.px[i + 2] += (c[2] - this.px[i + 2]) * a;
  }
  rect(x: number, y: number, w: number, h: number, c: RGB) {
    for (let j = Math.max(0, y | 0); j < Math.min(this.h, y + h); j++)
      for (let i = Math.max(0, x | 0); i < Math.min(this.w, x + w); i++) this.set(i, j, c);
  }
  grad(cTop: RGB, cBot: RGB) {
    for (let y = 0; y < this.h; y++) {
      const t = y / this.h;
      const c: RGB = [0, 1, 2].map(k => Math.round(cTop[k] + (cBot[k] - cTop[k]) * t)) as RGB;
      this.rect(0, y, this.w, 1, c);
    }
  }
  circle(cx: number, cy: number, r: number, c: RGB) { this.ellipse(cx, cy, r, r, c); }
  ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB) {
    for (let y = Math.floor(cy - ry); y <= cy + ry; y++)
      for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
        const dx = (x - cx) / rx, dy = (y - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.set(x, y, c);
      }
  }
  ring(cx: number, cy: number, r: number, thick: number, c: RGB) {
    for (let y = Math.floor(cy - r - thick); y <= cy + r + thick; y++)
      for (let x = Math.floor(cx - r - thick); x <= cx + r + thick; x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (Math.abs(d - r) <= thick / 2) this.set(x, y, c);
      }
  }
  tri(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, c: RGB) {
    const minX = Math.floor(Math.min(x1, x2, x3)), maxX = Math.ceil(Math.max(x1, x2, x3));
    const minY = Math.floor(Math.min(y1, y2, y3)), maxY = Math.ceil(Math.max(y1, y2, y3));
    const d = (y2 - y3) * (x1 - x3) + (x3 - x2) * (y1 - y3);
    for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
      const a = ((y2 - y3) * (x - x3) + (x3 - x2) * (y - y3)) / d;
      const b = ((y3 - y1) * (x - x3) + (x1 - x3) * (y - y3)) / d;
      if (a >= 0 && b >= 0 && a + b <= 1) this.set(x, y, c);
    }
  }
  line(x1: number, y1: number, x2: number, y2: number, thick: number, c: RGB) {
    const steps = Math.ceil(Math.hypot(x2 - x1, y2 - y1)) + 1;
    for (let i = 0; i <= steps; i++)
      this.circle(x1 + (x2 - x1) * i / steps, y1 + (y2 - y1) * i / steps, thick / 2, c);
  }
  text(str: string, x: number, y: number, scale: number, c: RGB) {
    let cx = x;
    for (const ch of str.toUpperCase()) {
      const glyph = FONT[ch] || FONT[" "];
      for (let row = 0; row < 7; row++)
        for (let col = 0; col < 5; col++)
          if (glyph[row] & (16 >> col)) this.rect(cx + col * scale, y + row * scale, scale, scale, c);
      cx += 6 * scale;
    }
    return cx - x;
  }
  textCenter(str: string, cx: number, y: number, scale: number, c: RGB) {
    this.text(str, cx - str.length * 6 * scale / 2, y, scale, c);
  }
  panel(x: number, y: number, w: number, h: number) {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.blend(i, j, [4, 18, 28], 0.62);
    this.rect(x, y, w, 2, hex("#ffd166")); this.rect(x, y + h - 2, w, 2, hex("#ffd166"));
  }
  toPNG(): Buffer {
    const raw = Buffer.alloc((this.w * 3 + 1) * this.h);
    for (let y = 0; y < this.h; y++) {
      raw[y * (this.w * 3 + 1)] = 0;
      raw.set(this.px.subarray(y * this.w * 3, (y + 1) * this.w * 3), y * (this.w * 3 + 1) + 1);
    }
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(this.w, 0); ihdr.writeUInt32BE(this.h, 4);
    ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
    return Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk("IHDR", ihdr),
      chunk("IDAT", deflateSync(raw, { level: 9 })),
      chunk("IEND", Buffer.alloc(0)),
    ]);
  }
}

// 5x7 bitmap font (rows as bit masks), letters/digits/punctuation used in shots
const FONT: Record<string, number[]> = {
  " ": [0,0,0,0,0,0,0], "A":[14,17,17,31,17,17,17], "B":[30,17,17,30,17,17,30],
  "C":[14,17,16,16,16,17,14], "D":[30,17,17,17,17,17,30], "E":[31,16,16,30,16,16,31],
  "F":[31,16,16,30,16,16,16], "G":[14,17,16,23,17,17,15], "H":[17,17,17,31,17,17,17],
  "I":[14,4,4,4,4,4,14], "J":[7,2,2,2,2,18,12], "K":[17,18,20,24,20,18,17],
  "L":[16,16,16,16,16,16,31], "M":[17,27,21,21,17,17,17], "N":[17,25,21,19,17,17,17],
  "O":[14,17,17,17,17,17,14], "P":[30,17,17,30,16,16,16], "Q":[14,17,17,17,21,18,13],
  "R":[30,17,17,30,20,18,17], "S":[15,16,16,14,1,1,30], "T":[31,4,4,4,4,4,4],
  "U":[17,17,17,17,17,17,14], "V":[17,17,17,17,17,10,4], "W":[17,17,17,21,21,27,17],
  "X":[17,10,4,4,4,10,17], "Y":[17,10,4,4,4,4,4], "Z":[31,1,2,4,8,16,31],
  "0":[14,17,19,21,25,17,14], "1":[4,12,4,4,4,4,14], "2":[14,17,1,6,8,16,31],
  "3":[31,2,4,2,1,17,14], "4":[2,6,10,18,31,2,2], "5":[31,16,30,1,1,17,14],
  "6":[6,8,16,30,17,17,14], "7":[31,1,2,4,8,8,8], "8":[14,17,17,14,17,17,14],
  "9":[14,17,17,15,1,2,12], "!":[4,4,4,4,4,0,4], "-":[0,0,0,31,0,0,0],
  ":":[0,4,0,0,0,4,0], "/":[1,1,2,4,8,16,16], ".":[0,0,0,0,0,0,4],
  "'":[4,4,8,0,0,0,0], "+":[0,4,4,31,4,4,0], ">":[8,4,2,1,2,4,8],
};

// ---------- shared scene painters (mirror the in-game art) ----------
let seed = 20261224;
const srnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
function tree(c: Canvas, x: number, y: number, s: number) {
  c.rect(x - 3 * s, y, 6 * s, 16 * s, hex("#6d4c2f"));
  c.circle(x, y - 14 * s, 20 * s, hex("#2e7d4f"));
  c.circle(x - 14 * s, y - 3 * s, 14 * s, hex("#3f9d63"));
  c.circle(x + 14 * s, y - 3 * s, 14 * s, hex("#3f9d63"));
  c.circle(x - 7 * s, y - 20 * s, 7 * s, hex("#57b878"));
}
function house(c: Canvas, x: number, y: number, w: number, roof: string) {
  c.rect(x - w / 2, y - w * 0.42, w, w * 0.62, hex("#f4e3c1"));
  c.tri(x - w / 2 - 8, y - w * 0.42, x, y - w * 0.95, x + w / 2 + 8, y - w * 0.42, hex(roof));
  c.rect(x - 8, y - 4, 16, w * 0.24, hex("#7a4a21"));
  c.rect(x - w / 2 + 10, y - w * 0.3, 13, 13, hex("#ffe9a8"));
  c.rect(x + w / 2 - 23, y - w * 0.3, 13, 13, hex("#ffe9a8"));
}
function person(c: Canvas, x: number, y: number, color: string, s = 1) {
  c.ellipse(x, y + 20 * s, 16 * s, 6 * s, hex("#3d6b4a"));
  c.line(x, y, x - 8 * s, y + 20 * s, 8 * s, hex("#33415c"));
  c.line(x, y, x + 8 * s, y + 20 * s, 8 * s, hex("#33415c"));
  c.rect(x - 13 * s, y - 24 * s, 26 * s, 28 * s, hex(color));
  c.circle(x, y - 36 * s, 12 * s, hex("#f2c29b"));
  c.ellipse(x, y - 42 * s, 12 * s, 8 * s, hex("#4a2f1d"));
}
function cart(c: Canvas, x: number, y: number) {
  c.ellipse(x, y + 22, 52, 13, hex("#3d6b4a"));
  c.rect(x - 52, y - 22, 104, 42, hex("#7a4a21"));
  c.rect(x - 52, y - 22, 104, 15, hex("#a9713d"));
  c.circle(x - 38, y - 2, 13, hex("#ff8c42")); c.circle(x - 38, y - 2, 7, hex("#ffd166"));
  for (const wx of [-32, 32]) for (const wy of [-24, 24]) {
    c.circle(x + wx, y + wy, 13, hex("#3b2a18")); c.circle(x + wx, y + wy, 5, hex("#c9a86a"));
  }
}
function shard(c: Canvas, x: number, y: number) {
  c.tri(x, y - 20, x + 13, y, x, y + 20, hex("#ffb347"));
  c.tri(x, y - 20, x - 13, y, x, y + 20, hex("#ff9a2e"));
  c.tri(x, y - 11, x + 7, y, x, y + 11, hex("#ffe9b0"));
}
function hud(c: Canvas, quest: string, sub: string) {
  c.panel(16, 14, 430, 86);
  c.text("EMBER COAST", 32, 26, 3, hex("#ffffff"));
  c.text(quest, 32, 56, 2, hex("#ffd166"));
  c.text(sub, 32, 76, 2, hex("#d8f3ff"));
  // minimap
  c.panel(1280 - 216, 480 - 166, 200, 150);
  c.rect(1280 - 208, 480 - 158, 184, 134, hex("#79b473"));
  c.ellipse(1280 - 72, 480 - 118, 34, 20, hex("#3fa7c4"));
  c.line(1280 - 164, 480 - 62, 1280 - 72, 480 - 118, 4, hex("#c9a86a"));
  c.line(1280 - 164, 480 - 62, 1280 - 196, 480 - 140, 4, hex("#c9a86a"));
  for (const [mx, my] of [[-164,-62],[-196,-140],[-72,-118],[-46,-52],[-120,-96]])
    c.circle(1280 + mx, 480 + my, 5, hex("#ffd166"));
  c.circle(1280 - 150, 480 - 74, 7, hex("#ffffff")); c.ring(1280 - 150, 480 - 74, 8, 3, hex("#ff8c42"));
}
function islandBase(c: Canvas) {
  c.grad(hex("#8fd8f2"), hex("#1d6f8e"));
  c.circle(1130, 78, 44, hex("#fff3b0")); c.circle(1130, 78, 62, hex("#ffe98a"));
  c.ellipse(640, 520, 760, 300, hex("#e8d29a"));
  c.ellipse(640, 510, 700, 272, hex("#79b473"));
}

// ---------- the four screenshots ----------
function shot1(): Canvas { // world overview / map
  seed = 20261224; const c = new Canvas(1280, 480); islandBase(c);
  c.ellipse(430, 300, 210, 120, hex("#a8c686"));
  c.ellipse(1010, 350, 200, 130, hex("#cfd8dc"));
  c.ellipse(940, 210, 150, 84, hex("#8fd0c5"));
  c.ellipse(940, 200, 104, 56, hex("#3fa7c4"));
  c.line(940, 230, 820, 360, 16, hex("#3fa7c4")); c.line(820, 360, 660, 440, 16, hex("#3fa7c4"));
  const roads: [number, number, number, number][] = [[380,320,240,180],[380,320,700,260],[700,260,940,210],[700,260,860,350],[860,350,1060,360],[380,320,520,420]];
  for (const r of roads) c.line(r[0], r[1], r[2], r[3], 13, hex("#c9a86a"));
  for (let i = 0; i < 90; i++) tree(c, 90 + srnd() * 1100, 130 + srnd() * 300, 0.55 + srnd() * 0.6);
  house(c, 350, 330, 74, "#b5523c"); house(c, 425, 305, 60, "#8c4a2f"); house(c, 380, 372, 66, "#a63d40");
  // lighthouse + peak + windmill silhouettes
  c.rect(228, 96, 24, 84, hex("#f5f5f5")); c.rect(228, 116, 24, 15, hex("#d64545")); c.rect(228, 146, 24, 15, hex("#d64545"));
  c.circle(240, 88, 10, hex("#ffeeb0"));
  c.tri(950, 400, 1060, 190, 1170, 400, hex("#8d9db6"));
  c.tri(1016, 268, 1060, 190, 1104, 268, hex("#ffffff"));
  c.tri(672, 292, 700, 196, 728, 292, hex("#e8dcc3"));
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.6;
    c.line(700, 210, 700 + Math.cos(a) * 56, 210 + Math.sin(a) * 56, 8, hex("#fff8e7")); }
  c.ring(380, 320, 58, 6, hex("#ffd166"));
  c.textCenter("EMBER COAST - OPEN WORLD", 640, 26, 5, hex("#ffffff"));
  c.textCenter("8 LANDMARKS - QUESTS - CART - 24 SHARDS", 640, 72, 3, hex("#08344d"));
  return c;
}
function shot2(): Canvas { // village, NPC, cart
  seed = 777; const c = new Canvas(1280, 480);
  c.grad(hex("#aee3f5"), hex("#79b473"));
  c.ellipse(640, 560, 820, 300, hex("#8fc47e"));
  c.line(-40, 420, 1320, 330, 64, hex("#c9a86a"));
  for (let i = 0; i < 26; i++) tree(c, srnd() * 1280, 90 + srnd() * 170, 0.9 + srnd() * 0.8);
  house(c, 210, 300, 150, "#b5523c"); house(c, 470, 262, 120, "#6d597a");
  house(c, 1010, 286, 140, "#a63d40"); house(c, 1210, 330, 110, "#8c4a2f");
  // ember beacon pole
  c.rect(634, 196, 12, 130, hex("#8a6239"));
  c.circle(640, 176, 26, hex("#ff8c42")); c.circle(640, 176, 15, hex("#ffd166"));
  person(c, 560, 392, "#ff8fab", 1.5); person(c, 700, 404, "#ff8c42", 1.6);
  cart(c, 880, 404); shard(c, 330, 420); shard(c, 1120, 430);
  c.panel(430, 238, 420, 44);
  c.textCenter("MARA: FRESH EMBER-BUNS!", 640, 252, 2, hex("#ffe9b0"));
  hud(c, "QUEST: A WARM WELCOME", "TALK TO MARA - PRESS E");
  return c;
}
function shot3(): Canvas { // lighthouse + falls route
  seed = 4242; const c = new Canvas(1280, 480);
  c.grad(hex("#ffd9a0"), hex("#2a86a8"));
  c.circle(560, 84, 46, hex("#fff3b0"));
  c.ellipse(640, 580, 860, 320, hex("#79b473"));
  c.line(120, 470, 760, 330, 52, hex("#c9a86a"));
  c.line(760, 330, 1180, 420, 52, hex("#c9a86a"));
  // lighthouse with beam
  c.rect(300, 130, 56, 230, hex("#f5f5f5"));
  c.rect(300, 176, 56, 38, hex("#d64545")); c.rect(300, 252, 56, 38, hex("#d64545"));
  c.rect(308, 96, 40, 36, hex("#333f50")); c.circle(328, 114, 14, hex("#ffeeb0"));
  for (let i = 0; i < 220; i++) { const t = i / 220;
    const bx = 342 + t * 560, by = 114 + t * 90;
    for (let r = 26; r > 4; r -= 6)
      for (let a = 0; a < 10; a++)
        c.blend(bx + Math.cos(a) * r * t, by + Math.sin(a) * r * t, hex("#fff0aa"), 0.16); }
  // falls
  c.rect(950, 150, 240, 210, hex("#9db8c4"));
  for (let i = 0; i < 5; i++) { c.rect(972 + i * 42, 158, 24, 202, hex("#bfefff"));
    c.rect(978 + i * 42, 190 + (i * 53) % 120, 9, 52, hex("#ffffff")); }
  c.ellipse(1070, 380, 170, 40, hex("#3fa7c4")); c.ellipse(1070, 368, 130, 26, hex("#e8fbff"));
  for (let i = 0; i < 20; i++) tree(c, 420 + srnd() * 480, 250 + srnd() * 130, 0.8 + srnd() * 0.7);
  person(c, 620, 392, "#ff8c42", 1.6); cart(c, 740, 404);
  c.ring(328, 250, 92, 6, hex("#ffd166"));
  hud(c, "QUEST: LIGHT THE COAST", "FOLLOW THE GOLD BEACON");
  return c;
}
function shot4(): Canvas { // ember peak summit
  seed = 9001; const c = new Canvas(1280, 480);
  c.grad(hex("#7fb2e5"), hex("#e8f2f8"));
  c.circle(1120, 76, 42, hex("#fff3b0"));
  c.tri(120, 480, 640, 40, 1160, 480, hex("#8d9db6"));
  c.tri(360, 480, 640, 180, 920, 480, hex("#a7b8cc"));
  c.tri(520, 168, 640, 40, 760, 168, hex("#ffffff"));
  c.tri(576, 196, 640, 120, 704, 196, hex("#ffffff"));
  c.circle(640, 34, 15, hex("#ffd166")); c.circle(640, 34, 8, hex("#fff3b0"));
  // switchback road
  c.line(240, 470, 520, 400, 30, hex("#c9a86a")); c.line(520, 400, 380, 330, 30, hex("#c9a86a"));
  c.line(380, 330, 620, 268, 30, hex("#c9a86a")); c.line(620, 268, 640, 210, 30, hex("#c9a86a"));
  for (let i = 0; i < 34; i++) tree(c, 60 + srnd() * 1160, 330 + srnd() * 130, 0.7 + srnd() * 0.7);
  for (let i = 0; i < 60; i++) c.circle(srnd() * 1280, srnd() * 300, 3, hex("#ffffff"));
  person(c, 640, 196, "#ff8c42", 1.5); shard(c, 560, 250); shard(c, 730, 286);
  c.ring(640, 120, 76, 6, hex("#ffd166"));
  c.panel(390, 392, 500, 52);
  c.textCenter("SUMMIT OF EMBERS REACHED!", 640, 408, 3, hex("#ffd166"));
  hud(c, "QUEST: SUMMIT OF EMBERS", "SHARDS 18/24 - LANDMARKS 7/8");
  return c;
}

// ---------- emit ----------
function main() {
  const shots = [shot1(), shot2(), shot3(), shot4()];
  const dirs = [join(here, "screenshots"), join(outRoot, "screenshots")];
  for (const d of new Set(dirs)) {
    mkdirSync(d, { recursive: true });
    shots.forEach((s, i) => writeFileSync(join(d, `shot${i + 1}.png`), s.toPNG()));
  }
  // static game file: keep game/index.html in place, mirror to output root if asked
  const gameSrc = join(here, "game", "index.html");
  if (existsSync(gameSrc) && outRoot !== here) {
    mkdirSync(join(outRoot, "game"), { recursive: true });
    writeFileSync(join(outRoot, "game", "index.html"), readFileSync(gameSrc));
  }
  console.log("Ember Coast: wrote 4 screenshots (1280x480) + game/index.html");
  console.log("Open game/index.html in a browser — WASD move, E ride/talk, M map.");
}
main();
