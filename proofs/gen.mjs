#!/usr/bin/env node
// This pinning's type scale and hairline: derive the size.text-* and primitive.line tokens from
// proofs/scale.json, and project the shipped values into a Lean term that proofs/Brand proves.
//   bun proofs/gen.mjs          # rewrite those lines of tokens/tokens.json, then write the Lean term
//   bun proofs/gen.mjs --check  # exit 1 if tokens.json drifted from scale.json, or the Lean term is stale
// (node runs it too; CI does.)
//
// Two directions, on purpose:
//   scale.json  → tokens.json   (this script derives the values; the only place they are chosen)
//   tokens.json → Tokens.lean   (the values AS SHIPPED, read back, so the kernel checks what ships,
//                                not what this script believes it wrote)
// This script is UNTRUSTED by the proofs. Its α search mirrors the Lean definitions only to
// propose a value; every property (on the scale, ≥ floor, how many sizes, which primitives the
// surface roles name, that α clears them, that α−1 does not) is decided by the Lean kernel.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const check = process.argv.includes("--check");
const tokensPath = join(root, "tokens/tokens.json");
const leanPath = join(here, "Brand/Tokens.lean");

const scale = JSON.parse(readFileSync(join(here, "scale.json"), "utf8"));
const base = BigInt(scale.base.px);
const rn = BigInt(scale.ratio.num), rd = BigInt(scale.ratio.den);

// Nearest whole px to base·(num/den)^k, exactly (BigInt, no floating point).
const stepPx = (k) => {
  const [n, d] = k >= 0 ? [base * rn ** BigInt(k), rd ** BigInt(k)] : [base * rd ** BigInt(-k), rn ** BigInt(-k)];
  return Number((2n * n + d) / (2n * d));
};
const roles = Object.entries(scale.steps).map(([name, k]) => ({ name, k, px: stepPx(k) }));

// ---- The linear-light table (copied from bounded-systems/aya tools/gen.mjs + tools/oklab.mjs eotf).
// lin[c] = [lo, hi] with lo/1e7 ≤ eotf(c) ≤ hi/1e7; Lean's linTable_sound checks every entry.
const eotf = (c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const lin = [];
for (let c = 0; c < 256; c++) { const v = eotf(c) * 1e7; lin.push([Math.max(0, Math.floor(v) - 1), Math.ceil(v) + 1]); }

// ---- A mirror of Brand/Srgb.lean + Brand/Hairline.lean, in exact integers (all < 2^53).
const idiv = (a, b) => Math.floor(a / b);
const lum = ([r, g, b]) => [2126 * lin[r][0] + 7152 * lin[g][0] + 722 * lin[b][0], 2126 * lin[r][1] + 7152 * lin[g][1] + 722 * lin[b][1]];
const off = 5e9;
const clears = (m, d, l) => m * (d[1] + off) <= 10 * (l[0] + off);
const meets = (m, x, y) => clears(m, x, y) || clears(m, y, x);
const alphas = (a) => [[a, 100], [idiv(255 * a, 100), 255], [idiv(255 * a + 99, 100), 255]];
const mixLo = (f, b, n, d) => idiv(n * f + (d - n) * b, d);
const mixHi = (f, b, n, d) => idiv(n * f + (d - n) * b + d - 1, d);
const chanLo = (f, b, a) => alphas(a).reduce((m, [n, d]) => Math.min(m, mixLo(f, b, n, d)), 255);
const chanHi = (f, b, a) => alphas(a).reduce((m, [n, d]) => Math.max(m, mixHi(f, b, n, d)), 0);
const compLum = (f, s, a) => {
  const L = [0, 1, 2].map((i) => chanLo(f[i], s[i], a)), H = [0, 1, 2].map((i) => chanHi(f[i], s[i], a));
  return [2126 * lin[L[0]][0] + 7152 * lin[L[1]][0] + 722 * lin[L[2]][0], 2126 * lin[H[0]][1] + 7152 * lin[H[1]][1] + 722 * lin[H[2]][1]];
};
// Worst-case contrast ratio of the composite against the surface (for the description and report).
const worst = (f, s, a) => { const c = compLum(f, s, a), l = lum(s); return (l[0] + off) / (c[1] + off); };

const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex2 = (n) => n.toString(16).padStart(2, "0").toUpperCase();

// The surfaces the hairline must clear: every color.* token tagged
// "$extensions": { "bdelanghe.role": "surface" } in tokens.json, resolved to the primitive it
// aliases. A role is a design fact the token owns, not a luminance cutoff: a new surface token
// tagged "surface" joins the set, and a panel (role "panel") is drawn on with its own ink.
const surfaceRoles = (j) => Object.entries(j.color)
  .filter(([k, t]) => !k.startsWith("$") && t.$extensions?.["bdelanghe.role"] === "surface")
  .map(([k, t]) => {
    const m = String(t.$value).match(/^\{primitive\.([a-z0-9-]+)\}$/);
    if (!m) throw new Error(`color.${k} is a surface but not a {primitive.*} alias: ${t.$value}`);
    return [k, m[1]];
  });

// 1. Derive from the source tokens: the opaque primitives, the surfaces, and the least α.
const src = readFileSync(tokensPath, "utf8");
const srcJson = JSON.parse(src);
const opaque = (j) => Object.entries(j.primitive)
  .filter(([k, t]) => !k.startsWith("$") && k !== "line" && t.$type === "color")
  .map(([name, t]) => {
    if (!/^#[0-9A-F]{6}$/i.test(t.$value)) throw new Error(`primitive.${name} is not an opaque #RRGGBB: ${t.$value}`);
    return { name, rgb: hexRgb(t.$value) };
  });
const hl = scale.hairline;
const mTenths = Math.round(10 * hl.min);
const prims0 = opaque(srcJson);
const ink0 = prims0.find((p) => p.name === hl.from);
if (!ink0) throw new Error(`hairline.from ${hl.from} is not an opaque primitive`);
const roles0 = surfaceRoles(srcJson);
const surf0 = roles0.map(([k, n]) => {
  const p = prims0.find((q) => q.name === n);
  if (!p) throw new Error(`color.${k} names primitive.${n}, which is not an opaque primitive`);
  return { ...p, role: k };
});
if (!surf0.length) throw new Error("no color.* token is tagged bdelanghe.role surface");
let alpha = 0;
for (let a = 1; a <= 100 && !alpha; a++) if (surf0.every((s) => meets(mTenths, compLum(ink0.rgb, s.rgb, a), lum(s.rgb)))) alpha = a;
if (!alpha) throw new Error(`no alpha ≤ 100% clears ${hl.min}:1 on every surface`);
const alphaByte = idiv(255 * alpha + 50, 100);
const lineHex = `#${ink0.rgb.map(hex2).join("")}${hex2(alphaByte)}`;
const fmt = (r) => (Math.floor(r * 100) / 100).toFixed(2);
const lineDesc = `Hairline / divider, derived (proofs/scale.json hairline): ${hl.from} (#${ink0.rgb.map(hex2).join("")}) at ${alpha}% alpha, shipped as hex8 (alpha byte round(255·${alpha}/100) = 0x${hex2(alphaByte)}) because the site's CSS gate bans colour functions. ${alpha}% is the smallest whole percent at which ${hl.from} composited over every surface (each color.* token tagged bdelanghe.role surface, as its primitive: ${surf0.map((s) => `${s.role} = ${s.name}`).join(", ")}) clears ${hl.min}:1 non-text (WCAG 1.4.11) in the worst case: sRGB source-over at ${alpha}% and both 8-bit alpha neighbours, each channel code floored and ceiled. Worst cases at ${alpha}%: ${surf0.map((s) => `${s.name} ${fmt(worst(ink0.rgb, s.rgb, alpha))}`).join(", ")}. At ${alpha - 1}%: ${surf0.filter((s) => !meets(mTenths, compLum(ink0.rgb, s.rgb, alpha - 1), lum(s.rgb))).map((s) => `${s.name} ${fmt(worst(ink0.rgb, s.rgb, alpha - 1))}`).join(", ")}. Proved in proofs/Brand/Theorems.lean: surfaces_resolve, light_surfaces, hairline_on_every_surface, hairline_alpha_minimal, line_is_ink_at_alpha (over linTable_sound).`;

// 2. Rewrite only the derived lines of tokens.json (it is hand-formatted; keep every other byte).
let out = src.split("\n");
for (const r of roles) {
  const i = out.findIndex((l) => l.trim() === `"${r.name}": {`);
  if (i < 0) throw new Error(`size.${r.name} not found in tokens.json`);
  const j = out.findIndex((l, n) => n > i && /^\s*"\$value": "[^"]*"/.test(l));
  out[j] = out[j].replace(/"\$value": "[^"]*"/, `"$value": "${r.px}px"`);
}
const lineRe = /^(\s*)"line": \{ "\$type": "color", "\$value": "[^"]+", "\$description": "(?:[^"\\]|\\.)*" \}(,?)$/;
const li = out.findIndex((l) => lineRe.test(l));
if (li < 0) throw new Error("primitive.line not found in tokens.json");
out[li] = out[li].replace(lineRe, (_, ind, trail) =>
  `${ind}"line": { "$type": "color", "$value": "${lineHex}", "$description": ${JSON.stringify(lineDesc)} }${trail}`);
const derived = out.join("\n");

// 3. Read back what ships (the derived text in write mode; the file itself in --check mode).
const shipped = JSON.parse(check ? src : derived);
const resolve = (v) => {
  for (let d = 0; typeof v === "string" && /^\{[^}]+\}$/.test(v) && d < 10; d++) {
    let n = shipped;
    for (const k of v.slice(1, -1).split(".")) n = n?.[k];
    if (!n) throw new Error(`unresolved ${v}`);
    v = n.$value;
  }
  return v;
};
const sizes = Object.entries(shipped.size)
  .filter(([k]) => k.startsWith("text-"))
  .map(([name, t]) => {
    const m = String(resolve(t.$value)).match(/^(\d+)px$/);
    if (!m) throw new Error(`size.${name} is not a whole-px literal: ${t.$value}`);
    const k = scale.steps[name];
    if (k === undefined) throw new Error(`size.${name} has no step in proofs/scale.json`);
    return { name, px: Number(m[1]), k };
  });
const recipes = Object.entries(shipped.text ?? {})
  .filter(([k, t]) => !k.startsWith("$") && t.$type === "typography")
  .map(([name, t]) => {
    const m = String(t.$value.fontSize).match(/^\{size\.(text-[a-z0-9-]+)\}$/);
    return { name, size: m ? m[1] : `LITERAL:${t.$value.fontSize}` };
  });
const prims = opaque(shipped);
const surfaces = surfaceRoles(shipped);
const shippedLine = String(shipped.primitive.line.$value);
if (!/^#[0-9A-F]{8}$/i.test(shippedLine)) throw new Error(`primitive.line is not #RRGGBBAA: ${shippedLine}`);
const [lr, lg, lb, la] = [1, 3, 5, 7].map((i) => parseInt(shippedLine.slice(i, i + 2), 16));
const shippedPx = [...new Set(sizes.map((s) => s.px))].sort((a, b) => a - b);
const int = (k) => (k < 0 ? `(${k})` : `${k}`);

const lean = `/- GENERATED by proofs/gen.mjs from tokens/tokens.json (the values as shipped) and proofs/scale.json.
   Do not edit. Every property is decided by the kernel in Theorems.lean. -/
import Brand.Scale
import Brand.Hairline

namespace Brand

/-- The scale as declared in proofs/scale.json. -/
def scale : Scale := { base := ${scale.base.px}, num := ${scale.ratio.num}, den := ${scale.ratio.den}, floor := ${scale.floor.px}, maxSizes := ${scale.maxSizes} }

/-- Every size.text-* as shipped, in px, and the step it is assigned. -/
def textSizes : List Size := [
${sizes.map((s) => `  { name := "${s.name}", px := ${s.px}, step := ${int(s.k)} }`).join(",\n")}
]

/-- Each typography recipe and the size it names (a non-reference would appear as LITERAL:…). -/
def recipes : List (String × String) := [
${recipes.map((r) => `  ("${r.name}", "${r.size}")`).join(",\n")}
]

/-- The distinct px values that ship, ascending (proposed; checked against textSizes). -/
def shipped : List Nat := [${shippedPx.join(", ")}]

/-- lo/1e7 ≤ eotf(c) ≤ hi/1e7 for every 8-bit code (proposed; linTable_sound checks it). -/
def linTable : LinTable := #[
${lin.map(([a, b]) => `  (${a}, ${b})`).join(",\n")}
]

/-- Every opaque primitive color as shipped (primitive.line, the derived hairline, excluded). -/
def primitives : List Color := [
${prims.map((p) => `  { name := "${p.name}", r := ${p.rgb[0]}, g := ${p.rgb[1]}, b := ${p.rgb[2]} }`).join(",\n")}
]

/-- Every color.* token tagged bdelanghe.role "surface", as shipped, and the primitive it aliases. -/
def surfaceRoles : List (String × String) := [
${surfaces.map(([k, n]) => `  ("${k}", "${n}")`).join(",\n")}
]

/-- The hairline's source primitive and its bar in tenths (proofs/scale.json hairline). -/
def hairlineFrom : String := "${hl.from}"
def hairlineMin : Nat := ${mTenths}

/-- The alpha, whole percent (proposed; hairline_alpha_minimal checks it is the least). -/
def alpha : Nat := ${alpha}

/-- primitive.line as shipped. -/
def lineHex : Hex8 := { r := ${lr}, g := ${lg}, b := ${lb}, a := ${la} }

end Brand
`;

// ---- Evidence, in aya's format (bounded-systems/aya tools/gen.mjs, via brand's type/gen.mjs):
// every token is PROVEN (named theorems, which Brand/Evidence.lean #checks) or needs a BLESSED
// exception; every choice needs a blessing, a hanko signature over the sha256 pin of its record.
// A changed record unblesses itself. The choices are the unprovable inputs: the scale (base,
// ratio), the role assignment (steps, floor, size budget), and the hairline (from, min).
// color/mark-dot is the monogram's dot, primitive.cyan as shipped: chosen, not derived (#21).
const canon = (v) => Array.isArray(v) ? `[${v.map(canon).join(",")}]`
  : v && typeof v === "object" ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(",")}}`
  : JSON.stringify(v);
const pin = (v) => createHash("sha256").update(canon(v)).digest("hex");
const choices = [
  { subject: "type/scale", record: { base: scale.base.px, ratio: [scale.ratio.num, scale.ratio.den] } },
  { subject: "type/roles", record: { steps: scale.steps, floor: scale.floor.px, maxSizes: scale.maxSizes } },
  { subject: "color/hairline", record: { from: hl.from, min: hl.min } },
  { subject: "color/mark-dot", record: { value: shipped.primitive.cyan.$value } },
].map(({ subject, record }) => ({ subject, pin: pin(record) }));
const how = (k) => `${scale.base.px}px × (${scale.ratio.num}/${scale.ratio.den})^${k} = ${(scale.base.px * (scale.ratio.num / scale.ratio.den) ** k).toFixed(2)}px → ${stepPx(k)}px`;
const lineTheorems = ["linTable_sound", "surfaces_resolve", "light_surfaces", "hairline_on_every_surface", "hairline_alpha_minimal", "line_is_ink_at_alpha"];
const tokensEv = [
  ...sizes.map((s) => ({ name: `size.${s.name}`, value: `${s.px}px`, inputs: "type/scale, type/roles",
    derivation: `step ${s.k}: ${how(s.k)}`,
    theorems: ["roles_are_steps", "roles_above_floor", "shipped_is_roles", "few_sizes", "sizes_separated"], open: [] })),
  ...recipes.map((r) => ({ name: `text.${r.name}`, value: `{size.${r.size}}`, inputs: "type/roles",
    derivation: `fontSize names size.${r.size}`, theorems: ["recipes_use_roles"], open: [] })),
  { name: "primitive.line", value: shippedLine, inputs: "color/hairline",
    derivation: `${hl.from} at the least whole-percent α clearing ${hl.min}:1 over every surface-role primitive (worst case): α = ${alpha}%, alpha byte 0x${hex2(la)}`,
    theorems: lineTheorems, open: [] },
  { name: "color.line", value: String(shipped.color.line.$value), inputs: "color/hairline",
    derivation: "aliases primitive.line", theorems: lineTheorems, open: [] },
];
const evidence = {
  $description: "Generated by proofs/gen.mjs. Each token is PROVEN (theorems, checked by lake build) or needs a BLESSED exception; every choice needs a blessing. proofs/tools/evidence-check.mjs (aya's gate) enforces it against proofs/blessings.json.",
  canon: "sha256 over JSON with keys sorted, no whitespace",
  scope: "bdelanghe/brand",
  choices,
  tokens: tokensEv,
};
const evidenceLean = `/- GENERATED by proofs/gen.mjs. Do not edit.
   Binds proofs/evidence.json to the kernel: every theorem it names exists. -/
import Brand.Theorems

namespace Brand

${[...new Set(tokensEv.flatMap((e) => e.theorems))].map((t) => `#check @${t}`).join("\n")}

end Brand
`;
const readOr = (p) => { try { return readFileSync(p, "utf8"); } catch { return ""; } };
const evPath = join(here, "evidence.json"), evLeanPath = join(here, "Brand/Evidence.lean");

let stale = false;
const outputs = [[tokensPath, derived, src], [leanPath, lean, readOr(leanPath)],
  [evPath, JSON.stringify(evidence, null, 2) + "\n", readOr(evPath)], [evLeanPath, evidenceLean, readOr(evLeanPath)]];
for (const [path, text, cur] of outputs) {
  if (check) {
    if (cur !== text) { console.error(`stale: ${path} (run bun proofs/gen.mjs)`); stale = true; }
  } else if (cur !== text) writeFileSync(path, text);
}
if (stale) process.exit(1);
if (!check) {
  console.log(`scale ${scale.base.px}px × ${scale.ratio.num}/${scale.ratio.den}: ${roles.map((r) => `${r.name} ${r.px}px`).join(", ")}`);
  console.log(`hairline ${hl.from} at ${alpha}% → ${lineHex}; surfaces: ${surf0.map((s) => `${s.name} ${fmt(worst(ink0.rgb, s.rgb, alpha))}`).join(", ")}`);
  console.log(`  at ${alpha - 1}%: ${surf0.map((s) => `${s.name} ${fmt(worst(ink0.rgb, s.rgb, alpha - 1))}`).join(", ")}`);
}
