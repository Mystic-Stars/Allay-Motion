// 结构编辑器和属性面板之间共用的一点状态（docs/structures.md 13.4，S6）：
// - 编辑器最后的视角（相对结构中心），相机路径点的“从结构编辑器的视角添加”读它；
// - 编辑器存了一个结构以后通知结构选择器重新取列表。
type V3 = [number, number, number];

let lastView: { pos: V3; look: V3 } | null = null;

/** 视口每次发相机时记一下（格坐标，结构最小角为原点；这里换成以结构中心为原点） */
export function recordEditorView(pos: readonly number[], look: readonly number[], size: readonly number[]): void {
  const c = [size[0]! / 2, size[1]! / 2, size[2]! / 2];
  const r = (v: readonly number[]): V3 => [0, 1, 2].map((k) => Math.round((v[k]! - c[k]!) * 1000) / 1000) as V3;
  lastView = { pos: r(pos), look: r(look) };
}

export function lastEditorView(): { pos: V3; look: V3 } | null {
  return lastView ? { pos: [...lastView.pos], look: [...lastView.look] } : null;
}

const savedListeners = new Set<() => void>();

/** 结构选择器订阅：编辑器存了结构以后重新取列表 */
export function onStructureSaved(fn: () => void): () => void {
  savedListeners.add(fn);
  return () => savedListeners.delete(fn);
}

export function notifyStructureSaved(): void {
  for (const fn of savedListeners) fn();
}
