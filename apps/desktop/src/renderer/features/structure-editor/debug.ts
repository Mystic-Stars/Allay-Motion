// 结构编辑器给测试钩子用的入口（只在开发构建、设了 ALLAY_E2E_HOOKS 时由 test-hooks.ts 挂到 window.__allayTest 上）：
// 把世界坐标里一点换成视口上的屏幕坐标（脚本据此点准某个面）、读某一格的方块状态、图标批次的耗时、
// 读写第一人称的物品栏、打开某个结构（脚本核对物品栏随结构保存）。
import { iconStats } from './icons';
import { useInventory, type GameMode, type Stack } from './inventory';
import { openStructureEditor, useStructureEditor } from './store';

type Project = (x: number, y: number, z: number) => { clientX: number; clientY: number } | null;
let project: Project | null = null;
type PlayerProbe = () => { pos: number[]; vel: number[]; yaw: number; pitch: number; flying: boolean; onGround: boolean; sprinting: boolean } | null;
let playerProbe: PlayerProbe | null = null;

/** 快捷栏物品名每次渲染的耗时（毫秒）和有没有画出来（测试钩子看瓶颈用） */
export const labelStats: { text: string; ms: number; ok: boolean }[] = [];
export function recordLabel(text: string, ms: number, ok: boolean): void {
  labelStats.push({ text, ms: Math.round(ms), ok });
  if (labelStats.length > 50) labelStats.shift();
}

/** 第一人称的玩家状态（测试钩子读位置、速度、飞没飞） */
export function registerPlayerProbe(fn: PlayerProbe | null): void {
  playerProbe = fn;
}

export function registerProjector(fn: Project | null): void {
  project = fn;
}

export const structureEditorDebug = {
  project: (x: number, y: number, z: number) => project?.(x, y, z) ?? null,
  cellState(x: number, y: number, z: number): string | null {
    const s = useStructureEditor.getState().structure;
    if (!s) return null;
    const [X, Y, Z] = s.data.size;
    if (x < 0 || y < 0 || z < 0 || x >= X || y >= Y || z >= Z) return null;
    return s.data.palette[s.data.blocks[(y * Z + z) * X + x]!] ?? null;
  },
  iconStats,
  player: () => playerProbe?.() ?? null,
  labelStats: () => [...labelStats],
  inventory: () => {
    const s = useInventory.getState();
    return { slots: s.slots.map((x) => (x ? { ...x } : null)), selected: s.selected, mode: s.mode };
  },
  /** 换掉物品栏的几格（下标见 inventory.ts）和游戏模式 */
  setInventory(put: Record<number, Stack | null>, mode?: GameMode): void {
    const slots = [...useInventory.getState().slots];
    for (const [i, st] of Object.entries(put)) slots[Number(i)] = st;
    useInventory.setState({ slots, ...(mode ? { mode } : {}) });
  },
  /** 当前结构的 ID（存过的是用户结构的 ID） */
  sourceId: () => useStructureEditor.getState().structure?.sourceId ?? null,
  open: (id: string) => openStructureEditor(id),
};
