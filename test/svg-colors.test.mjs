// Every SVG this package ships takes its colours from the design system.
//
// Bobby, 2026-12-20: "can we make sure that svgs are always exposed to the
// design system?" A colour in an SVG may only be `none`, `currentColor`, a
// `url(#id)` paint server, or `var(--bs-…)` with no literal fallback. Anything
// else fails the check: hex, rgb()/hsl()/oklch(), or a named colour, whether in
// an attribute or a style declaration. Comments are checked too, because a hex in
// a comment is a second copy of a token value that drifts.
// This covers every *.svg in the repo, including files nothing links to but the
// package still serves (lockup/).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const SKIP = new Set([".git", "node_modules"]);
function svgs(dir = ".") {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...svgs(p));
    else if (name.endsWith(".svg")) out.push(p);
  }
  return out;
}

const PROPS = ["fill", "stroke", "stop-color", "flood-color", "lighting-color", "color"];
const ALLOWED = /^(none|currentColor|url\(#[\w-]+\)|var\(--bs-[\w-]+\))$/;
const LITERAL = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/;

export function findLiterals(src) {
  const bad = [];
  for (const prop of PROPS) {
    // presentation attributes: fill="…"
    for (const m of src.matchAll(new RegExp(`\\s${prop}="([^"]*)"`, "g")))
      if (!ALLOWED.test(m[1].trim())) bad.push(`${prop}="${m[1]}"`);
    // declarations in style="" or <style>: fill: …;
    for (const m of src.matchAll(new RegExp(`(?:^|[;{"\\s])${prop}\\s*:\\s*([^;"}]+)`, "g")))
      if (!ALLOWED.test(m[1].trim())) bad.push(`${prop}: ${m[1].trim()}`);
  }
  for (const m of src.matchAll(new RegExp(LITERAL, "g"))) {
    const before = src.slice(Math.max(0, m.index - 4), m.index);
    if (m[0].startsWith("#") && /url\($|href="$/.test(before + "")) continue;
    bad.push(m[0]);
  }
  return [...new Set(bad)];
}

const files = svgs();
test("there are SVGs to check", () => assert.ok(files.length > 0));
for (const f of files) {
  test(`${f} uses only design-system colours`, () => {
    const src = readFileSync(f, "utf8");
    assert.deepEqual(findLiterals(src), [], `${f} has literal colours`);
    // XML forbids "--" inside a comment, which is easy to trip when a comment names var(--…).
    for (const c of src.matchAll(/<!--([\s\S]*?)-->/g)) assert.ok(!c[1].includes("--"), `${f}: "--" inside a comment is not well-formed XML`);
  });
}

test("the check catches literals (self-test)", () => {
  assert.notDeepEqual(findLiterals('<rect fill="#943D2A"/>'), []);
  assert.notDeepEqual(findLiterals('<rect style="fill: black"/>'), []);
  assert.notDeepEqual(findLiterals('<stop stop-color="rgb(1,2,3)"/>'), []);
  assert.notDeepEqual(findLiterals('<rect style="fill: var(--bs-color-accent, #943D2A)"/>'), []);
  assert.notDeepEqual(findLiterals("<!-- accent #943D2A -->"), []);
  assert.deepEqual(findLiterals('<rect fill="url(#bg)" style="stroke: var(--bs-color-ink)"/><g fill="none" stroke="currentColor"/>'), []);
});
