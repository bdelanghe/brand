// The PROVEN-or-BLESSED gate. Run after `gen.mjs --check` (evidence.json is current) and
// `lake build` (every theorem evidence.json names exists and holds).
//
//   node tools/evidence-check.mjs                # exit 1 unless every entry is proven or blessed
//   node tools/evidence-check.mjs <dir>          # the same for another project's evidence.json and
//                                                # blessings.json in <dir> (brand's type/ uses this file)
//   node tools/evidence-check.mjs --verify-sigs  # also run `chitin intent verify` on each record (local)
//
// A choice (a hue family, the declared pairs, a blessed tool) must carry a blessing. A token is
// proven when evidence.json lists no open claim for it; otherwise its exception must carry one.
//
// A blessing is a signed chitin intent. blessings.json lists {subject, pin, intent}; the approved
// record is vendored WHOLE at blessings/<intent>.json (v, id, as, to, hop, frame, sig, at: the
// signature covers canonical(frame, hop), so it must not be reformatted). Its frame text must
// carry the line
//   bless <scope> <subject> file:sha256:<pin>      (scope: evidence.json's "scope", default bounded-systems/aya)
// sigCheck "local-until-hanko": CI checks the pins (a pin that moved means unblessed); the
// signature is checked locally with --verify-sigs before the PR, until hanko ships the offline
// verifier for approved records.
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import { execFileSync } from "node:child_process";

const args = process.argv.slice(2);
const verifySigs = args.includes("--verify-sigs");
const dirArg = args.find((a) => !a.startsWith("--"));
const root = dirArg ? resolve(dirArg) : join(dirname(fileURLToPath(import.meta.url)), "..");
const ev = JSON.parse(readFileSync(join(root, "evidence.json"), "utf8"));
const scope = ev.scope ?? "bounded-systems/aya";
const blessings = existsSync(join(root, "blessings.json")) ? JSON.parse(readFileSync(join(root, "blessings.json"), "utf8")).blessings : [];

async function blessed(subject, pin) {
  const b = blessings.find((x) => x.subject === subject);
  if (!b) return "no blessing";
  if (b.pin !== pin) return `pin moved (blessed ${b.pin.slice(0, 12)}, now ${pin.slice(0, 12)}): unblessed`;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(b.intent ?? "")) return "blessing names no chitin intent";
  const recPath = join(root, "blessings", `${b.intent}.json`);
  if (!existsSync(recPath)) return `approved record blessings/${b.intent}.json is not vendored`;
  const rec = JSON.parse(readFileSync(recPath, "utf8"));
  if (rec.id !== b.intent || rec.as !== "bobby" || !rec.sig || !rec.frame) return "vendored record is not an approved bobby intent";
  const line = `bless ${scope} ${subject} file:sha256:${pin}`;
  if (!String(rec.frame.text ?? "").split("\n").some((l) => l.trim() === line)) return `signed text lacks "${line}"`;
  if (verifySigs) {
    try { execFileSync("chitin", ["intent", "verify", b.intent, "--subject", `file:sha256:${pin}`, "--json"], { stdio: "pipe" }); }
    catch { return "chitin intent verify refused the signature"; }
  }
  return null;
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
