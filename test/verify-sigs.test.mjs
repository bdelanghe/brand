// Mutation tests for the offline passkey verifier (proofs/tools/verify-sigs.mjs): the vendored blessing
// verifies, and each single change to what the signature covers, or to the trust anchor, makes it fail.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { verifyRecord, verifyDir } from "../proofs/tools/verify-sigs.mjs";

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const record = read("../proofs/blessings/960b990ec7e3.json");
const anchor = read("../proofs/keys/bobby.json");
const clone = (v) => JSON.parse(JSON.stringify(v));

// Re-encode the wa1 envelope after editing one of its fields.
const env = (r) => JSON.parse(Buffer.from(r.sig.slice(4), "base64url").toString("utf8"));
const withEnv = (r, f) => { const e = env(r); f(e); const out = clone(r); out.sig = "wa1." + Buffer.from(JSON.stringify(e)).toString("base64url"); return out; };
const flipByte = (b64u, i, mask = 0x01) => { const b = Buffer.from(b64u, "base64url"); b[i < 0 ? b.length + i : i] ^= mask; return b.toString("base64url"); };
const fails = (r, a, reason) => { const v = verifyRecord(r, a); assert.equal(v.ok, false, "expected a failure"); if (reason) assert.match(v.reason, reason); };

test("the vendored blessing verifies offline, for every choice it blesses", () => {
  assert.equal(verifyRecord(record, anchor).ok, true);
  const all = verifyDir(new URL("../proofs", import.meta.url).pathname);
  assert.equal(all.length, 3);
  assert.ok(all.every((r) => r.ok), JSON.stringify(all));
});

test("one flipped signature byte fails", () => {
  fails(withEnv(record, (e) => { e.s = flipByte(e.s, -1); }), anchor, /bad assertion signature/);
});

test("one changed character of the intent text fails (the challenge binds it)", () => {
  const r = clone(record); r.frame.text = r.frame.text.replace("#16221C82", "#16221C83");
  assert.notEqual(r.frame.text, record.frame.text);
  fails(r, anchor, /challenge/);
});

test("a different nonce, recipient or issue time fails", () => {
  const n = clone(record); n.frame.nonce = n.frame.nonce.replace(/^./, (c) => (c === "0" ? "1" : "0")); fails(n, anchor, /challenge/);
  const h = clone(record); h.hop = "someone-else"; fails(h, anchor, /challenge/);
  fails(withEnv(record, (e) => { e.iat = "2026-12-21T01:21:49.831Z"; }), anchor, /challenge/);
});

test("authenticatorData for another relying party fails", () => {
  fails(withEnv(record, (e) => { e.ad = flipByte(e.ad, 0); }), anchor, /rpId/);
});

test("an assertion without user verification fails", () => {
  fails(withEnv(record, (e) => { const b = Buffer.from(e.ad, "base64url"); b[32] &= ~0x04; e.ad = b.toString("base64url"); }), anchor, /UV/);
});

test("the anchor is the trust root: a changed endorsement, rpId, origin or credential fails", () => {
  const a1 = clone(anchor); a1.credentials[0].endorsement = Buffer.from(Buffer.from(a1.credentials[0].endorsement, "base64").map((x, i, b) => (i === b.length - 1 ? x ^ 1 : x))).toString("base64");
  fails(record, a1, /endorsement/);
  const a2 = clone(anchor); a2.webauthn.rpId = "example.com"; fails(record, a2);
  const a3 = clone(anchor); a3.webauthn.origin = "https://example.com"; fails(record, a3);
  const a4 = clone(anchor); a4.credentials[0].id = "AAAA"; fails(record, a4, /unknown credential/);
  const a5 = clone(anchor); a5.title = "mallory"; fails(record, a5, /not from/);
});
