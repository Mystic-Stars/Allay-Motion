// 本机 Minecraft Java 版光影包（Iris / OptiFine 格式）的发现与读取。只读本机文件，不联网、不复制、不解压到磁盘。
//
// 位置：资源包同一套启动器规则（local-packs.ts 开头），把 resourcepacks 换成 shaderpacks。
// 每个 shaderpacks 文件夹里的 .zip 和子文件夹算一个候选；光影的根是其中的 shaders/，
// 或者只隔一层包装目录的 <名字>/shaders/（有人把整个文件夹再压一次），和 Iris 一样取第一个。
//
// 只收两类文件，键是相对 shaders/ 根的路径：
// - 文本：着色器源码（.vsh .fsh .gsh .csh .tcs .tes .glsl .inc，以及包拿来 #include 的 .h .settings 等）、.properties、lang/*.lang，按 UTF-8 解码（去掉 BOM）；
// - 贴图：.png 的原始字节（texture.* 自定义纹理、noisetex）。
// 几何、细分、计算着色器也照收。这里不按后缀预先判定能不能用：哪些程序在主世界实际生效（文件夹优先级、program.*.enabled、选项）
// 只有引擎装载时才知道，不支持的阶段由引擎按生效的程序诊断。
//
// 安全（docs/01-product-architecture.md 1.6 第 6、9 条）：
// - 页面只拿到 id；id → 路径的对应表只在主进程里，来自主进程自己的扫描。
// - zip 走 openZip（拒绝路径穿越、条目数上限、按实际解压字节截断）；文件夹不跟随符号链接和联接点，深度和条目数有上限。
// - 每个键过 shaderPackPathSchema；大小上限和 shaderPackDataSchema 一致，交出前再整体校验一次。
// - 每个候选单独限时，并发有上限：一个坏包（超大、读得很慢）只让自己报错，不拖住其他包。
//
// id：按内容算的 SHA-256（每个文件的相对路径、类别和内容哈希，按路径排序），与所在目录、zip 还是文件夹、外层包装目录无关，
// 工程换一台机器也能认出同一个光影包。读不了的包没有内容，id 按路径算，只用来在列表里区分，读取时一律返回 null。
import { createHash } from 'node:crypto';
import { lstat, open, readdir, stat, type FileHandle } from 'node:fs/promises';
import { join, resolve as resolvePath } from 'node:path';
import { shaderPackDataSchema, shaderPackPathSchema, type ShaderPackData, type ShaderPackInfo } from '@allay/template-sdk';
import type { Logger } from '../logger';
import { discoverLauncherFolders } from './local-packs';
import type { CandidateEnv } from './vanilla';
import { openZip, ZipRejectedError, type ZipArchive } from './zip';

const MiB = 1024 * 1024;

export interface ShaderPackLimits {
  /** 单个文本文件（解码后按 UTF-8 计） */
  textBytes: number;
  /** 单张 PNG */
  pngBytes: number;
  /** 单个原始格式的贴图：没有压缩，三维查找表常有十几 MB */
  dataBytes: number;
  /** 文本合计 */
  textTotal: number;
  /** 文本加贴图合计 */
  total: number;
  /** 收录的文件数 */
  files: number;
  /** zip 文件本身 */
  zipFileBytes: number;
  /** zip 中央目录的条目数 */
  zipEntries: number;
  /** 文件夹光影最多遍历多少个目录项 */
  walkEntries: number;
  /** 文件夹光影最多往下走几层 */
  depth: number;
  /** 扫描时每个候选的时限（毫秒） */
  scanTimeoutMs: number;
  /** 读取一个光影包的时限（毫秒） */
  readTimeoutMs: number;
  /** 同时检查几个候选 */
  concurrency: number;
  /** 最多列出多少个候选 */
  maxPacks: number;
}

export const SHADER_PACK_LIMITS: Readonly<ShaderPackLimits> = {
  textBytes: 2 * MiB,
  pngBytes: 16 * MiB,
  dataBytes: 32 * MiB,
  textTotal: 16 * MiB,
  total: 64 * MiB,
  files: 4096,
  zipFileBytes: 256 * MiB,
  zipEntries: 20_000,
  walkEntries: 20_000,
  depth: 16,
  scanTimeoutMs: 10_000,
  readTimeoutMs: 30_000,
  concurrency: 4,
  maxPacks: 500,
};

/**
 * 列表里 ShaderPackInfo.error 的取值：
 * - no-shaders：没有 shaders/ 目录（不是光影包）
 * - rejected：zip 不安全或损坏（路径穿越、绝对路径、不是 zip、数据坏了）
 * - bad-path：有文件名不能安全使用（Windows 保留名、结尾是点或空格、含 : 等）
 * - too-large：单个文件或合计超过上限（含解压炸弹）
 * - too-many-files：文件或目录项太多
 * - unreadable：读不了（权限、被占用、读到一半消失）
 * - timeout：检查超时
 */
export type ShaderPackErrorCode = 'no-shaders' | 'rejected' | 'bad-path' | 'too-large' | 'too-many-files' | 'unreadable' | 'timeout';

export class ShaderPackProblem extends Error {
  override name = 'ShaderPackProblem';
  constructor(readonly code: ShaderPackErrorCode) {
    super(code);
  }
}

/** 游戏版本 → 光影的 MC_VERSION 宏。1.20.1 → 12001、1.21.11 → 12111；按年份编号的新版本（26.1）记成 260100，比所有 1.x 都大。认不出时（快照等）为 12001 */
export function mcVersionFromGameVersion(version: string | null | undefined): number {
  const m = /^(\d{1,3})\.(\d{1,2})(?:\.(\d{1,2}))?(?!\d)/.exec(version ?? '');
  if (!m) return 12001;
  const [major, minor, patch] = [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)];
  if (major === 0) return 12001;
  return major === 1 ? 10000 + minor * 100 + patch : major * 10000 + minor * 100 + patch;
}

/** data：贴图的附带数据（原始格式的贴图、.mcmeta）。太大时跳过，不影响整个包 */
type EntryKind = 'text' | 'png' | 'data';
const DATA_EXT = new Set(['.dat', '.bin', '.raw', '.mcmeta']);
const TEXT_EXT = new Set(['.vsh', '.fsh', '.gsh', '.csh', '.tcs', '.tes', '.glsl', '.inc', '.h', '.settings', '.frag', '.vert', '.geom', '.comp', '.cfg', '.properties', '.lang']);

function classify(path: string): EntryKind | null {
  const dot = path.lastIndexOf('.');
  if (dot <= path.lastIndexOf('/')) return null;
  const ext = path.slice(dot).toLowerCase();
  if (ext === '.png') return 'png';
  if (DATA_EXT.has(ext)) return 'data';
  return TEXT_EXT.has(ext) ? 'text' : null;
}

interface SourceEntry {
  /** 相对 shaders/ 根 */
  path: string;
  kind: EntryKind;
  /** zip 条目名或文件的完整路径 */
  ref: string;
}

interface PackSource {
  readonly entries: readonly SourceEntry[];
  /** 判断内容是否可能变了：zip 是大小和修改时间，文件夹是所有收录文件的路径、大小和修改时间 */
  readonly stamp: string;
  read(entry: SourceEntry, limit: number): Promise<Uint8Array>;
  close(): void;
}

interface Deadline {
  at: number;
}

function check(deadline: Deadline): void {
  if (Date.now() > deadline.at) throw new ShaderPackProblem('timeout');
}

function checkPath(path: string): void {
  if (!shaderPackPathSchema.safeParse(path).success) throw new ShaderPackProblem('bad-path');
}

/** zip 里光影的根前缀（带结尾的 /）；没有时为 null */
export function findZipShaderRoot(paths: Iterable<string>): string | null {
  let wrapped: string | null = null;
  for (const p of paths) {
    if (p.startsWith('shaders/')) return 'shaders/';
    const m = /^([^/]+)\/shaders\//.exec(p);
    if (m && (wrapped === null || m[1]! < wrapped)) wrapped = m[1]!;
  }
  return wrapped === null ? null : `${wrapped}/shaders/`;
}

const entryLimit = (kind: EntryKind, limits: ShaderPackLimits) => ({ text: limits.textBytes, png: limits.pngBytes, data: limits.dataBytes })[kind];

async function openZipSource(file: string, limits: ShaderPackLimits, deadline: Deadline): Promise<PackSource> {
  const st = await stat(file).catch(() => null);
  if (!st?.isFile()) throw new ShaderPackProblem('unreadable');
  if (st.size > limits.zipFileBytes) throw new ShaderPackProblem('too-large');
  let zip: ZipArchive;
  try {
    zip = await openZip(file, { maxEntries: limits.zipEntries, maxEntryBytes: Math.max(limits.pngBytes, limits.dataBytes) });
  } catch (err) {
    if (err instanceof ZipRejectedError) throw new ShaderPackProblem(err.message.startsWith('条目太多') ? 'too-many-files' : 'rejected');
    throw new ShaderPackProblem('unreadable');
  }
  try {
    check(deadline);
    const prefix = findZipShaderRoot(zip.paths);
    if (prefix === null) throw new ShaderPackProblem('no-shaders');
    // 在包里、却因为过大或无法解码被跳过的光影文件：不能悄悄少一个文件
    for (const name of zip.skipped) if (name.startsWith(prefix) && !['data', null].includes(classify(name.slice(prefix.length)))) throw new ShaderPackProblem('too-large');
    const entries: SourceEntry[] = [];
    for (const name of zip.list(prefix)) {
      const path = name.slice(prefix.length);
      const kind = classify(path);
      if (!kind) continue;
      checkPath(path);
      entries.push({ path, kind, ref: name });
      if (entries.length > limits.files) throw new ShaderPackProblem('too-many-files');
    }
    const opened = zip;
    return {
      entries,
      stamp: `zip:${st.size}:${st.mtimeMs}`,
      close: () => opened.close(),
      read: async (entry, limit) => {
        let bytes: Uint8Array | null;
        try {
          bytes = await opened.read(entry.ref, limit);
        } catch (err) {
          // 实际解压出的字节超过上限（中央目录谎报大小的解压炸弹）是 too-large，其余是数据坏了
          throw new ShaderPackProblem(err instanceof ZipRejectedError ? 'too-large' : 'rejected');
        }
        if (!bytes) throw new ShaderPackProblem('too-large');
        return bytes;
      },
    };
  } catch (err) {
    zip.close();
    throw err;
  }
}

async function isRealDir(path: string): Promise<boolean> {
  const st = await lstat(path).catch(() => null);
  return st?.isDirectory() === true;
}

/** 读文件，最多 limit 字节；超出时 too-large。不跟随符号链接 */
async function readBounded(path: string, limit: number): Promise<Uint8Array> {
  const st = await lstat(path).catch(() => null);
  if (!st?.isFile()) throw new ShaderPackProblem('unreadable');
  if (st.size > limit) throw new ShaderPackProblem('too-large');
  let fh: FileHandle;
  try {
    fh = await open(path, 'r');
  } catch {
    throw new ShaderPackProblem('unreadable');
  }
  try {
    // 多读一个字节：文件在 stat 之后变大也能发现
    const buf = Buffer.alloc(Math.min(st.size, limit) + 1);
    let total = 0;
    for (;;) {
      const { bytesRead } = await fh.read(buf, total, buf.length - total, total);
      if (bytesRead === 0) break;
      total += bytesRead;
      if (total > limit) throw new ShaderPackProblem('too-large');
      if (total === buf.length) break;
    }
    return new Uint8Array(buf.buffer, buf.byteOffset, total);
  } catch (err) {
    if (err instanceof ShaderPackProblem) throw err;
    throw new ShaderPackProblem('unreadable');
  } finally {
    await fh.close().catch(() => undefined);
  }
}

async function openFolderSource(dir: string, limits: ShaderPackLimits, deadline: Deadline): Promise<PackSource> {
  let root: string | null = null;
  if (await isRealDir(join(dir, 'shaders'))) root = join(dir, 'shaders');
  else {
    const subs = await readdir(dir, { withFileTypes: true }).catch(() => null);
    if (subs === null) throw new ShaderPackProblem('unreadable');
    for (const e of subs.filter((s) => s.isDirectory() && !s.isSymbolicLink()).map((s) => s.name).sort()) {
      if (await isRealDir(join(dir, e, 'shaders'))) {
        root = join(dir, e, 'shaders');
        break;
      }
    }
  }
  if (root === null) throw new ShaderPackProblem('no-shaders');

  const entries: SourceEntry[] = [];
  const stampLines: string[] = [];
  let visited = 0;
  const walk = async (abs: string, rel: string, depth: number): Promise<void> => {
    check(deadline);
    const list = await readdir(abs, { withFileTypes: true }).catch(() => null);
    if (list === null) throw new ShaderPackProblem('unreadable');
    visited += list.length;
    if (visited > limits.walkEntries) throw new ShaderPackProblem('too-many-files');
    for (const e of list.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      // 符号链接和联接点（Windows 上也报成符号链接）一律不跟随：不能借它读到光影包外面的文件
      if (e.isSymbolicLink()) continue;
      const path = rel === '' ? e.name : `${rel}/${e.name}`;
      const full = join(abs, e.name);
      if (e.isDirectory()) {
        if (depth < limits.depth) await walk(full, path, depth + 1);
        continue;
      }
      if (!e.isFile()) continue;
      const kind = classify(path);
      if (!kind) continue;
      checkPath(path);
      const st = await lstat(full).catch(() => null);
      if (!st?.isFile()) continue;
      if (kind === 'data' && st.size > limits.dataBytes) continue;
      if (st.size > entryLimit(kind, limits)) throw new ShaderPackProblem('too-large');
      entries.push({ path, kind, ref: full });
      stampLines.push(`${path}:${st.size}:${st.mtimeMs}`);
      if (entries.length > limits.files) throw new ShaderPackProblem('too-many-files');
    }
  };
  await walk(root, '', 0);
  return {
    entries,
    stamp: `dir:${createHash('sha256').update(stampLines.join('\n')).digest('hex')}`,
    close: () => undefined,
    read: (entry, limit) => readBounded(entry.ref, limit),
  };
}

const utf8 = new TextDecoder('utf-8');

/** 读出全部收录的文件，按上限检查，算出按内容的 id */
async function loadContent(source: PackSource, limits: ShaderPackLimits, deadline: Deadline): Promise<{ id: string; files: Record<string, string>; textures: Record<string, Uint8Array> }> {
  const files: Record<string, string> = Object.create(null) as Record<string, string>;
  const textures: Record<string, Uint8Array> = Object.create(null) as Record<string, Uint8Array>;
  const id = createHash('sha256');
  let textTotal = 0;
  let total = 0;
  for (const entry of [...source.entries].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
    check(deadline);
    const bytes = await source.read(entry, entryLimit(entry.kind, limits));
    check(deadline);
    // data 是后来才收的。不计入 id，否则已保存的工程会找不到原来的包
    if (entry.kind !== 'data') id.update(`${entry.path}\0${entry.kind}\0${createHash('sha256').update(bytes).digest('hex')}\n`);
    if (entry.kind === 'text' || entry.path.toLowerCase().endsWith('.mcmeta')) {
      let text = utf8.decode(bytes);
      if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
      // 非法字节解码成 U+FFFD 会变长：按解码后的 UTF-8 长度计，和 shaderPackDataSchema 一致
      const size = Buffer.byteLength(text, 'utf8');
      if (size > limits.textBytes || (textTotal += size) > limits.textTotal || (total += size) > limits.total) throw new ShaderPackProblem('too-large');
      files[entry.path] = text;
    } else {
      if ((total += bytes.byteLength) > limits.total) throw new ShaderPackProblem('too-large');
      textures[entry.path] = bytes;
    }
  }
  // Object.create(null) 是为了不让 __proto__ 之类的键出事；交出去的是普通对象（结构化克隆和 zod 都按普通对象处理）
  return { id: id.digest('hex'), files: { ...files }, textures: { ...textures } };
}

async function withTimeout<T>(task: (deadline: Deadline) => Promise<T>, ms: number): Promise<T> {
  const deadline: Deadline = { at: Date.now() + ms };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ShaderPackProblem('timeout')), Math.max(0, ms));
  });
  const run = task(deadline);
  // 超时后任务自己会在下一次 check 时停下；它之后的失败不再有人关心
  run.catch(() => undefined);
  try {
    return await Promise.race([run, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function mapPool<T, R>(items: readonly T[], n: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const k = next++;
      out[k] = await fn(items[k]!);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, items.length)) }, worker));
  return out;
}

interface Candidate {
  /** 文件或文件夹名（zip 保留扩展名，和游戏里的光影列表一致） */
  name: string;
  /** 完整路径 */
  path: string;
  kind: 'zip' | 'folder';
}

const problemCode = (err: unknown): ShaderPackErrorCode => (err instanceof ShaderPackProblem ? err.code : 'unreadable');

function openSource(c: Candidate, limits: ShaderPackLimits, deadline: Deadline): Promise<PackSource> {
  return c.kind === 'zip' ? openZipSource(c.path, limits, deadline) : openFolderSource(c.path, limits, deadline);
}

/** 一个 shaderpacks 文件夹里的候选：.zip 文件和子文件夹（不跟随符号链接） */
async function listCandidates(dir: string, max: number): Promise<Candidate[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const out: Candidate[] = [];
  for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (out.length >= max) break;
    if (e.isSymbolicLink()) continue;
    const path = join(dir, e.name);
    if (e.isFile() && e.name.toLowerCase().endsWith('.zip')) out.push({ name: e.name, path, kind: 'zip' });
    else if (e.isDirectory()) out.push({ name: e.name, path, kind: 'folder' });
  }
  return out;
}

export interface ShaderPackServiceOptions {
  gameEnv: CandidateEnv;
  /** 候选游戏目录（和资源包同一份：用户选过的、官方默认的、已登记的本机原版来源所在的） */
  gameDirs(): readonly string[];
  /** 生效的原版基底对应的 MC_VERSION（mcVersionFromGameVersion） */
  mcVersion(): number;
  log: Logger;
  limits?: Partial<ShaderPackLimits>;
}

export class ShaderPackService {
  private readonly limits: ShaderPackLimits;
  /** 上一次扫描里能读的光影包：id → 候选。readShaderPack 只认这里面的 */
  private known = new Map<string, Candidate>();
  /** 路径 → 上次算 id 时的 stamp 和 id，内容没变就不重读 */
  private readonly ids = new Map<string, { stamp: string; id: string }>();
  private scanning: Promise<ShaderPackInfo[]> | null = null;

  constructor(private readonly opts: ShaderPackServiceOptions) {
    this.limits = { ...SHADER_PACK_LIMITS, ...opts.limits };
  }

  /** 扫描本机的 shaderpacks 文件夹。同时只跑一次，重复调用共用结果。不抛错 */
  list(): Promise<ShaderPackInfo[]> {
    this.scanning ??= this.scan().finally(() => {
      this.scanning = null;
    });
    return this.scanning;
  }

  private async scan(): Promise<ShaderPackInfo[]> {
    const candidates: Candidate[] = [];
    const seenPaths = new Set<string>();
    for (const folder of await discoverLauncherFolders(this.opts.gameEnv, this.opts.gameDirs(), 'shaderpacks')) {
      for (const c of await listCandidates(folder.path, this.limits.maxPacks - candidates.length)) {
        const key = resolvePath(c.path).toLowerCase();
        if (seenPaths.has(key)) continue;
        seenPaths.add(key);
        candidates.push(c);
      }
      if (candidates.length >= this.limits.maxPacks) break;
    }
    const results = await mapPool(candidates, this.limits.concurrency, async (c) => {
      try {
        return { c, id: await withTimeout((d) => this.identify(c, d), this.limits.scanTimeoutMs) };
      } catch (err) {
        const error = problemCode(err);
        this.opts.log.warn('shaders', 'shader pack unavailable', { name: c.name, error });
        return { c, error };
      }
    });
    const known = new Map<string, Candidate>();
    const out: ShaderPackInfo[] = [];
    const listed = new Set<string>();
    for (const r of results) {
      const name = r.c.name.slice(0, 512);
      if ('error' in r) {
        const id = createHash('sha256').update(`unavailable\0${resolvePath(r.c.path).toLowerCase()}`).digest('hex');
        if (listed.has(id)) continue;
        listed.add(id);
        out.push({ id, name, error: r.error });
        continue;
      }
      // 同一个光影包出现在几个文件夹里（或者 zip 和解压出的文件夹都在）：列一次，用先找到的那份
      if (listed.has(r.id)) continue;
      listed.add(r.id);
      known.set(r.id, r.c);
      out.push({ id: r.id, name });
    }
    this.known = known;
    return out;
  }

  /** 算一个候选的 id；内容没变时用缓存 */
  private async identify(c: Candidate, deadline: Deadline): Promise<string> {
    const cached = this.ids.get(c.path);
    if (c.kind === 'zip' && cached) {
      const st = await stat(c.path).catch(() => null);
      if (st && cached.stamp === `zip:${st.size}:${st.mtimeMs}`) return cached.id;
    }
    const source = await openSource(c, this.limits, deadline);
    try {
      if (cached && cached.stamp === source.stamp) return cached.id;
      const { id } = await loadContent(source, this.limits, deadline);
      this.ids.set(c.path, { stamp: source.stamp, id });
      return id;
    } finally {
      source.close();
    }
  }

  /** 读出光影包交给引擎。id 不在扫描结果里、包读不了、内容和扫描时不同时返回 null */
  async read(id: string): Promise<ShaderPackData | null> {
    let c = this.known.get(id);
    if (!c) {
      await this.list();
      c = this.known.get(id);
    }
    if (!c) return null;
    const candidate = c;
    try {
      const content = await withTimeout(async (deadline) => {
        const source = await openSource(candidate, this.limits, deadline);
        try {
          return { ...(await loadContent(source, this.limits, deadline)), stamp: source.stamp };
        } finally {
          source.close();
        }
      }, this.limits.readTimeoutMs);
      if (content.id !== id) {
        // 扫描之后被改过：让页面重新扫描，不交出和 id 不符的内容
        this.ids.delete(candidate.path);
        this.known.delete(id);
        this.opts.log.warn('shaders', 'shader pack changed since scan', { name: candidate.name });
        return null;
      }
      this.ids.set(candidate.path, { stamp: content.stamp, id });
      const data = { files: content.files, textures: content.textures, mcVersion: this.opts.mcVersion() };
      const checked = shaderPackDataSchema.safeParse(data);
      if (!checked.success) {
        this.opts.log.warn('shaders', 'shader pack failed validation', { name: candidate.name });
        return null;
      }
      return checked.data;
    } catch (err) {
      this.opts.log.warn('shaders', 'shader pack unreadable', { name: candidate.name, error: problemCode(err) });
      return null;
    }
  }
}
