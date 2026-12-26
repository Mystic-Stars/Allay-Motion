import { mkdtempSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SupporterDevice } from '../../apps/desktop/src/main/supporters/device';
import { SupporterStore } from '../../apps/desktop/src/main/supporters/store';
import { verifyActivation } from '../../apps/desktop/src/main/supporters/verify';
import { signActivation } from '../../apps/activation/src/issuance';
import { createPublicKey, randomUUID } from 'node:crypto';
import { parseDeviceCode } from '../../apps/desktop/src/shared/supporters';

// 只模拟系统保存和找回密文的行为。临时目录里没有真实系统凭据。
class FakeStorage {
  available = true;
  locked = false;
  rotate = false;
  failEncryption = false;
  readonly entries = new Map<string, string>();

  async isAsyncEncryptionAvailable() {
    return this.available;
  }
  async encryptStringAsync(value: string) {
    if (this.failEncryption) throw new Error('locked');
    const handle = 'opaque-' + this.entries.size;
    this.entries.set(handle, value);
    return Buffer.from(handle);
  }
  async decryptStringAsync(ciphertext: Buffer) {
    const result = this.entries.get(ciphertext.toString());
    if (!result || this.locked) throw new Error('locked');
    return { result, shouldReEncrypt: this.rotate };
  }
}

describe('T-SUP-01 设备身份', () => {
  let dir: string;
  let file: string;
  let storage: FakeStorage;
  let device: SupporterDevice;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'allay-device-'));
    file = join(dir, 'supporter-device.json');
    storage = new FakeStorage();
    device = new SupporterDevice(dir, storage);
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('启动不生成，重复点击、重启与轮换都使用同一标识，磁盘上只有密文', async () => {
    expect(await device.read()).toEqual({ ok: false, reason: 'not-created' });
    expect(readdirSync(dir)).toEqual([]);
    const attempts = await Promise.all(Array.from({ length: 5 }, () => device.read('create-if-new')));
    const first = attempts[0]!;
    expect(first.ok).toBe(true);
    if (!first.ok) throw new Error(first.reason);
    for (const result of attempts) expect(result).toEqual(first);
    expect(storage.entries.size).toBe(1);
    expect(await parseDeviceCode(first.code)).toBe(first.deviceId);
    const before = readFileSync(file, 'utf8');
    expect(JSON.parse(before)).toEqual({ formatVersion: 1, encryptedSeed: Buffer.from('opaque-0').toString('base64url') });
    expect(await new SupporterDevice(dir, storage).read()).toEqual(first);
    storage.rotate = true;
    expect(await device.read()).toEqual(first);
    expect(readFileSync(file, 'utf8')).not.toBe(before);
    const other = await new SupporterDevice(join(dir, 'other'), storage).read('create-if-new');
    if (!other.ok) throw new Error(other.reason);
    expect(other.deviceId).not.toBe(first.deviceId);
  });

  it('固定序列 00 至 1f 的设备码与校验段，拒绝抄错、串码和多余字段', async () => {
    storage.entries.set('test', Buffer.from(Array.from({ length: 32 }, (_, i) => i)).toString('base64url'));
    writeFileSync(file, JSON.stringify({ formatVersion: 1, encryptedSeed: Buffer.from('test').toString('base64url') }));
    const code = 'AM-D1.AJ-95HxpAaDEP7tjbsSGpDFKNfPwYBVeOwPGXJLfviU.IPYhQA';
    expect(await device.read()).toEqual({ ok: true, deviceId: code.split('.')[1], code });
    expect(await parseDeviceCode(' ' + code + '\n')).toBe(code.split('.')[1]);
    for (const bad of [
      undefined,
      {},
      '',
      code + '.',
      code.slice(0, -1),
      code.replace('IPYhQA', 'APYhQA'),
      code.replace('AJ-', 'BJ-'),
      code.replace('D1', 'K1'),
      'A'.repeat(10000),
    ]) {
      expect(await parseDeviceCode(bad)).toBeNull();
    }
  });

  it('系统不可用时不降级，解密失败不覆盖，恢复后仍为原身份', async () => {
    storage.available = false;
    expect(await device.read('create-if-new')).toEqual({ ok: false, reason: 'unavailable' });
    storage.available = true;
    storage.failEncryption = true;
    expect(await device.read('create-if-new')).toEqual({ ok: false, reason: 'unavailable' });
    expect(readdirSync(dir)).toEqual([]);
    storage.failEncryption = false;
    const first = await device.read('create-if-new');
    const original = readFileSync(file);
    storage.locked = true;
    expect(await device.read('create-if-new')).toEqual({ ok: false, reason: 'unavailable' });
    storage.locked = false;
    storage.rotate = true;
    storage.failEncryption = true;
    expect(await device.read()).toEqual(first);
    expect(readFileSync(file)).toEqual(original);
  });

  it('旧文件损坏或有凭证但身份丢失时不静默换机', async () => {
    for (const original of ['{', '{}', 'x'.repeat(12000), '{"formatVersion":2,"encryptedSeed":"AQ"}']) {
      writeFileSync(file, original);
      expect(await device.read('create-if-new')).toEqual({ ok: false, reason: 'damaged' });
      expect(readFileSync(file, 'utf8')).toBe(original);
    }
    unlinkSync(file);
    writeFileSync(join(dir, 'supporters.json'), '{}');
    expect(await device.read('create-if-new')).toEqual({ ok: false, reason: 'missing-identity' });
    expect(storage.entries.size).toBe(0);
  });

  it('T-SUP-07 本机验签、重复激活、重启和移除，损坏输入保留有效凭证', async () => {
    const pair = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']);
    const der = await crypto.subtle.exportKey('spki', pair.publicKey);
    const keys = new Map([['unit', createPublicKey({ key: Buffer.from(der), format: 'der', type: 'spki' })]]);
    const base = () =>
      new SupporterStore(
        dir,
        new SupporterDevice(dir, storage),
        () => {},
        (raw, id) => verifyActivation(raw, id, keys),
      );
    const store = base();
    expect(await store.get()).toEqual({ available: true, grants: [] });
    expect(readdirSync(dir)).toEqual([]);
    const identity = await store.deviceCode();
    if (!identity.ok) throw Error(identity.reason);
    const grantId = randomUUID(),
      bindingId = randomUUID();
    const code = await signActivation('unit', pair.privateKey, {
      grantId,
      bindingId,
      deviceId: (await parseDeviceCode(identity.code))!,
      product: 'allay-motion',
      formatVersion: 1,
      roles: ['supporter'],
      frame: 60,
      lifetime: true,
    });
    const result = await store.activate(code);
    expect(result).toEqual({ ok: true, state: { available: true, grants: [{ grantId, roles: ['supporter'], frame: 60 }] } });
    expect(await store.activate(code)).toEqual(result);
    expect(await store.activate('bad')).toMatchObject({ ok: false, state: { problem: 'invalid-code' } });
    const restarted = base();
    expect(await restarted.get()).toEqual(result.state);
    expect((await restarted.removeLocal(grantId)).ok).toBe(true);
    expect(await base().get()).toEqual({ available: true, grants: [] });
    expect(await restarted.deviceCode()).toEqual(identity);
    writeFileSync(join(dir, 'supporters.json'), '{');
    expect((await restarted.activate(code)).ok).toBe(false);
    expect((await restarted.recover()).problem).toBeUndefined();
    expect(readdirSync(dir).some((f) => f.startsWith('supporters.json.bad-'))).toBe(true);
  });
});
