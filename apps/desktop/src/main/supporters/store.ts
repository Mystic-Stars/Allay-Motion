import { open, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { ActivationTextSchema, type DeviceReply, type LocalActivationReply, type SupporterState } from '../../shared/supporters';
import { writeJsonAtomic } from '../settings-store';
import type { SupporterDevice } from './device';
import { verifyActivation } from './verify';

const FileSchema = z.strictObject({
  formatVersion: z.literal(1),
  grants: z
    .array(z.strictObject({ grantId: z.uuidv4(), code: ActivationTextSchema }))
    .max(8)
    .refine((rows) => new Set(rows.map((r) => r.grantId)).size === rows.length),
});
type Records = z.infer<typeof FileSchema>['grants'];
type Problem = NonNullable<SupporterState['problem']>;

export class SupporterStore {
  private readonly file: string;
  private queue: Promise<unknown> = Promise.resolve();
  private active = false;

  constructor(
    private readonly dir: string,
    private readonly device: SupporterDevice,
    private readonly onActive: (value: boolean) => void,
    private readonly verify: typeof verifyActivation = verifyActivation,
  ) {
    this.file = join(dir, 'supporters.json');
  }

  get hasSupporter() {
    return this.active;
  }

  private serial<T>(run: () => Promise<T>) {
    const task = this.queue.then(run, run);
    this.queue = task.catch(() => undefined);
    return task;
  }

  private async read(): Promise<Records | 'read-failed' | 'damaged'> {
    try {
      const fh = await open(this.file, 'r');
      try {
        const stat = await fh.stat();
        if (!stat.isFile() || stat.size > 65536) return 'damaged';
        const raw = await fh.readFile('utf8');
        try {
          return FileSchema.parse(JSON.parse(raw)).grants;
        } catch {
          return 'damaged';
        }
      } finally {
        await fh.close();
      }
    } catch (e) {
      return (e as NodeJS.ErrnoException).code === 'ENOENT' ? [] : 'read-failed';
    }
  }

  private display(rows: Records, deviceId: string, problem?: Problem): SupporterState {
    const grants: SupporterState['grants'] = [];
    for (const row of rows) {
      const result = this.verify(row.code, deviceId);
      if (!result.ok) {
        problem ??= result.reason;
        continue;
      }
      const { grantId, roles, frame } = result.payload;
      if (row.grantId !== grantId) {
        problem ??= 'damaged';
        continue;
      }
      grants.push({ grantId, roles, ...(frame !== undefined && { frame }) });
    }
    if (this.active !== grants.length > 0) {
      this.active = grants.length > 0;
      this.onActive(this.active);
    }
    return { available: true, grants, ...(problem && { problem }) };
  }

  get() {
    return this.serial(async () => {
      const rows = await this.read();
      if (typeof rows === 'string') return this.display([], '', rows);
      if (!rows.length) return this.display([], '');
      const local = await this.device.read();
      return local.ok ? this.display(rows, local.deviceId) : this.display([], '', local.reason);
    });
  }

  deviceCode(): Promise<DeviceReply> {
    return this.serial(async () => {
      const local = await this.device.read('create-if-new');
      return local.ok ? { ok: true, code: local.code } : local;
    });
  }

  activate(code: string) {
    return this.change({ code });
  }
  removeLocal(grantId: string) {
    return this.change({ grantId });
  }

  private change(action: { code: string } | { grantId: string }): Promise<LocalActivationReply> {
    return this.serial(async () => {
      const rows = await this.read();
      if (typeof rows === 'string') return { ok: false, state: this.display([], '', rows) };
      const local = await this.device.read();
      if (!local.ok) return { ok: false, state: this.display([], '', local.reason) };
      const fail = (reason: Problem) => ({ ok: false, state: this.display(rows, local.deviceId, reason) });
      let next: Records;
      if ('code' in action) {
        const result = this.verify(action.code, local.deviceId);
        if (!result.ok) return fail(result.reason);
        const { grantId } = result.payload;
        next = rows.filter((r) => r.grantId !== grantId);
        if (next.length >= 8) return fail('too-many');
        next.push({ grantId, code: action.code });
      } else {
        next = rows.filter((r) => r.grantId !== action.grantId);
      }
      try {
        await writeJsonAtomic(this.file, FileSchema.parse({ formatVersion: 1, grants: next }), { durable: true });
      } catch {
        return fail('write-failed');
      }
      return { ok: true, state: this.display(next, local.deviceId) };
    });
  }

  /** 仅在用户明确确认且身份确已损坏时归档。临时锁定不能走这条路径。 */
  recover() {
    return this.serial(async () => {
      const rows = await this.read();
      const local = await this.device.read();
      const lost = !local.ok && (local.reason === 'missing-identity' || local.reason === 'damaged');
      if (!lost && rows !== 'damaged') return this.display([], '', 'unavailable');
      const suffix = '.bad-' + Date.now();
      try {
        for (const file of [this.file, ...(lost ? [join(this.dir, 'supporter-device.json')] : [])]) {
          try {
            await rename(file, file + suffix);
          } catch (e) {
            if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
          }
        }
        return this.display([], '');
      } catch {
        return this.display([], '', 'write-failed');
      }
    });
  }
}
