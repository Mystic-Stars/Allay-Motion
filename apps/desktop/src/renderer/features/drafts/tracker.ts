// 两个编辑器独立节流。文件操作在主进程串行，界面每个编辑器最多送一份正在写的快照。
import type { AllayApi } from '../../../preload/api';
import type { DraftInfo, DraftSlot, EditorDraft } from '../../../shared/editor-drafts';

const IDLE = 2000;
const MAX_INTERVAL = 15_000;
const RETRY = 30_000;

export interface DraftStatusValue {
  state: 'pending' | 'saving' | 'failed' | 'saved';
  savedAt: string | null;
  retry(): void;
}

export function trackDraft(
  slot: DraftSlot,
  api: Pick<NonNullable<AllayApi['editorDrafts']>, 'write' | 'clear' | 'resume'>,
  capture: () => EditorDraft | null | Promise<EditorDraft | null>,
  publish: (value: DraftStatusValue | null) => void,
  failed: (clearing: boolean) => void,
) {
  let since: number | null = null;
  let held = false;
  let generation = 0;
  let writing = false;
  let savedAt: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let warned = false;
  const report = (state: DraftStatusValue['state']) => publish({ state, savedAt, retry: () => void flush() });

  function schedule(): void {
    const now = Date.now();
    since ??= now;
    clearTimeout(timer);
    if (!writing) timer = setTimeout(() => void flush(), Math.min(IDLE, Math.max(0, since + MAX_INTERVAL - now)));
  }

  async function flush(): Promise<void> {
    if (writing) return;
    clearTimeout(timer);
    const seq = generation;
    writing = true;
    since = null;
    report('saving');
    try {
      const draft = await capture();
      // 计算大模型的指纹时可能已取消或切换对象。不能在清理完成后再复活这份草稿。
      if (seq !== generation || !draft) return;
      held = true;
      const info = await api.write(draft);
      if (seq !== generation) return;
      if (!info) throw new Error('draft failed');
      savedAt = info.savedAt;
      warned = false;
      report(since === null ? 'saved' : 'pending');
    } catch {
      if (seq !== generation) return;
      report('failed');
      if (!warned) failed(false);
      warned = true;
      timer = setTimeout(() => void flush(), RETRY);
    } finally {
      writing = false;
      if (since !== null) schedule();
    }
  }

  function reset(): void {
    generation++;
    since = null;
    held = false;
    warned = false;
    savedAt = null;
    clearTimeout(timer);
    publish(null);
  }

  function changed(dirty: boolean): void {
    if (!dirty) {
      const clear = held;
      reset();
      if (clear) void api.clear(slot).catch(() => failed(true));
      return;
    }
    if (since === null && !writing) report(warned ? 'failed' : 'pending');
    schedule();
  }

  async function resume(info: DraftInfo): Promise<void> {
    const seq = generation;
    clearTimeout(timer);
    since = null;
    // 编辑已经恢复到界面；旧副本在此之前始终可找回。接管失败也不删旧副本。
    held = true;
    const ok = await api.resume(info.id).catch(() => false);
    if (seq !== generation) return;
    if (!ok) {
      report('failed');
      failed(false);
      schedule();
    } else {
      savedAt = info.savedAt;
      report(since === null ? 'saved' : 'pending');
    }
  }

  return { changed, resume, flush, stop: reset };
}
