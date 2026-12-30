/// <reference types="vite/client" />
// 内嵌的建模组件（docs/model-editor.md 第 6 节，docs/decisions.md“由用户下载、内嵌的 Blockbench”）：下载、校验、删除、模型的进出。
// 视图和隔离在 model-tool-view.ts。
//
// 边界：
// - 组件是谁、地址、大小和 SHA-256 写死在 packages/optional/<名字>/src/model-tool.ts；没有这个模块、或地址还没有填，就没有这个功能。
// - 只在用户点“下载”后、只在主进程联网。只用 https、默认端口，主机只认下面三个，重定向逐跳检查。
//   请求只带固定的 User-Agent 和 Accept，不带任何用户信息。
// - 先写临时文件，大小和 SHA-256 都对才改名；每次打开前再校验一遍。不解压。
// - 组件交回来的模型照导入的规矩重新校验，存成模型库里新的一个。
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ModelTool } from '@allay/host-api';
import { MAX_MODEL_BYTES, parseBbmodel } from '@allay/assets';
import { ComponentDraftSchema, type DraftInfo, type ModelDraftResult } from '../shared/editor-drafts';
import type { EditorDraftStore } from './editor-drafts';
import { ModelToolDownloadSchema, ModelToolInfoSchema, type ModelToolAction, type ModelToolBounds, type ModelToolError, type ModelToolFinishResult, type ModelToolOpenResult, type ModelToolState } from '../shared/model-tool';
import type { ImportModelResult, UserModelInfo } from '../shared/models';
import type { Logger } from './logger';
import type { ModelToolView } from './model-tool-view';
import { openZip } from './resources/zip';

const HOSTS = new Set(['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com']);
const USER_AGENT = 'Model-Tool-Downloader';
const MAX_REDIRECTS = 5;
const IDLE_TIMEOUT_MS = 60_000;

export interface FoundTool {
  id: string;
  tool: ModelTool;
}

export function discoverModelTool(modules = import.meta.glob<ModelTool>('../../../../packages/optional/*/src/model-tool.ts', { eager: true, import: 'default' })): FoundTool | null {
  for (const [path, tool] of Object.entries(modules)) {
    const id = path.split('/').at(-3) ?? '';
    const { download, ...info } = tool;
    if (/^[a-z][a-z0-9-]{0,31}$/.test(id) && ModelToolInfoSchema.safeParse(info).success && ModelToolDownloadSchema.safeParse(download).success) return { id, tool };
  }
  return null;
}

class ToolError extends Error {
  constructor(readonly code: ModelToolError, message: string) {
    super(message);
  }
}

export function checkToolUrl(raw: string): URL {
  const url = URL.parse(raw);
  if (!url || url.protocol !== 'https:' || !HOSTS.has(url.hostname) || url.port !== '' || url.username !== '' || url.password !== '') throw new ToolError('network', `host not allowed: ${url?.hostname ?? ''}`);
  return url;
}

async function sha256File(file: string): Promise<string> {
  const h = createHash('sha256');
  for await (const chunk of createReadStream(file)) h.update(chunk as Buffer);
  return h.digest('hex');
}

export interface ModelToolOptions {
  found: FoundTool | null;
  /** userData/model-tool */
  dir: string;
  log: Logger;
  models: {
    list(): Promise<UserModelInfo[]>;
    read(id: string): Promise<Uint8Array | null>;
    save(name: string, data: Uint8Array): Promise<ImportModelResult>;
  };
  view: ModelToolView;
  drafts?: Pick<EditorDraftStore, 'write' | 'endComponent'>;
  onChanged(state: ModelToolState): void;
  /** 组件开着时自己崩溃了；视图已经关掉 */
  onCrashed(reason: string): void;
  /** 测试用：代替官方地址的本机假服务。打包后的应用不给 */
  testOrigin?: string | null;
}

export class ModelToolService {
  private received = 0;
  private error: ModelToolError | null = null;
  private abort: AbortController | null = null;
  private editing: UserModelInfo | null = null;
  private collecting: Promise<unknown> = Promise.resolve();
  private latestDraft: { hash: string; info: DraftInfo } | null = null;

  constructor(private readonly o: ModelToolOptions) {}

  private get asset() {
    const { found } = this.o;
    // 文件名带版本：换了版本，旧的那份不算数
    return found?.tool.download ? { ...found.tool.download, file: join(this.o.dir, found.id, basename(new URL(found.tool.download.url).pathname)) } : null;
  }

  /** 没有这个模块、或组件还没有发布时为 null */
  async state(): Promise<ModelToolState | null> {
    const { asset } = this;
    if (!asset) return null;
    const { name, version, publisher, license, homepage } = this.o.found!.tool;
    const there = await stat(asset.file).then((s) => s.isFile() && s.size === asset.size, () => false);
    return { name, version, publisher, license, homepage, url: asset.url, size: asset.size, status: this.abort ? 'downloading' : there ? 'downloaded' : 'absent', received: this.received, error: this.error };
  }

  private async changed(): Promise<ModelToolState | null> {
    const state = await this.state();
    if (state) this.o.onChanged(state);
    return state;
  }

  async act(action: ModelToolAction): Promise<ModelToolState | null> {
    if (!this.asset) return null;
    if (action === 'cancel') this.abort?.abort();
    else if (action === 'download') await this.download();
    else if (!this.abort) {
      this.error = null;
      this.leave();
      try {
        await rm(join(this.o.dir, this.o.found!.id), { recursive: true, force: true });
        await this.o.view.clear();
      } catch {
        this.error = 'disk';
      }
    }
    return this.changed();
  }

  private async request(raw: string, signal: AbortSignal): Promise<Response> {
    let url = checkToolUrl(raw);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const target = this.o.testOrigin ? new URL(url.pathname, this.o.testOrigin) : url;
      const res = await fetch(target, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/octet-stream' }, redirect: 'manual', signal });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        await res.body?.cancel();
        if (!location) throw new ToolError('network', 'redirect without location');
        url = checkToolUrl(new URL(location, url).toString());
        continue;
      }
      if (!res.ok || !res.body) {
        await res.body?.cancel();
        throw new ToolError('network', `HTTP ${res.status}`);
      }
      return res;
    }
    throw new ToolError('network', 'too many redirects');
  }

  private async download(): Promise<void> {
    const { asset } = this;
    if (!asset || this.abort) return;
    const abort = (this.abort = new AbortController());
    this.received = 0;
    this.error = null;
    const dir = join(this.o.dir, this.o.found!.id);
    const tmp = join(dir, `${randomUUID()}.part`);
    let idle: NodeJS.Timeout | undefined;
    const kick = () => {
      clearTimeout(idle);
      idle = setTimeout(() => abort.abort(new ToolError('network', 'idle timeout')), IDLE_TIMEOUT_MS);
    };
    try {
      kick();
      await this.changed();
      await mkdir(dir, { recursive: true });
      const res = await this.request(asset.url, abort.signal);
      const hash = createHash('sha256');
      let shown = Date.now();
      const meter = new Transform({
        transform: (chunk: Buffer, _enc, done) => {
          this.received += chunk.length;
          if (this.received > asset.size) return done(new ToolError('checksum', 'larger than expected'));
          hash.update(chunk);
          kick();
          if (Date.now() - shown > 250) {
            shown = Date.now();
            void this.changed();
          }
          done(null, chunk);
        },
      });
      await pipeline(Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]), meter, createWriteStream(tmp, { flags: 'wx' }), { signal: abort.signal });
      if (this.received !== asset.size || hash.digest('hex') !== asset.sha256) throw new ToolError('checksum', 'size or SHA-256 mismatch');
      abort.signal.throwIfAborted();
      await rename(tmp, asset.file);
      // 别的版本留下的
      for (const name of await readdir(dir)) if (name !== basename(asset.file)) await rm(join(dir, name), { force: true }).catch(() => undefined);
      this.o.log.info('model-tool', 'downloaded', { version: this.o.found!.tool.version });
    } catch (error) {
      const reason: unknown = abort.signal.aborted ? abort.signal.reason : error;
      if (abort.signal.aborted && !(reason instanceof ToolError)) this.o.log.info('model-tool', 'download canceled');
      else {
        const { code } = reason as NodeJS.ErrnoException;
        this.error = reason instanceof ToolError ? reason.code : ['ENOSPC', 'EACCES', 'EPERM', 'EROFS', 'EBUSY'].includes(code ?? '') ? 'disk' : 'network';
        this.o.log.warn('model-tool', 'download failed', { code: this.error, message: String(reason) });
      }
    } finally {
      clearTimeout(idle);
      await rm(tmp, { force: true }).catch(() => undefined);
      this.abort = null;
      this.received = 0;
    }
  }

  /** 用组件打开模型库里的一个模型。装载好了才返回 */
  async open(id: string, language: 'zh-CN' | 'en'): Promise<ModelToolOpenResult> {
    const { asset } = this;
    if (!asset || (await this.state())?.status !== 'downloaded') return { ok: false, error: 'not-downloaded' };
    if ((await sha256File(asset.file).catch(() => '')) !== asset.sha256) {
      await rm(asset.file, { force: true }).catch(() => undefined);
      this.error = 'checksum';
      await this.changed();
      return { ok: false, error: 'checksum' };
    }
    const info = (await this.o.models.list()).find((m) => m.id === id);
    const bytes = info && (await this.o.models.read(id));
    if (!info || !bytes) return { ok: false, error: 'missing-model' };
    const session = { ...info };
    try {
      if (this.editing) this.leave(true);
      this.editing = session;
      await this.o.view.open(await openZip(asset.file), bytes, { lang: language === 'zh-CN' ? 'zh' : 'en', name: info.name }, (reason) => {
        if (this.editing !== session) return;
        this.o.log.warn('model-tool', 'component crashed', { reason });
        this.leave(true);
        this.o.onCrashed(reason);
      });
      return { ok: true };
    } catch (error) {
      if (this.editing === session) this.leave(true);
      this.o.log.warn('model-tool', 'component failed to open', { error: String(error) });
      return { ok: false, error: 'failed' };
    }
  }

  place(bounds: ModelToolBounds | null): void {
    this.o.view.place(bounds);
  }

  dirty(): Promise<boolean> {
    return this.editing ? this.o.view.dirty() : Promise.resolve(false);
  }

  // 组件只有一个结果槽。自动记录和“完成”按发起顺序各取自己那一份，避免把旧帧当成完成结果。
  private collect(editing: UserModelInfo) {
    const receive = () => this.editing === editing ? this.o.view.collect() : null;
    const pending = this.collecting.then(receive, receive);
    this.collecting = pending.catch(() => undefined);
    return pending;
  }

  /** 仅在这个用户主动打开的组件内有改动时，请它经原来的结果通道交回一份模型。 */
  async recordDraft(): Promise<ModelDraftResult> {
    const { editing } = this;
    const { drafts } = this.o;
    if (!editing || !drafts) return 'clean';
    try {
      const dirty = await this.dirty();
      if (this.editing !== editing) return 'clean';
      if (!dirty) {
        if (this.latestDraft) {
          this.latestDraft = null;
          await drafts.endComponent(false);
        }
        return 'clean';
      }
      const bytes = await this.collect(editing);
      if (this.editing !== editing) return 'clean';
      if (!bytes || bytes === 'too-large' || bytes.byteLength > MAX_MODEL_BYTES) return null;
      const hash = createHash('sha256').update(bytes).digest('hex');
      if (this.latestDraft?.hash === hash) return this.latestDraft.info;
      // 无效结果不能盖掉上一次合法的记录，也不会写进模型库。
      parseBbmodel(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
      const info = await drafts.write(ComponentDraftSchema.parse({ kind: 'component', name: editing.name, model: new Uint8Array(bytes) }));
      if (this.editing === editing && info) this.latestDraft = { hash, info };
      return info;
    } catch {
      this.o.log.warn('model-tool', 'draft failed');
      return null;
    }
  }

  async finish(): Promise<ModelToolFinishResult> {
    const { editing } = this;
    const bytes = editing && (await this.collect(editing));
    if (!editing || editing !== this.editing || !bytes) return { ok: false, error: 'no-answer', detail: '' };
    if (bytes === 'too-large') return { ok: false, error: 'too-large', detail: `> ${MAX_MODEL_BYTES / 1024 / 1024} MB` };
    const before = new Set((await this.o.models.list()).map((m) => m.id));
    const r = await this.o.models.save(editing.name, bytes);
    if ('canceled' in r) return { ok: false, error: 'no-answer', detail: '' };
    return r.ok ? { ok: true, model: r.model, created: !before.has(r.model.id) } : r;
  }

  leave(keepDraft = false): void {
    if (this.editing) void this.o.drafts?.endComponent(keepDraft).catch(() => this.o.log.warn('model-tool', 'draft cleanup failed'));
    this.editing = null;
    this.collecting = Promise.resolve();
    this.latestDraft = null;
    this.o.view.close();
  }

  close(keepDraft = false): void {
    this.abort?.abort();
    this.leave(keepDraft);
  }
}
