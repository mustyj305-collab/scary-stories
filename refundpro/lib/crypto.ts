import 'server-only';
import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'node:crypto';

/**
 * AES-256-GCM encryption for sensitive banking data (account numbers).
 * The key lives only in the server environment (BANK_DATA_ENCRYPTION_KEY),
 * never in the database or the browser.
 */
function key(): Buffer {
  const raw = process.env.BANK_DATA_ENCRYPTION_KEY;
  if (!raw) throw new Error('BANK_DATA_ENCRYPTION_KEY is not configured');
  const k = Buffer.from(raw, 'base64');
  if (k.length !== 32) throw new Error('BANK_DATA_ENCRYPTION_KEY must be 32 bytes (base64)');
  return k;
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${Buffer.concat([iv, tag, ct]).toString('base64')}`;
}

export function decryptSecret(payload: string | null | undefined): string | null {
  if (!payload) return null;
  if (!payload.startsWith('v1:')) throw new Error('Unknown ciphertext version');
  const buf = Buffer.from(payload.slice(3), 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key(), buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString('utf8');
}

/** Normalise and encrypt an account number. Returns db column values. */
export function sealAccountNumber(raw: string | null | undefined): { enc: string | null; last4: string | null } {
  const digits = (raw ?? '').replace(/\D/g, '');
  if (!digits) return { enc: null, last4: null };
  if (digits.length < 6 || digits.length > 20) throw new Error('Account number must be 6–20 digits');
  return { enc: encryptSecret(digits), last4: digits.slice(-4) };
}

export function sha256Hex(s: string): string {
  return createHash('sha256').update(s).digest('hex');
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}
