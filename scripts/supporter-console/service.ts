import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { claimDigest } from '../../apps/activation/src/admin';
import { BackupSchema } from '../../apps/activation/src/admin-schema';
import { EntitlementSchema, parseDeviceCode } from '../../apps/desktop/src/shared/supporters';
import { AdminError, signedClient, stageHome, stageOrigin, type Stage } from './client';
import { batches, issue, reset, savePrivate } from './local-files';
import { Receipt, Snapshot, type Operation, type Grant } from './protocol';

function dashboard(stage: Stage, home: string, data: z.infer<typeof BackupSchema>) {
  const names = new Map(data.profiles?.map((p) => [p.grantId, p.name]));
  const issued = new Map(data.events.filter((e) => e.event === 'issue').map((e) => [e.grantId, e.at]));
  const bindings = new Map<string, Grant['bindings']>();
  for (const b of data.bindings) {
    const list = bindings.get(b.grantId) ?? [];
    list.push({ slot: b.slot, bindingId: b.id, suffix: b.device.slice(-4) });
    bindings.set(b.grantId, list);
  }
  // 逐项挑字段，不能把快照中的资格摘要、设备摘要、认领凭据和申请摘要带回页面。
  return Snapshot.parse({
    stage,
    home,
    origin: stageOrigin(stage),
    at: Date.now(),
    batches: batches(home),
    frozen: Boolean(data.frozen),
    grants: data.grants
      .map((g) => ({
        id: g.id,
        active: Boolean(g.active),
        entitlement: EntitlementSchema.parse(JSON.parse(g.entitlement)),
        bindings: (bindings.get(g.id) ?? []).sort((a, b) => a.slot - b.slot),
        name: names.get(g.id) ?? null,
        issued: issued.get(g.id) ?? null,
      }))
      .sort((a, b) => (b.issued ?? 0) - (a.issued ?? 0)),
    events: data.events.sort((a, b) => b.at - a.at),
    applications: (data.applications ?? [])
      .map(({ id, grantId, platform, profileUrl, videoUrl, state, note, at }) => ({
        id,
        grantId,
        platform,
        profileUrl,
        videoUrl,
        state,
        note,
        at,
      }))
      .sort((a, b) => b.at - a.at),
  });
}

export function management(stage: Stage, home = stageHome(stage), send = signedClient(stage, home)) {
  const backup = async () => BackupSchema.parse((await send({ action: 'backup' })).data);
  return async (op: Operation) => {
    switch (op.action) {
      case 'snapshot':
        return dashboard(stage, home, await backup());
      case 'lookup': {
        const row = (await backup()).grants.find((g) => g.digest === op.digest);
        if (!row) throw new AdminError('not_found');
        return Receipt.parse({ status: 'ok', grantId: row.id });
      }
      case 'issue':
      case 'retry':
        return Receipt.parse({ status: 'ok', file: await issue(home, send, op) });
      case 'reset':
        return Receipt.parse({ status: 'ok', file: await reset(home, send, op.grantId) });
      case 'backup': {
        const data = await backup();
        const file = savePrivate(home, 'backup-' + Date.now() + '-' + randomUUID() + '.json', JSON.stringify(data) + '\n');
        return Receipt.parse({ status: 'ok', file });
      }
      case 'claim': {
        const { status, grantId } = await send({ action: 'claim', frame: op.frame, proof: await claimDigest(op.code) });
        return Receipt.parse({ status, grantId });
      }
      case 'replace':
        if (!(await parseDeviceCode(op.deviceCode))) throw new AdminError('invalid_device');
        return Receipt.parse({ status: (await send(op)).status });
      case 'review':
      case 'hide':
      case 'creator':
      case 'pause':
      case 'resume': {
        const { status, grantId } = await send(op);
        return Receipt.parse({ status, grantId });
      }
    }
  };
}
