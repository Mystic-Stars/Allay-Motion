import { randomUUID } from 'node:crypto';
import { linkSync, lstatSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { createGrantKey, grantKeyDigest } from '../../apps/activation/src/issuance';
import { EntitlementSchema } from '../../apps/desktop/src/shared/supporters';
import { BatchName, type Operation, type Snapshot } from './protocol';
import type { signedClient } from './client';

const Row = z.strictObject({
  grantId: z.uuidv4(),
  key: z.string().regex(/^AM-K1\.[\w-]{43}$/),
  entitlement: EntitlementSchema,
});
const Rows = z
  .array(Row)
  .min(1)
  .max(100)
  .refine((rows) => new Set(rows.map((r) => r.grantId)).size === rows.length && new Set(rows.map((r) => r.key)).size === rows.length);

export class FileError extends Error {
  constructor(readonly code: 'invalid_file' | 'exists' | 'pending' | 'uncertain_reset') {
    super(code);
  }
}

// 临时文件先刷盘，再以不可覆盖的硬链接发布。中断时不会留下可导入的半份 TXT。
export function savePrivate(home: string, name: string, contents: string) {
  if (!lstatSync(home).isDirectory()) throw new FileError('invalid_file');
  const temp = join(home, '.' + randomUUID() + '.tmp');
  writeFileSync(temp, contents, { flag: 'wx', mode: 0o600, flush: true });
  try {
    const target = join(home, name);
    linkSync(temp, target);
    return target;
  } finally {
    unlinkSync(temp);
  }
}

function readLocal(path: string) {
  const info = lstatSync(path);
  if (!info.isFile() || info.nlink !== 1 || info.size > 65536) throw new FileError('invalid_file');
  return readFileSync(path, 'utf8');
}

function readRows(home: string, name: string) {
  const data = Rows.parse(JSON.parse(readLocal(join(home, name + '.json'))));
  const role = data[0]!.entitlement.roles[0]!;
  if (data.some(({ entitlement: e }) => e.roles.length !== 1 || e.roles[0] !== role || e.frame !== undefined)) {
    throw new FileError('invalid_file');
  }
  return { data, role };
}

const txt = (rows: z.infer<typeof Rows>) => rows.map((r) => r.key).join('\n') + '\n';

export function batches(home: string): Snapshot['batches'] {
  if (!lstatSync(home).isDirectory()) throw new FileError('invalid_file');
  const list: Snapshot['batches'] = [];
  for (const file of readdirSync(home)) {
    if (!file.endsWith('.json')) continue;
    const name = file.slice(0, -5);
    if (!BatchName.safeParse(name).success) continue;
    try {
      const { data, role } = readRows(home, name);
      const at = Math.round(lstatSync(join(home, file)).mtimeMs);
      const out = join(home, name + '.txt');
      const exists = lstatSync(out, { throwIfNoEntry: false });
      if (exists && readLocal(out) !== txt(data)) throw new FileError('invalid_file');
      list.push({ name, at, role, ids: data.map((r) => r.grantId), state: exists ? 'exported' : 'pending' });
    } catch {
      list.push({ name, at: 0, role: null, ids: [], state: 'invalid' });
    }
  }
  return list.sort((a, b) => b.at - a.at);
}

type Send = ReturnType<typeof signedClient>;

// CLI 与管理台共用批次格式。保留 JSON 后才联网，重试只使用原来的 ID 和资格码。
export async function issue(home: string, send: Send, op: Extract<Operation, { action: 'issue' | 'retry' }>) {
  const name = op.action === 'issue' ? 'batch-' + randomUUID() : BatchName.parse(op.name);
  if (op.action === 'issue') {
    const rows = Array.from({ length: op.count }, () => ({
      grantId: randomUUID(),
      key: createGrantKey(),
      entitlement: { roles: [op.role] },
    }));
    savePrivate(home, name + '.json', JSON.stringify(Rows.parse(rows), null, 2) + '\n');
  }
  if (lstatSync(join(home, name + '.txt'), { throwIfNoEntry: false })) throw new FileError('exists');
  const { data } = readRows(home, name);
  const grants = await Promise.all(
    data.map(async (row) => {
      const digest = await grantKeyDigest(row.key);
      if (!digest) throw new FileError('invalid_file');
      return { id: row.grantId, digest, entitlement: row.entitlement };
    }),
  );
  try {
    const result = await send({ action: 'issue', grants });
    if (result.status !== 'ok' || result.count !== grants.length) throw new FileError('pending');
    return savePrivate(home, name + '.txt', txt(data));
  } catch {
    throw new FileError('pending');
  }
}

export async function reset(home: string, send: Send, grantId: string) {
  const name = 'reset-' + randomUUID();
  const key = createGrantKey();
  const digest = await grantKeyDigest(key);
  if (!digest) throw new FileError('invalid_file');
  // 云端已生效而本机中断时，维护者仍可以按资格 ID 与摘要核对 JSON。只有成功回执才生成 TXT。
  savePrivate(home, name + '.json', JSON.stringify({ formatVersion: 1, grantId, key }) + '\n');
  try {
    const response = await send({ action: 'reset', grantId, digest });
    if (response.status !== 'ok') throw new FileError('uncertain_reset');
    return savePrivate(home, name + '.txt', key + '\n');
  } catch {
    throw new FileError('uncertain_reset');
  }
}
