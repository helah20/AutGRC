/**
 * Encryption of secrets the database must hold, such as a user's TOTP seed.
 *
 * A TOTP seed is a shared secret: whoever reads it can produce valid codes, so
 * stored as plain text it would make a copy of the database file worth a
 * second factor. It is held as AES-256-GCM ciphertext instead, under a key
 * that lives outside the database (MFA_ENCRYPTION_KEY, or a generated key file
 * kept beside the database outside production; see config.js).
 *
 * Format: "v1:" + base64(iv[12] | tag[16] | ciphertext). A value without the
 * prefix is a seed stored before encryption was introduced: it is still read,
 * and encryptStoredSecrets() converts it at startup.
 */

import crypto from 'node:crypto';
import { config } from '../config.js';
import { q } from '../db/index.js';

const PREFIX = 'v1:';
// A fixed-length key from whatever was configured: a 64-character hex key is
// used as is, anything else is stretched with HKDF.
const KEY = /^[0-9a-f]{64}$/i.test(config.mfaKey)
  ? Buffer.from(config.mfaKey, 'hex')
  : Buffer.from(crypto.hkdfSync('sha256', config.mfaKey, Buffer.alloc(0), 'autgrc/secret-box/v1', 32));

export const isSealed = (value) => typeof value === 'string' && value.startsWith(PREFIX);

export function seal(plain) {
  if (plain == null || plain === '') return plain;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const body = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}

/** The plain secret. Throws if the value was altered or sealed under another key. */
export function open(value) {
  if (!isSealed(value)) return value;
  const raw = Buffer.from(value.slice(PREFIX.length), 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', KEY, raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
}

/** Encrypt any TOTP seed still stored as plain text. Returns how many were converted. */
export function encryptStoredSecrets() {
  let converted = 0;
  for (const row of q.all('SELECT id, mfa_secret FROM users WHERE mfa_secret IS NOT NULL')) {
    if (isSealed(row.mfa_secret)) continue;
    q.run('UPDATE users SET mfa_secret = ? WHERE id = ?', seal(row.mfa_secret), row.id);
    converted += 1;
  }
  return converted;
}

/** The plain secret, or null when it cannot be read (altered, or another key). */
export function openOrNull(value) {
  try { return open(value); } catch { return null; }
}
