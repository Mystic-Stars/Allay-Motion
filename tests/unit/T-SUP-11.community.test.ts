import { randomBytes, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { storageFor } from '../../apps/activation/server/storage';
import { claimDigest } from '../../apps/activation/src/admin';
import { AdminEnvelope, BackupSchema, type Command } from '../../apps/activation/src/admin-schema';
import { ApplicationRow } from '../../apps/activation/src/community-schema';
import { createGrantKey, grantKeyDigest } from '../../apps/activation/src/issuance';
import { ActivationRegistry } from '../../apps/activation/src/registry';
import worker, { SupporterLedger } from '../../apps/activation/src/worker';
import { ACTIVATION_API, SITE_ORIGIN } from '../../apps/desktop/src/shared/supporter-links';
import { formatDeviceCode } from '../../apps/desktop/src/shared/supporters';

const links = {
  platform: 'bilibili',
  profileUrl: 'https://space.bilibili.com/1234',
  videoUrl: 'https://www.bilibili.com/video/BV1234',
};
const device = () => formatDeviceCode(randomBytes(32).toString('base64url'));

describe('T-SUP-11 个人中心、公开署名和创作者审核', () => {
  let db: DatabaseSync;
  let registry: ActivationRegistry;
  let signer: CryptoKey;
  function openLedger() {
    db = new DatabaseSync(':memory:');
    registry = new ActivationRegistry(storageFor(db), { kid: 'test', key: signer });
  }
  beforeEach(async () => {
    signer = (await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])).privateKey;
    openLedger();
  });
  afterEach(() => db.close());

  const send = (input: unknown) => registry.admin.community.request(input);
  const profile = (key: string) => send({ action: 'profile', key });
  const wall = () => send({ action: 'wall' });
  const save = (key: string, name: string | null, frame?: number) => send({ action: 'save', key, name, frame });
  const run = (command: Command) => registry.admin.execute(AdminEnvelope.parse({ command, nonce: randomUUID(), time: Date.now() }));
  const review = (id: string, approve: boolean, note = '') => run({ action: 'review', id, approve, note });
  async function apply(key: string) {
    const result = await send({ action: 'apply', key, ...links });
    if (!('profile' in result) || !result.profile.application) throw new Error(result.status);
    return result.profile.application.id;
  }

  it('并发选帧只登记一次，不能换帧，失败不会覆盖昵称', async () => {
    const a = await registry.provision({ roles: ['supporter'] });
    const b = await registry.provision({ roles: ['supporter'] });
    const results = await Promise.all([save(a.key, '甲', 27), save(b.key, '乙', 27)]);
    expect(results.map((r) => r.status).sort()).toEqual(['frame_taken', 'ok']);
    const [winner, other] = results[0].status === 'ok' ? [a, b] : [b, a];
    expect(await profile(other.key)).toEqual({ status: 'ok', profile: { roles: ['supporter'], name: null, used: 0 } });
    expect(await save(winner.key, '换名', 27)).toMatchObject({ status: 'ok' });
    expect(await save(winner.key, '不能覆盖', 60)).toEqual({ status: 'conflict' });
    expect(await save(other.key, null, 2)).toMatchObject({ status: 'ok' });
    expect(await wall()).toEqual({
      status: 'ok',
      rows: [
        { frame: 2, name: null, creator: false },
        { frame: 27, name: '换名', creator: false },
      ],
    });
  });

  it('写入中断一起回滚帧号、昵称、版本和认领码，重试成功才核销', async () => {
    const { key, grantId } = await registry.provision({ roles: ['supporter'] });
    const deviceCode = await device();
    const issued = await registry.activate({ key, deviceCode, claim: true });
    if (issued.status !== 'issued' || !issued.claimCode) throw new Error('缺少认领码');
    db.exec("CREATE TRIGGER stopSave BEFORE INSERT ON events WHEN NEW.event='save' BEGIN SELECT RAISE(ABORT,'failed'); END");
    expect(await save(key, '署名', 1)).toEqual({ status: 'unavailable' });
    expect(await wall()).toEqual({ status: 'ok', rows: [] });
    expect(await profile(key)).toEqual({ status: 'ok', profile: { roles: ['supporter'], name: null, used: 1 } });
    expect(db.prepare('SELECT revision FROM grants WHERE id=?').get(grantId)?.revision).toBe(0);
    expect(db.prepare('SELECT proof FROM claims WHERE grantId=?').get(grantId)?.proof).toBe(await claimDigest(issued.claimCode));
    db.exec('DROP TRIGGER stopSave');
    expect(await save(key, '署名', 1)).toMatchObject({ profile: { frame: 1, name: '署名', used: 1 } });
    expect(await run({ action: 'claim', proof: await claimDigest(issued.claimCode), frame: 2 })).toEqual({ status: 'invalid_claim' });
    expect(await registry.activate({ key, deviceCode })).toMatchObject({ status: 'reissued', used: 1 });
  });

  it('只给赞助者选帧，拒绝伪造权限、控制字符、越界帧号和跨平台链接', async () => {
    const { key } = await registry.provision({ roles: ['gift'] });
    expect(await save(key, '昵称')).toMatchObject({ profile: { name: '昵称' } });
    expect(await save(key, '覆盖', 1)).toEqual({ status: 'forbidden' });
    expect(await save(createGrantKey(), '未知')).toEqual({ status: 'invalid_key' });
    expect(await profile('AM-K1.abc')).toEqual({ status: 'invalid_key' });
    for (const input of [
      { action: 'wall', key },
      { action: 'save', key, name: null, roles: ['supporter'] },
      { action: 'save', key, name: '甲\u202e乙' },
      { action: 'save', key, name: 'https://bad.invalid/' },
      { action: 'save', key, name: 'AM-K1.incomplete' },
      { action: 'save', key, name: null, frame: 1000000 },
      { action: 'save', key, name: null, frame: 0 },
      { action: 'apply', key, ...links, platform: 'douyin' },
      { action: 'apply', key, ...links, profileUrl: 'https://space.bilibili.com.evil.invalid/1234' },
      { action: 'apply', key, ...links, state: 'approved' },
      { action: 'review', id: randomUUID(), approve: true, note: '' },
    ]) {
      expect(await send(input)).toEqual({ status: 'invalid_request' });
    }
    expect(await profile(key)).toMatchObject({ profile: { roles: ['gift'], name: '昵称' } });
    expect(await wall()).toEqual({ status: 'ok', rows: [] });
  });

  it('新申请回执仅在审核通过后成为资格码，重复提交和审核不多发资格', async () => {
    const key = createGrantKey();
    const deviceCode = await device();
    const id = await apply(key);
    expect(await apply(key)).toBe(id);
    expect(await send({ action: 'apply', key, ...links, videoUrl: 'https://www.bilibili.com/video/av1' })).toEqual({ status: 'conflict' });
    expect(await profile(key)).toEqual({
      status: 'ok',
      profile: { roles: [], name: null, used: 0, application: { id, state: 'pending', note: '' } },
    });
    expect(await registry.activate({ key, deviceCode })).toEqual({ status: 'invalid_key' });
    expect(await save(key, '昵称')).toEqual({ status: 'invalid_key' });
    const list = z.object({ rows: z.array(ApplicationRow) }).parse(await run({ action: 'applications' }));
    expect(list.rows).toEqual([
      { id, ...links, grantId: null, digest: await grantKeyDigest(key), state: 'pending', note: '', at: expect.any(Number) },
    ]);
    expect(await review(id, true, '已核实')).toMatchObject({ status: 'ok', grantId: expect.any(String) });
    expect(await review(id, true)).toEqual({ status: 'conflict' });
    expect(await registry.activate({ key, deviceCode })).toMatchObject({ status: 'issued', used: 1 });
    expect(await profile(key)).toEqual({
      status: 'ok',
      profile: { roles: ['creator'], name: null, used: 1, application: { id, state: 'approved', note: '已核实' } },
    });
    expect(await save(key, '创作者', 1)).toEqual({ status: 'forbidden' });
    expect(db.prepare('SELECT count(*) n FROM grants').get()?.n).toBe(1);
  });

  it('暂停期间不批准、不署名，重置后只认新码，原绑定与帧号保留', async () => {
    const { key, grantId } = await registry.provision({ roles: ['supporter'], frame: 60 });
    const deviceCode = await device();
    await registry.activate({ key, deviceCode });
    const id = await apply(key);
    const anonymous = { status: 'ok', rows: [{ frame: 60, name: null, creator: false }] };
    await save(key, '署名');
    await run({ action: 'pause', grantId });
    expect(await wall()).toEqual(anonymous);
    expect(await profile(key)).toEqual({ status: 'invalid_key' });
    expect(await send({ action: 'apply', key, ...links })).toEqual({ status: 'invalid_key' });
    expect(await review(id, true)).toEqual({ status: 'inactive' });
    await run({ action: 'resume', grantId });
    const fresh = createGrantKey();
    expect(await run({ action: 'reset', grantId, digest: (await grantKeyDigest(fresh))! })).toEqual({ status: 'ok' });
    expect(await profile(key)).toEqual({ status: 'invalid_key' });
    expect(await profile(fresh)).toMatchObject({ profile: { application: { id, state: 'pending' } } });
    expect(await review(id, true)).toEqual({ status: 'ok', grantId });
    expect(await registry.activate({ key: fresh, deviceCode })).toMatchObject({ status: 'reissued', used: 1 });
    expect(await profile(fresh)).toMatchObject({ profile: { frame: 60, roles: ['supporter', 'creator'], name: '署名', used: 1 } });
    expect(await wall()).toEqual({ status: 'ok', rows: [{ frame: 60, name: '署名', creator: true }] });
    await save(fresh, null);
    expect(await wall()).toEqual(anonymous);
    await save(fresh, '再次署名');
    expect(await run({ action: 'hide', grantId })).toEqual({ status: 'ok' });
    expect(await wall()).toEqual(anonymous);
  });

  it('驳回后限制频繁申请，重提后旧审核编号失效', async () => {
    const key = createGrantKey();
    const id = await apply(key);
    expect(await review(id, false, '请补充视频')).toEqual({ status: 'ok' });
    expect(await profile(key)).toMatchObject({ profile: { roles: [], application: { id, state: 'rejected', note: '请补充视频' } } });
    expect(await send({ action: 'apply', key, ...links })).toEqual({ status: 'rate_limited' });
    db.prepare('UPDATE applications SET at=at-86400000 WHERE id=?').run(id);
    const next = await apply(key);
    expect(next).not.toBe(id);
    expect(await review(id, true)).toEqual({ status: 'not_found' });
    expect(await profile(key)).toMatchObject({ profile: { roles: [], application: { id: next, state: 'pending', note: '' } } });
  });

  it('迁移冻结期间只读，申请占用的摘要不能挪给别的资格', async () => {
    const { key, grantId } = await registry.provision({ roles: ['supporter'] });
    const receipt = createGrantKey();
    const id = await apply(receipt);
    const digest = (await grantKeyDigest(receipt))!;
    expect(await run({ action: 'reset', grantId, digest })).toEqual({ status: 'conflict' });
    await expect(run({ action: 'issue', grants: [{ id: randomUUID(), digest, entitlement: { roles: ['gift'] } }] })).rejects.toThrow(
      'reserved digest',
    );
    expect(await run({ action: 'freeze' })).toEqual({ status: 'ok', frozen: true });
    expect(await profile(key)).toMatchObject({ status: 'ok' });
    expect(await save(key, '署名', 27)).toEqual({ status: 'unavailable' });
    expect(await send({ action: 'apply', key, ...links })).toEqual({ status: 'unavailable' });
    expect(await review(id, true)).toEqual({ status: 'unavailable' });
    expect(await wall()).toEqual({ status: 'ok', rows: [] });
    expect(await run({ action: 'thaw' })).toEqual({ status: 'ok', frozen: false });
    expect(await save(key, '署名', 27)).toMatchObject({ status: 'ok' });
    expect(await review(id, true)).toMatchObject({ status: 'ok' });
  });

  it('恢复后仍能审核，审核失败整笔回滚，摘要冲突不会误授他人', async () => {
    const { key, grantId } = await registry.provision({ roles: ['supporter'], frame: 3 });
    await save(key, '署名');
    const receipt = createGrantKey();
    const id = await apply(receipt);
    const backup = z.object({ data: BackupSchema }).parse(await run({ action: 'backup' }));
    expect(JSON.stringify(backup)).not.toContain(receipt);
    expect(JSON.stringify(backup)).not.toContain(key);
    db.close();
    openLedger();
    expect(await run({ action: 'restore', data: backup.data })).toMatchObject({ status: 'ok' });
    expect(await wall()).toEqual({ status: 'ok', rows: [{ frame: 3, name: '署名', creator: false }] });
    db.exec("CREATE TRIGGER stopReview BEFORE INSERT ON events WHEN NEW.event='review' BEGIN SELECT RAISE(ABORT, 'failed review'); END");
    await expect(review(id, true)).rejects.toThrow('failed review');
    expect(await profile(receipt)).toMatchObject({ profile: { roles: [], application: { id, state: 'pending' } } });
    db.exec('DROP TRIGGER stopReview');
    db.prepare('UPDATE applications SET digest=(SELECT digest FROM grants WHERE id=?) WHERE id=?').run(grantId, id);
    expect(await review(id, true)).toEqual({ status: 'conflict' });
    expect(await profile(key)).toEqual({ status: 'conflict' });
    expect(db.prepare('SELECT entitlement FROM grants WHERE id=?').get(grantId)?.entitlement).toEqual(
      JSON.stringify({ roles: ['supporter'], frame: 3 }),
    );
  });

  it('T-SUP-13 官网跨域预检、链接校验、公开字段和按 IP、按资格限流', async () => {
    const { key } = await registry.provision({ roles: ['supporter'] });
    const env: Parameters<typeof worker.fetch>[1] = {
      ISSUER_KID: 'test',
      ISSUER_PRIVATE_KEY: Buffer.from(await crypto.subtle.exportKey('pkcs8', signer)).toString('base64url'),
      LEDGER: { getByName: () => ledger },
      LIMITER: { limit: async () => ({ success: true }) },
    };
    const ledger = new SupporterLedger({ storage: storageFor(db) }, env);
    const url = ACTIVATION_API + '/api/community';
    const request = (body: object, origin = SITE_ORIGIN) =>
      worker.fetch(
        new Request(url, {
          method: 'POST',
          headers: { origin, 'Content-Type': 'application/json', 'cf-connecting-ip': '192.0.2.1' },
          body: JSON.stringify(body),
        }),
        env,
      );
    const preflight = await worker.fetch(new Request(url, { method: 'OPTIONS', headers: { origin: SITE_ORIGIN } }), env);
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe(SITE_ORIGIN);
    expect(preflight.headers.get('Access-Control-Allow-Methods')).toBe('POST');
    const denied = await request({ action: 'wall' }, SITE_ORIGIN + '.invalid');
    expect(denied.status).toBe(403);
    expect(denied.headers.has('Access-Control-Allow-Origin')).toBe(false);
    expect((await request({ action: 'applications' })).status).toBe(400);
    const invalid = await request({ action: 'apply', key, ...links, profileUrl: 'https://space.bilibili.com@evil.invalid/123' });
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toEqual({ status: 'invalid_request' });
    expect(invalid.headers.get('Access-Control-Allow-Origin')).toBe(SITE_ORIGIN);
    expect((await request({ action: 'save', key, name: '昵称', frame: 30 })).status).toBe(200);
    const submitted = await request({
      action: 'apply',
      key,
      platform: 'douyin',
      profileUrl: 'https://www.douyin.com/user/test-123',
      videoUrl: 'https://www.douyin.com/video/123',
    });
    expect(submitted.status).toBe(200);
    expect(submitted.headers.get('cache-control')).toBe('no-store');
    expect(await submitted.json()).toEqual({
      status: 'ok',
      profile: {
        roles: ['supporter'],
        frame: 30,
        used: 0,
        name: '昵称',
        application: { id: expect.any(String), state: 'pending', note: '' },
      },
    });
    const published = await request({ action: 'wall' });
    expect(await published.json()).toEqual({ status: 'ok', rows: [{ name: '昵称', frame: 30, creator: false }] });
    const digest = await grantKeyDigest(key);
    env.LIMITER.limit = async ({ key }) => ({ success: key !== 'grant:' + digest });
    expect((await request({ action: 'save', key, name: '修改' })).status).toBe(429);
    expect(await profile(key)).toMatchObject({ profile: { name: '昵称' } });
    env.LIMITER.limit = async ({ key }) => ({ success: key !== 'ip:192.0.2.1' });
    expect((await request({ action: 'wall' })).status).toBe(429);
  });
});
