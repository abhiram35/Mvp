import nacl from 'tweetnacl';
import {
  decryptMessage,
  encryptMessage,
  fromBase64,
  parseEnvelope,
  safetyNumber,
  toBase64,
  utf8Decode,
  utf8Encode,
} from '../crypto';

// Node's crypto for the PRNG in tests (the app uses expo-crypto).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { randomBytes } = require('crypto') as { randomBytes: (n: number) => Uint8Array };
nacl.setPRNG((x, n) => x.set(randomBytes(n)));

describe('base64 and UTF-8', () => {
  it('round-trips bytes of every length', () => {
    for (let len = 0; len < 40; len += 1) {
      const bytes = nacl.randomBytes(len);
      const b64 = toBase64(bytes);
      expect(fromBase64(b64)).toEqual(bytes);
    }
    expect(toBase64(Uint8Array.from([255, 239]))).toBe('/+8=');
  });

  it('rejects broken base64', () => {
    expect(fromBase64('abc')).toBeNull();
    expect(fromBase64('ab!d')).toBeNull();
    expect(fromBase64('a=bc')).toBeNull();
  });

  it('round-trips text in any language, emoji included', () => {
    for (const s of ['gg', 'नमस्ते दोस्त', 'ಕನ್ನಡ', 'తెలుగు', '1v4 clutch 🔥🎯', '']) {
      expect(utf8Decode(utf8Encode(s))).toBe(s);
    }
    expect(utf8Decode(Uint8Array.from([0xc3]))).toBeNull();
    expect(utf8Decode(Uint8Array.from([0xed, 0xa0, 0x80]))).toBeNull(); // lone surrogate
  });
});

describe('encrypted DMs', () => {
  const alice = nacl.box.keyPair();
  const bob = nacl.box.keyPair();
  const eve = nacl.box.keyPair();

  it('the recipient and the sender can read it; nobody else can', () => {
    const env = encryptMessage('meet at 9, ranked 🔥', alice, toBase64(bob.publicKey));
    expect(parseEnvelope(env)).toEqual(env);
    expect(decryptMessage(env, bob)).toEqual({ ok: true, text: 'meet at 9, ranked 🔥', peerKey: toBase64(alice.publicKey) });
    expect(decryptMessage(env, alice)).toEqual({ ok: true, text: 'meet at 9, ranked 🔥', peerKey: toBase64(bob.publicKey) });
    expect(decryptMessage(env, eve)).toEqual({ ok: false, reason: 'other_device' });
  });

  it('detects tampering and swapped keys', () => {
    const env = encryptMessage('hello', alice, toBase64(bob.publicKey));
    const bytes = fromBase64(env.c)!;
    bytes[0] ^= 1;
    expect(decryptMessage({ ...env, c: toBase64(bytes) }, bob)).toEqual({ ok: false, reason: 'tampered' });
    // A server swapping in Eve's key as the "sender" can't produce something Bob accepts.
    expect(decryptMessage({ ...env, sk: toBase64(eve.publicKey) }, bob)).toEqual({ ok: false, reason: 'tampered' });
  });

  it('uses a fresh nonce every time', () => {
    const a = encryptMessage('same', alice, toBase64(bob.publicKey));
    const b = encryptMessage('same', alice, toBase64(bob.publicKey));
    expect(a.n).not.toBe(b.n);
    expect(a.c).not.toBe(b.c);
  });

  it('only accepts well-formed envelopes', () => {
    expect(parseEnvelope(null)).toBeNull();
    expect(parseEnvelope({ v: 2, n: 'x', c: 'y', sk: 'z', rk: 'w' })).toBeNull();
    expect(parseEnvelope({ v: 1, n: 'short', c: 'AA==', sk: toBase64(alice.publicKey), rk: toBase64(bob.publicKey) })).toBeNull();
  });
});

describe('safety numbers', () => {
  it('match on both phones and change when a key changes', () => {
    const a = { userId: 'a-user', publicKey: toBase64(nacl.box.keyPair().publicKey) };
    const b = { userId: 'b-user', publicKey: toBase64(nacl.box.keyPair().publicKey) };
    const n = safetyNumber(a, b);
    expect(n).toBe(safetyNumber(b, a));
    expect(n).toMatch(/^(\d{5} ){11}\d{5}$/);
    expect(safetyNumber(a, { ...b, publicKey: toBase64(nacl.box.keyPair().publicKey) })).not.toBe(n);
  });
});
