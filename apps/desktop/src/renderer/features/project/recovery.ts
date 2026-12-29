// 崩溃恢复的界面这一端（docs/decisions.md“关窗口不丢工作”）：有没保存的改动时，停手几秒把工程交给主进程写一份副本；
// 保存了、或换成了别的工程，副本随之删掉。顺带告诉主进程“现在关窗口会不会丢东西”。
import { create } from 'zustand';
import { hasOwnWork, useProjectStore } from '../../stores/projectStore';
import { useExportTasks } from '../export/exportTasks';
import { onPendingCodeChange, pendingCode } from '../animation/codeText';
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
export const useRecoveryStatus = create<{ failed: boolean }>(() => ({ failed: false }));
let lastWrite = Promise.resolve(true);
let generation = 0;
let retry: (() => Promise<boolean>) | null = null;

function write(s = useProjectStore.getState(), restoring = false): Promise<boolean> {
  clearTimeout(timer);
  waitingSince = null;
  // 没保存的内容被换成了一份还没改过的模板：副本留着换掉之前的那份，等眼前这份也改了再盖掉
  if (s.leftWork && !hasOwnWork(s)) return lastWrite;
  const data = restoring || hasOwnWork(s) ? projectData(s) : null;
  if (!data && !hasCopy && !retry) return lastWrite;
  const mine = ++generation;
  retry = null;
  hasCopy = data !== null;
  // 主进程串行写盘。旧请求的回执不能清除更新的错误，也不能重试已经换掉的工程。
  const settle = (ok: boolean) => {
    if (mine === generation) {
      if (!ok) retry = () => write(s, restoring);
      useRecoveryStatus.setState({ failed: !ok });
    }
    return ok;
  };
  lastWrite = window.allay.project.writeRecovery(data ? s.handle : null, data).then(() => settle(true), () => settle(false));
  return lastWrite;
}

/** 恢复后必须等这一份写完，不能用前一个工程的回执。即使原文件已丢失、模板参数都是默认值也写。 */
export function checkpointRecoveredProject(): Promise<boolean> {
  return write(useProjectStore.getState(), true);
}

/** 等待尚未收到回执的保存；上次失败时重试。仅在确实写入后才能清理上次的恢复点。 */
export async function flushRecovery(): Promise<boolean> {
  if (waitingSince !== null) void write();
  else if (retry) void retry();
  for (;;) {
    const current = lastWrite;
    const ok = await current;
    if (waitingSince !== null) void write();
    if (current === lastWrite) return ok;
  }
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
    const unsaved = !!pendingCode() || hasUnsavedWork(useProjectStore.getState()) || hasUnsavedStructure() || hasUnsavedPaint() || modelToolOpen() || useExportTasks.getState().activeId !== null;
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
    onPendingCodeChange(report),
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
    generation++;
    retry = null;
    lastWrite = Promise.resolve(true);
    useRecoveryStatus.setState({ failed: false });
  };
}
