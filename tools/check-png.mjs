#!/usr/bin/env node
// Checks a rendered lockup PNG without any font or image library, so CI can
// prove what it ships:
//   1. chunks: only IHDR, IDAT and IEND. Any text or metadata chunk
//      (tEXt, zTXt, iTXt, eXIf, tIME, ...) fails.
//   2. header: 1200x630, 8-bit RGB, not interlaced.
//   3. text column (x >= --text-x): rows holding any pixel that is not the
//      background colour form exactly --bands contiguous bands. The lockup
//      has two lines, label and name; a third band would be a headline.
// The background is color.accent from tokens/tokens.json, resolved through
// its primitive, so no colour is written here.
// Usage: node tools/check-png.mjs <file.png> [--text-x 380] [--bands 2]
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { createHash } from "node:crypto";

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--") && !/^\d+$/.test(a));
const opt = (name, dflt) => {
  const i = args.indexOf(name);
  return i < 0 ? dflt : Number(args[i + 1]);
};
if (!file) { console.error("usage: node tools/check-png.mjs <file.png> [--text-x N] [--bands N]"); process.exit(2); }
const textX = opt("--text-x", 380);
const wantBands = opt("--bands", 2);

const tokens = JSON.parse(readFileSync(new URL("../tokens/tokens.json", import.meta.url)));
const resolve = (v) => {
  const m = /^\{([\w.-]+)\}$/.exec(v);
  if (!m) return v;
  const node = m[1].split(".").reduce((o, k) => o[k], tokens);
  return resolve(node.$value);
};
const accent = resolve(tokens.color.accent.$value);
const bg = [1, 3, 5].map((i) => parseInt(accent.slice(i, i + 2), 16));

const buf = readFileSync(file);
const fails = [];
console.log(`file ${file}`);
console.log(`sha256 ${createHash("sha256").update(buf).digest("hex")}`);
console.log(`background color.accent ${accent}`);

const SIG = "89504e470d0a1a0a";
if (buf.subarray(0, 8).toString("hex") !== SIG) { console.error("FAIL not a PNG"); process.exit(1); }
const chunks = [];
for (let off = 8; off < buf.length; ) {
  const len = buf.readUInt32BE(off);
  const type = buf.toString("latin1", off + 4, off + 8);
  chunks.push({ type, data: buf.subarray(off + 8, off + 8 + len) });
  off += 12 + len;
}
const types = chunks.map((c) => c.type);
console.log(`chunks ${[...new Set(types)].join(" ")}`);
const extra = [...new Set(types)].filter((t) => !["IHDR", "IDAT", "IEND"].includes(t));
if (extra.length) fails.push(`metadata chunks present: ${extra.join(" ")}`);

const ih = chunks[0].data;
const w = ih.readUInt32BE(0), h = ih.readUInt32BE(4);
const [depth, ctype, , , interlace] = ih.subarray(8, 13);
console.log(`header ${w}x${h} depth ${depth} colour-type ${ctype} interlace ${interlace}`);
if (w !== 1200 || h !== 630) fails.push(`size ${w}x${h}, want 1200x630`);
if (depth !== 8 || ctype !== 2 || interlace !== 0) fails.push("want 8-bit RGB, not interlaced");

if (!fails.length) {
  const raw = inflateSync(Buffer.concat(chunks.filter((c) => c.type === "IDAT").map((c) => c.data)));
  const bpp = 3, stride = w * bpp;
  const px = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? px[y * stride + x - bpp] : 0;
      const b = y > 0 ? px[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y > 0 ? px[(y - 1) * stride + x - bpp] : 0;
      let p;
      if (f === 0) p = 0;
      else if (f === 1) p = a;
      else if (f === 2) p = b;
      else if (f === 3) p = (a + b) >> 1;
      else if (f === 4) {
        const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c);
        p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else { fails.push(`bad filter ${f} on row ${y}`); break; }
      px[y * stride + x] = (src[x] + p) & 255;
    }
  }
  const inked = [];
  for (let y = 0; y < h; y++) {
    let ink = false;
    for (let x = textX; x < w && !ink; x++) {
      const i = y * stride + x * bpp;
      ink = px[i] !== bg[0] || px[i + 1] !== bg[1] || px[i + 2] !== bg[2];
    }
    inked.push(ink);
  }
  const bands = [];
  inked.forEach((ink, y) => {
    if (ink && (y === 0 || !inked[y - 1])) bands.push([y, y]);
    if (ink) bands[bands.length - 1][1] = y;
  });
  console.log(`text-column bands (x >= ${textX}): ${bands.map(([a, b]) => `y ${a}-${b}`).join(", ") || "none"}`);
  if (bands.length !== wantBands) fails.push(`${bands.length} text bands, want ${wantBands}`);
}

for (const f of fails) console.error(`FAIL ${f}`);
console.log(fails.length ? "result FAIL" : "result ok");
process.exit(fails.length ? 1 : 0);
