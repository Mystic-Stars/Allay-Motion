import { generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { readConfig, type Config } from '../../apps/activation/server/config';
import { startServer } from '../../apps/activation/server/server';
import { openLedger } from '../../apps/activation/server/storage';
import { adminMessage, BackupSchema, type Command } from '../../apps/activation/src/admin-schema';
import { createGrantKey, grantKeyDigest } from '../../apps/activation/src/issuance';
import { verifyActivation } from '../../apps/desktop/src/main/supporters/verify';
import { SITE_ORIGIN, STAGING_API } from '../../apps/desktop/src/shared/supporter-links';
import { formatDeviceCode } from '../../apps/desktop/src/shared/supporters';

const servers: Awaited<ReturnType<typeof startServer>>[] = [];
const cleanups: string[] = [];

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'activation-test-'));
  cleanups.push(dir);
  const issuer = generateKeyPairSync('ed25519');
  const admin = generateKeyPairSync('ed25519');
  const secrets = {
    ISSUER_KID: 'dev-local-test',
    ISSUER_PRIVATE_KEY: issuer.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64url'),
    ADMIN_PUBLIC_KEY: admin.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url'),
  };
  const config = readConfig({
    ACTIVATION_STAGE: 'staging',
    ACTIVATION_DB: join(dir, 'ledger.sqlite'),
    ACTIVATION_SECRETS: join(dir, 'secret.json'),
  });
  const write = (value: unknown) => writeFileSync(config.ACTIVATION_SECRETS, JSON.stringify(value), { mode: 0o600 });
  write(secrets);
  function signed(command: Command, origin = STAGING_API, padding = 0) {
    const body = JSON.stringify({ command, time: Date.now(), nonce: randomUUID() }) + ' '.repeat(padding);
    const signature = sign(null, Buffer.from(adminMessage(origin, body)), admin.privateKey).toString('base64url');
    return { body, headers: { 'Content-Type': 'application/json', 'X-Admin-Signature': signature }, method: 'POST' };
  }
  return { config, dir, issuer, secrets, write, signed };
}

async function serve(config: Config, initialize = true) {
  if (initialize) (await openLedger(config, true)).close();
  const server = await startServer({ ...config, ACTIVATION_PORT: 0 });
  servers.push(server);
  const { address, port } = z.object({ address: z.literal('127.0.0.1'), port: z.number() }).parse(server.address);
  const url = 'http://' + address + ':' + port;
  const manage = (init: RequestInit) => fetch(url + '/api/manage', init);
  const post = (route: string, value: unknown, headers: Record<string, string> = {}) =>
    fetch(url + '/api/' + route, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: SITE_ORIGIN, ...headers },
      body: JSON.stringify(value),
    });
  return { close: server.close, url, manage, post };
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
  for (const dir of cleanups.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('T-SUP-13 Node 签发端与磁盘台账', () => {
  it('初始化严格核对环境、密钥、公钥和已有数据库，启动不能静默建空库', async () => {
    const { config, secrets, issuer, write } = setup();
    expect(config.ACTIVATION_PORT).toBe(8787);
    expect(() => readConfig({ ACTIVATION_DB: 'relative.sqlite' })).toThrow();
    await expect(openLedger(config)).rejects.toThrow();
    write({ ...secrets, ISSUER_KID: 'prod-fake' });
    await expect(openLedger({ ...config, ACTIVATION_STAGE: 'production' }, true)).rejects.toThrow();
    write({ ...secrets, ADMIN_PUBLIC_KEY: issuer.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url') });
    await expect(openLedger(config, true)).rejects.toThrow();
    write({ ...secrets, ISSUER_PRIVATE_KEY: 'not-a-key' });
    await expect(openLedger(config, true)).rejects.toThrow();
    expect(existsSync(config.ACTIVATION_DB)).toBe(false);
    write(secrets);
    (await openLedger(config, true)).close();
    await expect(openLedger(config, true)).rejects.toThrow();
    await expect(openLedger({ ...config, ACTIVATION_STAGE: 'local' })).rejects.toThrow();
    const db = new DatabaseSync(config.ACTIVATION_DB);
    db.exec('DROP TABLE bindings');
    db.close();
    await expect(openLedger(config)).rejects.toThrow();
  });

  it('管理签名使用固定来源，资格、绑定和防重放记录重启后仍生效，恢复仅允许空台账', async () => {
    const { config, issuer, secrets, signed, dir } = setup();
    const first = await serve(config);
    const health = await fetch(first.url + '/healthz');
    expect(await health.json()).toEqual({ status: 'ok' });
    const key = createGrantKey();
    const grantId = randomUUID();
    const issue: Command = {
      action: 'issue',
      grants: [{ id: grantId, digest: (await grantKeyDigest(key))!, entitlement: { roles: ['supporter'] } }],
    };
    expect((await first.manage(signed(issue, first.url))).status).toBe(403);
    const request = signed(issue, STAGING_API, 2500);
    const withOrigin = await first.manage({ ...request, headers: { ...request.headers, Origin: SITE_ORIGIN } });
    expect(withOrigin.status).toBe(403);
    expect(withOrigin.headers.has('Access-Control-Allow-Origin')).toBe(false);
    expect(await (await first.manage(request)).json()).toMatchObject({ status: 'ok' });
    const device = randomBytes(32).toString('base64url');
    const input = { key, deviceCode: await formatDeviceCode(device) };
    const issued = await first.post('activate', input);
    expect(issued.headers.get('Access-Control-Allow-Origin')).toBe(SITE_ORIGIN);
    const { code } = z.object({ code: z.string(), status: z.literal('issued') }).parse(await issued.json());
    expect(verifyActivation(code, device, new Map([[secrets.ISSUER_KID, issuer.publicKey]]))).toMatchObject({ ok: true, payload: { grantId } });
    await first.close();
    const next = await serve(config, false);
    expect(await (await next.manage(request)).json()).toMatchObject({ status: 'replay' });
    expect(await (await next.post('activate', input)).json()).toEqual({ status: 'reissued', code, used: 1 });
    expect(await (await next.manage(signed({ action: 'freeze' }))).json()).toMatchObject({ frozen: true });
    const snapshot = await next.manage(signed({ action: 'backup' }));
    const { data } = z.object({ data: BackupSchema }).parse(await snapshot.json());
    expect(data.frozen).toBe(true);
    expect(JSON.stringify(data)).not.toContain(key);
    const restore = () => signed({ action: 'restore', data });
    expect(await (await next.manage(restore())).json()).toMatchObject({ status: 'not_empty' });
    const migrated = await serve({ ...config, ACTIVATION_DB: join(dir, 'target.sqlite') });
    // 重复绑定导致恢复事务失败，原本为空的目标必须仍能完整恢复。
    const invalid = signed({ action: 'restore', data: { ...data, bindings: [...data.bindings, ...data.bindings] } });
    expect((await migrated.manage(invalid)).status).toBe(503);
    expect(await (await migrated.manage(restore())).json()).toMatchObject({ status: 'ok' });
    expect((await migrated.post('activate', input)).status).toBe(503);
    expect(await (await migrated.manage(request)).json()).toMatchObject({ status: 'replay' });
    expect(await (await migrated.manage(signed({ action: 'thaw' }))).json()).toMatchObject({ frozen: false });
    expect(await (await migrated.post('activate', input)).json()).toEqual({ status: 'reissued', code, used: 1 });
  });

  it('社区沿用官网跨域范围，拒绝未知来源、错误查询、分块超长正文和私有路径', async () => {
    const { config } = setup();
    const { url, post } = await serve(config);
    const wall = { action: 'wall' };
    const preflight = await fetch(url + '/api/community', { method: 'OPTIONS', headers: { Origin: SITE_ORIGIN } });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe(SITE_ORIGIN);
    expect((await post('community', wall, { Origin: 'https://invalid.example' })).status).toBe(403);
    expect((await post('community?name=bad', wall)).status).toBe(400);
    expect((await post('provision', wall)).status).toBe(404);
    const chunked = await new Promise<number | undefined>((resolve, reject) => {
      const req = request(url + '/api/community', { method: 'POST', headers: { 'Content-Type': 'application/json' } }, (res) => {
        res.resume();
        resolve(res.statusCode);
      });
      req.on('error', reject);
      req.write(JSON.stringify(wall));
      req.end(' '.repeat(2048));
    });
    expect(chunked).toBe(400);
    expect(await (await post('community', wall)).json()).toEqual({ status: 'ok', rows: [] });
  });

  it('只采信回环反代的单个 X-Real-IP，客户端自带的转发头不能绕过每分钟 30 次限流', async () => {
    const { config } = setup();
    const { post } = await serve(config);
    const submit = (ip: string, i: number) => post('activate', {}, {
      'X-Real-IP': ip,
      'CF-Connecting-IP': '203.0.113.' + i,
      'X-Forwarded-For': '203.0.113.' + i,
    });
    for (let i = 1; i <= 30; i++) expect((await submit('192.0.2.1', i)).status).toBe(400);
    expect((await submit('192.0.2.1', 31)).status).toBe(429);
    expect((await submit('192.0.2.2', 32)).status).toBe(400);
    const invalid = await post('activate', {}, { 'X-Real-IP': '192.0.2.1, 192.0.2.2' });
    expect(await invalid.json()).toEqual({ status: 'invalid_request' });
  });
});
