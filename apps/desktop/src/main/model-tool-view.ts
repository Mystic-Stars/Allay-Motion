// 内嵌建模组件的视图（docs/model-editor.md 第 6 节）。隔离全在这里：
// - 自己的会话（和应用的页面不共用存储），自己的来源 app://modeler；没有 preload，所以没有 window.allay 和任何 IPC；
// - 1.6 第 1 条的 webPreferences、第 2 条的 CSP 原样照用；
// - 会话级拦截只放行它自己的来源、blob:、data:；弹窗、跳转、权限、下载一律拒绝；
// - 文件从校验过的 zip 里按条目读，不解压到磁盘；和它只有 /session/ 下的四个地址往来。
import { extname } from 'node:path';
import { session, WebContentsView, type BrowserWindow, type Session } from 'electron';
import { MAX_MODEL_BYTES } from '@allay/assets';
import type { ModelToolBounds } from '../shared/model-tool';
import { MIME } from './app-protocol';
import type { Logger } from './logger';
import type { ZipArchive } from './resources/zip';
import { APP_SCHEME, CONTENT_SECURITY_POLICY, isModelToolRequestAllowed, MODEL_TOOL_HOST, MODEL_TOOL_ORIGIN, redactUrl } from './security-policy';

const PARTITION = 'persist:modeler';
const READY_TIMEOUT_MS = 60_000;
const ANSWER_TIMEOUT_MS = 30_000;

export interface ModelToolView {
  /** 装载并等组件报告好了；失败时抛错，不留下视图 */
  open(files: ZipArchive, model: Uint8Array, query: { lang: string; name: string }, onCrashed: (reason: string) => void): Promise<void>;
  place(bounds: ModelToolBounds | null): void;
  dirty(): Promise<boolean>;
  /** 要回改好的模型。内容没有校验过；没有交回来时为 null */
  collect(): Promise<Uint8Array | 'too-large' | null>;
  close(): void;
  /** 组件自己记的设置 */
  clear(): Promise<void>;
}

/** 组件交来的内容不可信：边读边数，超过上限就不要了 */
export async function readBody(request: Request, limit: number): Promise<Uint8Array | 'too-large'> {
  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = request.body?.getReader();
  for (;;) {
    const next = await reader?.read();
    if (!next || next.done) break;
    const chunk = next.value as Uint8Array;
    total += chunk.byteLength;
    if (total > limit) {
      await reader?.cancel();
      return 'too-large';
    }
    chunks.push(chunk);
  }
  return new Uint8Array(Buffer.concat(chunks, total));
}

export interface ComponentSession {
  files: ZipArchive;
  model: Uint8Array;
  ready(): void;
  failed(reason: string): void;
  /** 只有正在要结果时才有 */
  result: ((data: Uint8Array | 'too-large') => void) | null;
}

/** 组件来源下的全部地址。current 为 null 时什么都没有 */
export async function serveComponent(request: Request, current: ComponentSession | null): Promise<Response> {
  const reply = (status: number, body: Uint8Array | null = null, type = 'text/plain; charset=utf-8') =>
    new Response(body as Uint8Array<ArrayBuffer> | null, { status, headers: { 'Content-Type': type, 'Content-Security-Policy': CONTENT_SECURITY_POLICY, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' } });
  const url = URL.parse(request.url);
  if (!current || url?.host !== MODEL_TOOL_HOST) return reply(404);
  if (request.method === 'POST') {
    if (url.pathname === '/session/ready') current.ready();
    else if (url.pathname === '/session/failed') {
      const reason = await readBody(request, 4096);
      current.failed(typeof reason === 'string' ? reason : Buffer.from(reason).toString('utf8').slice(0, 300));
    }
    else if (url.pathname === '/session/result' && current.result) {
      const { result } = current;
      current.result = null;
      result(await readBody(request, MAX_MODEL_BYTES));
    } else return reply(404);
    return reply(204);
  }
  if (request.method !== 'GET') return reply(405);
  if (url.pathname === '/session/model') return reply(200, current.model, MIME['.json']);
  let path: string;
  try {
    path = decodeURIComponent(url.pathname.slice(1));
  } catch {
    return reply(404);
  }
  const data = await current.files.read(path).catch(() => null);
  return data ? reply(200, data, MIME[extname(path).toLowerCase()] ?? 'application/octet-stream') : reply(404);
}

const within = <T>(work: Promise<T>, ms: number, otherwise: T): Promise<T> =>
  new Promise((resolve) => {
    const timer = setTimeout(() => resolve(otherwise), ms);
    work.then(resolve, () => resolve(otherwise)).finally(() => clearTimeout(timer));
  });

export function createModelToolView({ getMainWindow, log, muted }: { getMainWindow(): BrowserWindow | null; log: Logger; muted: boolean }): ModelToolView {
  let own: Session | null = null;
  let current: ComponentSession | null = null;
  let view: WebContentsView | null = null;
  let host: BrowserWindow | null = null;

  const isolated = (): Session => {
    if (own) return own;
    // 建会话时 installGlobalHardening 已经拒绝了权限、下载等；网络拦截每个会话只有一个，这里换成更严的
    own = session.fromPartition(PARTITION);
    own.webRequest.onBeforeRequest((details, callback) => {
      const cancel = !isModelToolRequestAllowed(details.url);
      if (cancel) log.debug('model-tool', 'blocked request', { url: redactUrl(details.url) });
      callback({ cancel });
    });
    own.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    own.protocol.handle(APP_SCHEME, (request) => serveComponent(request, current));
    return own;
  };

  const close = () => {
    const gone = view;
    current?.files.close();
    current = view = null;
    if (!gone) return;
    if (host && !host.isDestroyed()) {
      host.contentView.removeChildView(gone);
      host.webContents.focus();
    }
    if (!gone.webContents.isDestroyed()) gone.webContents.close({ waitForBeforeUnload: false });
  };

  const run = (code: string): Promise<unknown> => view?.webContents.executeJavaScript(code) ?? Promise.reject(new Error('not open'));

  return {
    async open(files, model, query, onCrashed) {
      close();
      host = getMainWindow();
      if (!host || host.isDestroyed()) {
        files.close();
        throw new Error('no window');
      }
      const made = (view = new WebContentsView({
        webPreferences: {
          session: isolated(),
          contextIsolation: true,
          sandbox: true,
          nodeIntegration: false,
          nodeIntegrationInWorker: false,
          nodeIntegrationInSubFrames: false,
          webSecurity: true,
          webviewTag: false,
          spellcheck: false,
        },
      }));
      made.setVisible(false);
      host.contentView.addChildView(made);
      // 主窗口的页面没了（崩溃、重新装载）：不能让它孤零零盖在上面
      const orphaned = () => view === made && close();
      host.webContents.once('render-process-gone', orphaned);
      host.webContents.once('did-navigate', orphaned);
      // 藏着的时候也要有大小，不然它按 0 × 0 排版
      const [width = 0, height = 0] = host.getContentSize();
      made.setBounds({ x: 0, y: 0, width, height });
      if (muted) made.webContents.setAudioMuted(true);
      try {
        let ready = false;
        let timer: NodeJS.Timeout | undefined;
        await new Promise<void>((resolve, reject) => {
          timer = setTimeout(() => reject(new Error('timeout')), READY_TIMEOUT_MS);
          current = { files, model, result: null, ready: resolve, failed: (reason) => reject(new Error(reason)) };
          made.webContents.on('render-process-gone', (_event, { reason }) => {
            reject(new Error(reason));
            if (view === made && ready) onCrashed(reason);
          });
          made.webContents.loadURL(`${MODEL_TOOL_ORIGIN}/index.html?${new URLSearchParams(query).toString()}`).catch(reject);
          made.webContents.once('destroyed', () => reject(new Error('closed')));
        }).finally(() => clearTimeout(timer));
        ready = true;
      } catch (error) {
        if (view === made) close();
        throw error;
      }
    },
    place(bounds) {
      if (!view || !host || host.isDestroyed()) return;
      if (bounds) {
        const zoom = host.webContents.getZoomFactor();
        const [width = 0, height = 0] = host.getContentSize();
        const x = Math.min(Math.round(bounds.x * zoom), width);
        const y = Math.min(Math.round(bounds.y * zoom), height);
        view.setBounds({ x, y, width: Math.min(Math.round(bounds.width * zoom), width - x), height: Math.min(Math.round(bounds.height * zoom), height - y) });
      }
      const shown = view.getVisible();
      view.setVisible(bounds !== null);
      if (bounds && !shown) view.webContents.focus();
    },
    dirty: async () => (await within(run('!!modelHost.dirty()'), ANSWER_TIMEOUT_MS, true)) === true,
    collect() {
      const target = current;
      if (!target) return Promise.resolve(null);
      const answer = new Promise<Uint8Array | 'too-large' | null>((resolve) => {
        target.result = resolve;
        run('modelHost.finish().then(() => true)').catch(() => resolve(null));
      });
      return within(answer, ANSWER_TIMEOUT_MS, null).finally(() => (target.result = null));
    },
    close,
    clear: () => session.fromPartition(PARTITION).clearStorageData(),
  };
}
