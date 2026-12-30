// 一份文件一个会话。只保留当前选项的预览，以免在连续拖动时把上一次的姿势放进工程。
import { CaptureResponse, MAX_BVH_BYTES, type CaptureFailure, type CapturePreview, type CaptureRequest, type CaptureSettings, type CaptureSummary } from './protocol';

export interface CaptureState {
  summary?: CaptureSummary;
  settings?: CaptureSettings;
  clip?: CapturePreview;
  error?: CaptureFailure;
}
export interface CaptureSession {
  update(settings: CaptureSettings): void;
  close(): void;
}

export function openCapture(file: File, notify: (state: CaptureState) => void): CaptureSession {
  let worker: Worker | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let pending: ReturnType<typeof setTimeout> | undefined;
  let revision = 0;
  let running = false;
  let summary: CaptureSummary | undefined;
  let current: CaptureSettings | undefined;
  function close() {
    clearTimeout(deadline);
    clearTimeout(pending);
    worker?.terminate();
    worker = undefined;
  }
  function fail(error: CaptureFailure) {
    close();
    notify({ error });
  }
  const watch = () => {
    clearTimeout(deadline);
    deadline = setTimeout(() => fail('failed'), 20_000);
  };
  function send(request: CaptureRequest) {
    try {
      worker?.postMessage(request, request.kind === 'open' ? [request.bytes] : []);
    } catch {
      fail('failed');
    }
  }
  // 文件较大时一次转换可能比鼠标拖动的间隔长。至多计算一份，结束后再看最新设置。
  function convert() {
    if (!worker || !current || running) return;
    running = true;
    send({ kind: 'convert', id: revision, settings: current });
  }
  function update(settings: CaptureSettings) {
    if (!worker || !summary) return;
    current = settings;
    revision++;
    notify({ summary, settings });
    clearTimeout(pending);
    watch();
    pending = setTimeout(convert, 80);
  }
  const session = { update, close };
  if (!/\.bvh$/i.test(file.name)) fail('file');
  else if (file.size <= 0 || file.size > MAX_BVH_BYTES) fail('size');
  else {
    try {
      worker = new Worker(new URL('./capture.worker.ts', import.meta.url), { type: 'module', name: 'bvh-import' });
      worker.onmessage = (event: MessageEvent<unknown>) => {
        if (!worker) return;
        const parsed = CaptureResponse.safeParse(event.data);
        if (!parsed.success) return fail('failed');
        const result = parsed.data;
        if (result.kind === 'ready') {
          summary = result.summary;
          update(summary.defaults);
        } else if (result.kind === 'error' && result.id === undefined) fail(result.error);
        else {
          running = false;
          if (result.id !== revision) {
            clearTimeout(pending);
            return convert();
          }
          clearTimeout(deadline);
          notify({ summary, settings: current, ...(result.kind === 'preview' ? { clip: result.clip } : { error: result.error }) });
        }
      };
      worker.onerror = worker.onmessageerror = () => { if (worker) fail('failed'); };
      watch();
      void file.arrayBuffer().then((bytes) => {
        if (worker) send({ kind: 'open', bytes });
      }).catch(() => { if (worker) fail('file'); });
    } catch {
      fail('failed');
    }
  }
  return session;
}
