import { hashRaw } from '@shtora/argon2w';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { timingSafeEqual } from 'node:crypto';

// The stored v1 format and its Argon2id costs also apply to accounts created before the Wasm backend.
const derive = (value: string, salt: Uint8Array) =>
  hashRaw(value, { salt, memoryCost: 19456, timeCost: 2, parallelism: 1, hashLength: 32 });

export const passwords = {
  async hash(value: string) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    return 'argon2id-v1:' + bytesToHex(salt) + ':' + bytesToHex(await derive(value, salt));
  },
  async verify({ hash, password }: { hash: string; password: string }) {
    const parts = /^argon2id-v1:([\da-fA-F]{32}):([\da-fA-F]{64})$/.exec(hash);
    if (!parts) return false;
    return timingSafeEqual(await derive(password, hexToBytes(parts[1])), hexToBytes(parts[2]));
  },
};
