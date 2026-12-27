// End-to-end encryption for DMs, v1 (pure, unit-tested). Contract: docs/E2EE.md.
//
// TweetNaCl (audited) `box`: X25519 key agreement + XSalsa20-Poly1305. The shared key of a pair is
// the same from both sides, so the sender can read their own sent messages and the recipient can
// read them; nobody else (Vinq's servers included) can. v1 has no forward secrecy (planned: a
// Double Ratchet in v2) and one key per account (the phone that set it up).
import nacl from 'tweetnacl';

export const ENC_BODY = '🔒 Encrypted message';

/** messages.enc: version, nonce, ciphertext, sender public key, recipient public key (base64). */
export interface EncEnvelope {
  v: 1;
  n: string;
  c: string;
  sk: string;
  rk: string;
}

export interface KeyPair {
  publicKey: Uint8Array;
  secretKey: Uint8Array;
}

// ── base64 (no Buffer / atob in every runtime) ──────────────────────────────
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const LOOKUP = (() => {
  const t = new Int16Array(128).fill(-1);
  for (let i = 0; i < ALPHABET.length; i += 1) t[ALPHABET.charCodeAt(i)] = i;
  return t;
})();

export function toBase64(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]!;
    out += ALPHABET[(n >> 18) & 63]! + ALPHABET[(n >> 12) & 63]! + ALPHABET[(n >> 6) & 63]! + ALPHABET[n & 63]!;
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = bytes[i]! << 16;
    out += ALPHABET[(n >> 18) & 63]! + ALPHABET[(n >> 12) & 63]! + '==';
  } else if (rest === 2) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8);
    out += ALPHABET[(n >> 18) & 63]! + ALPHABET[(n >> 12) & 63]! + ALPHABET[(n >> 6) & 63]! + '=';
  }
  return out;
}

/** Strict decoder: returns null for anything that isn't canonical base64. */
export function fromBase64(text: string): Uint8Array | null {
  if (typeof text !== 'string' || text.length % 4 !== 0) return null;
  const pad = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0;
  const len = (text.length / 4) * 3 - pad;
  const out = new Uint8Array(len);
  let o = 0;
  for (let i = 0; i < text.length; i += 4) {
    const v = [0, 1, 2, 3].map((k) => {
      const ch = text.charCodeAt(i + k);
      if (text[i + k] === '=' && i + 4 === text.length && k >= 4 - pad) return 0;
      return ch < 128 ? LOOKUP[ch]! : -1;
    });
    if (v.some((x) => x < 0)) return null;
    const n = (v[0]! << 18) | (v[1]! << 12) | (v[2]! << 6) | v[3]!;
    if (o < len) out[o++] = (n >> 16) & 255;
    if (o < len) out[o++] = (n >> 8) & 255;
    if (o < len) out[o++] = n & 255;
  }
  return out;
}

// ── UTF-8 (TextEncoder/TextDecoder aren't in every Hermes build) ───────────
export function utf8Encode(text: string): Uint8Array {
  const out: number[] = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 63));
    else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
  }
  return Uint8Array.from(out);
}

/** Returns null on invalid UTF-8 (a tampered or wrong-key message). */
export function utf8Decode(bytes: Uint8Array): string | null {
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const b = bytes[i]!;
    let cp: number;
    let extra: number;
    if (b < 0x80) [cp, extra] = [b, 0];
    else if (b >= 0xc2 && b < 0xe0) [cp, extra] = [b & 31, 1];
    else if (b >= 0xe0 && b < 0xf0) [cp, extra] = [b & 15, 2];
    else if (b >= 0xf0 && b < 0xf5) [cp, extra] = [b & 7, 3];
    else return null;
    for (let k = 1; k <= extra; k += 1) {
      const c = bytes[i + k];
      if (c === undefined || (c & 0xc0) !== 0x80) return null;
      cp = (cp << 6) | (c & 63);
    }
    if ((extra === 2 && cp < 0x800) || (extra === 3 && (cp < 0x10000 || cp > 0x10ffff)) || (cp >= 0xd800 && cp <= 0xdfff)) return null;
    out += String.fromCodePoint(cp);
    i += extra + 1;
  }
  return out;
}

// ── Envelopes ───────────────────────────────────────────────────────────────
const KEY_RE = /^[A-Za-z0-9+/]{43}=$/;
const NONCE_RE = /^[A-Za-z0-9+/]{32}$/;

export function parseEnvelope(raw: unknown): EncEnvelope | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (o.v !== 1 || typeof o.n !== 'string' || typeof o.c !== 'string' || typeof o.sk !== 'string' || typeof o.rk !== 'string') return null;
  if (!NONCE_RE.test(o.n) || !KEY_RE.test(o.sk) || !KEY_RE.test(o.rk)) return null;
  return { v: 1, n: o.n, c: o.c, sk: o.sk, rk: o.rk };
}

export function isPublicKey(value: unknown): value is string {
  return typeof value === 'string' && KEY_RE.test(value);
}

/** Encrypts `text` from me to them. Throws only on bad keys. */
export function encryptMessage(text: string, me: KeyPair, theirPublicKey: string): EncEnvelope {
  const their = fromBase64(theirPublicKey);
  if (!their || their.length !== nacl.box.publicKeyLength) throw new Error('Invalid recipient key');
  const nonce = nacl.randomBytes(nacl.box.nonceLength);
  const sealed = nacl.box(utf8Encode(text), nonce, their, me.secretKey);
  return { v: 1, n: toBase64(nonce), c: toBase64(sealed), sk: toBase64(me.publicKey), rk: theirPublicKey };
}

export type DecryptResult = { ok: true; text: string; peerKey: string } | { ok: false; reason: 'other_device' | 'tampered' };

/**
 * Opens a message I sent or received. `other_device`: it was encrypted for a key this phone
 * doesn't have (an older install, another phone). `tampered`: wrong key or altered ciphertext.
 */
export function decryptMessage(env: EncEnvelope, me: KeyPair): DecryptResult {
  const mine = toBase64(me.publicKey);
  let peer: string;
  if (env.rk === mine) peer = env.sk;
  else if (env.sk === mine) peer = env.rk;
  else return { ok: false, reason: 'other_device' };
  const peerBytes = fromBase64(peer);
  const nonce = fromBase64(env.n);
  const sealed = fromBase64(env.c);
  if (!peerBytes || !nonce || !sealed || peerBytes.length !== 32 || nonce.length !== 24) return { ok: false, reason: 'tampered' };
  const opened = nacl.box.open(sealed, nonce, peerBytes, me.secretKey);
  if (!opened) return { ok: false, reason: 'tampered' };
  const text = utf8Decode(opened);
  return text === null ? { ok: false, reason: 'tampered' } : { ok: true, text, peerKey: peer };
}

/**
 * Safety number for a pair (like Signal's): 60 digits in 12 groups of 5, the same on both
 * phones. Each side contributes 30 digits from SHA-512(userId ‖ publicKey), ordered by user id.
 */
export function safetyNumber(a: { userId: string; publicKey: string }, b: { userId: string; publicKey: string }): string {
  const part = (p: { userId: string; publicKey: string }) => {
    const hash = nacl.hash(utf8Encode(`${p.userId}:${p.publicKey}`));
    const groups: string[] = [];
    for (let g = 0; g < 6; g += 1) {
      let n = 0;
      for (let k = 0; k < 5; k += 1) n = n * 256 + hash[g * 5 + k]!;
      groups.push(String(n % 100000).padStart(5, '0'));
    }
    return groups;
  };
  const [first, second] = a.userId < b.userId ? [a, b] : [b, a];
  return [...part(first), ...part(second)].join(' ');
}
