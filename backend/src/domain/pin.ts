import { randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';

/** Hash a PIN with scrypt. Stored as `scrypt$<salt>$<hash>` (hex). */
export function hashPin(pin: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(pin, salt, 32);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPin(pin: string, stored: string): boolean {
  const [scheme, saltHex, hashHex] = stored.split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = scryptSync(pin, Buffer.from(saltHex, 'hex'), expected.length);
  return timingSafeEqual(actual, expected);
}

/** A random numeric PIN. Four digits for BDMs on the road, six for the manager. */
export function randomPin(digits = 4): string {
  let out = '';
  for (let i = 0; i < digits; i++) out += String(randomInt(0, 10));
  return out;
}

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O/1/I/L to avoid misreads on a sticker

export function randomCounterCode(length = 6): string {
  let out = '';
  for (let i = 0; i < length; i++) out += CODE_ALPHABET[randomInt(0, CODE_ALPHABET.length)];
  return out;
}

function normalizeCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function codesMatch(entered: string, actual: string): boolean {
  const a = Buffer.from(normalizeCode(entered));
  const b = Buffer.from(actual);
  return a.length === b.length && timingSafeEqual(a, b);
}
