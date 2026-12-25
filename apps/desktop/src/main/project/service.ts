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
import { layerImage } from '../../shared/animation/schema';
import type { FileGrants } from '../file-grants';
import type { Logger } from '../logger';
import { jsonText, writeJsonAtomic } from '../settings-store';
import type { RecoveryStore } from './recovery';
import { z } from 'zod';
import { UserVideoStore } from '../resources/videos';
import { SkinValueSchema, VideoValueSchema } from '@allay/template-sdk';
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
  /** 崩溃恢复的副本（不给就没有恢复） */
  recovery?: RecoveryStore;
  /** 存盘时记下工程里认过的脚本 */
  trustedScripts?: TrustedScripts;
  log: Logger;
}

export class ProjectService {
  /** 句柄 → 路径 */
  private readonly handles = new Map<string, string>();
  private recentsList: { path: string; name: string; at: string; kind?: ProjectKind | undefined }[] = [];
  /** 最近工程的路径 → 这次运行里的 id */
  private readonly recentIds = new Map<string, string>();
  private loaded: Promise<void> | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  private readonly skins: UserSkinStore;
  private readonly videos: UserVideoStore;

  constructor(private readonly opts: ProjectServiceOptions) {
    this.videos = opts.videos ?? new UserVideoStore(opts.userDataDir);
    this.skins = opts.skins ?? new UserSkinStore(opts.userDataDir);
  }

  private async missingRefs(data: ProjectData, type: 'skin' | 'video'): Promise<{ key: string; id: string }[]> {
    const refs = new Map<string, Set<string>>();
    const collect = (key: string, value: unknown) => {
      const ref = type === 'skin' ? SkinValueSchema.safeParse(value).data : VideoValueSchema.safeParse(value).data;
      if (!ref || !('id' in ref)) return;
      const keys = refs.get(ref.id) ?? new Set<string>();
      keys.add(key);
      refs.set(ref.id, keys);
    };
    for (const [key, value] of Object.entries(data.params)) collect(key, value);
    for (const param of data.animation?.params ?? []) if (param.type === type) collect(param.key, param.default);
    const missing: { key: string; id: string }[] = [];
    for (const [id, keys] of refs) {
      if (await (type === 'skin' ? this.skins.read(id) : this.videos.has(id))) continue;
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
  private async fromFile(file: ProjectFile): Promise<Pick<OpenedProject, 'data' | 'missingFiles' | 'missingSkins' | 'missingVideos'>> {
    const params: Record<string, Json> = { ...file.params };
    const missingFiles: string[] = [];
    // files：texture 参数的本机图片。还在的签发新的引用，丢了的回到默认值并提示（1.9）
    for (const [key, p] of Object.entries(file.files)) {
      delete params[key];
      try {
        const info = await stat(p);
        if (!info.isFile()) throw new Error('not a file');
        params[key] = `file:${this.opts.grants.grant(p)}`;
      } catch {
        missingFiles.push(key);
      }
    }
    // animationFiles：图片图层的本机图片，规则同 files（丢了的图层不画图片，并提示图层名）
    let animation = file.animation;
    if (animation) {
      const entries = Object.entries(file.animationFiles);
      if (entries.length > 0) animation = structuredClone(animation);
      for (const [layerId, p] of entries) {
        const layer = animation.layers.find((l) => l.id === layerId);
        const image = layer && layerImage(layer);
        if (!layer || image?.get() !== '') continue;
        try {
          const info = await stat(p);
          if (!info.isFile()) throw new Error('not a file');
          image.set(`file:${this.opts.grants.grant(p)}`);
        } catch {
          missingFiles.push(layer.name);
        }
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
      ...(animation ? { animation } : {}),
      ...(file.shader ? { shader: file.shader } : {}),
    };
    return { data, missingFiles, missingSkins: await this.missingRefs(data, 'skin'), missingVideos: await this.missingRefs(data, 'video') };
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
      const file = this.toFile(data);
      // 打开时会拒绝超过上限的文件：宁可现在说存不下，也不写一份打不开的，更不能盖掉原来那份
      if (Buffer.byteLength(jsonText(file)) > MAX_PROJECT_BYTES) return { ok: false, error: 'save-too-large' } as const;
      try {
        await writeJsonAtomic(path, file, { durable: true });
        void this.opts.trustedScripts?.keep(data.animation?.script?.code);
      } catch (error) {
        this.opts.log.warn('project', 'save failed', { error });
        return { ok: false, error: 'not-writable' } as const;
      }
      const handle = this.register(path);
      await this.remember(path, projectKind(data));
      return { ok: true, handle, name: basename(path, extname(path)) } as const;
    });
  }

  /** 界面交来的内容 → 磁盘上的：file: 引用换成本机路径 */
  private toFile(data: ProjectData) {
    const params: Record<string, Json> = {};
    const files: Record<string, string> = {};
    for (const [key, value] of Object.entries(data.params)) {
      const m = typeof value === 'string' ? FILE_REF.exec(value) : null;
      if (!m) {
        params[key] = value;
        continue;
      }
      // file: 引用换成本机路径；引用无效（不是这次运行签发的）就不存，打开时回到默认值
      const p = this.opts.grants.resolve(m[1]!);
      if (p) files[key] = p;
    }
    // 图片图层的 file: 引用：文档里存成空，路径记进 animationFiles（引用只在这次运行有效）
    let animation = data.animation;
    const animationFiles: Record<string, string> = {};
    if (animation?.layers.some((l) => layerImage(l)?.get().startsWith('file:'))) {
      animation = structuredClone(animation);
      for (const l of animation.layers) {
        const image = layerImage(l);
        const m = image && FILE_REF.exec(image.get());
        if (!m) continue;
        const p = this.opts.grants.resolve(m[1]!);
        if (p) animationFiles[l.id] = p;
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
      // 自建动画（docs/animation-editor.md 5.1）：旧工程没有这一项
      ...(animation ? { animation } : {}),
      ...(Object.keys(animationFiles).length > 0 ? { animationFiles } : {}),
      // 光影（2026-12-15）：只记光影包的标识和选项，光影包本身不随工程走
      ...(data.shader ? { shader: data.shader } : {}),
    };
  }

  // ---- 崩溃恢复（recovery.ts）----

  async writeRecovery(handle: string | null, data: ProjectData | null): Promise<void> {
    if (!data) return this.opts.recovery?.clear();
    await this.opts.recovery?.write(handle ? this.pathOf(handle) : null, this.toFile(data));
    await this.opts.trustedScripts?.keep(data.animation?.script?.code);
  }

  async recoveryInfo(): Promise<RecoveryInfo | null> {
    const left = await this.opts.recovery?.readPrevious();
    if (!left) return null;
    const parsed = this.parse(left.project);
    if (!('file' in parsed)) {
      this.opts.log.warn('recovery', 'previous copy is not a project', { error: parsed.error });
      return null;
    }
    return { name: left.path ? basename(left.path, extname(left.path)) : parsed.file.name, savedAt: left.savedAt };
  }

  async restoreRecovery(): Promise<ProjectRecoverResult> {
    const left = await this.opts.recovery?.readPrevious();
    if (!left) return { ok: false, error: 'missing' };
    const parsed = this.parse(left.project);
    if (!('file' in parsed)) return parsed;
    const loaded = await this.fromFile(parsed.file);
    // 原文件还在才接着用它；不在了就当没存过，保存时重新选位置
    const alive = left.path !== null && (await stat(left.path).then((i) => i.isFile(), () => false));
    return { ok: true, handle: alive ? this.register(left.path!) : null, name: left.path ? basename(left.path, extname(left.path)) : null, ...loaded };
  }

  async discardRecovery(): Promise<void> {
    await this.opts.recovery?.discardPrevious();
  }
}
