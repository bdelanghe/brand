// The PROVEN-or-BLESSED gate. Run after `gen.mjs --check` (evidence.json is current) and
// `lake build` (every theorem evidence.json names exists and holds).
//
//   bun tools/evidence-check.mjs          # exit 1 unless every entry is proven or blessed
//   bun tools/evidence-check.mjs <dir>    # the same for another project's evidence.json, blessings.json
//                                         # and keys/hanko.json in <dir> (brand's type/ uses this file)
//
// A choice (a hue family, the declared pairs) must carry a blessing. A token is proven when
// evidence.json lists no open claim for it; otherwise its exception must carry a blessing.
// A blessing counts only when its pin equals the pin computed now (any change to the value
// or its inputs unblesses it) and its hanko signature verifies against keys/hanko.json over
//   bless <scope> <subject> sha256:<pin>      (scope: evidence.json's "scope", default bounded-systems/aya)
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import { webcrypto } from "node:crypto";

const root = process.argv[2] ? resolve(process.argv[2]) : join(dirname(fileURLToPath(import.meta.url)), "..");
const ev = JSON.parse(readFileSync(join(root, "evidence.json"), "utf8"));
const scope = ev.scope ?? "bounded-systems/aya";
const blessings = existsSync(join(root, "blessings.json")) ? JSON.parse(readFileSync(join(root, "blessings.json"), "utf8")).blessings : [];
const keyPath = join(root, "keys/hanko.json");
const key = existsSync(keyPath) ? JSON.parse(readFileSync(keyPath, "utf8")) : null;

const b64 = (s) => Uint8Array.from(Buffer.from(s, "base64"));
// ES256 with a DER signature (the Secure Enclave form, base64 "MEUC…"): WebCrypto wants r||s.
function derToRaw(der) {
  let i = 2; const out = [];
  for (let k = 0; k < 2; k++) { const len = der[i + 1]; let v = der.slice(i + 2, i + 2 + len); i += 2 + len;
    while (v.length > 32 && v[0] === 0) v = v.slice(1); const p = new Uint8Array(32); p.set(v, 32 - v.length); out.push(p); }
  const r = new Uint8Array(64); r.set(out[0]); r.set(out[1], 32); return r;
}
let pub = null;
if (key?.alg === "ES256") pub = await webcrypto.subtle.importKey("spki", b64(key.spki), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);

async function blessed(subject, pin) {
  const b = blessings.find((x) => x.subject === subject);
  if (!b) return "no blessing";
  if (b.pin !== pin) return `pin moved (blessed ${b.pin.slice(0, 12)}, now ${pin.slice(0, 12)}): unblessed`;
  if (!pub) return "blessing present but no hanko key in keys/hanko.json to verify it";
  if (b.alg !== "ES256") return `signature kind ${b.alg} not verifiable here yet`;
  const msg = new TextEncoder().encode(`bless ${scope} ${subject} sha256:${pin}`);
  return (await webcrypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pub, derToRaw(b64(b.sig)), msg)) ? null : "signature does not verify";
}

const bad = [];
let proven = 0, viaBless = 0;
for (const c of ev.choices) { const why = await blessed(c.subject, c.pin); if (why) bad.push(`choice ${c.subject}: ${why}`); else viaBless++; }
for (const t of ev.tokens) {
  if (!t.open.length) { proven++; continue; }
  const why = await blessed(t.exception.subject, t.exception.pin);
  if (why) bad.push(`token ${t.name} (${t.open.join("; ")}): neither proven nor blessed, ${why}`); else viaBless++;
}
console.log(`${proven} of ${ev.tokens.length} tokens proven; ${ev.choices.length} choices; ${viaBless} entries blessed; ${bad.length} unresolved`);
for (const b of bad) console.log(`  FAIL ${b}`);
process.exit(bad.length ? 1 : 0);
