import { createPublicKey, generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
import { adminMessage, BackupSchema, type Command } from '../../apps/activation/src/admin-schema';
import { claimDigest } from '../../apps/activation/src/admin';
import { createGrantKey, grantKeyDigest } from '../../apps/activation/src/issuance';
import { SITE_ORIGIN, ACTIVATION_API } from '../../apps/desktop/src/shared/supporter-links';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ActivationRegistry, type RegistryStorage } from '../../apps/activation/src/registry';
import worker, { SupporterLedger } from '../../apps/activation/src/worker';
import { verifyActivation } from '../../apps/desktop/src/main/supporters/verify';
import { formatDeviceCode } from '../../apps/desktop/src/shared/supporters';

function storageFor(db: DatabaseSync): RegistryStorage {
  return {
    sql: { exec: (query, ...params) => db.prepare(query).all(...params) },
    transactionSync(operation) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = operation();
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

async function setup(db: DatabaseSync) {
  const pair = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']);
  const der = await crypto.subtle.exportKey('spki', pair.publicKey);
  const keys = new Map([['test', createPublicKey({ key: Buffer.from(der), format: 'der', type: 'spki' })]]);
  const signer = { kid: 'test', key: pair.privateKey };
  const storage = storageFor(db);
  const registry = new ActivationRegistry(storage, signer);
  const { key, grantId } = await registry.provision({ roles: ['supporter'], frame: 27 });
  const ids = Array.from({ length: 7 }, () => randomBytes(32).toString('base64url'));
  const devices = await Promise.all(ids.map(formatDeviceCode));
  const request = (index: number) => ({ key, deviceCode: devices[index]! });
  const bind = (index: number) => registry.activate(request(index));
  function check(code: string, index: number) {
    const r = verifyActivation(code, ids[index]!, keys);
    if (!r.ok) throw new Error(r.reason);
    return r.payload;
  }
  const count = () => db.prepare('SELECT count(*) n FROM bindings WHERE grantId = ?').get(grantId)?.n;
  return { bind, check, count, grantId, registry, request, storage, signer };
}

describe('T-SUP 本地签发台账和 Worker 接口', () => {
  let db: DatabaseSync;
  beforeEach(() => {
    db = new DatabaseSync(':memory:');
  });
  afterEach(() => db.close());

  it('T-SUP-04 五个名额按资格分别计算，满额同机能补发，不能从网页指定角色', async () => {
    const { bind, check, count, grantId, registry, request, storage, signer } = await setup(db);
    const first = await bind(0);
    if (first.status !== 'issued') throw new Error(first.status);
    expect(check(first.code, 0)).toMatchObject({ grantId, frame: 27 });
    expect(() => check(first.code, 1)).toThrow('wrong-device');
    expect(await registry.activate({ ...request(1), roles: ['creator'], frame: 1 })).toEqual({ status: 'invalid_request' });
    expect(await registry.activate({ ...request(1), key: 'unknown' })).toEqual({ status: 'invalid_key' });
    expect(await registry.activate({ ...request(1), deviceCode: first.code })).toEqual({ status: 'invalid_device' });
    for (let i = 1; i < 5; i++) expect(await bind(i)).toMatchObject({ status: 'issued', used: i + 1 });
    expect(await bind(5)).toMatchObject({ status: 'limit_reached' });
    expect(await new ActivationRegistry(storage, signer).activate(request(0))).toEqual({ ...first, status: 'reissued', used: 5 });
    expect(count()).toBe(5);
    const gift = await registry.provision({ roles: ['gift'] });
    expect(await registry.activate({ key: gift.key, deviceCode: request(5).deviceCode })).toMatchObject({ status: 'issued', used: 1 });
    expect(db.prepare('SELECT digest FROM grants WHERE id = ?').get(grantId)?.digest).not.toBe(request(0).key);
  });

  it('T-SUP-05 不同设备并发争最后一个名额，只有一份签名能交付', async () => {
    const { bind, count } = await setup(db);
    for (let i = 0; i < 4; i++) await bind(i);
    const results = await Promise.all([bind(4), bind(5), bind(6)]);
    expect(results.map((r) => r.status).sort()).toEqual(['issued', 'limit_reached', 'limit_reached']);
    expect(count()).toBe(5);
  });

  it('T-SUP-05 同一设备的并发请求得到同一绑定，签名时暂停资格不能继续交付', async () => {
    const { bind, count, storage, signer, request, grantId } = await setup(db);
    const results = await Promise.all(Array.from({ length: 8 }, () => bind(0)));
    expect(results.filter((r) => r.status === 'issued')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'reissued')).toHaveLength(7);
    expect(new Set(results.map((r) => 'code' in r && r.code)).size).toBe(1);
    const paused = new ActivationRegistry(
      {
        ...storage,
        transactionSync(operation) {
          db.prepare('UPDATE grants SET active = 0 WHERE id = ?').run(grantId);
          return storage.transactionSync(operation);
        },
      },
      signer,
    );
    expect(await paused.activate(request(1))).toEqual({ status: 'invalid_key' });
    expect(count()).toBe(1);
  });

  it('T-SUP-06 替换失败回滚，已绑定目标不清空旧位，过期请求不换错机器', async () => {
    const { bind, check, count, grantId, registry, request } = await setup(db);
    const first = await bind(0);
    if (first.status !== 'issued') throw new Error(first.status);
    const { bindingId } = check(first.code, 0);
    for (let i = 1; i < 5; i++) await bind(i);
    const change = { grantId, bindingId, deviceCode: request(5).deviceCode };
    expect(await registry.replace({ ...change, deviceCode: request(1).deviceCode })).toBe('unchanged');
    db.exec("CREATE TRIGGER stopUpdate BEFORE UPDATE ON grants BEGIN SELECT RAISE(ABORT, 'failed update'); END");
    await expect(registry.replace(change)).rejects.toThrow('failed update');
    db.exec('DROP TRIGGER stopUpdate');
    expect(await bind(0)).toMatchObject({ status: 'reissued', code: first.code });
    expect(await registry.replace(change)).toBe('replaced');
    expect(await registry.replace(change)).toBe('stale');
    const next = await bind(5);
    if (next.status !== 'reissued') throw new Error(next.status);
    expect(check(next.code, 5).bindingId).not.toBe(bindingId);
    expect(count()).toBe(5);
    expect((await bind(0)).status).toBe('limit_reached');
    // 离线电脑没有收到撤销信息，已经签发的凭证仍然能在原机验证。
    expect(check(first.code, 0).frame).toBe(27);
  });

  it('T-SUP-13 官网预检放行取码，拒绝未知来源、管理路径、超长输入与限流后的请求', async () => {
    const { storage, signer, request, check, count } = await setup(db);
    const env: Parameters<typeof worker.fetch>[1] = {
      ISSUER_KID: signer.kid,
      ISSUER_PRIVATE_KEY: Buffer.from(await crypto.subtle.exportKey('pkcs8', signer.key)).toString('base64url'),
      LEDGER: { getByName: () => ledger },
      LIMITER: { limit: async () => ({ success: true }) },
    };
    const ledger = new SupporterLedger({ storage }, env);
    const url = 'https://activation.invalid/api/activate';
    const send = (body: string, origin = 'https://activation.invalid') =>
      worker.fetch(
        new Request(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', origin },
          body,
        }),
        env,
      );
    const body = JSON.stringify(request(0));
    const preflight = (origin: string, path = 'activate') =>
      worker.fetch(new Request(ACTIVATION_API + '/api/' + path, { method: 'OPTIONS', headers: { origin } }), env);
    expect((await preflight(SITE_ORIGIN)).headers.get('Access-Control-Allow-Origin')).toBe(SITE_ORIGIN);
    expect((await preflight(SITE_ORIGIN, 'manage')).headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect((await preflight(SITE_ORIGIN + '.invalid')).status).toBe(403);
    expect((await send('{}', SITE_ORIGIN)).headers.get('Access-Control-Allow-Origin')).toBe(SITE_ORIGIN);
    expect((await worker.fetch(new Request(url), env)).status).toBe(405);
    expect((await worker.fetch(new Request('https://activation.invalid/api/provision'), env)).status).toBe(404);
    expect((await send(body, 'https://other.invalid')).status).toBe(403);
    expect((await send(' '.repeat(2049) + body)).status).toBe(400);
    expect((await send('{')).status).toBe(400);
    expect(count()).toBe(0);
    const response = await send(body);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const data = z.strictObject({ status: z.literal('issued'), code: z.string(), used: z.literal(1) }).parse(await response.json());
    expect(check(data.code, 0).frame).toBe(27);
    expect(JSON.stringify(data)).not.toContain(request(0).key);
    env.LIMITER.limit = async ({ key }) => ({ success: !key.startsWith('grant:') });
    expect((await send(JSON.stringify(request(1)))).status).toBe(429);
    expect(count()).toBe(1);
  });

  it('T-SUP-03/11/12/13 管理签名、重复发放、认领、暂停、恢复与备份', async () => {
    const { storage, signer, registry, check, request } = await setup(db);
    const admin = generateKeyPairSync('ed25519');
    const env: Parameters<typeof worker.fetch>[1] = {
      ISSUER_KID: signer.kid,
      ISSUER_PRIVATE_KEY: Buffer.from(await crypto.subtle.exportKey('pkcs8', signer.key)).toString('base64url'),
      ADMIN_PUBLIC_KEY: admin.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url'),
      LEDGER: { getByName: () => ledger },
      LIMITER: { limit: async () => ({ success: true }) },
    };
    const ledger = new SupporterLedger({ storage }, env);
    const run = async (command: Command, nonce = randomUUID(), wrong = false) => {
      const body = JSON.stringify({ time: Date.now(), nonce, command });
      const signature = sign(null, Buffer.from(adminMessage(ACTIVATION_API, body)), admin.privateKey).toString('base64url');
      const response = await worker.fetch(
        new Request(ACTIVATION_API + '/api/manage', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Signature': wrong ? 'bad' : signature },
          body,
        }),
        env,
      );
      return z.looseObject({ status: z.string() }).parse(await response.json());
    };
    const key = createGrantKey();
    const grantId = randomUUID(),
      nonce = randomUUID();
    const issue: Command = {
      action: 'issue',
      grants: [{ id: grantId, digest: (await grantKeyDigest(key))!, entitlement: { roles: ['supporter'] } }],
    };
    expect((await run(issue, nonce, true)).status).toBe('forbidden');
    expect((await run(issue, nonce)).status).toBe('ok');
    expect((await run(issue, nonce)).status).toBe('replay');
    expect((await run(issue)).status).toBe('ok');
    const input = { ...request(0), key, claim: true };
    const initial = await registry.activate(input);
    if (initial.status !== 'issued' || !initial.claimCode) throw Error('missing claim');
    const proof = await claimDigest(initial.claimCode);
    expect((await run({ action: 'claim', proof, frame: 27 })).status).toBe('frame_taken');
    expect((await run({ action: 'claim', proof, frame: 60 })).status).toBe('ok');
    expect((await run({ action: 'claim', proof, frame: 61 })).status).toBe('invalid_claim');
    expect((await run({ action: 'creator', grantId })).status).toBe('ok');
    const updated = await registry.activate(input);
    if (updated.status !== 'reissued') throw Error(updated.status);
    expect(check(updated.code, 0)).toMatchObject({ frame: 60, roles: ['supporter', 'creator'] });
    expect((await run({ action: 'pause', grantId })).status).toBe('ok');
    expect((await registry.activate(input)).status).toBe('invalid_key');
    expect((await run({ action: 'resume', grantId })).status).toBe('ok');
    const resetKey = createGrantKey();
    expect((await run({ action: 'reset', grantId, digest: (await grantKeyDigest(resetKey))! })).status).toBe('ok');
    expect((await registry.activate(input)).status).toBe('invalid_key');
    const data = BackupSchema.parse((await run({ action: 'backup' })).data);
    expect(data.grants).toHaveLength(2);
    expect(JSON.stringify(data)).not.toContain(key);
    expect((await run({ action: 'restore', data })).status).toBe('not_empty');
    const copy = new DatabaseSync(':memory:');
    try {
      const target = new ActivationRegistry(storageFor(copy), signer);
      expect(await target.admin.execute({ nonce: randomUUID(), time: Date.now(), command: { action: 'restore', data } })).toMatchObject({
        status: 'ok',
      });
      expect(await target.activate({ ...input, key: resetKey })).toMatchObject({ status: 'reissued', code: updated.code, used: 1 });
    } finally {
      copy.close();
    }
  });
});
