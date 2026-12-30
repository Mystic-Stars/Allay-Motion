// 编辑器的崩溃恢复。每份草稿是同一个原子文件：小标题、版本化 JSON、紧随其后的像素/格子数组。
// 256³ 的画布不展开成 JSON 数字，启动时也只读每份的标题。文件名只来自主进程生成的 UUID。
import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, open, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { DraftIdSchema, DraftInfoSchema, draftSlot, EDITOR_DRAFT_DAYS, StoredEditorDraftSchema, MAX_EDITOR_DRAFTS, type DraftInfo, type DraftSlot, type StoredEditorDraft } from '../shared/editor-drafts';
import { errorCode, replaceByRename } from './atomic-write';
import type { Logger } from './logger';

const TTL = EDITOR_DRAFT_DAYS * 86_400_000;
const MAX_HEADER = 4096;
const MAX_JSON = 32 * 1024 * 1024;
const MAX_FILE = 192 * 1024 * 1024;
const MAX_TOTAL = 512 * 1024 * 1024;
const Header = z.strictObject({
  formatVersion: z.literal(1),
  info: DraftInfoSchema,
  jsonLength: z.int().positive().max(MAX_JSON),
  checksum: z.string().regex(/^[a-f0-9]{64}$/),
});
const Segment = z.strictObject({ width: z.union([z.literal(1), z.literal(2), z.literal(4)]), bytes: z.int().positive().max(MAX_FILE) });
type Slot = DraftSlot | 'component';
const nameOf = (draft: StoredEditorDraft) => draft.kind === 'structure' ? draft.data.name : draft.name;
const digest = (parts: Uint8Array[]) => {
  const hash = createHash('sha256');
  for (const part of parts) hash.update(part);
  return hash.digest('hex');
};

/** 保留每个视图自己的 byteOffset/byteLength，包括截取的缓冲区。 */
function encode(draft: StoredEditorDraft, info: DraftInfo): Uint8Array[] {
  const arrays: Uint8Array[] = [];
  const json = Buffer.from(JSON.stringify(draft, (_key, value: unknown) => {
    if (!(value instanceof Uint8Array || value instanceof Uint16Array || value instanceof Uint32Array)) return value;
    arrays.push(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
    return { width: value.BYTES_PER_ELEMENT, bytes: value.byteLength };
  }));
  if (json.length > MAX_JSON) throw new Error('metadata limit');
  const header = Buffer.from(JSON.stringify({ formatVersion: 1, info, jsonLength: json.length, checksum: digest([json, ...arrays]) }));
  if (header.length > MAX_HEADER) throw new Error('header limit');
  const length = Buffer.alloc(4);
  length.writeUInt32LE(header.length);
  return [length, header, json, ...arrays];
}

function decode(data: Buffer, header: z.infer<typeof Header>): StoredEditorDraft {
  if (data.length < header.jsonLength || digest([data]) !== header.checksum) throw new Error('bad checksum');
  let start = header.jsonLength;
  const raw: unknown = JSON.parse(data.toString('utf8', 0, start), (key, v: unknown) => {
    if (!['blocks', 'order', 'pixels', 'model', 'cells'].includes(key) || v === null || typeof v !== 'object' || !('bytes' in v)) return v;
    const { width, bytes } = Segment.parse(v);
    if (bytes % width || start + bytes > data.length) throw new Error('bad array size');
    // 复制出独立且对齐的缓冲区，不能把整个文件的底层 buffer 一起传给页面。
    const value = new Uint8Array(data.subarray(start, start + bytes));
    start += bytes;
    return width === 1 ? value : width === 2 ? new Uint16Array(value.buffer) : new Uint32Array(value.buffer);
  });
  const draft = StoredEditorDraftSchema.parse(raw);
  if (start !== data.length || header.info.kind !== draft.kind || header.info.name !== nameOf(draft)) throw new Error('inconsistent draft');
  return draft;
}

/** 读标题有固定的内存上限。恢复时再从同一文件句柄读取正文、校验长度和内容。 */
async function readFileParts(path: string, id: string, full: boolean): Promise<{ info: DraftInfo; draft?: StoredEditorDraft }> {
  if (!(await lstat(path)).isFile()) throw new Error('not a file');
  const file = await open(path, 'r');
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size < 5 || stat.size > MAX_FILE) throw new Error('invalid size');
    const read = async (size: number) => {
      const buffer = Buffer.allocUnsafe(size);
      let at = 0;
      while (at < size) {
        const { bytesRead } = await file.read(buffer, at, size - at, null);
        if (!bytesRead) throw new Error('truncated');
        at += bytesRead;
      }
      return buffer;
    };
    const size = (await read(4)).readUInt32LE();
    if (!size || size > MAX_HEADER) throw new Error('bad header');
    const header = Header.parse(JSON.parse((await read(size)).toString('utf8')));
    const { info } = header;
    if (info.id !== id || Date.parse(info.expiresAt) - Date.parse(info.savedAt) !== TTL) throw new Error('bad identity');
    if (!full) return { info };
    return { info, draft: decode(await read(stat.size - 4 - size), header) };
  } finally {
    await file.close();
  }
}

export class EditorDraftStore {
  private readonly dir: string;
  private readonly active = new Map<Slot, string>();
  private queue: Promise<unknown> = Promise.resolve();
  private closed = false;

  constructor(root: string, private readonly log: Logger, private readonly now = Date.now) {
    this.dir = join(root, 'editor-drafts');
  }

  private serial<T>(action: () => Promise<T>): Promise<T> {
    const run = this.queue.then(action, action);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private path(id: string): string {
    return join(this.dir, DraftIdSchema.parse(id) + '.draft');
  }

  private async files(): Promise<string[]> {
    return readdir(this.dir).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
  }

  private inUse(id: string): boolean {
    return this.active.get('structure') === id || this.active.get('paint') === id || this.active.get('component') === id;
  }

  /** 重新载入页面时，上一页未清理的文件与崩溃遗留文件一样等待选择。 */
  rotate(): Promise<void> {
    return this.serial(async () => {
      this.active.clear();
      for (const name of await this.files()) {
        if (name.endsWith('.tmp') && DraftIdSchema.safeParse(name.slice(0, -4)).success) await rm(join(this.dir, name), { force: true });
      }
    }).catch((error: unknown) => this.log.warn('drafts', 'cleanup failed', { error: errorCode(error) }));
  }

  /** 不自动挤掉还在期限内的草稿。损坏的文件仍可由用户明确丢弃。 */
  private async scan(): Promise<{ info: DraftInfo; bytes: number }[]> {
    const entries: { info: DraftInfo; bytes: number }[] = [];
    for (const name of await this.files()) {
      const id = name.slice(0, -6);
      if (!name.endsWith('.draft') || !DraftIdSchema.safeParse(id).success) continue;
      const path = this.path(id);
      const stat = await lstat(path);
      if (!stat.isFile()) continue;
      let info: DraftInfo;
      try {
        info = (await readFileParts(path, id, false)).info;
      } catch {
        info = { id, kind: 'unreadable', name: '—', savedAt: stat.mtime.toISOString(), expiresAt: new Date(stat.mtimeMs + TTL).toISOString() };
      }
      if (!this.inUse(id) && (Date.parse(info.expiresAt) <= this.now() || stat.mtimeMs + TTL <= this.now())) {
        await rm(path, { force: true });
        continue;
      }
      entries.push({ info, bytes: stat.size });
    }
    return entries;
  }

  list(): Promise<DraftInfo[]> {
    return this.serial(async () => (await this.scan()).map((entry) => entry.info).filter((entry) => !this.inUse(entry.id))
      .sort((a, b) => b.savedAt.localeCompare(a.savedAt)).slice(0, MAX_EDITOR_DRAFTS));
  }

  read(id: string): Promise<StoredEditorDraft | null> {
    return this.serial(async () => {
      if (this.inUse(id)) return null;
      try {
        const { info, draft } = await readFileParts(this.path(id), id, true);
        return Date.parse(info.expiresAt) > this.now() ? draft ?? null : null;
      } catch (error) {
        this.log.warn('drafts', 'read failed', { error: errorCode(error) });
        return null;
      }
    });
  }

  /** 只有在编辑器已经成功载入、且没有其它编辑会话时才接管该副本，不需要先删后写。 */
  resume(id: string): Promise<boolean> {
    return this.serial(async () => {
      if (this.closed || this.inUse(id)) return false;
      const { info } = await readFileParts(this.path(id), id, false);
      if (info.kind === 'unreadable' || info.kind === 'component' || Date.parse(info.expiresAt) <= this.now() || this.active.has(draftSlot(info.kind))) return false;
      this.active.set(draftSlot(info.kind), id);
      return true;
    });
  }

  write(draft: StoredEditorDraft): Promise<DraftInfo | null> {
    return this.serial(async () => {
      if (this.closed) return null;
      const slot = draft.kind === 'component' ? 'component' : draftSlot(draft.kind);
      const id = this.active.get(slot) ?? randomUUID();
      const now = this.now();
      const info: DraftInfo = { id, name: nameOf(draft), kind: draft.kind, savedAt: new Date(now).toISOString(), expiresAt: new Date(now + TTL).toISOString() };
      const parts = encode(draft, info);
      const bytes = parts.reduce((n, part) => n + part.byteLength, 0);
      const others = (await this.scan()).filter((entry) => entry.info.id !== id);
      if (bytes > MAX_FILE || others.length >= MAX_EDITOR_DRAFTS || others.reduce((n, entry) => n + entry.bytes, bytes) > MAX_TOTAL) throw new Error('draft quota');
      await mkdir(this.dir, { recursive: true });
      const temp = join(this.dir, randomUUID() + '.tmp');
      const file = await open(temp, 'wx', 0o600);
      try {
        try {
          for (const part of parts) await file.writeFile(part);
          await file.sync();
        } finally {
          await file.close();
        }
        await replaceByRename(temp, this.path(id));
        this.active.set(slot, id);
        return info;
      } finally {
        await rm(temp, { force: true });
      }
    }).catch((error: unknown) => {
      this.log.warn('drafts', 'write failed', { error: errorCode(error) });
      return null;
    });
  }

  /** 正常保存、明确放弃和正常关闭只清当前会话，不影响还没答复的副本。 */
  private async removeActive(slot: Slot): Promise<void> {
    const id = this.active.get(slot);
    if (!id) return;
    await rm(this.path(id), { force: true });
    this.active.delete(slot);
  }

  clear(slot: DraftSlot): Promise<void> {
    return this.serial(() => this.removeActive(slot));
  }

  /** 组件视图可能独自崩溃，此时副本马上在当前窗口可见。 */
  endComponent(keep: boolean): Promise<void> {
    return this.serial(async () => {
      if (keep) this.active.delete('component');
      else await this.removeActive('component');
    });
  }

  discard(id: string): Promise<boolean> {
    return this.serial(async () => {
      if (this.inUse(id)) return false;
      await rm(this.path(id), { force: true });
      return true;
    });
  }

  close(keep: boolean): Promise<void> {
    return this.serial(async () => {
      this.closed = true;
      if (!keep) await Promise.all([this.removeActive('structure'), this.removeActive('paint'), this.removeActive('component')]);
    });
  }
}
