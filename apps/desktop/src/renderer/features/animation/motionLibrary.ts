// 个人动作库在渲染进程里的一份（docs/animation-editor.md 6.22.1）：列表连同内容，放动作、画预览都不用再等主进程。
import { create } from 'zustand';
import type { ClipContent } from '../../../shared/animation/clips';
import type { ImportMotionsResult, MotionEntry, MotionPatch, SaveMotion, SaveMotionResult } from '../../../shared/motions';

export const useMotionLibrary = create<{ list: MotionEntry[]; loaded: boolean }>(() => ({ list: [], loaded: false }));

export async function refreshMotions(): Promise<void> {
  const list = await window.allay.motions.list().catch(() => null);
  useMotionLibrary.setState((s) => ({ list: list ?? s.list, loaded: true }));
}

/** 还没取过就先取一次 */
export async function loadMotions(): Promise<readonly MotionEntry[]> {
  if (!useMotionLibrary.getState().loaded) await refreshMotions();
  return useMotionLibrary.getState().list;
}

/** 动作库里有哪些分类；未分类的（空字符串）在最前 */
export const motionCategories = (list: readonly MotionEntry[]) => [...new Set(list.map((m) => m.category))].sort((a, b) => a.localeCompare(b));

export const motionOf = (id: string): ClipContent | null => useMotionLibrary.getState().list.find((m) => m.id === id) ?? null;

const failed = (): { ok: false; error: 'write-failed' } => ({ ok: false, error: 'write-failed' });

export async function saveMotion(motion: SaveMotion): Promise<SaveMotionResult> {
  const r = await window.allay.motions.save(motion).catch(failed);
  await refreshMotions();
  return r;
}

/** 改名、改分类；已经不在库里时为 null */
export async function updateMotion(id: string, patch: MotionPatch): Promise<SaveMotionResult | null> {
  const r = await window.allay.motions.update(id, patch).catch(failed);
  await refreshMotions();
  return r;
}

export async function removeMotion(id: string): Promise<boolean> {
  const done = await window.allay.motions.remove(id).catch(() => false);
  await refreshMotions();
  return done;
}

export async function importMotions(): Promise<ImportMotionsResult> {
  const r = await window.allay.motions.importFile().catch((): ImportMotionsResult => ({ ok: false, error: 'unreadable' }));
  await refreshMotions();
  return r;
}
