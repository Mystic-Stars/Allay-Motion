// 模型库（docs/model-editor.md）：userData/models/<id>/ 里一份 model.bbmodel 原文件和 meta.json。
// ID 是随机的，换内容（重新导入、以后在编辑器里保存）时不变，工程和动画只记 ID。
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { promisify } from 'node:util';
import { inflate } from 'node:zlib';
import { decodePng, MAX_MODEL_BYTES, ModelFileError, parseBbmodel, readPngHeader, type ParsedModel } from '@allay/assets';
import { z } from 'zod';
import { MAX_MODELS, ModelIdSchema, ModelNameSchema, UserModelInfoSchema, type ImportModelResult, type UserModelInfo } from '../../shared/models';
import { writeJsonAtomic } from '../settings-store';
import { readBounded } from './png-file';

const ModelFileSchema = z.strictObject({ formatVersion: z.literal(1), model: UserModelInfoSchema });
const MAX_META_BYTES = 256 * 1024;
const inflateAsync = promisify(inflate);
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** 读、校验，把每张贴图真的解一遍：解压量按声明的尺寸封顶，坏图在入库前就说清楚是哪张 */
async function inspect(bytes: Buffer): Promise<ParsedModel> {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new ModelFileError('not-json', '');
  }
  const model = parseBbmodel(text);
  for (const [i, png] of model.images.entries()) {
    const h = readPngHeader(png);
    try {
      if (!h) throw new Error('no header');
      // 每个像素最多 8 字节（RGBA16），加上 Adam7 各扫描行的过滤字节
      await decodePng(png, (data) => inflateAsync(data, { maxOutputLength: h.width * h.height * 8 + h.height * 8 + 64 }));
    } catch {
      throw new ModelFileError('bad-texture', model.data.textures[i]!.name);
    }
  }
  return model;
}

const failure = (error: unknown): ImportModelResult =>
  error instanceof ModelFileError ? { ok: false, error: error.code, detail: error.detail.slice(0, 500) } : { ok: false, error: 'write-failed', detail: '' };

export class UserModelStore {
  private readonly dir: string;
  private queue: Promise<unknown> = Promise.resolve();
  private writing = 0;
  private expendable: readonly string[] = [];

  constructor(userData: string, private readonly changed: (ids: [string]) => void = () => undefined) {
    this.dir = join(userData, 'models');
  }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    this.writing++;
    const run = this.queue.then(fn).finally(() => this.writing--);
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** strict：在却读不了时抛出去，不当成没有 */
  private async info(id: string, strict = false): Promise<UserModelInfo | null> {
    if (!ModelIdSchema.safeParse(id).success) return null;
    try {
      const dir = join(this.dir, id);
      if (!(await lstat(dir)).isDirectory() || !(await lstat(join(dir, 'meta.json'))).isFile()) return null;
      const raw = await readBounded(join(dir, 'meta.json'), MAX_META_BYTES);
      const meta = raw && ModelFileSchema.parse(JSON.parse(raw.toString('utf8'))).model;
      return meta?.id === id && (await lstat(join(dir, 'model.bbmodel'))).isFile() ? meta : null;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (strict && code !== undefined && code !== 'ENOENT' && code !== 'ENOTDIR') throw error;
      return null;
    }
  }

  async list(): Promise<UserModelInfo[]> {
    const entries = await readdir(this.dir, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    const models: UserModelInfo[] = [];
    for (const entry of entries) {
      const info = entry.isDirectory() ? await this.info(entry.name) : null;
      if (info) models.push(info);
      if (models.length === MAX_MODELS) break;
    }
    return models.sort((a, b) => b.importedAt.localeCompare(a.importedAt) || a.id.localeCompare(b.id));
  }

  /** 原文件。内容和登记的哈希对不上（写到一半断电、被别的程序改坏）时当作没有 */
  async read(id: string): Promise<Uint8Array | null> {
    // 正在换内容或导入：文件夹有一瞬间不在，等写完再读，不能当成没有
    while (this.writing > 0) await this.queue;
    return this.open(id);
  }

  private async open(id: string): Promise<Uint8Array | null> {
    const info = await this.info(id, true);
    if (!info) return null;
    // 存在却读不了（被占用、句柄用完）：抛出去，由要素材的一方再试
    const bytes = await readBounded(join(this.dir, id, 'model.bbmodel'), MAX_MODEL_BYTES).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    return bytes && sha256(bytes) === info.hash ? new Uint8Array(bytes) : null;
  }

  private async load(src: string): Promise<{ bytes: Buffer; model: ParsedModel } | ImportModelResult> {
    let bytes: Buffer | null;
    try {
      bytes = await readBounded(src, MAX_MODEL_BYTES);
    } catch {
      return { ok: false, error: 'unreadable', detail: '' };
    }
    if (!bytes) return { ok: false, error: 'too-large', detail: `> ${MAX_MODEL_BYTES / 1024 / 1024} MB` };
    try {
      return { bytes, model: await inspect(bytes) };
    } catch (error) {
      return failure(error);
    }
  }

  /** 编辑器做好的一份（新建、改过的）：内容照导入的规矩查一遍再存，ID 是新的，原来那份不动 */
  save(name: string, data: Uint8Array): Promise<ImportModelResult> {
    return this.serial(async () => {
      const bytes = Buffer.from(data);
      try {
        return await this.add(ModelNameSchema.parse(name), { bytes, model: await inspect(bytes) });
      } catch (error) {
        return failure(error);
      }
    });
  }

  private async add(name: string, file: { bytes: Buffer; model: ParsedModel }): Promise<ImportModelResult> {
    const models = await this.list();
    const hash = sha256(file.bytes);
    for (const m of models) if (m.hash === hash && (await this.open(m.id).catch(() => null))) return { ok: true, model: m };
    if (models.length >= MAX_MODELS) return { ok: false, error: 'library-full', detail: '' };
    return this.write({ id: randomBytes(32).toString('hex'), name, importedAt: new Date().toISOString() }, file);
  }

  /** 新导入一个；和库里某个一模一样时用那一个 */
  importFile(src: string): Promise<ImportModelResult> {
    return this.serial(async () => {
      const file = await this.load(src);
      if (!('bytes' in file)) return file;
      return this.add(basename(src, extname(src)).trim().slice(0, 200).trim() || 'model', file);
    });
  }

  /** 用另一份文件换掉内容，ID 不变：引用它的动画都跟着变 */
  replaceFile(id: string, src: string): Promise<ImportModelResult> {
    return this.serial(async () => {
      const old = await this.info(id);
      if (!old) return { ok: false, error: 'not-found', detail: '' };
      const file = await this.load(src);
      return 'bytes' in file ? this.write(old, file) : file;
    });
  }

  /** 整个文件夹先写在旁边再换进去，不会出现半新半旧 */
  private async write(base: Pick<UserModelInfo, 'id' | 'name' | 'importedAt'>, { bytes, model }: { bytes: Buffer; model: ParsedModel }): Promise<ImportModelResult> {
    const info = UserModelInfoSchema.parse({
      id: base.id,
      name: base.name,
      hash: sha256(bytes),
      bones: model.data.bones.length,
      faces: model.data.parts.reduce((n, p) => n + p.faces.length, 0),
      animations: model.data.animations.map((a) => ({ name: a.name, length: a.length, loop: a.loop })),
      issues: model.issues,
      importedAt: base.importedAt,
      updatedAt: new Date().toISOString(),
    });
    const target = join(this.dir, base.id);
    let tmp: string | undefined;
    try {
      await mkdir(this.dir, { recursive: true });
      tmp = await mkdtemp(join(this.dir, '.import-'));
      await writeFile(join(tmp, 'model.bbmodel'), bytes);
      await writeFile(join(tmp, 'meta.json'), JSON.stringify({ formatVersion: 1, model: info }));
      if (await lstat(target).catch(() => null)) {
        const old = join(this.dir, `.remove-${randomUUID()}`);
        await rename(target, old);
        try {
          await rename(tmp, target);
        } catch (error) {
          await rename(old, target);
          throw error;
        }
        await rm(old, { recursive: true, force: true }).catch(() => undefined);
      } else await rename(tmp, target);
    } catch {
      return { ok: false, error: 'write-failed', detail: '' };
    } finally {
      if (tmp) await rm(tmp, { recursive: true, force: true }).catch(() => undefined);
    }
    this.changed([base.id]);
    return { ok: true, model: info };
  }

  remove(id: string): Promise<boolean> {
    return this.serial(async () => {
      if (!ModelIdSchema.safeParse(id).success) return false;
      const target = join(this.dir, id);
      if (!(await lstat(target).catch(() => null))) return false;
      const trash = join(this.dir, `.remove-${randomUUID()}`);
      await rename(target, trash);
      await rm(trash, { recursive: true, force: true }).catch(() => undefined);
      this.changed([id]);
      return true;
    });
  }

  /** 只有撤销记录还用得到的：退出时再删。每次给的是全部，换掉上一次的；异常退出时不删 */
  removeOnQuit(ids: readonly string[]): void {
    this.expendable = [...ids];
  }

  async close(): Promise<void> {
    for (const id of this.expendable) await this.remove(id).catch(() => false);
  }

  rename(id: string, name: string): Promise<UserModelInfo | null> {
    return this.serial(async () => {
      const info = await this.info(id);
      if (!info) return null;
      const updated = { ...info, name: ModelNameSchema.parse(name) };
      if (updated.name !== info.name) {
        await writeJsonAtomic(join(this.dir, id, 'meta.json'), { formatVersion: 1, model: updated });
        this.changed([id]);
      }
      return updated;
    });
  }
}
