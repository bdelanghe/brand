#!/usr/bin/env node
// Static accessibility checks. Zero deps. Complements meta.mjs (lang, alt, <main>, h1).
//   1. Contrast  WCAG AA ratios for the design system's text/surface token pairs
//   2. Headings  single <h1> + no skipped levels, per HTML surface
//
// Usage: node tools/a11y.mjs [--check] [surfaceDir ...]
import { readFile, readdir } from "node:fs/promises";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const brandRoot = join(here, "..");
const args = process.argv.slice(2);
const CHECK = args.includes("--check");
const dirs = args.filter((a) => !a.startsWith("--"));

// token hex values from the generated CSS (skip color-mix/non-hex). #RGB, #RRGGBB and
// #RRGGBBAA: a translucent token (the derived hairline) must be read, not silently skipped.
const css = await readFile(join(brandRoot, "tokens", "tokens.css"), "utf8");
const tok = {};
for (const m of css.matchAll(/(--bs-[a-z0-9-]+):\s*(#(?:[0-9A-Fa-f]{8}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{3}))\s*;/g)) tok[m[1]] = m[2];

// hex → [r, g, b] 8-bit codes and the alpha byte (255 when opaque).
const parse = (hex) => {
  let h = hex.replace("#", ""); if (h.length === 3) h = [...h].map((c) => c + c).join("");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return { rgb: [r, g, b], a: h.length === 8 ? parseInt(h.slice(6, 8), 16) : 255 };
};
const lumRgb = (rgb) => {
  const a = rgb.map((n) => { const c = n / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
};
const ratioL = (L1, L2) => { const hi = Math.max(L1, L2), lo = Math.min(L1, L2); return (hi + 0.05) / (lo + 0.05); };
// A translucent fg is seen only composited over its (opaque) bg: sRGB source-over per channel,
// c = a·f + (1 − a)·b, stored as an 8-bit code. Worst case, in the spirit of proofs/Brand/Srgb.lean:
// the shipped alpha byte and its two neighbours (a superset of the floor/ceil bytes of the whole
// percent it was derived from), every channel code floored and ceiled, and the lowest ratio of all
// the corner composites. (Opaque fg: the plain ratio.)
const ratio = (fgHex, bgHex) => {
  const f = parse(fgHex), b = parse(bgHex);
  if (b.a !== 255) throw new Error(`background ${bgHex} is translucent; pairs need an opaque bg`);
  const Lb = lumRgb(b.rgb);
  if (f.a === 255) return ratioL(lumRgb(f.rgb), Lb);
  let worst = Infinity;
  for (const n of [f.a - 1, f.a, f.a + 1].filter((x) => x >= 0 && x <= 255)) {
    const exact = f.rgb.map((fc, i) => (n * fc + (255 - n) * b.rgb[i]) / 255);
    for (let corner = 0; corner < 8; corner++) {
      const rgb = exact.map((c, i) => ((corner >> i) & 1 ? Math.ceil(c) : Math.floor(c)));
      worst = Math.min(worst, ratioL(lumRgb(rgb), Lb));
    }
  }
  return worst;
};

// semantic text-on-surface pairs (label, fg token, bg token, min ratio)
// Mirrors tokens/contrast.contract.json (baobab's checkContrast covers the same
// ground, generically) — kept here too since brand-checks.yml calls this tool
// directly; not worth a hard dependency on baobab for one array.
const PAIRS = [
  ["ink on paper", "--bs-color-ink", "--bs-color-paper", 4.5],
  ["ink on card", "--bs-color-ink", "--bs-color-card", 4.5],
  ["ink-soft on paper", "--bs-color-ink-soft", "--bs-color-paper", 4.5],
  ["ink-mono on paper", "--bs-color-ink-mono", "--bs-color-paper", 4.5],
  ["on-accent on accent", "--bs-color-on-accent", "--bs-color-accent", 4.5],
  ["on-accent on accent-strong", "--bs-color-on-accent", "--bs-color-accent-strong", 4.5],
  ["accent-ink on accent", "--bs-color-accent-ink", "--bs-color-accent", 4.5],
  ["accent-ink-soft on accent", "--bs-color-accent-ink-soft", "--bs-color-accent", 4.5],
  ["status-negative on paper", "--bs-color-status-negative", "--bs-color-paper", 4.5],
  ["status-warning on paper", "--bs-color-status-warning", "--bs-color-paper", 4.5],
  ["grade-enforced fg/bg", "--bs-grade-enforced-fg", "--bs-grade-enforced-bg", 4.5],
  ["grade-partial fg/bg", "--bs-grade-partial-fg", "--bs-grade-partial-bg", 4.5],
  ["grade-aspirational fg/bg", "--bs-grade-aspirational-fg", "--bs-grade-aspirational-bg", 4.5],
  ["grade-enforced on-dark/ink", "--bs-grade-enforced-on-dark", "--bs-color-ink", 4.5],
  ["grade-partial on-dark/ink", "--bs-grade-partial-on-dark", "--bs-color-ink", 4.5],
  ["grade-aspirational on-dark/ink", "--bs-grade-aspirational-on-dark", "--bs-color-ink", 4.5],
  // Non-text UI (WCAG 1.4.11): the hairline is translucent, so these composite it first.
  ["line on paper", "--bs-color-line", "--bs-color-paper", 3],
  ["line on card", "--bs-color-line", "--bs-color-card", 3],
  ["line on card-alt", "--bs-color-line", "--bs-color-card-alt", 3],
];
const contrast = PAIRS.map(([label, fg, bg, min]) => {
  if (!tok[fg] || !tok[bg]) return { label, missing: true };
  const r = ratio(tok[fg], tok[bg]);
  return { label, ratio: Math.round(r * 100) / 100, min, pass: r >= min };
});

async function htmlFiles(dir) {
  const out = [];
  async function w(d) { let e; try { e = await readdir(d, { withFileTypes: true }); } catch { return; } for (const x of e) { if ([".git", "node_modules", "brand"].includes(x.name)) continue; const p = join(d, x.name); if (x.isDirectory()) await w(p); else if (/\.html?$/.test(x.name)) out.push(p); } }
  await w(dir); return out;
}
const headingIssues = [];
for (const dir of dirs) for (const f of await htmlFiles(dir)) {
  const src = await readFile(f, "utf8");
  const levels = [...src.matchAll(/<h([1-6])[\s>]/gi)].map((m) => +m[1]);
  const h1 = levels.filter((l) => l === 1).length;
  let prev = 0; const skips = [];
  for (const l of levels) { if (prev && l > prev + 1) skips.push(`h${prev}→h${l}`); prev = l; }
  if (h1 !== 1 || skips.length) headingIssues.push({ file: relative(process.cwd(), f), h1, skips });
}

const failC = contrast.filter((c) => c.pass === false || c.missing);
console.log("\n  ACCESSIBILITY (static)\n  " + "─".repeat(48));
console.log("  1. CONTRAST — WCAG AA (normal text ≥ 4.5:1, non-text UI ≥ 3:1)");
for (const c of contrast) console.log(`     ${c.missing ? "?" : c.pass ? "✓" : "✗"} ${c.label.padEnd(30)} ${c.missing ? "(token missing)" : c.ratio + ":1"}`);
console.log("\n  2. HEADINGS — single h1, no skipped levels");
console.log(headingIssues.length ? headingIssues.map((h) => `     ✗ ${h.file}  h1×${h.h1}${h.skips.length ? " skips: " + h.skips.join(", ") : ""}`).join("\n") : "     ✓ all surfaces OK (or none scanned)");
console.log("");

if (CHECK && (failC.length || headingIssues.length)) { console.error(`✗ a11y: ${failC.length} contrast fail(s), ${headingIssues.length} heading issue(s)`); process.exit(1); }
