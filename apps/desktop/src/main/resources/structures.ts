// 主进程里的结构（docs/structures.md 3.8、4）：
// 1. 原版结构：只从启用的原版层（本机 jar 或已获批的下载缓存）读 data/minecraft/structure/ 下的 .nbt，不复制、不缓存到磁盘。
// 2. 用户导入的 .litematic / .schem / .nbt：照 UserFontStore，复制进 userData/structures/<sha256>.<扩展名>，ID 是 user:<sha256 前 32 位>。
//    渲染进程只拿到 ID；读文件时按 ID 在这个目录里找，ID 的格式由正则限定，拼不出目录外的路径（01 1.6 第 6 条）。
// 解析：gzip 用 zlib 解（maxOutputLength 防解压炸弹）→ NBT → StructureData（@allay/assets）。解析是同步的：
// 最大的原版结构约 50 ms，导入的上限结构估算约 0.3 s（docs/decisions.md“结构与方块模型”S1 一节）。
import { createHash, randomUUID } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { promisify } from 'node:util';
import { gunzipSync, gzip, gzipSync } from 'node:zlib';
import {
  DEFAULT_STRUCTURE_DATA_VERSION,
  encodeStructureNbt,
  encodeLitematicV6,
  encodeSpongeV3,
  isGzip,
  MAX_STRUCTURE_AXIS,
  MAX_STRUCTURE_VOLUME,
  MAX_STRUCTURE_FILE_BYTES,
  MAX_STRUCTURE_INFLATED_BYTES,
  parseStructure,
  StructureError,
  StructureInventorySchema,
  USER_STRUCTURE_ID_RE,
  VANILLA_STRUCTURE_ID_RE,
  type StructureData,
  type StructureFormat,
} from '@allay/assets';
import { replaceByRename } from '../atomic-write';
import { assertArchiveIndex } from './archive-index';
import type { JigsawArchive } from './jigsaw';
import { z } from 'zod';
import { sanitizeFileName } from '../../shared/export';
import type { AssembleRequest, AssembleResult, VanillaPools, ExportStructureResult, StructureExportFormat, ImportStructureResult, ReadStructure, SaveStructureRequest, SaveStructureResult, StructureInfo, StructureList, UserStructureInfo } from '../../shared/structures';

export const USER_STRUCTURES_DIR = 'structures';
export const USER_STRUCTURE_EXTENSIONS = ['.litematic', '.schem', '.nbt'] as const;

const indexAxis = z.int().min(1).max(MAX_STRUCTURE_AXIS);
const IndexSchema = z.array(
  z.strictObject({
    id: z.string().regex(USER_STRUCTURE_ID_RE),
    name: z.string().min(1).max(200),
    format: z.enum(['nbt', 'litematic', 'schem']),
    size: z.tuple([indexAxis, indexAxis, indexAxis]),
    solid: z.int().min(0).max(MAX_STRUCTURE_VOLUME),
    unknown: z.int().min(1).max(MAX_STRUCTURE_VOLUME).optional(),
    importedAt: z.string().max(40),
    inventory: StructureInventorySchema.optional(),
    client: z.enum(['draft', 'kept']).optional(),
  }).refine((s) => {
    const volume = s.size[0] * s.size[1] * s.size[2];
    return volume <= MAX_STRUCTURE_VOLUME && s.solid <= volume;
  }),
);

const EXT: Record<StructureFormat, string> = { nbt: 'nbt', litematic: 'litematic', schem: 'schem' };

/** 压缩或未压缩的结构文件 → StructureData。解压超过上限、NBT 坏了、格式认不出时抛 StructureError */
export function decodeStructureFile(raw: Uint8Array, meta: { id: string; name: string }, maxInflated = MAX_STRUCTURE_INFLATED_BYTES): StructureData {
  return parseStructure(inflateStructureFile(raw, maxInflated), meta);
}

export function inflateStructureFile(raw: Uint8Array, maxInflated: number): Uint8Array {
  if (raw.byteLength > MAX_STRUCTURE_FILE_BYTES) throw new StructureError('too-large', '文件太大');
  let bytes = raw;
  if (isGzip(raw)) {
    try {
      const out = gunzipSync(raw, { maxOutputLength: maxInflated });
      bytes = new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
    } catch (err) {
      const code = (err as { code?: string }).code;
      throw code === 'ERR_BUFFER_TOO_LARGE' || /larger than|maxOutputLength/i.test(String(err)) ? new StructureError('too-large', '解压后太大') : new StructureError('corrupt', 'gzip 解压失败');
    }
  }
  if (bytes.length > maxInflated) throw new StructureError('too-large', '解压后太大');
  return bytes;
}

function errorKind(err: unknown): 'unsupported' | 'too-large' | 'corrupt' {
  if (err instanceof z.ZodError && err.issues.some((issue) => issue.code === 'too_big')) return 'too-large';
  return err instanceof StructureError ? err.reason : 'corrupt';
}

async function writeAtomic(file: string, content: string | Uint8Array): Promise<void> {
  const tmp = join(dirname(file), `${randomUUID()}.tmp`);
  try {
    await writeFile(tmp, content, { flag: 'wx' });
    await replaceByRename(tmp, file);
  } finally {
    await rm(tmp, { force: true });
  }
}

export class UserStructureStore {
  readonly dir: string;
  private index: UserStructureInfo[] | null = null;
  private pending = Promise.resolve();

  private mutate<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.pending.then(operation);
    this.pending = next.then(() => undefined, () => undefined);
    return next;
  }

  constructor(userDataDir: string, private readonly layerVersion: () => Promise<number | null> = async () => null, private readonly changed: (ids: string[]) => void = () => undefined) {
    this.dir = join(userDataDir, USER_STRUCTURES_DIR);
  }

  async resolveDataVersion(version: number | null, hasBlockEntities = false): Promise<number> {
    if (hasBlockEntities) return Math.max(version ?? 0, await this.layerVersion() ?? 0, DEFAULT_STRUCTURE_DATA_VERSION);
    return version ?? await this.layerVersion() ?? DEFAULT_STRUCTURE_DATA_VERSION;
  }

  private fileOf(id: string, format: StructureFormat): string | null {
    const m = USER_STRUCTURE_ID_RE.exec(id);
    return m ? join(this.dir, `${m[1]}.${EXT[format]}`) : null;
  }

  async list(): Promise<UserStructureInfo[]> {
    if (this.index) return [...this.index];
    let parsed: UserStructureInfo[];
    try {
      const raw: unknown = JSON.parse(await readFile(join(this.dir, 'index.json'), 'utf8'));
      // 坏条目只丢那一条
      const items = Array.isArray(raw) ? raw : [];
      parsed = items.flatMap((item) => {
        const r = IndexSchema.element.safeParse(item);
        return r.success ? [r.data] : [];
      });
    } catch (error) {
      // 读权限或磁盘错误不能当成空库，否则下次提交会覆盖整个索引。
      if (!(error instanceof SyntaxError) && (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      parsed = [];
    }
    const present = new Set(await readdir(this.dir).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    }));
    const seen = new Set<string>();
    this.index ??= parsed.filter((s) => {
      const file = this.fileOf(s.id, s.format);
      if (!file || !present.has(basename(file)) || seen.has(s.id)) return false;
      seen.add(s.id);
      return true;
    });
    return [...this.index];
  }

  private async saveIndex(list: UserStructureInfo[]): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    await writeAtomic(join(this.dir, 'index.json'), JSON.stringify(list, null, 2));
    this.index = list;
  }

  /** 内容先落盘，索引改名是提交点；失败时仅回收本次新增的文件。 */
  private async register(info: UserStructureInfo, publish: (file: string) => Promise<void>, list: UserStructureInfo[], replaced?: UserStructureInfo): Promise<void> {
    // 旧调用方省略物品栏时保留正在编辑的条目；同内容重新导入也保留库内元数据。
    const previous = replaced ?? list.find((s) => s.id === info.id);
    if (info.inventory === undefined && previous?.inventory) info.inventory = previous.inventory;
    const file = this.fileOf(info.id, info.format)!;
    await mkdir(this.dir, { recursive: true });
    await publish(file);
    try {
      await this.saveIndex([...list.filter((s) => s.id !== info.id && s.id !== replaced?.id), info]);
    } catch (error) {
      if (!list.some((s) => s.id === info.id)) await rm(file, { force: true });
      throw error;
    }
    this.changed(replaced && replaced.id !== info.id ? [replaced.id, info.id] : [info.id]);
    // 索引已经提交，锁住旧文件最多留下未登记的副本。
    if (replaced && replaced.id !== info.id) await rm(this.fileOf(replaced.id, replaced.format)!, { force: true }).catch(() => undefined);
  }

  /** 导入（路径来自主进程自己的对话框或拖放）：先复制成临时文件，对副本解析、算哈希，再改名 */
  async importFile(src: string, archive?: Pick<UserStructureInfo, 'name' | 'inventory'>): Promise<ImportStructureResult> {
    return this.mutate(() => this.importIntoLibrary(src, archive));
  }

  private async importIntoLibrary(src: string, archive?: Pick<UserStructureInfo, 'name' | 'inventory'>): Promise<ImportStructureResult> {
    const ext = extname(src).toLowerCase();
    if (!(USER_STRUCTURE_EXTENSIONS as readonly string[]).includes(ext)) return { ok: false, error: 'unsupported' };
    try {
      const st = await stat(src);
      if (!st.isFile()) return { ok: false, error: 'corrupt' };
      if (st.size > MAX_STRUCTURE_FILE_BYTES) return { ok: false, error: 'too-large' };
    } catch {
      return { ok: false, error: 'corrupt' };
    }
    await mkdir(this.dir, { recursive: true });
    const tmp = join(this.dir, `import.${randomUUID()}.tmp`);
    try {
      await copyFile(src, tmp);
      if ((await stat(tmp)).size > MAX_STRUCTURE_FILE_BYTES) return { ok: false, error: 'too-large' };
      const bytes = await readFile(tmp);
      const raw = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const hash = createHash('sha256').update(raw).digest('hex');
      const id = `user:${hash.slice(0, 32)}`;
      const fileName = basename(src).slice(0, 200);
      let data: StructureData;
      try {
        data = decodeStructureFile(raw, { id, name: fileName.replace(/\.[^.]+$/, '') || fileName });
      } catch (err) {
        return { ok: false, error: errorKind(err) };
      }
      const info: UserStructureInfo = { id, name: data.name || fileName, format: data.format, size: data.size, solid: data.stats.solid, ...(data.stats.unknown ? { unknown: data.stats.unknown } : {}), importedAt: new Date().toISOString() };
      if (archive) {
        const previous = await this.list();
        await assertArchiveIndex(this.dir, IndexSchema, previous);
        if (previous.some((s) => s.id === id)) return { ok: false, error: 'corrupt' };
        info.name = archive.name;
        if (archive.inventory) info.inventory = StructureInventorySchema.parse(archive.inventory);
      }
      await this.register(info, (file) => replaceByRename(tmp, file), await this.list());
      return { ok: true, structure: info };
    } catch {
      return { ok: false, error: 'corrupt' };
    } finally {
      await rm(tmp, { force: true }).catch(() => undefined);
    }
  }

  /**
   * 存编辑器里的结构（S6）：写成 gzip 的 .nbt（搭建顺序在扩展字段里），读回一遍确认能解析，再按内容哈希登记。
   * 同样的内容存两次是同一个 ID（覆盖登记里的名字和时间）
   */
  async saveData(req: SaveStructureRequest, sourceCurrent?: () => boolean): Promise<SaveStructureResult> {
    return this.mutate(() => this.saveIntoLibrary(req, sourceCurrent)).catch(() => ({ ok: false, error: 'corrupt' } as const));
  }

  private async saveIntoLibrary(req: SaveStructureRequest, sourceCurrent?: () => boolean): Promise<SaveStructureResult> {
    const list = await this.list();
    const replaced = req.replaces === undefined ? undefined : list.find((s) => s.id === req.replaces);
    if (req.replaces !== undefined && !replaced) return { ok: false, error: 'not-found' };
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(gzipSync(encodeStructureNbt({ ...req, dataVersion: await this.resolveDataVersion(req.dataVersion, !!req.blockEntities?.length) }, req.order)));
    } catch (err) {
      return { ok: false, error: errorKind(err) === 'too-large' ? 'too-large' : 'corrupt' };
    }
    if (bytes.byteLength > MAX_STRUCTURE_FILE_BYTES) return { ok: false, error: 'too-large' };
    const hash = createHash('sha256').update(bytes).digest('hex');
    const id = `user:${hash.slice(0, 32)}`;
    // 客户端写出和库里一模一样的：用原来那条，不改名字，也不改它归谁
    const same = req.draft ? list.find((s) => s.id === id) : undefined;
    if (same) return { ok: true, structure: same };
    let data: StructureData;
    try {
      data = decodeStructureFile(bytes, { id, name: req.name });
    } catch (err) {
      return { ok: false, error: errorKind(err) === 'too-large' ? 'too-large' : 'corrupt' };
    }
    const info: UserStructureInfo = { id, name: req.name, format: 'nbt', size: data.size, solid: data.stats.solid, importedAt: new Date().toISOString() };
    if (req.draft) info.client = 'draft';
    if (req.inventory !== undefined) info.inventory = StructureInventorySchema.parse(req.inventory);
    try {
      // 拼装可能排在其他写操作后面，发布前再次检查原版授权和版本。
      if (sourceCurrent && !sourceCurrent()) return { ok: false, error: 'not-found' };
      await this.register(info, (file) => writeAtomic(file, bytes), list, replaced);
    } catch {
      return { ok: false, error: 'corrupt' };
    }
    return { ok: true, structure: info };
  }

  /**
   * 存从存档里取出的一块（docs/structures.md 第 15 节）。写成 .litematic：.nbt 一格一个节点，大结构会超过节点数上限。
   * 时间写 0，同一块导入两次是同一条
   */
  async importData(source: StructureData, name: string): Promise<ImportStructureResult> {
    return this.mutate(async (): Promise<ImportStructureResult> => {
      const data = { ...source, name };
      const version = await this.resolveDataVersion(data.dataVersion, !!data.blockEntities?.length);
      const bytes = new Uint8Array(await promisify(gzip)(encodeLitematicV6(data, version, 0)));
      if (bytes.byteLength > MAX_STRUCTURE_FILE_BYTES) return { ok: false, error: 'too-large' };
      const id = `user:${createHash('sha256').update(bytes).digest('hex').slice(0, 32)}`;
      const saved = decodeStructureFile(bytes, { id, name });
      const info: UserStructureInfo = { id, name, format: 'litematic', size: saved.size, solid: saved.stats.solid, importedAt: new Date().toISOString() };
      await this.register(info, (file) => writeAtomic(file, bytes), await this.list());
      return { ok: true, structure: info };
    }).catch((err: unknown) => ({ ok: false, error: errorKind(err) }));
  }

  async remove(id: string): Promise<boolean> {
    return this.mutate(() => this.removeFromLibrary(id));
  }

  rename(id: string, name: string): Promise<UserStructureInfo | null> {
    return this.mutate(async () => {
      const list = await this.list();
      const entry = list.find((s) => s.id === id);
      if (!entry) return null;
      // 用户起了名字就是要留着
      const updated: UserStructureInfo = { ...entry, name, ...(entry.client && { client: 'kept' }) };
      await this.saveIndex(list.map((s) => s.id === id ? updated : s));
      this.changed([id]);
      return updated;
    });
  }

  /** 这些存进了工程、模板或预设：不再是草稿 */
  keep(ids: readonly string[]): Promise<void> {
    return this.mutate(async () => {
      const list = await this.list();
      const hit = (s: UserStructureInfo) => s.client === 'draft' && ids.includes(s.id);
      if (list.some(hit)) await this.saveIndex(list.map((s) => (hit(s) ? { ...s, client: 'kept' } : s)));
    });
  }

  /** 删掉没用上的草稿；不写 ids 时是全部（正常退出时）。用户导入、自己存的和已经留下的一律不碰 */
  removeDrafts(ids?: readonly string[]): Promise<void> {
    return this.mutate(async () => {
      for (const s of await this.list()) if (s.client === 'draft' && (!ids || ids.includes(s.id))) await this.removeFromLibrary(s.id);
    });
  }

  private async removeFromLibrary(id: string): Promise<boolean> {
    const list = await this.list();
    const hit = list.find((s) => s.id === id);
    if (!hit) return false;
    const file = this.fileOf(hit.id, hit.format);
    await this.saveIndex(list.filter((s) => s.id !== id));
    this.changed([id]);
    if (file) await rm(file, { force: true }).catch(() => undefined);
    return true;
  }

  /** 原始文件字节；不认识的 ID 或文件丢了为 null */
  async readRaw(id: string): Promise<{ bytes: Uint8Array; info: UserStructureInfo } | null> {
    if (!USER_STRUCTURE_ID_RE.test(id)) return null;
    const info = (await this.list()).find((s) => s.id === id);
    if (!info) return null;
    const file = this.fileOf(info.id, info.format);
    if (!file) return null;
    const st = await stat(file).catch(() => null);
    if (!st?.isFile() || st.size > MAX_STRUCTURE_FILE_BYTES) return null;
    const bytes = await readFile(file).catch(() => null);
    return bytes ? { bytes: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), info } : null;
  }
}

/** 原版结构的来源（ResourceService 的一部分，测试里可以替换） */
export interface VanillaStructureSource {
  jigsawArchive?(): JigsawArchive | undefined;
  trialSpawnerConfigs?(): Promise<ReadonlyMap<string, string>>;
  vanillaStructures(): { available: boolean; gameVersion: string | null; ids: string[] };
  readVanillaStructure(id: string): Promise<{ bytes: Uint8Array; revision: string } | null>;
}

const CACHE_SIZE = 4;

/** 结构的列表、信息、读取；解析结果在内存里缓存最近几个（按来源的 revision） */
export class StructureService {
  private readonly cache = new Map<string, Promise<StructureData | null>>();

  constructor(
    readonly store: UserStructureStore,
    private readonly vanilla: VanillaStructureSource,
    private readonly log: (message: string, data?: Record<string, unknown>) => void = () => undefined,
  ) {}

  async list(): Promise<StructureList> {
    return { vanilla: this.vanilla.vanillaStructures(), user: await this.store.list() };
  }

  async vanillaPools(): Promise<VanillaPools> {
    const archive = this.vanilla.jigsawArchive?.();
    if (!archive) return { version: null, structures: [] };
    const list = await archive.list();
    return this.vanilla.jigsawArchive?.() === archive ? list : { version: null, structures: [] };
  }

  private assembling = false;

  /** 在解析缓存之外补展示生物，以便同一份导入文件能跟随当前原版层。 */
  private async resolveTrialSpawners(entries: StructureData['blockEntities']) {
    let unresolved = 0;
    if (!entries?.some(({ data }) => data.kind === 'trial_spawner' && data.config && !data.entity)) {
      return { entries, unresolved };
    }
    const configs = await this.vanilla.trialSpawnerConfigs?.();
    const resolved = entries.map(entry => {
      const { data } = entry;
      if (data.kind !== 'trial_spawner' || !data.config || data.entity) return entry;
      const entity = configs?.get(data.config);
      if (entity) return { ...entry, data: { ...data, entity } };
      unresolved++;
      return entry;
    });
    return { entries: resolved, unresolved };
  }

  async assemble(request: AssembleRequest): Promise<AssembleResult> {
    if (this.assembling) return { ok: false, error: 'busy' };
    const archive = this.vanilla.jigsawArchive?.();
    if (!archive) return { ok: false, error: 'no-vanilla' };
    this.assembling = true;
    const current = () => this.vanilla.jigsawArchive?.() === archive;
    try {
      const data = await archive.assemble(request, current);
      if (!current()) return { ok: false, error: 'no-vanilla' };
      if (!data) return { ok: false, error: 'not-found' };
      const id = 'structure' in request ? request.structure : request.startPool;
      const seed = String(request.seed);
      const name = `${id.slice(0, 197 - seed.length)} (${seed})`;
      const { entries, unresolved } = await this.resolveTrialSpawners(data.blockEntities);
      if (!current()) return { ok: false, error: 'no-vanilla' };
      const saved = await this.store.saveData({ name, size: data.size, palette: data.palette, blocks: data.blocks, blockEntities: entries, order: data.order, dataVersion: data.dataVersion }, current);
      if (!saved.ok && !current()) return { ok: false, error: 'no-vanilla' };
      if (!saved.ok) return saved;
      const stats = unresolved ? { ...data.stats, unresolvedTrialSpawnerConfigs: unresolved } : data.stats;
      return { ok: true, structure: { ...saved.structure, format: 'nbt' }, stats };
    } catch (error) {
      if (!current()) return { ok: false, error: 'no-vanilla' };
      this.log('jigsaw assembly failed', { error: String(error) });
      return { ok: false, error: errorKind(error) };
    } finally {
      this.assembling = false;
    }
  }

  private remember(key: string, load: () => Promise<StructureData | null>): Promise<StructureData | null> {
    const hit = this.cache.get(key);
    if (hit) {
      this.cache.delete(key);
      this.cache.set(key, hit);
      return hit;
    }
    const p = load().catch((error: unknown) => {
      this.log('structure unreadable', { key, error: error instanceof Error ? error.message : String(error) });
      return null;
    });
    this.cache.set(key, p);
    while (this.cache.size > CACHE_SIZE) this.cache.delete(this.cache.keys().next().value!);
    return p;
  }

  private async readParsed(id: string): Promise<ReadStructure | null> {
    if (USER_STRUCTURE_ID_RE.test(id)) {
      // 用户结构按内容哈希命名，内容不会变
      const entry = (await this.store.list()).find((s) => s.id === id);
      if (!entry) return null;
      const data = await this.remember(id, async () => {
        const raw = await this.store.readRaw(id);
        return raw ? decodeStructureFile(raw.bytes, { id, name: raw.info.name }) : null;
      });
      if (!data) this.cache.delete(id);
      return data ? { ...data, name: entry.name, inventory: entry.inventory ?? null } : null;
    }
    if (!VANILLA_STRUCTURE_ID_RE.test(id) || !this.vanilla.vanillaStructures().ids.includes(id)) return null;
    const raw = await this.vanilla.readVanillaStructure(id);
    if (!raw) return null;
    const name = id.slice(id.lastIndexOf('/') + 1).replace(/^minecraft:/, '');
    const data = await this.remember(`${id}|${raw.revision}`, async () => decodeStructureFile(raw.bytes, { id, name }));
    return data ? { ...data, inventory: null } : null;
  }

  /** 读并解析一个结构；不存在、读不了、解析失败时为 null（失败原因写日志） */
  async read(id: string): Promise<ReadStructure | null> {
    const data = await this.readParsed(id);
    if (!data?.blockEntities) return data;
    const { entries, unresolved } = await this.resolveTrialSpawners(data.blockEntities);
    if (entries === data.blockEntities) return data;
    return {
      ...data, blockEntities: entries,
      warnings: unresolved ? [...data.warnings, `有 ${unresolved} 个试炼刷怪笼的配置引用未解析`] : data.warnings,
    };
  }

  async exportFile(id: string, format: StructureExportFormat, pickPath: (name: string) => Promise<string | null>): Promise<ExportStructureResult> {
    if (!USER_STRUCTURE_ID_RE.test(id)) return { ok: false, error: 'not-found' };
    const data = await this.read(id);
    if (!data) return { ok: false, error: 'not-found' };
    const path = await pickPath(sanitizeFileName(data.name) + '.' + format);
    if (!path) return { canceled: true };
    if (extname(path).toLowerCase() !== '.' + format) return { ok: false, error: 'write-failed' };
    try {
      const version = await this.store.resolveDataVersion(data.dataVersion, !!data.blockEntities?.length);
      const raw = format === 'schem' ? encodeSpongeV3(data, version) : encodeLitematicV6(data, version);
      const bytes = gzipSync(raw);
      if (bytes.length > MAX_STRUCTURE_FILE_BYTES) return { ok: false, error: 'too-large' };
      await writeAtomic(path, bytes);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: errorKind(error) === 'too-large' ? 'too-large' : 'write-failed' };
    }
  }

  async info(id: string): Promise<StructureInfo | null> {
    const data = await this.read(id);
    return data ? { id, name: data.name, format: data.format, size: data.size, solid: data.stats.solid, distinctStates: data.stats.distinctStates, ...(data.stats.unknown ? { unknown: data.stats.unknown } : {}), warnings: data.warnings.slice(0, 20) } : null;
  }

  async remove(id: string): Promise<boolean> {
    const removed = await this.store.remove(id);
    if (removed) this.cache.delete(id);
    return removed;
  }
}
