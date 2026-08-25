import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const KEY_LENGTH = 64;
const SESSION_BYTES = 32;

export const normalizeEmail = value => String(value || '').trim().toLowerCase();

export function passwordPolicyError(password) {
  const value = String(password || '');
  if (value.length < 10) return 'Password must contain at least 10 characters';
  if (!/[a-z]/.test(value)) return 'Password must include a lowercase letter';
  if (!/[A-Z]/.test(value)) return 'Password must include an uppercase letter';
  if (!/\d/.test(value)) return 'Password must include a number';
  if (!/[^A-Za-z0-9]/.test(value)) return 'Password must include a symbol';
  return '';
}

export function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  return {
    salt,
    hash: scryptSync(String(password), salt, KEY_LENGTH).toString('hex')
  };
}

export function verifyPassword(password, salt, expectedHash) {
  try {
    const actual = scryptSync(String(password), String(salt), KEY_LENGTH);
    const expected = Buffer.from(String(expectedHash), 'hex');
    return expected.length === actual.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export const createSessionToken = () => randomBytes(SESSION_BYTES).toString('base64url');
export const hashSessionToken = token => createHash('sha256').update(String(token)).digest('hex');
