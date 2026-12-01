import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { ServiceError } from './lib/shared/core.js';

async function historyKey() {
  const dir = join(homedir(), '.gtt', 'merchant-test');
  const file = join(dir, 'history.key');
  await mkdir(dir, { recursive:true, mode:0o700 });
  try { await writeFile(file, randomBytes(32), { flag:'wx', mode:0o600 }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  return readFile(file);
}

export async function sealSecret({gateway, merchant, secret}) {
  const key = await historyKey(), iv = randomBytes(12);
  const scope = gateway + '|' + merchant;
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(scope));
  const data = Buffer.concat([iv, cipher.update(secret, 'utf8'), cipher.final(), cipher.getAuthTag()]);
  return { id:createHmac('sha256', key).update(scope + '|' + secret).digest('hex'), sealed:data.toString('base64url') };
}

export async function openSecret(gateway, merchant, sealed) {
  try {
    if (typeof sealed !== 'string' || sealed.length !== 123) throw Error();
    const data = Buffer.from(sealed, 'base64url');
    const cipher = createDecipheriv('aes-256-gcm', await historyKey(), data.subarray(0,12));
    cipher.setAAD(Buffer.from(new URL(gateway).origin + '|' + merchant));
    cipher.setAuthTag(data.subarray(-16));
    return Buffer.concat([cipher.update(data.subarray(12,-16)), cipher.final()]).toString();
  } catch { throw new ServiceError('HISTORY_SECRET', '这条密钥历史已失效，请重新输入对应商户的密钥。', 400); }
}
