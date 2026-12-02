import type { SecondaryStorage } from '@better-auth/core/db';
import { digest, type Env } from './types';

interface RecordValue {
  ciphertext: string | null;
  iv: string | null;
  counter: number | null;
}

export function sessionStore(env: Env): SecondaryStorage {
  const encoder = new TextEncoder();
  const key = crypto.subtle
    .digest('SHA-256', encoder.encode('forma:auth-storage:v1:' + env.BETTER_AUTH_SECRET))
    .then((raw) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']));
  async function read(token: string, consume: boolean) {
    const hash = await digest(token);
    const sql = consume
      ? 'DELETE FROM private_auth WHERE fingerprint=? AND expires>? RETURNING ciphertext,iv,counter'
      : 'SELECT ciphertext,iv,counter FROM private_auth WHERE fingerprint=? AND expires>?';
    const row = await env.DB.prepare(sql).bind(hash, Date.now()).first<RecordValue>();
    if (!row) return null;
    if (row.counter !== null) return String(row.counter);
    const bytes = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: Buffer.from(row.iv!, 'base64'), additionalData: encoder.encode(hash) },
      await key,
      Buffer.from(row.ciphertext!, 'base64'),
    );
    return new TextDecoder().decode(bytes);
  }
  return {
    get: (token) => read(token, false),
    getAndDelete: (token) => read(token, true),
    async set(token, value, ttl) {
      const hash = await digest(token),
        iv = crypto.getRandomValues(new Uint8Array(12));
      const cipher = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: encoder.encode(hash) },
        await key,
        encoder.encode(value),
      );
      await env.DB.prepare(
        'INSERT INTO private_auth VALUES(?,?,?,NULL,?) ON CONFLICT(fingerprint) DO UPDATE SET ciphertext=excluded.ciphertext,iv=excluded.iv,counter=NULL,expires=excluded.expires',
      )
        .bind(
          hash,
          Buffer.from(cipher).toString('base64'),
          Buffer.from(iv).toString('base64'),
          Date.now() + 1000 * (ttl ?? 14 * 86400),
        )
        .run();
    },
    async delete(token) {
      await env.DB.prepare('DELETE FROM private_auth WHERE fingerprint=?')
        .bind(await digest(token))
        .run();
    },
    async increment(token, ttl) {
      const now = Date.now();
      const value = await env.DB.prepare(
        'INSERT INTO private_auth VALUES(?,NULL,NULL,1,?) ON CONFLICT(fingerprint) DO UPDATE SET counter=CASE WHEN expires<=? THEN 1 ELSE counter+1 END,expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END RETURNING counter',
      )
        .bind(await digest(token), now + ttl * 1000, now, now)
        .first<number>('counter');
      return value ?? 1;
    },
  };
}
