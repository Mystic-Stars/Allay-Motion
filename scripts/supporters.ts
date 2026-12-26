// 维护者工具。只把签名和管理命令发给选定环境，资格码明文留在仓库外。
import { createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { AdminEnvelope, adminMessage, BackupSchema, type Command } from '../apps/activation/src/admin-schema';
import { claimDigest } from '../apps/activation/src/admin';
import { createGrantKey, grantKeyDigest } from '../apps/activation/src/issuance';
import { ACTIVATION_API, STAGING_API, ACTIVATION_URL, SITE_ORIGIN } from '../apps/desktop/src/shared/supporter-links';
import { EntitlementSchema, KeyIdSchema, formatDeviceCode } from '../apps/desktop/src/shared/supporters';
import { verifyActivation } from '../apps/desktop/src/main/supporters/verify';

const [environment, operation, arg, arg2, arg3] = process.argv.slice(2);
const stage = z.enum(['staging', 'production', 'local']).parse(environment);
const origin = stage === 'production' ? ACTIVATION_API : stage === 'staging' ? STAGING_API : 'http://127.0.0.1:8787';
const home = join(homedir(), '.allay-supporters', stage);
const path = (name: string) => join(home, name);
const read = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));
const write = (file: string, value: unknown) =>
  writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
const Public = z.strictObject({ kid: KeyIdSchema, spki: z.base64url() });
const Batch = z
  .array(z.strictObject({ grantId: z.uuidv4(), key: z.string(), entitlement: EntitlementSchema }))
  .min(1)
  .max(100);

function init() {
  const issuer = generateKeyPairSync('ed25519');
  const admin = generateKeyPairSync('ed25519');
  const kid = (stage === 'production' ? 'prod-' : 'dev-') + randomUUID().slice(0, 12);
  // 任何已有文件都会中止，避免误覆盖原来的信任链。
  write(path('admin.pem'), admin.privateKey.export({ format: 'pem', type: 'pkcs8' }).toString());
  write(path('worker-secrets.json'), {
    ISSUER_KID: kid,
    ISSUER_PRIVATE_KEY: issuer.privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64url'),
    ADMIN_PUBLIC_KEY: admin.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url'),
  });
  write(path('issuer-public.json'), { kid, spki: issuer.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url') });
  console.log('已生成独立签发与管理密钥，请加密备份目录', home);
}

async function send(command: Command) {
  const body = JSON.stringify(AdminEnvelope.parse({ nonce: randomUUID(), time: Date.now(), command }));
  const signature = sign(null, Buffer.from(adminMessage(origin, body)), createPrivateKey(readFileSync(path('admin.pem'))));
  const response = await fetch(origin + '/api/manage', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
    headers: { 'Content-Type': 'application/json', 'X-Admin-Signature': signature.toString('base64url') },
    body,
  });
  if (!response.ok) throw new Error('管理请求失败，HTTP ' + response.status);
  const result = z.looseObject({ status: z.string() }).parse(await response.json());
  if (!['ok', 'replaced', 'unchanged'].includes(result.status)) throw new Error('操作未完成 ' + result.status);
  return result;
}

async function register(rows: z.infer<typeof Batch>, name: string) {
  const grants = await Promise.all(
    rows.map(async (row) => {
      const digest = await grantKeyDigest(row.key);
      if (!digest) throw new Error('资格码格式错误');
      return { id: row.grantId, digest, entitlement: row.entitlement };
    }),
  );
  await send({ action: 'issue', grants });
  write(path(name + '.txt'), rows.map((r) => r.key).join('\n') + '\n');
  console.log('可交付的资格码文件', path(name + '.txt'));
}

// 用一份独立的测试礼物核对网页跨域、签名、公钥与并发上限。结束时暂停，保留审计记录。
async function smoke() {
  const url = origin + '/api/activate';
  const headers = { Origin: SITE_ORIGIN, 'Content-Type': 'application/json' };
  const preflight = await fetch(url, {
    method: 'OPTIONS',
    headers: { ...headers, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' },
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (preflight.status !== 204 || preflight.headers.get('access-control-allow-origin') !== SITE_ORIGIN) throw Error('官网预检未通过');
  const publicInfo = Public.parse(read(path('issuer-public.json')));
  const keys = new Map([[publicInfo.kid, createPublicKey({ key: Buffer.from(publicInfo.spki, 'base64url'), format: 'der', type: 'spki' })]]);
  const key = createGrantKey();
  const grantId = randomUUID();
  const digest = await grantKeyDigest(key);
  if (!digest) throw Error('无法创建测试数据');
  await send({ action: 'issue', grants: [{ id: grantId, digest, entitlement: { roles: ['gift'] } }] });
  const devices = Array.from({ length: 6 }, () => randomBytes(32).toString('base64url'));
  const submit = async (id: string) => {
    const response = await fetch(url, {
      method: 'POST',
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ key, deviceCode: await formatDeviceCode(id) }),
    });
    if (response.headers.get('access-control-allow-origin') !== SITE_ORIGIN) throw Error('返回来源不匹配');
    const reply = z.object({ status: z.string(), code: z.string().optional(), used: z.int().optional() }).parse(await response.json());
    if (reply.status === 'limit_reached' && response.status === 409) return reply;
    if (!response.ok || !reply.code) throw Error('签发失败');
    const result = verifyActivation(reply.code, id, keys);
    if (!result.ok || result.payload.grantId !== grantId || verifyActivation(reply.code, randomBytes(32).toString('base64url'), keys).ok)
      throw Error('本机验证未通过');
    return reply;
  };
  try {
    for (const [i, id] of devices.slice(0, 4).entries()) {
      if ((await submit(id)).used !== i + 1) throw Error('新增名额计数错误');
    }
    const pair = await Promise.all(devices.slice(4).map(submit));
    if (
      pair
        .map((r) => r.status)
        .sort()
        .join(',') !== 'issued,limit_reached'
    )
      throw Error('并发限额不正确');
    const last = await submit(devices[0]!);
    if (last.status !== 'reissued' || last.used !== 5) throw Error('补发失败');
  } finally {
    await send({ action: 'pause', grantId });
  }
  console.log('通过官网预检、跨端签发与设备校验、五台限额和补发。测试资格已暂停。');
}

async function main() {
  mkdirSync(home, { recursive: true, mode: 0o700 });
  switch (operation) {
    case 'smoke':
      return smoke();
    case 'init':
      return init();
    case 'trust': {
      if (stage !== 'production') throw new Error('测试公钥不能加入正式信任表');
      const pub = Public.parse(read(path('issuer-public.json')));
      if (!pub.kid.startsWith('prod-')) throw new Error('签发标识无效');
      const file = resolve(import.meta.dirname, '../apps/desktop/src/main/supporters/release-keys.json');
      const current = z.record(KeyIdSchema, z.base64url()).parse(read(file));
      if (current[pub.kid] && current[pub.kid] !== pub.spki) throw new Error('公钥标识冲突');
      writeFileSync(file, JSON.stringify({ ...current, [pub.kid]: pub.spki }, null, 2) + '\n');
      console.log('已写入公开验证密钥，重新构建桌面端后生效', pub.kid);
      return;
    }
    case 'issue': {
      const role = z.enum(['supporter', 'creator', 'gift']).parse(arg);
      const count = z.coerce.number().int().min(1).max(100).parse(arg2);
      const name = 'batch-' + randomUUID();
      const rows = Batch.parse(
        Array.from({ length: count }, () => ({ grantId: randomUUID(), key: createGrantKey(), entitlement: { roles: [role] } })),
      );
      write(path(name + '.json'), rows);
      console.log('批次已保留。若未收到成功回执，请重试同一批次', name);
      return register(rows, name);
    }
    case 'retry': {
      const name = z
        .string()
        .regex(/^batch-[0-9a-f-]{36}$/)
        .parse(arg);
      return register(Batch.parse(read(path(name + '.json'))), name);
    }
    case 'list':
    case 'pause':
    case 'resume':
    case 'creator':
      console.log(await send({ action: operation, grantId: z.uuidv4().parse(arg) }));
      return;
    case 'replace':
      console.log(
        await send({ action: 'replace', grantId: z.uuidv4().parse(arg), bindingId: z.uuidv4().parse(arg2), deviceCode: z.string().parse(arg3) }),
      );
      return;
    case 'reset': {
      const grantId = z.uuidv4().parse(arg);
      const key = createGrantKey();
      const digest = await grantKeyDigest(key);
      if (!digest) throw new Error('生成失败');
      const destination = path('reset-' + randomUUID() + '.txt');
      write(destination, key + '\n');
      await send({ action: 'reset', grantId, digest });
      console.log('已重置，新的资格码文件', destination);
      return;
    }
    case 'claim': {
      const proof = await claimDigest(
        z
          .string()
          .regex(/^AM-C1\.[\w-]{43}$/)
          .parse(readFileSync(z.string().parse(arg), 'utf8').trim()),
      );
      console.log(await send({ action: 'claim', proof, frame: z.coerce.number().int().positive().parse(arg2) }));
      return;
    }
    case 'backup': {
      const name = path('backup-' + Date.now() + '.json');
      write(name, BackupSchema.parse((await send({ action: 'backup' })).data));
      console.log('已导出，请加密保存', name);
      return;
    }
    case 'restore': {
      const data = BackupSchema.parse(read(z.string().parse(arg)));
      console.log(await send({ action: 'restore', data }));
      return;
    }
    default:
      throw new Error('请指定环境和操作，使用说明见 docs/supporters.md。网页入口 ' + ACTIVATION_URL);
  }
}
main().catch((error) => {
  console.error(error instanceof z.ZodError ? '输入格式有误，请核对文档' : error instanceof Error ? error.message : '操作失败');
  process.exitCode = 1;
});
