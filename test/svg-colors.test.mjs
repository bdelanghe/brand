// The SVG sources take every colour from the design system.
//
// Bobby, 2026-12-20: "can we make sure that svgs are always exposed to the
// design system?" In a source SVG a colour may only be `none`, `currentColor`,
// a `url(#id)` paint server, or `var(--bs-…)` with no literal fallback.
// Anything else fails: hex, rgb()/hsl()/oklch(), or a named colour, in an
// attribute (either quote style) or a style declaration. Comments are checked
// too, for hex, functions and colour names, because a colour named in a
// comment is a second copy of a token value that drifts.
//
// The files the package ships under mark/ and lockup/ are generated from the
// sources by tools/render-svg.mjs, with the tokens resolved, because an SVG
// loaded as a favicon or <img> cannot fetch tokens.css. They must equal what
// their source generates and be self-contained (no var(), no @import).
// Every *.svg in the repo is either a source or a listed output.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { OUTPUTS, generate } from "../tools/render-svg.mjs";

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
// CSS named colours (CSS Color 4) plus transparent, for comments.
const NAMED = new RegExp(`\\b(?:${[
  "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood",
  "cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray",
  "darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen",
  "darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue",
  "firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew",
  "hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan",
  "lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray",
  "lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue",
  "mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred",
  "midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid",
  "palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple",
  "rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue",
  "slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white",
  "whitesmoke yellow yellowgreen transparent",
].join(" ").split(" ").join("|")})\\b`, "gi");

export function findLiterals(src) {
  const bad = [];
  for (const prop of PROPS) {
    // presentation attributes: fill="…"
    for (const m of src.matchAll(new RegExp(`\\s${prop}\\s*=\\s*(["'])(.*?)\\1`, "g")))
      if (!ALLOWED.test(m[2].trim())) bad.push(`${prop}="${m[2]}"`);
    // declarations in style="" or <style>: fill: …;
    for (const m of src.matchAll(new RegExp(`(?:^|[;{"'\\s])${prop}\\s*:\\s*([^;"'}]+)`, "g")))
      if (!ALLOWED.test(m[1].trim())) bad.push(`${prop}: ${m[1].trim()}`);
  }
  for (const m of src.matchAll(new RegExp(LITERAL, "g"))) {
    const before = src.slice(Math.max(0, m.index - 4), m.index);
    if (m[0].startsWith("#") && /url\($|href="$/.test(before + "")) continue;
    bad.push(m[0]);
  }
  for (const c of src.matchAll(/<!--([\s\S]*?)-->/g))
    for (const m of c[1].matchAll(NAMED)) bad.push(`comment: ${m[0]}`);
  return [...new Set(bad)];
}

const all = svgs().map((f) => f.split("\\").join("/"));
const outputs = Object.keys(OUTPUTS);
const sources = all.filter((f) => !outputs.includes(f));
test("there are SVGs to check", () => assert.ok(sources.length > 0));
test("every SVG is a source under svg/ or a generated output", () => {
  for (const f of sources) assert.ok(f.startsWith("svg/"), `${f} is neither under svg/ nor listed in tools/render-svg.mjs OUTPUTS`);
  for (const o of outputs) assert.ok(all.includes(o), `${o} is listed but missing`);
});
for (const f of sources) {
  test(`${f} uses only design-system colours`, () => {
    const src = readFileSync(f, "utf8");
    assert.deepEqual(findLiterals(src), [], `${f} has literal colours`);
    // XML forbids "--" inside a comment, which is easy to trip when a comment names var(--…).
    for (const c of src.matchAll(/<!--([\s\S]*?)-->/g)) assert.ok(!c[1].includes("--"), `${f}: "--" inside a comment is not well-formed XML`);
  });
}
for (const o of outputs) {
  test(`${o} is generated from ${OUTPUTS[o]} and self-contained`, () => {
    const have = readFileSync(o, "utf8");
    assert.equal(have, generate(o), `${o} is stale: run npm run svg`);
    assert.ok(!have.includes("var("), `${o} still has var(), which is black in image mode`);
    assert.ok(!/<style[^>]*>[^<]*@import/.test(have), `${o} imports a stylesheet, which image mode never fetches`);
  });
}

test("the check catches literals (self-test)", () => {
  assert.notDeepEqual(findLiterals('<rect fill="#943D2A"/>'), []);
  assert.notDeepEqual(findLiterals('<rect style="fill: black"/>'), []);
  assert.notDeepEqual(findLiterals('<stop stop-color="rgb(1,2,3)"/>'), []);
  assert.notDeepEqual(findLiterals('<rect style="fill: var(--bs-color-accent, #943D2A)"/>'), []);
  assert.notDeepEqual(findLiterals("<!-- accent #943D2A -->"), []);
  assert.notDeepEqual(findLiterals("<rect fill='red'/>"), []);
  assert.notDeepEqual(findLiterals("<rect style='fill:red'/>"), []);
  assert.notDeepEqual(findLiterals("<!-- mark (on-accent white) -->"), []);
  assert.notDeepEqual(findLiterals("<!-- Transparent background -->"), []);
  assert.deepEqual(findLiterals('<rect fill="url(#bg)" style="stroke: var(--bs-color-ink)"/><g fill="none" stroke="currentColor"/>'), []);
});
