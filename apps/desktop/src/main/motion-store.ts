// 个人动作库的存取（docs/animation-editor.md 6.22.1）：userData/motions/<编号>.allaymotion，每个动作一个 JSON 文件。
// 写入先写临时文件再改名；读进来的一律按 MotionFileSchema 校验，坏的文件跳过并记日志，不删。
import { randomBytes } from 'node:crypto';
import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { MAX_MOTION_BYTES, MAX_MOTION_FILE_BYTES, MAX_MOTIONS, MOTION_EXT, MotionFileSchema, MotionIdSchema, type ImportMotionsResult, type Motion, type MotionEntry, type MotionPatch, type SaveMotion, type SaveMotionResult } from '../shared/motions';
import type { Logger } from './logger';
import { readBounded } from './resources/png-file';
import { jsonText, writeJsonAtomic } from './settings-store';
import { MOTION_PACK_LIMIT, MotionPackSchema, type ExportMotionPackResult, type ImportMotionPackResult, type MotionPack } from '../shared/motion-pack';

/** 编排包不进入动作库，导入后先预览目标，再由界面决定是否提交。 */
export async function readMotionPack(path: string): Promise<ImportMotionPackResult> {
  const bytes = await readBounded(path, MOTION_PACK_LIMIT).catch(() => undefined);
  if (bytes === undefined) return { ok: false, error: 'unreadable' };
  if (!bytes) return { ok: false, error: 'too-large' };
  try {
    const parsed = MotionPackSchema.safeParse(JSON.parse(bytes.toString('utf8')));
    if (parsed.success) return { ok: true, pack: parsed.data };
  } catch {
    return { ok: false, error: 'invalid' };
  }
  return { ok: false, error: 'invalid' };
}

export async function writeMotionPack(path: string, pack: MotionPack): Promise<ExportMotionPackResult> {
  try {
    const checked = MotionPackSchema.parse(pack);
    if (Buffer.byteLength(jsonText(checked)) > MOTION_PACK_LIMIT) return { ok: false, error: 'too-large' };
    await writeJsonAtomic(path, checked);
    return { ok: true };
  } catch {
    return { ok: false, error: 'write-failed' };
  }
}

const fileOf = (motions: readonly Motion[], client?: true) => ({ kind: 'allay-motions', formatVersion: 1, motions, ...(client && { client }) });
/** 除了名字、分类和时间，动作本身一样 */
const sameMotion = (a: Motion, b: Motion) => a.name === b.name && JSON.stringify([a.length, a.tracks, a.bones, a.contacts]) === JSON.stringify([b.length, b.tracks, b.bones, b.contacts]);

export class MotionStore {
  private readonly dir: string;
  private queue: Promise<unknown> = Promise.resolve();
  private known: Map<string, MotionEntry> | null = null;

  constructor(userData: string, private readonly log: Logger, private readonly now: () => Date = () => new Date()) {
    this.dir = join(userData, 'motions');
  }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private file(id: string): string {
    return join(this.dir, `${MotionIdSchema.parse(id)}.${MOTION_EXT}`);
  }

  private async entries(): Promise<Map<string, MotionEntry>> {
    if (this.known) return this.known;
    const names = await readdir(this.dir).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return [] as string[];
      throw error;
    });
    const out = new Map<string, MotionEntry>();
    for (const name of names.sort()) {
      const id = name.endsWith(`.${MOTION_EXT}`) ? name.slice(0, -MOTION_EXT.length - 1) : '';
      if (!MotionIdSchema.safeParse(id).success || out.size >= MAX_MOTIONS) continue;
      const found = await this.parse(this.file(id), MAX_MOTION_BYTES);
      const motion = 'motions' in found ? found.motions[0] : undefined;
      if (motion) out.set(id, { id, ...motion, ...('client' in found && found.client && { client: found.client }) });
      else this.log.warn('motions', 'skipped unreadable motion', { name });
    }
    this.known = out;
    return out;
  }

  /** 新存的在前 */
  list(): Promise<MotionEntry[]> {
    return this.serial(async () => [...(await this.entries()).values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id)));
  }

  save({ client, ...motion }: SaveMotion): Promise<SaveMotionResult> {
    return this.serial(async (): Promise<SaveMotionResult> => {
      if ((await this.entries()).size >= MAX_MOTIONS) return { ok: false, error: 'library-full' };
      return this.write(randomBytes(16).toString('hex'), { ...motion, createdAt: this.now().toISOString() }, client);
    });
  }

  /** 改名、改分类；不在库里时为 null */
  update(id: string, patch: MotionPatch): Promise<SaveMotionResult | null> {
    return this.serial(async () => {
      const old = (await this.entries()).get(id);
      if (!old) return null;
      const { id: _id, client, ...motion } = old;
      return this.write(id, { ...motion, ...patch }, client);
    });
  }

  remove(id: string): Promise<boolean> {
    return this.serial(async () => {
      const all = await this.entries();
      if (!all.has(id)) return false;
      await rm(this.file(id), { force: true });
      all.delete(id);
      return true;
    });
  }

  importFile(path: string): Promise<ImportMotionsResult> {
    return this.serial(async (): Promise<ImportMotionsResult> => {
      const found = await this.parse(path, MAX_MOTION_FILE_BYTES);
      if ('error' in found) return { ok: false, error: found.error };
      const all = await this.entries();
      const fresh = found.motions.filter((m, i) => ![...all.values(), ...found.motions.slice(0, i)].some((k) => sameMotion(k, m)));
      if (all.size + fresh.length > MAX_MOTIONS) return { ok: false, error: 'library-full' };
      for (const motion of fresh) {
        const done = await this.write(randomBytes(16).toString('hex'), motion);
        if (!done.ok) return done;
      }
      return { ok: true, added: fresh.length, skipped: found.motions.length - fresh.length };
    });
  }

  /** 导出文件的内容；有一个不在库里就是 null */
  contents(ids: readonly string[]): Promise<string | null> {
    return this.serial(async () => {
      const all = await this.entries();
      const motions = [...new Set(ids)].map((id) => all.get(id));
      if (!motions.every((m) => m !== undefined)) return null;
      return `${JSON.stringify(fileOf(motions.map(({ id: _id, client: _client, ...m }) => m)), null, 2)}\n`;
    });
  }

  private async write(id: string, motion: Motion, client?: true): Promise<SaveMotionResult> {
    const file = fileOf([motion], client);
    if (Buffer.byteLength(jsonText(file)) > MAX_MOTION_BYTES) return { ok: false, error: 'too-large' };
    try {
      await writeJsonAtomic(this.file(id), file);
    } catch (error) {
      this.log.warn('motions', 'could not write motion', { error: String(error) });
      return { ok: false, error: 'write-failed' };
    }
    const entry: MotionEntry = { id, ...motion, ...(client && { client }) };
    this.known?.set(id, entry);
    return { ok: true, motion: entry };
  }

  private async parse(path: string, max: number): Promise<{ motions: Motion[]; client?: true | undefined } | { error: 'unreadable' | 'too-large' | 'invalid' }> {
    let bytes: Buffer | null;
    try {
      bytes = await readBounded(path, max);
    } catch {
      return { error: 'unreadable' };
    }
    if (!bytes) return { error: 'too-large' };
    try {
      const parsed = MotionFileSchema.safeParse(JSON.parse(bytes.toString('utf8')));
      return parsed.success ? { motions: parsed.data.motions, client: parsed.data.client } : { error: 'invalid' };
    } catch {
      return { error: 'invalid' };
    }
  }
}
