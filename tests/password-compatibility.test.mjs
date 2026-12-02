import assert from 'node:assert/strict';
import test from 'node:test';
import { argon2idAsync } from '@noble/hashes/argon2.js';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';
import { passwords } from '../cloud/passwords.ts';

test('the Worker password backend reads existing Argon2id v1 records and writes the same format and costs', async () => {
  const password = 'Una contraseña de prueba 💡';
  const salt = Uint8Array.from({ length: 16 }, (_, i) => 255 - i);
  const previousKey = (s) => argon2idAsync(password, s, { m: 19456, t: 2, p: 1, dkLen: 32 });
  const oldRecord = 'argon2id-v1:' + bytesToHex(salt) + ':' + bytesToHex(await previousKey(salt));
  assert(await passwords.verify({ hash: oldRecord, password }));
  assert.equal(await passwords.verify({ hash: oldRecord, password: password + 'x' }), false);
  assert.equal(await passwords.verify({ hash: 'argon2id-v1:invalid:invalid', password }), false);
  const [first, second] = await Promise.all([passwords.hash(password), passwords.hash(password)]);
  assert.notEqual(first, second);
  for (const record of [first, second]) {
    const [version, newSalt, tag] = record.split(':');
    assert.equal(version, 'argon2id-v1');
    assert.equal(newSalt.length, 32);
    assert.equal(bytesToHex(await previousKey(hexToBytes(newSalt))), tag);
  }
});
