// 崩溃恢复的界面这一端（docs/decisions.md“关窗口不丢工作”）：有没保存的改动时，停手几秒把工程交给主进程写一份副本；
// 保存了、或换成了别的工程，副本随之删掉。顺带告诉主进程“现在关窗口会不会丢东西”。
import { hasOwnWork, useProjectStore } from '../../stores/projectStore';
import { useExportTasks } from '../export/exportTasks';
import { hasUnsavedPaint, usePaintSession } from '../animation/paintSession';
import { modelToolOpen, useModelTool } from '../models/modelTool';
import { hasUnsavedStructure, useStructureEditor } from '../structure-editor/store';
import { projectData } from './actions';
import { hasUnsavedWork } from './unsaved';

/** 停手这么久就写 */
export const RECOVERY_IDLE_MS = 2000;
/** 一直不停手时，最多隔这么久也写一次 */
export const RECOVERY_MAX_MS = 15_000;

let timer: ReturnType<typeof setTimeout> | undefined;
/** 最早一处还没写进副本的改动是什么时候 */
let waitingSince: number | null = null;
let hasCopy = false;

async function write(s = useProjectStore.getState()): Promise<void> {
  clearTimeout(timer);
  waitingSince = null;
  // 没保存的内容被换成了一份还没改过的模板：副本留着换掉之前的那份，等眼前这份也改了再盖掉
  if (s.leftWork && !hasOwnWork(s)) return;
  const data = hasOwnWork(s) ? projectData(s) : null;
  if (!data && !hasCopy) return;
  hasCopy = data !== null;
  await window.allay.project.writeRecovery(data ? s.handle : null, data).catch((error: unknown) => console.warn('[recovery] write failed', error));
}

/** 还有没写进副本的改动时现在就写 */
export function flushRecovery(): Promise<void> {
  return waitingSince === null ? Promise.resolve() : write();
}

function schedule(): void {
  const now = Date.now();
  waitingSince ??= now;
  clearTimeout(timer);
  timer = setTimeout(() => void write(), Math.min(RECOVERY_IDLE_MS, Math.max(0, waitingSince + RECOVERY_MAX_MS - now)));
}

/** 启动时接上一次；返回取消函数（测试用） */
export function startRecovery(): () => void {
  let reported = false;
  const report = () => {
    const unsaved = hasUnsavedWork(useProjectStore.getState()) || hasUnsavedStructure() || hasUnsavedPaint() || modelToolOpen() || useExportTasks.getState().activeId !== null;
    if (unsaved === reported) return;
    reported = unsaved;
    void window.allay.window.setUnsaved(unsaved).catch((error: unknown) => console.warn('[recovery] report failed', error));
  };
  const stops = [
    useProjectStore.subscribe((s, prev) => {
      if (s.revision === prev.revision && s.savedRevision === prev.savedRevision && s.handle === prev.handle && s.keptText === prev.keptText) return;
      report();
      // 刚改完就换了模板，改动还没写进副本：趁换掉之前的状态还在手里，现在写
      if (waitingSince !== null && s.epoch === prev.epoch && s.leftWork && hasOwnWork(prev) && !hasOwnWork(s)) void write(prev);
      else if (hasOwnWork(s)) schedule();
      else void write();
    }),
    useStructureEditor.subscribe(report),
    usePaintSession.subscribe(report),
    useModelTool.subscribe(report),
    useExportTasks.subscribe(report),
  ];
  report();
  return () => {
    for (const stop of stops) stop();
    clearTimeout(timer);
    waitingSince = null;
    hasCopy = false;
  };
}
