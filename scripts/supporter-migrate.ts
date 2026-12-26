// 两端都使用原来的管理公钥。新端口必须是 SSH 转发至目标机回环监听的端口。
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { BackupSchema } from '../apps/activation/src/admin-schema';
import { signedClient, Stage, stageHome } from './supporter-console/client';

type Snapshot = z.infer<typeof BackupSchema>;
type Send = ReturnType<typeof signedClient>;
const snapshot = async (send: Send) => BackupSchema.parse((await send({ action: 'backup' })).data);
const sortRows = (rows: unknown[]) => rows.map((r) => JSON.stringify(r)).sort();

function compare(source: Snapshot, target: Snapshot) {
  if (target.frozen !== true) throw Error('目标端尚未停写');
  for (const table of ['grants', 'bindings', 'frames', 'profiles', 'applications'] as const) {
    if (!isDeepStrictEqual(sortRows(source[table] ?? []), sortRows(target[table] ?? []))) throw Error(table + ' 数据不一致');
  }
  const now = Date.now();
  const live = (data: Snapshot) => sortRows((data.claims ?? []).filter((r) => r.expires >= now));
  if (!isDeepStrictEqual(live(source), live(target))) throw Error('未过期认领码不一致');
  const nonces = new Set(sortRows(target.requests ?? []));
  if (sortRows((source.requests ?? []).filter((r) => r.expires >= now)).some((r) => !nonces.has(r)))
    throw Error('防重放记录不一致');
  const old = new Set(source.events.map((e) => e.id));
  const added = target.events.filter((e) => !old.has(e.id));
  if (added.length !== 1 || added[0]?.event !== 'restore' ||
      !isDeepStrictEqual(sortRows(source.events), sortRows(target.events.filter((e) => old.has(e.id))))) {
    throw Error('审计事件不一致');
  }
  console.log('已核对全部资格、设备、帧号、资料、申请、认领码和审计记录', {
    grants: source.grants.length, bindings: source.bindings.length, frames: source.frames.length, events: source.events.length,
  });
}

async function main() {
  const [stage, mode, port] = z.tuple([
    Stage, z.enum(['rehearse', 'transfer', 'verify']), z.coerce.number().int().min(1024).max(65535),
  ]).parse(process.argv.slice(2));
  const home = stageHome(stage);
  const source = signedClient(stage);
  const target = signedClient(stage, home, port);
  const before = await snapshot(target);
  if (mode === 'verify') {
    const current = await snapshot(source);
    if (!current.frozen) throw Error('原台账尚未停写');
    // 核对快照的请求本身也会写入新的防重放标记；只比较迁移时的标记。
    return compare({ ...current, requests: [] }, before);
  }
  if (before.events.length || before.grants.length || before.applications?.length) throw Error('目标库非空，拒绝覆盖');
  const probe = await snapshot(source);
  if (!probe.grants.length) throw Error('源库中没有资格');
  if (mode === 'transfer') {
    if (probe.frozen === undefined) throw Error('原服务需先升级以支持停写');
    await source({ action: 'freeze' });
    console.log('原库已停写。核对并切换后仅解冻目标；若取消，先确认目标始终停写。');
  }
  const data = mode === 'transfer' ? await snapshot(source) : probe;
  if (mode === 'transfer' && !data.frozen) throw Error('无法确认源库停写状态');
  const file = join(home, 'backup-' + Date.now() + '.json');
  writeFileSync(file, JSON.stringify(data), { flag: 'wx', mode: 0o600 });
  console.log('已保存迁移前快照', file);
  await target({ action: 'restore', data: { ...data, frozen: true } });
  const after = await snapshot(target);
  compare(data, after);
  if (mode === 'transfer') compare({ ...await snapshot(source), requests: data.requests ?? [] }, after);
}

main().catch((err) => {
  console.error(err instanceof z.ZodError ? '参数或服务响应不符合预期' : err instanceof Error ? err.message : '迁移失败');
  process.exitCode = 1;
});
