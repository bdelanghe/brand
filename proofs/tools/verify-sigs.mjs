#!/usr/bin/env node
// Offline verifier for vendored chitin passkey blessings. node:crypto only: no network, no chitin.
//
//   node proofs/tools/verify-sigs.mjs [dir]   # dir defaults to proofs; exit 1 unless every blessing verifies
//
// evidence-check.mjs (aya, byte-for-byte) checks that each blessing's record text names its pin. It leaves the
// signature to `chitin intent verify` (sigCheck "local-until-hanko"), which a CI runner does not have. This file
// checks the signature itself, against a trust anchor vendored at <dir>/keys/<title>.json:
//
//   anchor.publicKey       the title's declared seat key (SPKI, base64), from chitin's seats.d/<title>.json
//   anchor.webauthn        the relying party {rpId, origin} the passkey must name, from the same file
//   anchor.credentials[]   passkey credentials {id, cose, label, added, nonce, endorsement}: public keys only
//
// A record verifies when, as in chitin src/webauthn.ts (verifyWebauthnFrame / verifyAssertion / passkeysFrom):
//   1. the credential the assertion names is in the anchor, and its endorsement (the seat key's ECDSA P-256 signature
//      over `webauthn_register\n<title>\n<rpId>\n<nonce>\n<sha256 of [id, cose, origin, label, added]>`) verifies;
//   2. clientDataJSON is {type "webauthn.get", challenge, origin = anchor origin, not crossOrigin}, and the challenge
//      is sha256("chitin-webauthn.v1\n" + canonical(frame, hop) + "\n" + iat), recomputed here from the record, so it
//      binds op, sender, recipient, nonce and the digest of the fields (the intent text among them);
//   3. authenticatorData starts with sha256(rpId), and has UP and UV set;
//   4. the ES256 signature over authenticatorData || sha256(clientDataJSON) verifies against the credential's COSE key.
// The record's `as` and frame.from must both be the anchor's title. Anything this file does not understand fails
// closed. Portable to hanko: verifyRecord(record, anchor) is pure and takes plain JSON.
import { createHash, createPublicKey, verify } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const sha256 = (b) => createHash("sha256").update(b).digest();
const b64u = (s) => {
  if (typeof s !== "string" || !/^[A-Za-z0-9_-]*$/.test(s)) throw new Error("not base64url");
  return Buffer.from(s, "base64url");
};
const SIG_PREFIX = "wa1.";

// ---- Minimal CBOR (definite lengths only), enough for a COSE_Key.
function cbor(buf, pos = 0, depth = 0) {
  if (depth > 8) throw new Error("cbor: too deep");
  const ib = buf[pos++], major = ib >> 5, info = ib & 31;
  let n;
  if (info < 24) n = info;
  else if (info === 24) n = buf[pos++];
  else if (info === 25) { n = buf.readUInt16BE(pos); pos += 2; }
  else if (info === 26) { n = buf.readUInt32BE(pos); pos += 4; }
  else throw new Error("cbor: unsupported length");
  if (n === undefined) throw new Error("cbor: truncated");
  switch (major) {
    case 0: return { value: n, end: pos };
    case 1: return { value: -1 - n, end: pos };
    case 2: if (pos + n > buf.length) throw new Error("cbor: truncated"); return { value: buf.subarray(pos, pos + n), end: pos + n };
    case 5: {
      const m = new Map();
      for (let i = 0; i < n; i++) {
        const k = cbor(buf, pos, depth + 1); const v = cbor(buf, k.end, depth + 1);
        m.set(k.value, v.value); pos = v.end;
      }
      return { value: m, end: pos };
    }
    default: throw new Error(`cbor: major type ${major} unsupported`);
  }
}
/** The P-256 key in a COSE_Key: kty EC2 (2), alg ES256 (-7), crv P-256 (1), 32-byte x and y. Anything else throws. */
export function coseP256(cose) {
  const { value, end } = cbor(cose);
  if (end !== cose.length) throw new Error("COSE key: trailing bytes");
  if (!(value instanceof Map) || value.get(1) !== 2 || value.get(3) !== -7 || value.get(-1) !== 1) throw new Error("COSE key: only ES256 on P-256");
  const x = value.get(-2), y = value.get(-3);
  if (!Buffer.isBuffer(x) || !Buffer.isBuffer(y) || x.length !== 32 || y.length !== 32) throw new Error("COSE key: bad x/y");
  return createPublicKey({ key: { kty: "EC", crv: "P-256", x: x.toString("base64url"), y: y.toString("base64url") }, format: "jwk" });
}

// ---- chitin's canonical bytes for a frame (src/proto.ts payloadFields / canonical), for the frames a blessing uses.
const SAY_KEYS = new Set(["op", "from", "nonce", "text", "conversation_id", "in_reply_to"]);
export function canonical(f, to) {
  // Only a plain `say` (no routing, meta, kind or bridge fields): anything else fails closed rather than guessing.
  if (f.op !== "say") throw new Error(`frame op ${JSON.stringify(f.op)} is not a plain say`);
  for (const k of Object.keys(f)) if (!SAY_KEYS.has(k)) throw new Error(`frame field ${k} is not supported`);
  const fields = [f.text, f.conversation_id ?? "", f.in_reply_to ?? ""];
  if (!fields.every((x) => typeof x === "string") || typeof f.from !== "string" || !/^[0-9a-f]{32}$/.test(f.nonce ?? "")) throw new Error("frame fields malformed");
  const digest = createHash("sha256").update(JSON.stringify(fields)).digest("hex");
  return `${f.op}\n${f.from}\n${to}\n${f.nonce}\n${digest}`;
}
export const challengeFor = (f, hop, iat) => sha256(`chitin-webauthn.v1\n${canonical(f, hop)}\n${iat}`);

/** Does the seat key endorse this credential? (chitin src/webauthn.ts endorsementInput, src/identity.ts verifyBytes) */
function endorsed(anchor, c) {
  const fields = JSON.stringify([c.id, c.cose, anchor.webauthn.origin, c.label ?? "", c.added]);
  const bytes = `webauthn_register\n${anchor.title}\n${anchor.webauthn.rpId}\n${c.nonce}\n${createHash("sha256").update(fields).digest("hex")}`;
  const root = createPublicKey({ key: Buffer.from(anchor.publicKey, "base64"), format: "der", type: "spki" });
  if (root.asymmetricKeyType !== "ec" || root.asymmetricKeyDetails?.namedCurve !== "prime256v1") throw new Error("anchor publicKey is not P-256");
  return verify("sha256", Buffer.from(bytes), { key: root, dsaEncoding: "der" }, Buffer.from(c.endorsement, "base64"));
}

/** Verify one approved record against one anchor. Pure; returns {ok:true, credId, iat} or {ok:false, reason}. */
export function verifyRecord(record, anchor) {
  try {
    if (record?.v !== 1) return { ok: false, reason: "record v is not 1" };
    if (record.as !== anchor.title || record.frame?.from !== anchor.title) return { ok: false, reason: `record is not from ${anchor.title}` };
    if (typeof record.hop !== "string" || !record.hop) return { ok: false, reason: "record has no hop" };
    if (typeof record.sig !== "string" || !record.sig.startsWith(SIG_PREFIX) || record.sig.length > 12000) return { ok: false, reason: "sig is not a wa1 passkey assertion" };
    const env = JSON.parse(b64u(record.sig.slice(SIG_PREFIX.length)).toString("utf8"));
    const keys = Object.keys(env).sort().join(",");
    if (env.v !== 1 || keys !== "ad,cd,iat,id,s,v") return { ok: false, reason: "assertion envelope malformed" };
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(env.iat)) return { ok: false, reason: "iat malformed" };
    const cred = anchor.credentials.find((c) => c.id === env.id);
    if (!cred) return { ok: false, reason: "unknown credential" };
    if (!endorsed(anchor, cred)) return { ok: false, reason: "credential endorsement does not verify against the seat key" };
    const ad = b64u(env.ad), cdBytes = b64u(env.cd), s = b64u(env.s);
    const cd = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(cdBytes));
    if (cd.type !== "webauthn.get") return { ok: false, reason: "clientDataJSON.type is not webauthn.get" };
    if (cd.challenge !== challengeFor(record.frame, record.hop, env.iat).toString("base64url")) return { ok: false, reason: "challenge does not bind this record's frame" };
    if (cd.origin !== anchor.webauthn.origin) return { ok: false, reason: "origin mismatch" };
    if (cd.crossOrigin === true) return { ok: false, reason: "cross-origin assertion" };
    if (ad.length < 37) return { ok: false, reason: "authenticatorData too short" };
    if (!ad.subarray(0, 32).equals(sha256(anchor.webauthn.rpId))) return { ok: false, reason: "rpId hash mismatch" };
    if (!(ad[32] & 0x01)) return { ok: false, reason: "user presence (UP) not set" };
    if (!(ad[32] & 0x04)) return { ok: false, reason: "user verification (UV) not set" };
    const good = verify("sha256", Buffer.concat([ad, sha256(cdBytes)]), { key: coseP256(b64u(cred.cose)), dsaEncoding: "der" }, s);
    if (!good) return { ok: false, reason: "bad assertion signature" };
    return { ok: true, credId: cred.id, iat: env.iat };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : String(e) };
  }
}

/** Every blessing in <dir>/blessings.json: its record verifies against <dir>/keys/<record.as>.json. */
export function verifyDir(dir) {
  const { blessings } = JSON.parse(readFileSync(join(dir, "blessings.json"), "utf8"));
  const out = [];
  for (const b of blessings) {
    const id = b.intent ?? "";
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) { out.push({ subject: b.subject, ok: false, reason: "blessing names no intent" }); continue; }
    const rp = join(dir, "blessings", `${id}.json`);
    if (!existsSync(rp)) { out.push({ subject: b.subject, ok: false, reason: `no record at ${rp}` }); continue; }
    const record = JSON.parse(readFileSync(rp, "utf8"));
    if (record.id !== id) { out.push({ subject: b.subject, ok: false, reason: "record id is not the blessing's intent" }); continue; }
    const ap = join(dir, "keys", `${String(record.as).replace(/[^a-z0-9-]/g, "")}.json`);
    if (!existsSync(ap)) { out.push({ subject: b.subject, ok: false, reason: `no anchor at ${ap}` }); continue; }
    out.push({ subject: b.subject, intent: id, ...verifyRecord(record, JSON.parse(readFileSync(ap, "utf8"))) });
  }
  return out;
}

if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2] ?? "proofs";
  const res = verifyDir(dir);
  for (const r of res) console.log(`${r.ok ? "ok  " : "FAIL"} ${r.subject}${r.intent ? ` (${r.intent})` : ""}${r.ok ? `: passkey ${r.credId.slice(0, 8)}…, ${r.iat}` : `: ${r.reason}`}`);
  if (!res.length || res.some((r) => !r.ok)) process.exit(1);
}
