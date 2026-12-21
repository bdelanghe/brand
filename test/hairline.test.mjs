// The hairline Bobby blessed (chitin intent 960b990ec7e3) names its value: #16221C82, ink-900 at
// 51%. proofs/gen.mjs derives primitive.line from the role-tagged surfaces and the color/hairline
// record; this pins the result to the signed value, so a change to the surface roles or the
// primitives that moves the line fails here, not silently in a re-derived token.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const tokens = JSON.parse(readFileSync(new URL("../tokens/tokens.json", import.meta.url), "utf8"));

test("primitive.line is the blessed hairline #16221C82", () => {
  assert.equal(tokens.primitive.line.$value, "#16221C82");
});

test("color.line aliases primitive.line", () => {
  assert.equal(tokens.color.line.$value, "{primitive.line}");
});

test("the blessing names this value", () => {
  const rec = readFileSync(new URL("../proofs/blessings/960b990ec7e3.json", import.meta.url), "utf8");
  assert.match(rec, /#16221C82/);
});
