// 外部客户端对动画做过的每一步（docs/animation-editor.md 6.26）：界面上说清楚改了什么、短暂标出来、一键撤销；
// 客户端也能撤自己的上一步。用户在那之后改过、撤销过，就对不上了，两边都不再撤——不会把用户的改动一起带走。
import { create } from 'zustand';
import type { AnimationDoc } from '../../../shared/animation/schema';
import { undo, useProjectStore } from '../../stores/projectStore';

type Project = ReturnType<typeof useProjectStore.getState>;
type Snapshot = Pick<Project, 'template' | 'output'>;

interface ClientStep {
  /** 哪个连接做的 */
  by: string;
  before: Snapshot;
  after: Snapshot;
  /** 新加的和内容变了的图层 */
  changed: string[];
  removed: number;
}

interface ClientEdits {
  steps: readonly ClientStep[];
  /** 正在标出来的图层 */
  flash: ReadonlySet<string>;
  /** 关掉了哪一步的提示 */
  hidden: ClientStep | null;
}

const NONE: ReadonlySet<string> = new Set();
const FLASH_MS = 2500;
const MAX_STEPS = 50;

export const useClientEdits = create<ClientEdits>(() => ({ steps: [], flash: NONE, hidden: null }));

const pick = ({ template, output }: Project): Snapshot => ({ template, output });
const same = (a: Snapshot, b: Snapshot) => a.template === b.template && a.output === b.output;

/** 两份文档之间变了的图层；没变的图层是同一个对象（share.ts） */
export function changedLayers(before: AnimationDoc, after: AnimationDoc): { changed: string[]; removed: number } {
  const old = new Map(before.layers.map((l) => [l.id, l]));
  const now = new Set(after.layers.map((l) => l.id));
  return { changed: after.layers.filter((l) => old.get(l.id) !== l).map((l) => l.id), removed: before.layers.filter((l) => !now.has(l.id)).length };
}

let timer: ReturnType<typeof setTimeout> | undefined;

export function flashLayers(ids: readonly string[]): void {
  clearTimeout(timer);
  useClientEdits.setState({ flash: new Set(ids) });
  timer = setTimeout(() => useClientEdits.setState({ flash: NONE }), FLASH_MS);
}

/** 客户端刚写完一步；内容没变时不记 */
export function recordClientStep(by: string, before: Project): void {
  const now = useProjectStore.getState();
  const [a, b] = [before.template?.animation?.doc, now.template?.animation?.doc];
  if (!a || !b || same(pick(before), pick(now))) return;
  const step: ClientStep = { by, before: pick(before), after: pick(now), ...changedLayers(a, b) };
  const id = now.template!.ref.id;
  useClientEdits.setState((s) => ({ steps: [...s.steps.filter((x) => x.after.template?.ref.id === id), step].slice(-MAX_STEPS), hidden: null }));
  if (step.changed.length > 0) flashLayers(step.changed);
}

/** 现在正停在客户端最后那一步上，撤销就只撤它；否则为 null */
export function lastClientStep({ steps } = useClientEdits.getState(), now: Snapshot = useProjectStore.getState()): ClientStep | null {
  const step = steps.at(-1);
  return step && same(step.after, now) ? step : null;
}

/** 撤掉客户端的最后一步。by 给了时只撤这个连接做的 */
export function undoClientStep(by?: string): boolean {
  const step = lastClientStep();
  const history = useProjectStore.temporal.getState();
  const past = history.pastStates.at(-1);
  if (!step || (by !== undefined && step.by !== by) || !history.isTracking || past?.template !== step.before.template) return false;
  undo();
  useClientEdits.setState((s) => ({ steps: s.steps.slice(0, -1), flash: NONE }));
  return true;
}
