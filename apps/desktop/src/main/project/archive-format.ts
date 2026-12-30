// 工程包是无压缩的顺序文件。固定包头（魔数、清单字节数、清单 SHA-256）之后是 UTF-8 清单和逐项原始字节。
// 没有路径、偏移量、链接或解压器。每次读取最多 1 MiB，不在内存里拼接整段视频。
import { createHash, randomUUID } from 'node:crypto';
import { open, rm, type FileHandle } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { MAX_MODEL_BYTES, MAX_STRUCTURE_FILE_BYTES, StructureInventorySchema } from '@allay/assets';
import { z } from 'zod';
import { ArchiveHashSchema, ArchiveKindSchema, ArchiveLockSchema, ArchiveNameSchema, ArchiveStackSchema,
  MAX_ARCHIVE_BYTES, MAX_ARCHIVE_MEDIA, type ArchiveError } from '../../shared/project-archive';
import { MAX_PROJECT_BYTES, ProjectDataSchema } from '../../shared/project';
import { MAX_SKIN_BYTES } from '../../shared/skins';
import { MAX_SOUND_FILE_BYTES } from '../../shared/sound-file';
import { MAX_VIDEO_BYTES } from '../../shared/videos';
import { MAX_USER_FONT_BYTES } from '../resources/fonts';
import { replaceByRename } from '../atomic-write';

const MAGIC = Buffer.from('AM-PACK\n');
const HEADER_SIZE = MAGIC.length + 4 + 32;
const MAX_MANIFEST = MAX_PROJECT_BYTES + 8 * 1024 ** 2;
// ASSETS_PROVENANCE 的单文件内置例外不能转成可再分发授权。也要防止通过用户库再导入同一张图。
export const VANILLA_SKIN_HASH = '06628f9cef88520da742ab280a01677ce17c99717f964ed89ed791673121094c';
const FILE_KINDS = {
  image: ['png', 'jpg', 'webp'], skin: ['png'], model: ['bbmodel'], video: ['mov', 'mkv'],
  structure: ['nbt', 'schem', 'litematic'], font: ['ttf', 'otf', 'bdf', 'woff', 'woff2'], sound: ['ogg', 'wav'],
} as const;
export const FILE_LIMITS = {
  image: 64 * 1024 ** 2, skin: MAX_SKIN_BYTES, model: MAX_MODEL_BYTES, video: MAX_VIDEO_BYTES,
  structure: MAX_STRUCTURE_FILE_BYTES, font: MAX_USER_FONT_BYTES, sound: MAX_SOUND_FILE_BYTES,
} as const;
export class ArchiveFailure extends Error {
  constructor(readonly code: ArchiveError, options?: ErrorOptions) { super(code, options); }
}
export const sha256 = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex');

const EntrySchema = z.strictObject({
  kind: ArchiveKindSchema, id: z.string().min(1).max(1024), name: ArchiveNameSchema,
  hash: ArchiveHashSchema.nullable(), bytes: z.int().min(0).max(MAX_VIDEO_BYTES), format: z.string().max(12).nullable(),
  included: z.boolean(), inventory: StructureInventorySchema.optional(),
});
export type ArchiveEntry = z.infer<typeof EntrySchema>;
export const ManifestSchema = z.strictObject({
  formatVersion: z.literal(1), appVersion: z.string().min(1).max(64),
  data: ProjectDataSchema, templates: z.array(ArchiveLockSchema).max(512), stack: z.array(ArchiveStackSchema).max(256),
  media: z.array(EntrySchema).max(MAX_ARCHIVE_MEDIA),
});
export type ArchiveManifest = z.infer<typeof ManifestSchema>;
export type ArchiveSource = { path: string } | { bytes: Uint8Array };

export function canBundle({ kind, id }: Pick<ArchiveEntry, 'kind' | 'id'>): boolean {
  switch (kind) {
    case 'structure':
    case 'font': return /^user:[0-9a-f]{32}$/.test(id);
    case 'sound': return /^allay_user:imported\.[a-z0-9_]{1,64}$/.test(id);
    case 'image': return id.startsWith('file:') && z.uuid().safeParse(id.slice(5)).success;
    case 'skin':
    case 'model':
    case 'video': return ArchiveHashSchema.safeParse(id).success;
    default: return false;
  }
}

function checkedSize(manifest: ArchiveManifest, size: number): number {
  if (size > MAX_MANIFEST || Buffer.byteLength(JSON.stringify(manifest.data)) > MAX_PROJECT_BYTES) throw new ArchiveFailure('too-large');
  let total = HEADER_SIZE + size;
  const keys = new Set<string>();
  for (const e of manifest.media) {
    const key = [e.kind, e.id].join('\0');
    if (keys.has(key) || (e.inventory && (e.kind !== 'structure' || !e.included))) throw new ArchiveFailure('invalid');
    keys.add(key);
    if (e.included && (!canBundle(e) || e.hash === VANILLA_SKIN_HASH)) throw new ArchiveFailure('denied');
    if (e.format !== null || e.included || e.bytes !== 0) {
      if (!canBundle(e) || !e.hash || !e.format || !e.bytes) throw new ArchiveFailure('invalid');
      const kind = e.kind as keyof typeof FILE_KINDS;
      if (!(FILE_KINDS[kind] as readonly string[]).includes(e.format) || e.bytes > FILE_LIMITS[kind]) throw new ArchiveFailure('invalid');
      if ((kind === 'skin' || kind === 'video') && e.hash !== e.id) throw new ArchiveFailure('corrupt');
      if ((kind === 'structure' || kind === 'font') && e.hash.slice(0, 32) !== e.id.slice(5)) throw new ArchiveFailure('corrupt');
    }
    if (e.included) total += e.bytes;
    if (total > MAX_ARCHIVE_BYTES) throw new ArchiveFailure('too-large');
  }
  return total;
}

async function writeAll(out: FileHandle, bytes: Uint8Array): Promise<void> {
  for (let n = 0; n < bytes.length;) {
    const { bytesWritten } = await out.write(bytes, n, bytes.length - n);
    if (!bytesWritten) throw new ArchiveFailure('write');
    n += bytesWritten;
  }
}

// 先限深度和节点数量，再由 JSON 和 zod 检查语法和字段。防止很小的恶意清单摊成数百万层的递归对象。
function budgetJson(bytes: Buffer): void {
  let quoted = false;
  let depth = 0;
  let nodes = 0;
  for (let i = 0; i < bytes.length; i++) {
    const c = bytes[i];
    if (quoted && c === 92) i++;
    else if (c === 34) quoted = !quoted;
    else if (!quoted) {
      if (c === 91 || c === 123) {
        depth++;
        nodes++;
      } else if (c === 93 || c === 125) depth--;
      else if (c === 44) nodes++;
      if (depth > 128 || nodes > 2_000_000) throw new ArchiveFailure('too-large');
    }
  }
}

async function readAll(file: FileHandle, offset: number, length: number): Promise<Buffer> {
  const bytes = Buffer.allocUnsafe(length);
  for (let n = 0; n < length;) {
    const { bytesRead } = await file.read(bytes, n, length - n, offset + n);
    if (!bytesRead) throw new ArchiveFailure('corrupt');
    n += bytesRead;
  }
  return bytes;
}

/** 在同一个文件句柄上按清单长度读取，复制途中再次校验内容。 */
async function transfer(file: FileHandle, offset: number, length: number, output?: FileHandle): Promise<string> {
  const hash = createHash('sha256');
  for (let i = 0; i < length;) {
    const chunk = await readAll(file, offset + i, Math.min(length - i, 1024 ** 2));
    if (output) await writeAll(output, chunk);
    hash.update(chunk);
    i += chunk.length;
  }
  return hash.digest('hex');
}

export async function inspectSource(source: ArchiveSource, limit: number, output?: FileHandle): Promise<{ hash: string; bytes: number }> {
  if ('bytes' in source) {
    if (!source.bytes.length || source.bytes.length > limit) throw new ArchiveFailure('changed');
    if (output) await writeAll(output, source.bytes);
    return { hash: sha256(source.bytes), bytes: source.bytes.length };
  }
  const file = await open(source.path, 'r');
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size === 0 || info.size > limit) throw new ArchiveFailure('changed');
    return { hash: await transfer(file, 0, info.size, output), bytes: info.size };
  } finally { await file.close(); }
}

/** 所有媒体重新核对通过才替换目标，原文件在任何写入错误时都保留。 */
export async function writeArchive(path: string, manifest: ArchiveManifest, resolve: (index: number) => Promise<ArchiveSource>): Promise<void> {
  const checked = ManifestSchema.parse(manifest);
  const text = Buffer.from(JSON.stringify(checked));
  const total = checkedSize(checked, text.length);
  budgetJson(text);
  const header = Buffer.alloc(HEADER_SIZE);
  MAGIC.copy(header);
  header.writeUInt32LE(text.length, MAGIC.length);
  header.write(sha256(text), MAGIC.length + 4, 'hex');
  const tmp = join(dirname(path), '.' + randomUUID() + '.part');
  const dest = await open(tmp, 'wx');
  try {
    try {
      await writeAll(dest, header);
      await writeAll(dest, text);
      for (const [index, item] of checked.media.entries()) {
        if (!item.included) continue;
        const source = await resolve(index);
        const current = await inspectSource(source, item.bytes, dest);
        if (current.hash !== item.hash || current.bytes !== item.bytes) throw new ArchiveFailure('changed');
      }
      if ((await dest.stat()).size !== total) throw new ArchiveFailure('write');
      await dest.sync();
    } finally { await dest.close(); }
    await replaceByRename(tmp, path);
  } finally { await rm(tmp, { force: true }).catch(() => undefined); }
}

/** 预检不写盘。正式导入时校验同一份清单，再将文件放入主进程独占的暂存目录。 */
export async function readArchive(path: string, stage?: { expected: string; file: (index: number, entry: ArchiveEntry) => string | null }) {
  const input = await open(path, 'r');
  try {
    const info = await input.stat();
    if (!info.isFile()) throw new ArchiveFailure('read');
    if (info.size > MAX_ARCHIVE_BYTES) throw new ArchiveFailure('too-large');
    const head = await readAll(input, 0, HEADER_SIZE);
    if (!head.subarray(0, MAGIC.length).equals(MAGIC)) throw new ArchiveFailure('invalid');
    const length = head.readUInt32LE(MAGIC.length);
    if (length > MAX_MANIFEST) throw new ArchiveFailure('too-large');
    if (HEADER_SIZE + length > info.size) throw new ArchiveFailure('corrupt');
    const body = await readAll(input, HEADER_SIZE, length);
    const digest = sha256(body);
    if (digest !== head.subarray(MAGIC.length + 4).toString('hex')) throw new ArchiveFailure('corrupt');
    if (stage && digest !== stage.expected) throw new ArchiveFailure('changed');
    budgetJson(body);
    let raw: unknown;
    try { raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)); }
    catch { throw new ArchiveFailure('invalid'); }
    if (z.object({ formatVersion: z.int().gt(1) }).safeParse(raw).success) throw new ArchiveFailure('too-new');
    const manifest = ManifestSchema.parse(raw);
    if (checkedSize(manifest, length) !== info.size) throw new ArchiveFailure('corrupt');
    let offset = HEADER_SIZE + length;
    for (const [index, entry] of manifest.media.entries()) {
      if (!entry.included) continue;
      // 已有相同原件也要核对包内字节。无需把一段几 GiB 的视频再写一份临时文件。
      const destination = stage?.file(index, entry);
      const out = destination ? await open(destination, 'wx') : undefined;
      try {
        if (await transfer(input, offset, entry.bytes, out) !== entry.hash) throw new ArchiveFailure('corrupt');
      } finally { await out?.close(); }
      offset += entry.bytes;
    }
    if ((await input.stat()).size !== info.size) throw new ArchiveFailure('changed');
    return { digest, manifest };
  } finally { await input.close(); }
}
