// 模型库（docs/model-editor.md）：userData/models/<id>/ 里一份 model.bbmodel 原文件和 meta.json。
// ID 是随机的，换内容（重新导入、以后在编辑器里保存）时不变，工程和动画只记 ID。
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { basename, extname, join, relative } from 'node:path';
import { promisify } from 'node:util';
import { inflate } from 'node:zlib';
import { decodePng, MAX_MODEL_BYTES, ModelFileError, parseBbmodel, readPngHeader, type ParsedModel } from '@allay/assets';
import { z } from 'zod';
import { MAX_MODELS, MODEL_REVIEW_MS, ModelIdSchema, ModelNameSchema, UserModelInfoSchema, type ImportModelResult, type UserModelInfo, type ModelReplacementDecision, type ModelReplacementPreview, type ModelReplacementRequest, type ModelReplacementResult } from '../../shared/models';
import { MoveGate, replaceByRename, replaceDir } from '../atomic-write';
import { writeJsonAtomic } from '../settings-store';
import { readBounded } from './png-file';

const ModelFileSchema = z.strictObject({ formatVersion: z.literal(1), model: UserModelInfoSchema });
const MAX_META_BYTES = 256 * 1024;
const inflateAsync = promisify(inflate);
const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** 读、校验，把每张贴图真的解一遍：解压量按声明的尺寸封顶，坏图在入库前就说清楚是哪张 */
export async function inspectModelFile(bytes: Buffer): Promise<ParsedModel> {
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

type ImportFailure = Extract<ImportModelResult, { ok: false }>;
const failure = (error: unknown): ImportFailure =>
  error instanceof ModelFileError ? { ok: false, error: error.code, detail: error.detail.slice(0, 500) } : { ok: false, error: 'write-failed', detail: '' };

export class UserModelStore {
  private readonly dir: string;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly gate = new MoveGate();
  private expendable: readonly string[] = [];
  private pending?: {
    request: ModelReplacementRequest; ticket: string; originalHash: string | null;
    path: string; name: string; candidateHash: string; expiresAt: number; timer: NodeJS.Timeout;
  } | undefined;
  private reviewGeneration = 0;

  constructor(userData: string, private readonly changed: (ids: [string]) => void = () => undefined) {
    this.dir = join(userData, 'models');
  }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn);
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

  list(): Promise<UserModelInfo[]> {
    return this.gate.read(() => this.entries());
  }

  private async entries(): Promise<UserModelInfo[]> {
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
  read(id: string): Promise<Uint8Array | null> {
    return this.gate.read(() => this.open(id));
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

  private async load(src: string): Promise<{ bytes: Buffer; model: ParsedModel } | ImportFailure> {
    let bytes: Buffer | null;
    try {
      bytes = await readBounded(src, MAX_MODEL_BYTES);
    } catch {
      return { ok: false, error: 'unreadable', detail: '' };
    }
    if (!bytes) return { ok: false, error: 'too-large', detail: `> ${MAX_MODEL_BYTES / 1024 / 1024} MB` };
    try {
      return { bytes, model: await inspectModelFile(bytes) };
    } catch (error) {
      return failure(error);
    }
  }

  /** 编辑器做好的一份（新建、改过的）：内容照导入的规矩查一遍再存，ID 是新的，原来那份不动 */
  save(name: string, data: Uint8Array): Promise<ImportModelResult> {
    return this.serial(async () => {
      const bytes = Buffer.from(data);
      try {
        return await this.add(ModelNameSchema.parse(name), { bytes, model: await inspectModelFile(bytes) });
      } catch (error) {
        return failure(error);
      }
    });
  }

  private async add(name: string, file: { bytes: Buffer; model: ParsedModel }): Promise<ImportModelResult> {
    const models = await this.entries();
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

  /** 一个窗口只保留一张比较票据，不能把上一张文件的确认用在下一张上。 */
  discardReplacement(): void {
    this.reviewGeneration++;
    if (this.pending) clearTimeout(this.pending.timer);
    this.pending = undefined;
  }

  /** 路径仅来自文件对话框。预览返回模型副本，不创建新库条目，也不保留大块字节。 */
  previewReplacement(request: ModelReplacementRequest, selected: string): Promise<ModelReplacementPreview> {
    this.discardReplacement();
    const generation = this.reviewGeneration;
    return this.serial(async (): Promise<ModelReplacementPreview> => {
      const path = await realpath(selected).catch(() => null);
      if (!path || !(await lstat(path).catch(() => null))?.isFile()) return { ok: false, error: 'unreadable', detail: '' };
      const candidate = await this.load(path);
      if (!('bytes' in candidate)) return candidate;
      const original = await this.open(request.id).catch(() => null);
      if (generation !== this.reviewGeneration) return { canceled: true };
      const originalHash = original ? sha256(original) : null;
      const candidateHash = sha256(candidate.bytes);
      const name = basename(selected, extname(selected)).trim().slice(0, 200).trim() || 'model';
      const ticket = randomUUID();
      const timer = setTimeout(() => {
        if (this.pending?.ticket === ticket) this.discardReplacement();
      }, MODEL_REVIEW_MS);
      timer.unref();
      this.pending = { request: { ...request }, ticket, originalHash, candidateHash, name, path, expiresAt: Date.now() + MODEL_REVIEW_MS, timer };
      return { ok: true, ticket, originalHash, candidateHash, name, bytes: new Uint8Array(candidate.bytes) };
    });
  }

  /** 票据只用一次。重新核对之前读取的源文件和当前库内容，写入已验证的副本。 */
  decideReplacement(decision: ModelReplacementDecision): Promise<ModelReplacementResult> {
    const stale = { ok: false, error: 'stale' } as const;
    const plan = this.pending;
    if (!plan || plan.ticket !== decision.ticket) return Promise.resolve(stale);
    this.discardReplacement();
    if (decision.scope === 'cancel') return Promise.resolve({ canceled: true });
    const { id, epoch, revision } = plan.request;
    if (id !== decision.id || epoch !== decision.epoch || revision !== decision.revision) return Promise.resolve(stale);
    const generation = this.reviewGeneration;
    return this.serial(async (): Promise<ModelReplacementResult> => {
      if (Date.now() >= plan.expiresAt || generation !== this.reviewGeneration) return stale;
      const path = await realpath(plan.path).catch(() => null);
      if (!path || relative(plan.path, path) !== '' || !(await lstat(path).catch(() => null))?.isFile()) return stale;
      const candidate = await this.load(path);
      if (!('bytes' in candidate) || sha256(candidate.bytes) !== plan.candidateHash) return stale;
      const original = await this.open(id).catch(() => null);
      if ((original ? sha256(original) : null) !== plan.originalHash) return stale;
      if (Date.now() >= plan.expiresAt || generation !== this.reviewGeneration) return stale;
      if (decision.scope === 'project') return this.add(plan.name, candidate);
      if (!decision.confirmShared || !original) return stale;
      const old = await this.info(id);
      if (!old || old.hash !== plan.originalHash || generation !== this.reviewGeneration) return stale;
      return this.write(old, candidate);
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
      const next = tmp;
      await this.gate.move(() => replaceDir(next, target, join(this.dir, `.remove-${randomUUID()}`)));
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
      // 挪不动就抛出去，模型还是原样
      await this.gate.move(() => replaceByRename(target, trash));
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
    this.discardReplacement();
    for (const id of this.expendable) await this.remove(id).catch(() => false);
  }

  rename(id: string, name: string): Promise<UserModelInfo | null> {
    return this.serial(async () => {
      const info = await this.info(id);
      if (!info) return null;
      const updated = { ...info, name: ModelNameSchema.parse(name) };
      if (updated.name !== info.name) {
        await this.gate.move(() => writeJsonAtomic(join(this.dir, id, 'meta.json'), { formatVersion: 1, model: updated }));
        this.changed([id]);
      }
      return updated;
    });
  }
}
