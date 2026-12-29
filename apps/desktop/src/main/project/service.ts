// 工程文件的读写（docs/01-product-architecture.md 1.9）与最近的工程。
// 路径只在主进程：渲染进程拿到的是句柄（打开、保存过的工程）和最近工程的 id。路径的来源只有主进程的对话框
// 和这里记下的最近工程列表（它本身也只来自对话框选过的路径）。
import { randomUUID } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import {
  MAX_PROJECT_BYTES,
  MAX_RECENTS,
  PROJECT_FORMAT_VERSION,
  ProjectFileSchema,
  type OpenedProject,
  type ProjectData,
  type ProjectFile,
  type ProjectOpenFailure,
  type ProjectOpenResult,
  type ProjectRecoverResult,
  type ProjectSaveResult,
  PROJECT_KINDS,
  projectKind,
  type ProjectKind,
  type RecentProject,
  type RecoveryInfo,
} from '../../shared/project';
import { animationImageSlots, collectProjectMedia, withOfflineImages, type ProjectMediaRef } from '../../shared/project-media';
import { ProjectImageLinks } from './image-links';
import { libraryHints } from './media-hints';
import type { UserModelStore } from '../resources/models';
import type { FileGrants } from '../file-grants';
import type { Logger } from '../logger';
import { jsonText, writeJsonAtomic } from '../settings-store';
import type { RecoveryStore } from './recovery';
import { ProjectHistory } from './history';
import { projectLock, type LockSource } from './project-lock';
import { z } from 'zod';
import { UserVideoStore } from '../resources/videos';
import { UserSkinStore } from '../resources/skins';
import type { TrustedScripts } from '../trusted-scripts';

type Json = ProjectData['params'][string];

const FILE_REF = /^file:([0-9a-fA-F-]{36})$/;

const RecentsFileSchema = z.object({
  formatVersion: z.literal(1),
  items: z.array(z.strictObject({ path: z.string().min(1).max(4096), name: z.string().max(200), at: z.string().max(64), kind: z.enum(PROJECT_KINDS).optional().catch(undefined) })).max(MAX_RECENTS).catch([]),
});

export interface ProjectServiceOptions {
  userDataDir: string;
  appVersion: string;
  grants: FileGrants;
  skins?: UserSkinStore;
  videos?: UserVideoStore;
  models?: UserModelStore;
  lockSource?: LockSource;
  /** 崩溃恢复的副本（不给就没有恢复） */
  recovery?: RecoveryStore;
  /** 存盘时记下工程里认过的脚本 */
  trustedScripts?: TrustedScripts;
  log: Logger;
}

export class ProjectService {
  private readonly history: ProjectHistory;
  /** 句柄 → 路径 */
  private readonly handles = new Map<string, string>();
  private recentsList: { path: string; name: string; at: string; kind?: ProjectKind | undefined }[] = [];
  /** 最近工程的路径 → 这次运行里的 id */
  private readonly recentIds = new Map<string, string>();
  private loaded: Promise<void> | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  private readonly skins: UserSkinStore;
  private readonly videos: UserVideoStore;
  readonly images: ProjectImageLinks;

  constructor(private readonly opts: ProjectServiceOptions) {
    this.history = new ProjectHistory(opts.userDataDir);
    this.images = new ProjectImageLinks(opts.userDataDir, opts.grants);
    this.videos = opts.videos ?? new UserVideoStore(opts.userDataDir);
    this.skins = opts.skins ?? new UserSkinStore(opts.userDataDir);
  }

  private async missingRefs(refs: readonly ProjectMediaRef[], type: 'skin' | 'video'): Promise<{ key: string; id: string }[]> {
    const missing: { key: string; id: string }[] = [];
    for (const { kind, id, uses } of refs) {
      if (kind !== type) continue;
      if (await (type === 'skin' ? this.skins.read(id) : this.videos.has(id))) continue;
      const keys = new Set(uses.map((u) => u.key ?? u.label));
      for (const key of keys) missing.push({ key, id });
    }
    return missing;
  }

  private get recentsFile(): string {
    return join(this.opts.userDataDir, 'recents.json');
  }

  private load(): Promise<void> {
    this.loaded ??= (async () => {
      try {
        const raw: unknown = JSON.parse(await readFile(this.recentsFile, 'utf8'));
        const parsed = RecentsFileSchema.safeParse(raw);
        this.recentsList = parsed.success ? parsed.data.items : [];
      } catch {
        this.recentsList = [];
      }
    })();
    return this.loaded;
  }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private idFor(path: string): string {
    let id = this.recentIds.get(path);
    if (!id) {
      id = randomUUID();
      this.recentIds.set(path, id);
    }
    return id;
  }

  private async remember(path: string, kind: ProjectKind): Promise<void> {
    await this.load();
    const name = basename(path, extname(path));
    this.recentsList = [{ path, name, at: new Date().toISOString(), kind }, ...this.recentsList.filter((r) => r.path !== path)].slice(0, MAX_RECENTS);
    await writeJsonAtomic(this.recentsFile, { formatVersion: 1, items: this.recentsList }).catch((error: unknown) => this.opts.log.warn('project', 'failed to write recents', { error }));
  }

  private register(path: string): string {
    for (const [h, p] of this.handles) if (p === path) return h;
    const handle = randomUUID();
    this.handles.set(handle, path);
    return handle;
  }

  async recents(): Promise<RecentProject[]> {
    await this.load();
    return this.recentsList.map((r) => ({ id: this.idFor(r.path), name: r.name, folder: dirname(r.path), at: r.at, ...(r.kind ? { kind: r.kind } : {}) }));
  }

  /** 打开一个路径（来自主进程的对话框或最近工程列表） */
  async openPath(path: string): Promise<ProjectOpenResult> {
    let bytes: Buffer;
    try {
      const info = await stat(path);
      if (!info.isFile()) return { ok: false, error: 'missing' };
      if (info.size > MAX_PROJECT_BYTES) return { ok: false, error: 'too-large' };
      bytes = await readFile(path);
    } catch {
      return { ok: false, error: 'missing' };
    }
    let raw: unknown;
    try {
      raw = JSON.parse(bytes.toString('utf8'));
    } catch {
      return { ok: false, error: 'unreadable' };
    }
    const parsed = this.parse(raw);
    if (!('file' in parsed)) return parsed;
    const loaded = await this.fromFile(parsed.file);
    const name = basename(path, extname(path));
    const handle = this.register(path);
    await this.remember(path, projectKind(loaded.data));
    return { ok: true, handle, name, ...loaded, data: { ...loaded.data, name: loaded.data.name || name } };
  }

  private parse(raw: unknown): { file: ProjectFile } | ProjectOpenFailure {
    if (raw && typeof raw === 'object' && typeof (raw as { formatVersion?: unknown }).formatVersion === 'number' && (raw as { formatVersion: number }).formatVersion > PROJECT_FORMAT_VERSION) {
      return { ok: false, error: 'too-new' };
    }
    const parsed = ProjectFileSchema.safeParse(raw);
    return parsed.success ? { file: parsed.data } : { ok: false, error: 'invalid' };
  }

  /** 磁盘上的内容 → 界面用的：本机路径换成这次运行签发的引用，找不到的列出来 */
  private async fromFile(file: ProjectFile): Promise<Pick<OpenedProject, 'data' | 'missingFiles' | 'missingSkins' | 'missingVideos' | 'unapprovedFiles'>> {
    const params: Record<string, Json> = { ...file.params };
    const missingFiles: string[] = [];
    const offlineImages: NonNullable<ProjectData['offlineImages']> = { params: {}, layers: {} };
    let unapprovedFiles = 0;
    // 同一张图有多个使用点时只发一份引用，逐个检查凭据，不能借同名文件转授。
    const issued = new Map<string, Awaited<ReturnType<ProjectImageLinks['restore']>>>();
    const issue = async (path: string, key: string) => {
      const stamp = file.imageProofs?.[key];
      const identity = JSON.stringify([path, stamp?.hash, stamp?.proof]);
      const known = issued.get(identity) ?? await this.images.restore(path, stamp);
      issued.set(identity, known);
      if (known.needsPermission) unapprovedFiles++;
      return known;
    };
    // 磁盘文档不得直接提供当前进程签发的引用。
    for (const [key, value] of Object.entries(params)) if (typeof value === 'string' && FILE_REF.test(value)) delete params[key];
    for (const [key, p] of Object.entries(file.files)) {
      delete params[key];
      const link = await issue(p, 'p:' + key);
      if (link.offline) {
        offlineImages.params[key] = link.ref;
        missingFiles.push(key);
      } else params[key] = 'file:' + link.ref;
    }
    // animationFiles：图片、披风和嵌套模板图层。未知图层和非图片字段一律不签发引用。
    const animation = file.animation;
    if (animation) {
      for (const image of animationImageSlots(animation)) {
        if (FILE_REF.test(image.get())) image.set('');
        if (image.get() !== '' || !Object.hasOwn(file.animationFiles, image.slot)) continue;
        const link = await issue(file.animationFiles[image.slot]!, 'l:' + image.slot);
        if (link.offline) {
          offlineImages.layers[image.slot] = link.ref;
          missingFiles.push(image.label);
        } else image.set('file:' + link.ref);
      }
    }
    const data: ProjectData = {
      name: file.name,
      template: file.template,
      params,
      output: file.output,
      export: file.export,
      preview: file.preview,
      audio: file.audio,
      resourceHint: file.resourceHint,
      ...(file.mediaHints && { mediaHints: file.mediaHints }),
      ...(file.dependencyLock && { dependencyLock: file.dependencyLock }),
      ...(file.assetSource && animation && { assetSource: file.assetSource }),
      ...(missingFiles.length > 0 && { offlineImages }),
      ...(animation ? { animation } : {}),
      ...(file.shader ? { shader: file.shader } : {}),
    };
    // 查皮肤、视频时无须为了离线图片再复制整份动画。
    const refs = collectProjectMedia({ ...data, offlineImages: undefined });
    const [missingSkins, missingVideos] = await Promise.all([this.missingRefs(refs, 'skin'), this.missingRefs(refs, 'video')]);
    return { data, missingFiles, ...(unapprovedFiles > 0 && { unapprovedFiles }), missingSkins, missingVideos };
  }

  openRecent(id: string): Promise<ProjectOpenResult> {
    return this.serial(async () => {
      await this.load();
      const entry = this.recentsList.find((r) => this.recentIds.get(r.path) === id);
      if (!entry) return { ok: false, error: 'missing' } as const;
      const result = await this.openPath(entry.path);
      // 打不开的从列表里去掉
      if (!result.canceled && !result.ok && result.error === 'missing') {
        this.recentsList = this.recentsList.filter((r) => r.path !== entry.path);
        await writeJsonAtomic(this.recentsFile, { formatVersion: 1, items: this.recentsList }).catch(() => undefined);
      }
      return result;
    });
  }

  /** 已有句柄的工程保存到原处；句柄未知时由调用方转为“另存为” */
  pathOf(handle: string): string | null {
    return this.handles.get(handle) ?? null;
  }

  versions(handle: string) {
    const path = this.pathOf(handle);
    return this.serial(async () => path ? this.history.list(path) : []);
  }

  /** 版本只打开为新副本。即使直接按保存，也不能覆盖当前文件。 */
  openVersion(handle: string, id: string): Promise<ProjectRecoverResult> {
    return this.serial(async (): Promise<ProjectRecoverResult> => {
      const path = this.pathOf(handle);
      if (!path) return { ok: false, error: 'missing' };
      try {
        const raw = await this.history.read(path, id);
        if (raw === null) return { ok: false, error: 'missing' };
        const parsed = this.parse(raw);
        if (!('file' in parsed)) return parsed;
        return { ok: true, handle: null, name: null, ...(await this.fromFile(parsed.file)) };
      } catch {
        return { ok: false, error: 'unreadable' };
      }
    });
  }

  /**
   * 选好位置再写。外部客户端发起的保存带 allowed：对话框开着时用户收回了授权，选完也不写；
   * 已经开始写盘的那一次写完（原子替换，不会留半个文件）
   */
  async savePicked(pick: () => Promise<string | null> | string, data: ProjectData, allowed: () => boolean = () => true): Promise<ProjectSaveResult> {
    if (!allowed()) return { canceled: true };
    const path = await pick();
    return path && allowed() ? this.saveTo(path, data) : { canceled: true };
  }

  /** 写到一个路径（来自主进程的保存对话框或已有句柄） */
  saveTo(path: string, data: ProjectData): Promise<ProjectSaveResult> {
    return this.serial(async () => {
      const file = await this.toFile(data, true);
      // 打开时会拒绝超过上限的文件：宁可现在说存不下，也不写一份打不开的，更不能盖掉原来那份
      const serialized = jsonText(file);
      if (Buffer.byteLength(serialized) > MAX_PROJECT_BYTES) return { ok: false, error: 'save-too-large' } as const;
      try {
        await this.history.backup(path, serialized);
      } catch {
        this.opts.log.warn('project', 'previous version could not be saved');
        return { ok: false, error: 'backup-failed' } as const;
      }
      try {
        await writeJsonAtomic(path, file, { durable: true });
        void this.opts.trustedScripts?.keep(data.animation?.script?.code);
      } catch (error) {
        this.opts.log.warn('project', 'save failed', { error });
        return { ok: false, error: 'not-writable' } as const;
      }
      const handle = this.register(path);
      await this.remember(path, projectKind(data));
      return { ok: true, handle, name: basename(path, extname(path)), ...(file.mediaHints && { mediaHints: file.mediaHints }),
        ...(file.dependencyLock && { dependencyLock: file.dependencyLock }) } as const;
    });
  }

  /** 界面交来的内容 → 磁盘上的：file: 引用换成本机路径 */
  private async toFile(raw: ProjectData, saved = false) {
    const data = withOfflineImages(raw);
    // 恢复稿只带已有记录。资源盘暂不可用时优先保住工程，保留原记录并让界面提示核验。
    const dependencyLock = saved && this.opts.lockSource
      ? await projectLock(data, this.opts.lockSource, 'save').catch(() => {
        this.opts.log.warn('project', 'dependency versions could not be verified');
        return data.dependencyLock ?? { formatVersion: 1 as const, templates: [], stack: null };
      })
      : data.dependencyLock;
    const mediaHints = await libraryHints(this.opts.userDataDir, this.opts.models, data);
    const imageProofs: NonNullable<ProjectFile['imageProofs']> = {};
    const params: Record<string, Json> = {};
    const files: Record<string, string> = {};
    for (const [key, value] of Object.entries(data.params)) {
      const m = typeof value === 'string' ? FILE_REF.exec(value) : null;
      if (!m) {
        params[key] = value;
        continue;
      }
      // file: 引用换成本机路径；引用无效（不是这次运行签发的）就不存，打开时回到默认值
      const link = await this.images.persist(m[1]!);
      if (link) {
        files[key] = link.path;
        imageProofs['p:' + key] = link.stamp;
      }
    }
    // 图片图层的 file: 引用：文档里存成空，路径记进 animationFiles（引用只在这次运行有效）
    let animation = data.animation;
    const animationFiles: Record<string, string> = {};
    if (animation && animationImageSlots(animation).some((l) => FILE_REF.test(l.get()))) {
      animation = structuredClone(animation);
      for (const image of animationImageSlots(animation)) {
        const m = FILE_REF.exec(image.get());
        if (!m) continue;
        const link = await this.images.persist(m[1]!);
        if (link) {
          animationFiles[image.slot] = link.path;
          imageProofs['l:' + image.slot] = link.stamp;
        }
        image.set('');
      }
    }
    return {
      formatVersion: PROJECT_FORMAT_VERSION,
      appVersion: this.opts.appVersion,
      name: data.name,
      template: data.template,
      params,
      output: data.output,
      export: data.export,
      preview: data.preview,
      ...(data.audio ? { audio: data.audio } : {}),
      files,
      resourceHint: data.resourceHint,
      ...(mediaHints.length && { mediaHints }),
      ...(dependencyLock && { dependencyLock }),
      ...(data.assetSource && animation && { assetSource: data.assetSource }),
      ...(Object.keys(imageProofs).length > 0 && { imageProofs }),
      // 自建动画（docs/animation-editor.md 5.1）：旧工程没有这一项
      ...(animation ? { animation } : {}),
      ...(Object.keys(animationFiles).length > 0 ? { animationFiles } : {}),
      // 光影（2026-12-15）：只记光影包的标识和选项，光影包本身不随工程走
      ...(data.shader ? { shader: data.shader } : {}),
    };
  }

  // ---- 崩溃恢复（recovery.ts）----

  writeRecovery(handle: string | null, data: ProjectData | null): Promise<void> {
    // 收集图片摘要可能跨越另一次保存，清空副本不能抢在更早的写入前面。
    return this.serial(async () => {
      if (!data) return this.opts.recovery?.clear();
      await this.opts.recovery?.write(handle ? this.pathOf(handle) : null, await this.toFile(data));
      await this.opts.trustedScripts?.keep(data.animation?.script?.code);
    });
  }

  async recoveryInfo(): Promise<RecoveryInfo | null> {
    return (await this.opts.recovery?.listPrevious(true))?.[0] ?? null;
  }

  async recoveryList(): Promise<RecoveryInfo[]> {
    return this.opts.recovery?.listPrevious() ?? [];
  }

  async restoreRecovery(id: string): Promise<ProjectRecoverResult> {
    const left = await this.opts.recovery?.readPrevious(id);
    if (!left) return { ok: false, error: 'missing' };
    const loaded = await this.fromFile(left.project);
    // 原文件还在才接着用它；不在了就当没存过，保存时重新选位置
    const alive = left.path !== null && (await stat(left.path).then((i) => i.isFile(), () => false));
    return { ok: true, handle: alive ? this.register(left.path!) : null, name: left.path ? basename(left.path, extname(left.path)) : null, ...loaded };
  }

  async discardRecovery(id: string): Promise<boolean> {
    return this.opts.recovery?.discardPrevious(id) ?? false;
  }
}
