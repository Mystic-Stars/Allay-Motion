import { createPublicKey, generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createGrantKey, grantKeyDigest, signActivation } from '../../apps/activation/src/issuance';
import { verifyActivation } from '../../apps/desktop/src/main/supporters/verify';
import { type ActivationPayload, decodeBase64Url, formatDeviceCode } from '../../apps/desktop/src/shared/supporters';

const deviceId = () => randomBytes(32).toString('base64url');
const payload: ActivationPayload = {
  formatVersion: 1,
  product: 'allay-motion',
  grantId: randomUUID(),
  bindingId: randomUUID(),
  deviceId: deviceId(),
  roles: ['supporter'],
  frame: 27,
  lifetime: true,
};

async function issuer() {
  const pair = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']);
  const der = await crypto.subtle.exportKey('spki', pair.publicKey);
  return { signing: pair.privateKey, publicKey: createPublicKey({ key: Buffer.from(der), format: 'der', type: 'spki' }) };
}

describe('T-SUP-02 资格码、签发与离线验签', () => {
  it('资格码与设备码、激活码互不通用，入库摘要稳定', async () => {
    const key = createGrantKey();
    const digest = await grantKeyDigest(key);
    expect(key).toMatch(/^AM-K1\.[A-Za-z0-9_-]{43}$/);
    expect(digest).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await grantKeyDigest(' ' + key + '\n')).toBe(digest);
    expect(await grantKeyDigest(createGrantKey())).not.toBe(digest);
    for (const bad of [null, 1, 'AM-K1.x', key + '=', key + '!', key.slice(1), await formatDeviceCode(payload.deviceId)]) {
      expect(await grantKeyDigest(bad)).toBeNull();
    }
    expect(verifyActivation(key, payload.deviceId).ok).toBe(false);
    expect(decodeBase64Url('AA')).toEqual(Uint8Array.of(0));
    expect(decodeBase64Url('AB')).toBeNull();
  });

  it('Web Crypto 签发，主进程只接受受信任且属于本机的签名', async () => {
    const old = await issuer();
    const current = await issuer();
    const both = new Map([
      ['test1', old.publicKey],
      ['test2', current.publicKey],
    ]);
    const code = await signActivation('test1', old.signing, payload);
    expect(verifyActivation(code, payload.deviceId)).toEqual({ ok: false, reason: 'unknown-key' });
    expect(verifyActivation(code, deviceId(), both)).toEqual({ ok: false, reason: 'wrong-device' });
    expect(verifyActivation(code, payload.deviceId, new Map([['test1', current.publicKey]]))).toEqual({ ok: false, reason: 'invalid-code' });
    expect(verifyActivation(' ' + code + '\n', payload.deviceId, both)).toEqual({ ok: true, payload });
    const refreshed = { ...payload, roles: ['supporter', 'creator'] } satisfies ActivationPayload;
    const second = await signActivation('test2', current.signing, refreshed);
    expect(verifyActivation(second, payload.deviceId, both)).toEqual({ ok: true, payload: refreshed });
    expect(await grantKeyDigest(code)).toBeNull();
    both.set('alias', old.publicKey);
    const parts = code.split('.');
    for (const bad of [
      code.replace('test1', 'alias'),
      code.replace('AM-A1', 'AM-A2'),
      code + '.x',
      code.slice(0, -1),
      code.replace(parts[2]!, Buffer.from(JSON.stringify({ ...payload, frame: 28 })).toString('base64url')),
      code.replace(parts[3]!, randomBytes(64).toString('base64url')),
      ' '.repeat(4096) + code,
      {},
      null,
      '',
      'AM-A1.test1.??.AA',
    ])
      expect(verifyActivation(bad, payload.deviceId, both).ok).toBe(false);
  });

  it('即使签名有效也拒绝畸形载荷，服务端也不能签发错误的记录', async () => {
    const pair = generateKeyPairSync('ed25519');
    const keys = new Map([['test', pair.publicKey]]);
    const { signing } = await issuer();
    for (const patch of [
      { product: 'another' },
      { formatVersion: 2 },
      { deviceId: undefined },
      { deviceId: 'bad' },
      { roles: [] },
      { roles: ['supporter', 'supporter'] },
      { roles: ['gift'] },
      { roles: ['creator'] },
      { roles: ['admin'] },
      { frame: -1 },
      { frame: 0.5 },
      { frame: 0 },
      { grantId: 'no' },
      { lifetime: false },
      { maxDevices: 50 },
    ]) {
      const bad = Object.assign({}, payload, patch);
      await expect(signActivation('test', signing, bad)).rejects.toThrow('invalid activation record');
      const unsigned = 'AM-A1.test.' + Buffer.from(JSON.stringify(bad)).toString('base64url');
      const code = unsigned + '.' + sign(null, Buffer.from(unsigned), pair.privateKey).toString('base64url');
      expect(verifyActivation(code, payload.deviceId, keys)).toEqual({ ok: false, reason: 'invalid-code' });
    }
    await expect(signActivation('test.extra', signing, payload)).rejects.toThrow();
    const gift = { ...payload, roles: ['gift'], frame: undefined } satisfies ActivationPayload;
    expect(await signActivation('test', signing, gift)).toMatch(/^AM-A1\.test\./);
  });
});
