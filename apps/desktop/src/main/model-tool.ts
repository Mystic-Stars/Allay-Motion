/// <reference types="vite/client" />
// 用外部建模软件编辑模型（docs/model-editor.md 第 6 节，docs/decisions.md“由用户下载 Blockbench”）。
//
// 边界：
// - 软件是谁、地址、版本、大小和 SHA-256 写死在 packages/optional/<名字>/src/model-tool.ts；没有这个模块就没有这个功能。
// - 只在用户点“下载”后、只在主进程联网。只用 https、默认端口，主机只认下面三个，重定向逐跳检查。
//   请求只带固定的 User-Agent 和 Accept，不带任何用户信息。
// - 先写临时文件，大小和 SHA-256 都对才改名；每次启动前再校验一遍。
// - 软件是独立的进程，和它只交换一个 .bbmodel 文件；读回来的内容照导入的规矩重新校验。
// - 界面不给路径：本机那份由主进程的文件对话框选。
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream, watch, type FSWatcher } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ModelTool } from '@allay/host-api';
import { MAX_MODEL_BYTES } from '@allay/assets';
import { z } from 'zod';
import type { ImportModelResult, UserModelInfo } from '../shared/models';
import { ModelToolDownloadSchema, ModelToolInfoSchema, type ModelToolAction, type ModelToolEdit, type ModelToolError, type ModelToolOpenResult, type ModelToolState } from '../shared/model-tool';
import type { Logger } from './logger';

const HOSTS = new Set(['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com']);
const USER_AGENT = 'Model-Tool-Downloader';
const MAX_REDIRECTS = 5;
const IDLE_TIMEOUT_MS = 60_000;
const SETTLE_MS = 200;
/** 退出后没清掉的交换文件留这么久：那时软件可能还开着，用户可能还在往里存 */
const KEEP_WORK_MS = 30 * 24 * 60 * 60 * 1000;
const ChoiceSchema = z.strictObject({ program: z.string().min(1).max(4096) });

export interface FoundTool {
  id: string;
  tool: ModelTool;
}

export function discoverModelTool(modules = import.meta.glob<ModelTool>('../../../../packages/optional/*/src/model-tool.ts', { eager: true, import: 'default' })): FoundTool | null {
  for (const [path, tool] of Object.entries(modules)) {
    const id = path.split('/').at(-3) ?? '';
    const { name, version, publisher, license, homepage, downloads } = tool;
    const ok = /^[a-z][a-z0-9-]{0,31}$/.test(id) && ModelToolInfoSchema.safeParse({ name, version, publisher, license, homepage }).success
      && Object.values(downloads).every((d) => ModelToolDownloadSchema.safeParse(d).success);
    if (ok) return { id, tool };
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

const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');
async function sha256File(file: string): Promise<string> {
  const h = createHash('sha256');
  for await (const chunk of createReadStream(file)) h.update(chunk as Buffer);
  return h.digest('hex');
}

/** 不等它退出，只看启动成没成 */
function launchDetached(program: string, args: readonly string[]): Promise<boolean> {
  return new Promise((done) => {
    try {
      const child = spawn(program, [...args], { detached: true, stdio: 'ignore', shell: false });
      child.once('error', () => done(false));
      child.once('spawn', () => {
        child.unref();
        done(true);
      });
    } catch {
      done(false);
    }
  });
}

/** 文件名给用户看：去掉系统不许用的字符 */
const fileName = (name: string) => `${name.replace(/[<>:"/\\|?*\p{Cc}]/gu, '_').slice(0, 60).replace(/[. ]+$/, '').replace(/^(con|prn|aux|nul|com\d|lpt\d)(?=\.|$)/i, '_$1').replace(/^-+/, '_') || 'model'}.bbmodel`;

export interface ModelToolOptions {
  found: FoundTool | null;
  /** userData/model-tool */
  dir: string;
  platform: string;
  log: Logger;
  models: {
    list(): Promise<UserModelInfo[]>;
    read(id: string): Promise<Uint8Array | null>;
    save(name: string, data: Uint8Array): Promise<ImportModelResult>;
  };
  /** 主进程的文件对话框；取消为 null */
  pickProgram(): Promise<string | null>;
  onChanged(state: ModelToolState): void;
  onEdit(edit: ModelToolEdit): void;
  /** 测试用：代替官方地址的本机假服务。打包后的应用不给 */
  testOrigin?: string | null;
  /** 测试用：代替真的启动 */
  launch?(program: string, args: readonly string[]): Promise<boolean>;
}

interface Session {
  layer: string;
  name: string;
  file: string;
  /** 开始时的模型和每次存出来的 */
  known: string[];
  /** 最后写进去或读到的内容 */
  hash: string;
  watcher: FSWatcher;
  timer?: NodeJS.Timeout;
  work: Promise<void>;
}

export class ModelToolService {
  private received = 0;
  private error: ModelToolError | null = null;
  private abort: AbortController | null = null;
  private own: string | null | undefined;
  private cleaned = false;
  private readonly sessions = new Set<Session>();

  constructor(private readonly o: ModelToolOptions) {}

  private get home(): string {
    return join(this.o.dir, this.o.found!.id);
  }
  private get asset() {
    const d = this.o.platform === 'win32' || this.o.platform === 'darwin' ? this.o.found?.tool.downloads[this.o.platform] : undefined;
    // 文件名带版本：换了版本，旧的那份不算数
    return d && { ...d, file: join(this.home, 'app', basename(new URL(d.url).pathname)) };
  }
  private get choice(): string {
    return join(this.home, 'choice.json');
  }

  /** 没有这个模块时为 null */
  async state(): Promise<ModelToolState | null> {
    if (!this.o.found) return null;
    const { name, version, publisher, license, homepage } = this.o.found.tool;
    const { asset } = this;
    if (this.own === undefined) this.own = await readFile(this.choice, 'utf8').then((text) => ChoiceSchema.parse(JSON.parse(text)).program).catch(() => null);
    const there = !!asset && (await stat(asset.file).then((s) => s.isFile() && s.size === asset.size, () => false));
    return {
      name, version, publisher, license, homepage,
      download: asset ? { url: asset.url, size: asset.size } : null,
      status: this.abort ? 'downloading' : there ? 'downloaded' : 'absent',
      received: this.received,
      own: this.own,
      error: this.error,
    };
  }

  private async changed(): Promise<ModelToolState | null> {
    const state = await this.state();
    if (state) this.o.onChanged(state);
    return state;
  }

  async act(action: ModelToolAction): Promise<ModelToolState | null> {
    if (!this.o.found) return null;
    if (action === 'cancel') this.abort?.abort();
    else if (action === 'download') await this.download();
    else if (action === 'choose') {
      const program = await this.o.pickProgram();
      if (program) await this.setOwn(program);
    } else if (action === 'forget') await this.setOwn(null);
    else if (!this.abort) {
      this.error = null;
      try {
        // 先删程序：开着的时候系统不让删，这时它的设置也留着
        await rm(join(this.home, 'app'), { recursive: true, force: true });
        await rm(join(this.home, 'profile'), { recursive: true, force: true });
      } catch {
        this.error = 'in-use';
      }
    }
    return this.changed();
  }

  private async setOwn(program: string | null): Promise<void> {
    this.error = null;
    try {
      if (program) {
        await mkdir(this.home, { recursive: true });
        await writeFile(this.choice, JSON.stringify({ program }));
      } else await rm(this.choice, { force: true });
      this.own = program;
    } catch {
      this.error = 'disk';
    }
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
    const dir = join(this.home, 'app');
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

  /** 把模型写成一份交换文件，用软件打开，之后它每存一次就读回来一次 */
  async open(layer: string, model: string): Promise<ModelToolOpenResult> {
    const state = await this.state();
    const { asset } = this;
    if (!state || (!state.own && (state.status !== 'downloaded' || !asset))) return { ok: false, error: 'no-program' };
    if (!state.own && (await sha256File(asset!.file).catch(() => '')) !== asset!.sha256) {
      await rm(asset!.file, { force: true }).catch(() => undefined);
      this.error = 'checksum';
      await this.changed();
      return { ok: false, error: 'checksum' };
    }
    const info = (await this.o.models.list()).find((m) => m.id === model);
    const bytes = info && (await this.o.models.read(model));
    if (!info || !bytes) return { ok: false, error: 'missing-model' };
    let session: Session;
    try {
      // 还在编辑同一个：接着用那份文件，它里面没存完的不会被盖掉
      session = [...this.sessions].find((s) => s.layer === layer && s.known.at(-1) === model) ?? (await this.start(layer, model, info.name, bytes));
    } catch (error) {
      this.o.log.warn('model-tool', 'could not write the exchange file', { error: String(error) });
      return { ok: false, error: 'disk' };
    }
    const profile = state.own ? null : join(this.home, 'profile');
    const program = state.own ?? asset!.file;
    if (await (this.o.launch ?? launchDetached)(program, this.o.found!.tool.args(session.file, profile))) return { ok: true };
    this.o.log.warn('model-tool', 'could not launch', { program: basename(program) });
    return { ok: false, error: 'launch' };
  }

  private async start(layer: string, model: string, name: string, bytes: Uint8Array): Promise<Session> {
    const work = join(this.o.dir, 'work');
    await this.clean(work);
    const dir = join(work, randomUUID());
    await mkdir(dir, { recursive: true });
    const file = join(dir, fileName(name));
    await writeFile(file, bytes);
    // 监视文件夹：有的软件保存时会换掉文件本身
    const session: Session = { layer, name, file, known: [model], hash: sha256(bytes), work: Promise.resolve(), watcher: watch(dir, { persistent: false }, () => {
      clearTimeout(session.timer);
      session.timer = setTimeout(() => (session.work = session.work.then(() => this.check(session))), SETTLE_MS);
    }) };
    session.watcher.on('error', (error) => this.o.log.warn('model-tool', 'watcher failed', { error: String(error) }));
    this.sessions.add(session);
    return session;
  }

  private async clean(work: string): Promise<void> {
    if (this.cleaned) return;
    this.cleaned = true;
    for (const name of await readdir(work).catch(() => [])) {
      const dir = join(work, name);
      const times = await readdir(dir).then((files) => Promise.all(files.map((f) => stat(join(dir, f)).then((s) => s.mtimeMs)))).catch(() => [Date.now()]);
      if (Date.now() - Math.max(0, ...times) > KEEP_WORK_MS) await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  private async check(session: Session): Promise<void> {
    try {
      const { size } = await stat(session.file);
      if (size > MAX_MODEL_BYTES) {
        // 内容不读，用大小记住报过了
        if (session.hash === `size:${size}`) return;
        session.hash = `size:${size}`;
        this.emit(session, false, { ok: false, error: 'too-large', detail: `> ${MAX_MODEL_BYTES / 1024 / 1024} MB` });
        return;
      }
      let bytes = await readFile(session.file);
      let hash = sha256(bytes);
      // 可能只写了一半：隔一会儿再读，两次一样才算存完
      for (;;) {
        await new Promise((done) => setTimeout(done, SETTLE_MS));
        const again = await readFile(session.file);
        const next = sha256(again);
        if (next === hash) break;
        [bytes, hash] = [again, next];
      }
      if (hash === session.hash || bytes.length === 0) return;
      session.hash = hash;
      const before = new Set((await this.o.models.list()).map((m) => m.id));
      const result = await this.o.models.save(session.name, bytes);
      const id = 'ok' in result && result.ok ? result.model.id : null;
      this.emit(session, id !== null && !before.has(id), result);
      if (id !== null) session.known = [...session.known.filter((k) => k !== id), id].slice(-1000);
    } catch (error) {
      // 文件暂时不在（先删后写）：等下一次变化
      this.o.log.debug('model-tool', 'exchange file not readable', { error: String(error) });
    }
  }

  private emit(session: Session, created: boolean, result: ImportModelResult): void {
    this.o.onEdit({ layer: session.layer, known: [...session.known], created, result });
  }

  close(): void {
    this.abort?.abort();
    for (const s of this.sessions) {
      clearTimeout(s.timer);
      s.watcher.close();
    }
    this.sessions.clear();
  }
}
