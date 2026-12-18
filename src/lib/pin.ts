const hex = (buf: ArrayBuffer | Uint8Array) => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

export const isPin = (p: string) => /^\d{4}$/.test(p);

export function newSalt(): string {
  return hex(crypto.getRandomValues(new Uint8Array(16)));
}

/** SHA-256 of salt + secret. Only the hash is stored, never the PIN. */
export async function hashSecret(secret: string, salt: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${secret}`)));
}

export async function checkSecret(secret: string, hash: string | null, salt: string): Promise<boolean> {
  return !!hash && (await hashSecret(secret, salt)) === hash;
}

/** A code like "K7Q2-M9XD" for resetting a forgotten manager PIN (no 0/O/1/I to avoid mix-ups). */
export function newRecoveryCode(): string {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const r = crypto.getRandomValues(new Uint8Array(8));
  const c = [...r].map(n => A[n % A.length]).join('');
  return `${c.slice(0, 4)}-${c.slice(4)}`;
}

/** Recovery codes are compared without spaces/dashes and case-insensitively. */
export const normalizeCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '');
