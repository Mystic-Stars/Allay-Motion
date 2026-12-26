import { generateKeyPairSync, randomUUID, verify } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminEnvelope, adminMessage, type Command } from '../../apps/activation/src/admin-schema';
import { createGrantKey, grantKeyDigest } from '../../apps/activation/src/issuance';
import { formatDeviceCode } from '../../apps/desktop/src/shared/supporters';
import { signedClient, stageOrigin } from '../../scripts/supporter-console/client';
import { listenConsole } from '../../scripts/supporter-console/server';
import { management } from '../../scripts/supporter-console/service';
import { Operation, Snapshot } from '../../scripts/supporter-console/protocol';

describe('T-SUP-12 本机维护管理台', () => {
  let home: string;
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'supporter-console-'));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(home, { recursive: true, force: true });
  });

  it('与命令行共用签名，绑定选定的环境、路径和原文，禁止跳转', async () => {
    const pair = generateKeyPairSync('ed25519');
    writeFileSync(join(home, 'admin.pem'), pair.privateKey.export({ format: 'pem', type: 'pkcs8' }));
    const origin = stageOrigin('staging');
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      expect(url).toBe(origin + '/api/manage');
      expect(init).toMatchObject({ method: 'POST', redirect: 'error' });
      const signature = Buffer.from(new Headers(init?.headers).get('x-admin-signature')!, 'base64url');
      const body = String(init?.body);
      expect(AdminEnvelope.parse(JSON.parse(body)).command).toEqual({ action: 'backup' });
      expect(verify(null, Buffer.from(adminMessage(origin, body)), pair.publicKey, signature)).toBe(true);
      return Response.json({ status: 'ok' });
    });
    await signedClient('staging', home)({ action: 'backup' });
  });

  it('只接受本机同源带令牌的有限 JSON 请求，无静态目录穿越、任意签名或异常泄漏', async () => {
    const execute = vi.fn(async () => {
      throw Error('secret-value');
    });
    const { server, url } = await listenConsole(new Map([['/', 'html']]), execute);
    const { origin, hash } = new URL(url);
    function call(options: { headers?: Record<string, string>; path?: string; method?: string; body?: string } = {}) {
      return new Promise<{ status: number | undefined; body: string }>((resolve, reject) => {
        const req = request(
          origin,
          {
            method: options.method ?? 'POST',
            path: options.path ?? '/api',
            headers: { 'content-type': 'application/json', authorization: 'Bearer ' + hash.slice(1), origin, ...options.headers },
          },
          (res) => {
            let body = '';
            res.on('data', (chunk) => {
              body += chunk;
            });
            res.on('end', () => resolve({ status: res.statusCode, body }));
          },
        );
        req.on('error', reject);
        req.end(options.method === 'GET' ? '' : (options.body ?? '{"action":"snapshot"}'));
      });
    }
    try {
      expect(server.address()).toMatchObject({ address: '127.0.0.1' });
      expect((await call({ path: '/', method: 'GET' })).body).toBe('html');
      expect((await call({ path: '/../admin.pem', method: 'GET' })).status).toBe(404);
      expect((await call({ method: 'GET' })).status).toBe(405);
      const denied: Record<string, string>[] = [
        { host: 'example.org' },
        { origin: 'null' },
        { origin: '' },
        { authorization: 'expired' },
        { 'sec-fetch-site': 'cross-site' },
      ];
      for (const headers of denied) {
        expect((await call({ headers })).status).toBe(403);
      }
      expect((await call({ headers: { 'content-type': 'text/plain' } })).status).toBe(415);
      for (const body of [
        '{}',
        '{',
        ' '.repeat(2049),
        '{"action":"restore"}',
        '{"action":"retry","name":"../admin.pem"}',
        '{"action":"backup","path":"admin.pem"}',
      ]) {
        expect((await call({ body })).status).toBe(400);
      }
      expect(execute).not.toHaveBeenCalled();
      expect(await call()).toEqual({ status: 502, body: '{"error":"unavailable"}' });
      expect(execute).toHaveBeenCalledOnce();
    } finally {
      server.close();
    }
  });

  it('先落私有批次，重试原摘要，只有确认成功才交付，不能覆盖 TXT 或回传资格码', async () => {
    const send = vi.fn(async (cmd: Command) => {
      if (cmd.action !== 'issue') throw Error();
      expect(readdirSync(home)).toHaveLength(1);
      return { status: 'ok', count: cmd.grants.length };
    });
    send.mockRejectedValueOnce(Error('offline'));
    const run = management('local', home, send);
    await expect(run({ action: 'issue', role: 'gift', count: 2 })).rejects.toMatchObject({ code: 'pending' });
    const files = readdirSync(home);
    expect(files).toHaveLength(1);
    const name = files[0]!.slice(0, -5);
    const receipt = await run({ action: 'retry', name });
    expect(send.mock.calls[0]).toEqual(send.mock.calls[1]);
    const keys = readFileSync(join(home, name + '.txt'), 'utf8')
      .trim()
      .split('\n');
    expect(keys).toHaveLength(2);
    for (const key of keys) {
      expect(JSON.stringify(send.mock.calls)).toContain(await grantKeyDigest(key));
      expect(JSON.stringify([receipt, send.mock.calls])).not.toContain(key);
    }
    await expect(run({ action: 'retry', name })).rejects.toMatchObject({ code: 'exists' });
    expect(send).toHaveBeenCalledTimes(2);
    expect(Operation.safeParse({ action: 'issue', role: 'gift', count: 101 }).success).toBe(false);
  });

  it('后端只给界面设备尾号与审核所需字段，备份文件完整保留原数据', async () => {
    const id = randomUUID(),
      bindingId = randomUUID();
    const digest = createGrantKey().slice(6),
      device = createGrantKey().slice(6),
      proof = createGrantKey().slice(6);
    const data = {
      formatVersion: 1,
      grants: [{ id, digest, active: 1, revision: 0, entitlement: JSON.stringify({ roles: ['supporter'] }) }],
      bindings: [{ grantId: id, slot: 2, id: bindingId, device }],
      events: [],
      frames: [],
      claims: [{ grantId: id, proof, expires: Date.now() + 60000 }],
      applications: [
        {
          id: randomUUID(),
          grantId: id,
          platform: 'bilibili',
          profileUrl: 'https://space.bilibili.com/1',
          videoUrl: 'https://www.bilibili.com/video/BV123',
          note: '',
          at: Date.now(),
          state: 'pending',
          digest,
        },
      ],
    };
    const send = vi.fn(async (_cmd: Command) => ({ status: 'ok', data }));
    const run = management('local', home, send);
    const snapshot = Snapshot.parse(await run({ action: 'snapshot' }));
    expect(snapshot.grants[0]?.bindings).toEqual([{ slot: 2, bindingId, suffix: device.slice(-4) }]);
    expect(snapshot.applications[0]?.id).toBe(data.applications[0]!.id);
    for (const secret of [device, proof, digest]) expect(JSON.stringify(snapshot)).not.toContain(secret);
    expect(await run({ action: 'lookup', digest })).toEqual({ status: 'ok', grantId: id });
    await run({ action: 'backup' });
    expect(JSON.parse(readFileSync(join(home, readdirSync(home)[0]!), 'utf8'))).toEqual(data);
    await expect(run({ action: 'replace', grantId: id, bindingId, deviceCode: 'AM-D1.bad' })).rejects.toMatchObject({
      code: 'invalid_device',
    });
    const deviceCode = await formatDeviceCode(device);
    await run({ action: 'replace', grantId: id, bindingId, deviceCode });
    expect(send).toHaveBeenLastCalledWith({ action: 'replace', grantId: id, bindingId, deviceCode });
    const code = 'AM-C1.' + digest;
    await run({ action: 'claim', code, frame: 42 });
    expect(send).toHaveBeenLastCalledWith({ action: 'claim', proof: expect.any(String), frame: 42 });
    expect(JSON.stringify(send.mock.calls)).not.toContain(code);
  });

  it('重置回执丢失时只保留私有记录，不会留下一份可误交付的 TXT', async () => {
    const run = management('local', home, async () => {
      throw Error('timeout');
    });
    await expect(run({ action: 'reset', grantId: randomUUID() })).rejects.toMatchObject({ code: 'uncertain_reset' });
    expect(readdirSync(home)).toEqual([expect.stringMatching(/^reset-.+\.json$/)]);
  });
});
