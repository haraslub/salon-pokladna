import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Buffer } from 'node:buffer';

// The journal and private signer use independent keys. Bind each
// ciphertext to the register and the row to which it belongs.
export function vault({ recoveryKey, scope }) {
  const aad = label => Buffer.from(scope + '/' + label);
  return {
    seal(label, data) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', recoveryKey, iv);
      cipher.setAAD(aad(label));
      const body = Buffer.concat([cipher.update(JSON.stringify(data), 'utf8'), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
    },
    read(label, value) {
      const data = Buffer.from(value, 'base64');
      const cipher = createDecipheriv('aes-256-gcm', recoveryKey, data.subarray(0, 12));
      cipher.setAAD(aad(label));
      cipher.setAuthTag(data.subarray(12, 28));
      return JSON.parse(Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString('utf8'));
    }
  };
}
