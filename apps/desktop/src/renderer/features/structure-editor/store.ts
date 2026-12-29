// 结构编辑器的状态（docs/structures.md 13.3）：开关、正在编辑的结构（StructureData + 烘焙结果）、来源、投影、选中的方块、视口统计。
// 改格子走一个串行的队列：先在这里改数据（pick.ts 的 setCell），调色板新加的方块状态先烘焙，再把改动发给视口 Worker 增量重建。
// 每次 editCells 是撤销的一步（命令栈，见下面第 5 步）。
import { AIR, cropBiomes, type BlockEntityData, type StructureData } from '@allay/assets';
import type { ViewEdits, ViewStats } from '@allay/engine';
import { create } from 'zustand';
import type { StructureDraft } from '../../../shared/editor-drafts';
import type { SaveStructureResult } from '../../../shared/structures';
import { bakeStatesForEditor, forgetStructure, loadStructureForEngine, readBlockstateJson, type EngineStructure } from '../../engine-host/structure-client';
import { useProjectStore } from '../../stores/projectStore';
import type { Projection } from './orbit';
import { boxFrom, boxIndices, boxVolume, clampBox, copyBox, MAX_SELECTION_CELLS, mirrorClip, pasteCells, rotateClip, type Box, type Clip, type Vec3 } from './selection';
import { blockPropSpec, defaultProps, stateString, type PropSpec } from './states';
import { placeCells, removeCells } from './multiblock';
import { setCell, type CellChange } from './pick';
import { fromSavedInventory, heldItem, setSlot, toSavedInventory, updateInventory, useInventory } from './inventory';
import { structureLibrary, type ExportFormat, type ExportStructureResult } from './library';

/** 新建结构的默认尺寸（格） */
export const NEW_STRUCTURE_SIZE: readonly [number, number, number] = [16, 16, 16];
/** 还没保存的结构用的占位 ID（StructureData 的 id 必须合法；保存时换成内容哈希） */
export const UNSAVED_ID = `user:${'0'.repeat(32)}`;
/** 没选过方块时放的方块 */
export const DEFAULT_BLOCK = 'minecraft:stone';

export interface EditorStructure extends EngineStructure {
  /** 打开的来源（原版或导入的结构 ID）；新建的为 null */
  sourceId: string | null;
}

interface EditorState {
  open: boolean;
  loading: boolean;
  /** 打开失败的原因（i18n 键） */
  error: string | null;
  structure: EditorStructure | null;
  /** 名称输入也是未保存的编辑，崩溃恢复时一起带回。 */
  draftName: string;
  stats: ViewStats | null;
  /** 每次换了结构就加一，视口据此重新上传并对准相机 */
  revision: number;
  /** 每次改了格子、名称或随结构保存的物品栏就加一 */
  edits: number;
  projection: Projection;
  /** 左键放的方块（方块 ID；具体的状态放的时候按规则和 pins 定） */
  selected: string;
  /** 最近选过的方块 ID（新的在前，最多 RECENT_MAX 个；只在这次运行里记） */
  recent: string[];
  /** 选中方块的属性和能取的值（从资源栈的方块状态文件读）；读不到时是空对象 */
  spec: PropSpec;
  /** 面板里手动定下的属性（没有的就按放置规则自动定） */
  pins: Record<string, string>;
  /** 方块面板的样子：列表或格子 */
  paletteView: 'list' | 'grid';
  /** 上次保存时的 edits（之后没再改就是“已保存”）；没存过为 null */
  savedEdits: number | null;
}

export const RECENT_MAX = 12;

export const useStructureEditor = create<EditorState>(() => ({
  open: false,
  loading: false,
  error: null,
  structure: null,
  draftName: '',
  stats: null,
  revision: 0,
  edits: 0,
  projection: 'ortho',
  selected: DEFAULT_BLOCK,
  recent: [],
  spec: {},
  pins: {},
  paletteView: 'list',
  savedEdits: null,
}));

// 只换了背包、皮肤或模式也要留草稿。加载旧结构时带回来的物品栏不计入编辑。
useInventory.subscribe((inv, previous) => {
  if (inv.slots === previous.slots && inv.selected === previous.selected && inv.mode === previous.mode && inv.skin === previous.skin) return;
  const s = useStructureEditor.getState();
  if (s.open && !s.loading && s.structure?.data.stats.solid) useStructureEditor.setState({ edits: s.edits + 1 });
});

/** 一个全是空气的结构 */
export function emptyStructure(size: readonly [number, number, number] = NEW_STRUCTURE_SIZE, name = ''): StructureData {
  const [X, Y, Z] = size;
  return {
    formatVersion: 1,
    id: UNSAVED_ID,
    format: 'nbt',
    name,
    size: [X, Y, Z],
    palette: [AIR],
    blocks: new Uint16Array(X * Y * Z),
    dataVersion: null,
    stats: { solid: 0, distinctStates: 0 },
    warnings: [],
    order: new Uint32Array(X * Y * Z),
  };
}

/** 深拷贝：编辑器要改数据，而读进来的结构在宿主的缓存里和模板共用 */
export function cloneStructure(s: EngineStructure): EngineStructure {
  const d = s.data;
  return {
    data: { ...d, size: [...d.size], palette: [...d.palette], blocks: d.blocks.slice(), stats: { ...d.stats }, warnings: [...d.warnings], order: d.order ? d.order.slice() : new Uint32Array(d.blocks.length), ...(d.blockEntities ? { blockEntities: d.blockEntities.map((e) => ({ ...e })) } : {}) },
    baked: [...s.baked],
    warnings: [...s.warnings],
  };
}

/**
 * 界面上显示的“方块数”：两处（顶栏的结构控件、状态栏）都用这个口径——
 * 不算空气，也不算换成空气的看不见的方块（结构空位、jigsaw、数据标记等，见 docs/structures.md 3.2），
 * 算上被别的方块挡住、一个面都看不见的方块。和主进程 structures.info 的 solid 是同一个数
 */
export function displayedBlockCount(data: Pick<StructureData, 'stats'>): number {
  return data.stats.solid;
}

// ---- 视口 ----

/** 视口登记的改动入口（Viewport 挂上时设、卸下时清） */
type ViewSink = (edits: ViewEdits) => Promise<ViewStats>;
let viewSink: ViewSink | null = null;
export function registerViewSink(sink: ViewSink | null): void {
  viewSink = sink;
}

let openRequest = 0;

/** 打开编辑器：有 id 时读那个结构（原版或导入的），没有时新建一个空的 */
export async function openStructureEditor(id?: string | null): Promise<void> {
  const request = ++openRequest;
  useStructureEditor.setState((s) => ({ open: true, error: null, ...(!s.open ? { structure: null, edits: 0, savedEdits: null } : {}) }));
  if (!id) {
    newStructure();
    return;
  }
  useStructureEditor.setState({ loading: true });
  const edits = useStructureEditor.getState().edits;
  const loaded = await loadStructureForEngine(id).catch(() => null);
  if (request !== openRequest) return;
  if (edits !== useStructureEditor.getState().edits) {
    useStructureEditor.setState({ loading: false });
    return;
  }
  if (!loaded) {
    useStructureEditor.setState({ loading: false, error: 'structureEditor.errors.openFailed' });
    return;
  }
  clearSelection();
  clearHistory();
  const copy = cloneStructure(loaded);
  resetBuildStep(copy.data.order);
  // 随结构存的物品栏和游戏模式（没存过的结构保留现在的）
  if (loaded.inventory) {
    // 皮肤也显式换上（旧存档没有皮肤时是默认皮肤），不留着上一个结构的选择
    const { inv, mode, skin } = fromSavedInventory(loaded.inventory);
    useInventory.setState({ slots: inv.slots, selected: inv.selected, mode, skin, changedAt: -Infinity });
  }
  useStructureEditor.setState((s) => ({ loading: false, structure: { ...copy, sourceId: id }, draftName: copy.data.name, stats: null, revision: s.revision + 1, edits: 0, savedEdits: id.startsWith('user:') ? 0 : null }));
}

export function newStructure(size: readonly [number, number, number] = NEW_STRUCTURE_SIZE): void {
  openRequest++;
  clearSelection();
  clearHistory();
  resetBuildStep(undefined);
  useStructureEditor.setState((s) => ({ loading: false, error: null, structure: { data: emptyStructure(size), baked: [null], warnings: [], sourceId: null }, draftName: '', stats: null, revision: s.revision + 1, edits: 0, savedEdits: null }));
}

export function setStructureName(draftName: string): void {
  useStructureEditor.setState((s) => ({ draftName, edits: s.edits + 1 }));
}

/** 草稿不走保存时的裁边，不写回用户库，也不碰外部客户端的临时结构。 */
export function captureStructureDraft(untitled: string): StructureDraft | null {
  const { structure, draftName } = useStructureEditor.getState();
  if (!structure || !hasUnsavedStructure()) return null;
  const { size, blocks, palette, order, dataVersion, blockEntities, biomes } = structure.data;
  const inv = useInventory.getState();
  return { kind: 'structure', data: {
    name: draftName.trim().slice(0, 200) || untitled, size, blocks, palette, order: order ?? new Uint32Array(blocks.length),
    dataVersion, ...(blockEntities ? { blockEntities } : {}), ...(biomes ? { biomes } : {}), inventory: toSavedInventory(inv, inv.mode, inv.skin),
  } };
}

/** 恢复为未保存的副本。等当前资源栈的烘焙完成才换上去，不会覆盖正在编辑的结构。 */
export async function restoreStructureDraft({ data }: StructureDraft): Promise<boolean> {
  if (useStructureEditor.getState().open || !data.inventory || !data.order) return false;
  const request = ++openRequest;
  const { name, size, blocks, palette, order, dataVersion, blockEntities, biomes } = data;
  let solid = 0;
  for (const block of blocks) if (block !== 0) solid++;
  if (solid === 0) return false;
  const { baked, warnings } = await bakeStatesForEditor(palette);
  if (request !== openRequest || useStructureEditor.getState().open) return false;
  const { inv, mode, skin } = fromSavedInventory(data.inventory);
  const restored: StructureData = {
    formatVersion: 1, id: UNSAVED_ID, format: 'nbt', name, size, palette, blocks, order, dataVersion,
    stats: { solid, distinctStates: palette.length - 1 }, warnings: [], ...(blockEntities ? { blockEntities } : {}), ...(biomes ? { biomes } : {}),
  };
  clearSelection();
  clearHistory();
  resetBuildStep(order);
  useInventory.setState({ slots: inv.slots, selected: inv.selected, mode, skin, changedAt: -Infinity });
  useStructureEditor.setState((s) => ({
    open: true, loading: false, error: null, stats: null, revision: s.revision + 1, edits: 1, savedEdits: null, draftName: name,
    structure: { data: restored, baked, warnings, sourceId: null },
  }));
  syncHeldBlock();
  return true;
}

/** 搭了东西还没存：关掉编辑器或新建会丢掉 */
export function hasUnsavedWork(): boolean {
  const st = useStructureEditor.getState();
  return !!st.structure && st.structure.data.stats.solid > 0 && st.savedEdits !== st.edits && st.edits > 0;
}

/** 编辑器开着、里面有没存的东西：这时关窗口会丢（关掉编辑器时已经问过，留在内存里的不算） */
export function hasUnsavedStructure(): boolean {
  return useStructureEditor.getState().open && hasUnsavedWork();
}

export function closeStructureEditor(): void {
  openRequest++;
  useStructureEditor.setState({ open: false, loading: false });
}

export function setProjection(projection: Projection): void {
  useStructureEditor.setState({ projection });
}

/** 选一个方块（方块 ID）：放进快捷栏手里的那格（和游戏创造模式物品栏里点一下一样），手动定下的属性清空，读它的属性表 */
export function selectBlock(id: string): void {
  if (heldItem(useInventory.getState()) !== id) updateInventory((inv) => setSlot(inv, inv.selected, id));
  applySelected(id);
}

/** 快捷栏里手里的方块变了：跟着选（空格时不动，放方块时按空手处理） */
export function syncHeldBlock(): void {
  const held = heldItem(useInventory.getState());
  if (held && held !== useStructureEditor.getState().selected) applySelected(held);
}

function applySelected(id: string): void {
  useStructureEditor.setState((s) => ({ selected: id, pins: {}, spec: {}, recent: [id, ...s.recent.filter((r) => r !== id)].slice(0, RECENT_MAX) }));
  void readBlockstateJson(id).then(
    (json) => {
      if (useStructureEditor.getState().selected === id) useStructureEditor.setState({ spec: blockPropSpec(id, json) });
    },
    () => undefined,
  );
}

/** 手动定一个属性；value 为 null 时回到自动 */
export function pinProp(key: string, value: string | null): void {
  useStructureEditor.setState((s) => {
    const pins = { ...s.pins };
    if (value === null) delete pins[key];
    else pins[key] = value;
    return { pins };
  });
}

export function setPaletteView(view: 'list' | 'grid'): void {
  useStructureEditor.setState({ paletteView: view });
}

// ---- 改格子 ----

let queue: Promise<unknown> = Promise.resolve();

/** 排进改格子的串行队列 */
function enqueue<T>(run: () => Promise<T>): Promise<T> {
  const p = queue.then(run, run);
  queue = p.catch(() => undefined);
  return p;
}

/** 改数据 → 调色板新加的方块状态先烘焙 → 发给视口增量重建（在队列里调） */
/** 改了的一格，连同搭建顺序的步号（改之前、改之后） */
export interface OrderedChange extends CellChange {
  fromOrder: number;
  toOrder: number;
  /** 这一格改之前、改之后的方块实体数据（没有为 null） */
  fromData: BlockEntityData | null;
  toData: BlockEntityData | null;
}

/**
 * 结构的方块实体数据（data.blockEntities，按格子下标递增）读成表；改完用 writeEntities 写回，
 * 所以 data 本身一直是一份合法的 StructureData（视口、保存、模板都直接用）
 */
function readEntities(d: StructureData): Map<number, BlockEntityData> {
  return new Map((d.blockEntities ?? []).map((e) => [e.index, e.data]));
}
function writeEntities(d: StructureData, entities: ReadonlyMap<number, BlockEntityData>): void {
  if (entities.size === 0) delete d.blockEntities;
  else d.blockEntities = [...entities].sort((a, b) => a[0] - b[0]).map(([index, data]) => ({ index, data }));
}

/** 下一步的步号（S6 搭建顺序）：一次操作（一次 editCells）是一步，换了结构时按已有的最大步号接着编 */
let nextBuildStep = 1;
function resetBuildStep(order: Uint32Array | undefined): void {
  let max = 0;
  if (order) for (let i = 0; i < order.length; i++) if (order[i]! > max) max = order[i]!;
  nextBuildStep = max + 1;
}

/**
 * 改格子（在队列里调）：改数据、记搭建顺序（新放的方块记这一步的步号，删掉的清零；撤销重做时按给的步号）
 * → 调色板新加的方块状态先烘焙 → 发给视口增量重建
 */
async function applyCells(cells: readonly { index: number; state: string | null; order?: number; data?: BlockEntityData | null }[]): Promise<OrderedChange[]> {
  const s = useStructureEditor.getState().structure;
  if (!s) return [];
  const order = (s.data.order ??= new Uint32Array(s.data.blocks.length));
  const bakedFrom = s.baked.length;
  const changes: OrderedChange[] = [];
  const entities = readEntities(s.data);
  let usedStep = false;
  for (const c of cells) {
    const fromOrder = order[c.index] ?? 0;
    const fromData = entities.get(c.index) ?? null;
    const before = s.data.blocks[c.index];
    const ch = setCell(s.data, c.index, c.state);
    // 改了方块的格子丢掉原来的数据（换成给的，没给就没有）；方块没变、只换数据的（粘贴同样的旗帜）也算改了这一格
    const toData = (ch ? ch.to : before) === 0 ? null : (c.data ?? (ch ? null : fromData));
    if (!ch && (before === undefined || JSON.stringify(toData) === JSON.stringify(fromData))) continue;
    if (toData) entities.set(c.index, toData);
    else entities.delete(c.index);
    const change = ch ?? { index: c.index, from: before!, to: before!, added: false };
    const toOrder = ch ? (c.order ?? (change.to === 0 ? 0 : nextBuildStep)) : fromOrder;
    if (ch && c.order === undefined && change.to !== 0) usedStep = true;
    order[c.index] = toOrder;
    changes.push({ ...change, fromOrder, toOrder, fromData, toData });
  }
  if (usedStep) nextBuildStep++;
  if (changes.length === 0) return [];
  writeEntities(s.data, entities);
  // 格子已经写入，烘焙期间也要保护新草稿，不能让上一次保存回执把它标为已保存。
  useStructureEditor.setState((st) => ({ edits: st.edits + 1 }));
  const added = s.data.palette.slice(bakedFrom);
  if (added.length > 0) {
    const { baked } = await bakeStatesForEditor(added);
    s.baked.push(...baked);
  }
  if (useStructureEditor.getState().structure?.data !== s.data) return [];
  if (viewSink) {
    const withData = changes.flatMap((c): [number, BlockEntityData][] => (c.toData ? [[c.index, c.toData]] : []));
    const stats = await viewSink({ palette: [...s.data.palette], bakedFrom, baked: s.baked.slice(bakedFrom), cells: changes.map((c) => [c.index, c.to]), ...(withData.length > 0 ? { entities: withData } : {}) });
    if (useStructureEditor.getState().structure?.data !== s.data) return [];
    useStructureEditor.setState({ stats });
  }
  return changes;
}

/**
 * 改一批格子（state 为 null 是删除）。按调用顺序串行执行，返回实际改了的格子。
 * 一次调用是撤销的一步：框选填充、粘贴、旋转这类大操作都是一次调用，撤销时整体撤回
 */
export function editCells(cells: readonly { index: number; state: string | null; data?: BlockEntityData }[]): Promise<OrderedChange[]> {
  const editing = useStructureEditor.getState().structure?.data;
  return enqueue(async () => {
    if (useStructureEditor.getState().structure?.data !== editing) return [];
    const changes = await applyCells(cells);
    const s = useStructureEditor.getState().structure;
    if (s && changes.length > 0) pushHistory(toStep(s.data.palette, changes));
    return changes;
  });
}

// ---- 第 5 步：撤销重做（命令栈；结构数据是原地改的，不适合 zundo 那种存整份状态的做法） ----

/** 撤销的一步：每格改之前、改之后的方块状态（空气为 null），按改的顺序 */
export interface HistoryStep {
  cells: { index: number; from: string | null; to: string | null; fromOrder: number; toOrder: number; fromData: BlockEntityData | null; toData: BlockEntityData | null }[];
}

/** 最多记多少步 */
export const HISTORY_MAX = 200;

export const useHistory = create<{ undo: HistoryStep[]; redo: HistoryStep[] }>(() => ({ undo: [], redo: [] }));

function toStep(palette: readonly string[], changes: readonly OrderedChange[]): HistoryStep {
  const name = (p: number) => (p === 0 ? null : (palette[p] ?? null));
  return { cells: changes.map((c) => ({ index: c.index, from: name(c.from), to: name(c.to), fromOrder: c.fromOrder, toOrder: c.toOrder, fromData: c.fromData, toData: c.toData })) };
}

function pushHistory(step: HistoryStep): void {
  useHistory.setState((h) => ({ undo: [...h.undo, step].slice(-HISTORY_MAX), redo: [] }));
}

/** 换了结构（新建、打开）时清空 */
export function clearHistory(): void {
  useHistory.setState({ undo: [], redo: [] });
}

/** 撤销一步：按相反的顺序改回去；没有可撤销的时什么都不做 */
export function undo(): Promise<CellChange[]> {
  return enqueue(async () => {
    const step = useHistory.getState().undo.at(-1);
    if (!step) return [];
    useHistory.setState((h) => ({ undo: h.undo.slice(0, -1), redo: [...h.redo, step] }));
    return applyCells([...step.cells].reverse().map((c) => ({ index: c.index, state: c.from, order: c.fromOrder, data: c.fromData })));
  });
}

/** 重做一步 */
export function redo(): Promise<CellChange[]> {
  return enqueue(async () => {
    const step = useHistory.getState().redo.at(-1);
    if (!step) return [];
    useHistory.setState((h) => ({ redo: h.redo.slice(0, -1), undo: [...h.undo, step] }));
    return applyCells(step.cells.map((c) => ({ index: c.index, state: c.to, order: c.toOrder, data: c.toData })));
  });
}

// ---- 两格的方块（门、床、高草……）：放一半补另一半，删一半另一半跟着删 ----

function gridOf(s: EditorStructure) {
  const stateAt = (i: number): string | null => {
    const p = s.data.blocks[i] ?? 0;
    return p === 0 ? null : (s.data.palette[p] ?? null);
  };
  return { size: s.data.size, stateAt };
}

/** 左键放一格（两格的方块连同另一半；另一半放不下时不放） */
export function placeAt(cell: Vec3, state: string): Promise<CellChange[]> {
  const s = useStructureEditor.getState().structure;
  if (!s) return Promise.resolve([]);
  const cells = placeCells(gridOf(s), cell, state);
  return cells ? editCells(cells) : Promise.resolve([]);
}

/** 右键删一格（两格的方块另一半也删） */
export function removeAt(cell: Vec3): Promise<CellChange[]> {
  const s = useStructureEditor.getState().structure;
  if (!s) return Promise.resolve([]);
  return editCells(removeCells(gridOf(s), cell));
}

// ---- 第 4 步：框选、填充、复制粘贴、旋转镜像（docs/structures.md 13.3） ----

export type Tool = 'place' | 'select';

interface SelectionState {
  tool: Tool;
  /** 框选的第一个角（点了第一下、还没点第二下时） */
  corner: Vec3 | null;
  box: Box | null;
  clipboard: Clip | null;
  /** 上一次操作被拒的原因（i18n 键），状态栏显示 */
  notice: string | null;
}

export const useSelection = create<SelectionState>(() => ({ tool: 'place', corner: null, box: null, clipboard: null, notice: null }));

export function setTool(tool: Tool): void {
  useSelection.setState({ tool, corner: null, notice: null });
}

/** 选择工具下点了一格：第一下定一个角，第二下定对角、成框；再点从头开始 */
export function clickSelect(cell: Vec3): void {
  const s = useSelection.getState();
  if (!s.corner) useSelection.setState({ corner: cell, box: boxFrom(cell, cell), notice: null });
  else useSelection.setState({ corner: null, box: boxFrom(s.corner, cell), notice: null });
}

export function clearSelection(): void {
  useSelection.setState({ corner: null, box: null, notice: null });
}

function selectedBox(): Box | null {
  const st = useStructureEditor.getState().structure;
  const box = useSelection.getState().box;
  if (!st || !box) return null;
  const b = clampBox(box, st.data.size);
  if (b && boxVolume(b) > MAX_SELECTION_CELLS) {
    useSelection.setState({ notice: 'structureEditor.select.tooLarge' });
    return null;
  }
  return b;
}

/** 选中的方块按默认状态和面板里手动定下的属性（填充不看视角） */
export function fillState(): string {
  const st = useStructureEditor.getState();
  return stateString(st.selected, { ...defaultProps(st.spec, st.selected.slice(st.selected.indexOf(':') + 1)), ...Object.fromEntries(Object.entries(st.pins).filter(([k, v]) => st.spec[k]?.includes(v))) });
}

export function fillSelection(state: string | null = fillState()): Promise<CellChange[]> {
  const st = useStructureEditor.getState().structure;
  const b = selectedBox();
  if (!st || !b) return Promise.resolve([]);
  return editCells(boxIndices(st.data.size, b).map((index) => ({ index, state })));
}

export function copySelection(): void {
  const st = useStructureEditor.getState().structure;
  const b = selectedBox();
  if (!st || !b) return;
  useSelection.setState({ clipboard: copyBox(st.data, b), notice: null });
}

export function cutSelection(): Promise<CellChange[]> {
  copySelection();
  return fillSelection(null);
}

/** 把剪贴板贴在 at（剪贴板的最小角）；贴完框住贴上去的那一块 */
export function pasteAt(at: Vec3): Promise<CellChange[]> {
  const st = useStructureEditor.getState().structure;
  const clip = useSelection.getState().clipboard;
  if (!st || !clip) return Promise.resolve([]);
  useSelection.setState({ box: { min: at, max: [at[0] + clip.size[0] - 1, at[1] + clip.size[1] - 1, at[2] + clip.size[2] - 1] }, corner: null });
  return editCells(pasteCells(st.data.size, clip, at));
}

/** 原地旋转或镜像选中的一块：复制 → 清空 → 变换后贴回框的最小角（转过以后 X、Z 尺寸对调，超出结构的部分丢掉） */
export function transformSelection(kind: 'rotate' | 'mirrorX' | 'mirrorZ'): Promise<CellChange[]> {
  const st = useStructureEditor.getState().structure;
  const b = selectedBox();
  if (!st || !b) return Promise.resolve([]);
  const clip = copyBox(st.data, b);
  const t = kind === 'rotate' ? rotateClip(clip, 1) : mirrorClip(clip, kind === 'mirrorX' ? 'x' : 'z');
  const cells = [...boxIndices(st.data.size, b).map((index) => ({ index, state: null as string | null })), ...pasteCells(st.data.size, t, b.min)];
  // 同一格先清后贴：留最后一次
  const last = new Map<number, { state: string | null; data?: BlockEntityData }>();
  for (const c of cells) last.set(c.index, c);
  useSelection.setState({ box: { min: b.min, max: [b.min[0] + t.size[0] - 1, b.min[1] + t.size[1] - 1, b.min[2] + t.size[2] - 1] } });
  return editCells([...last].map(([index, c]) => ({ ...c, index })));
}

// ---- 第 6 步：第一人称（firstperson.ts 是纯函数，这里只放界面要显示的状态） ----

export type ViewMode = 'orbit' | 'first';

interface FirstPersonState {
  view: ViewMode;
  flying: boolean;
  noclip: boolean;
  /** 鼠标锁定着（第一人称转视角要它） */
  locked: boolean;
  /** 锁定鼠标失败过（权限被拒等） */
  lockFailed: boolean;
  /** 潜行时不从方块边缘掉下去（游戏一直这样，这里可以关） */
  edgeSneak: boolean;
}

export const useFirstPerson = create<FirstPersonState>(() => ({ view: 'orbit', flying: true, noclip: false, locked: false, lockFailed: false, edgeSneak: true }));

// ---- S6：存成用户结构（带搭建顺序），模板里就能选它 ----

/**
 * 裁到方块的包围盒（S6）：编辑器的工作区（新建时 16³）比搭的东西大，模板按结构的尺寸居中和取景，
 * 存之前去掉四周的空气。没有方块时为 null。调色板重新编号（只留用到的）
 */
export function cropToBlocks(
  d: Pick<StructureData, 'size' | 'palette' | 'blocks' | 'order' | 'blockEntities' | 'biomes'>,
): Pick<StructureData, 'size' | 'palette' | 'blocks' | 'blockEntities' | 'biomes'> & { order: Uint32Array | null } | null {
  const [X, Y, Z] = d.size;
  const min: [number, number, number] = [X, Y, Z];
  const max = [-1, -1, -1];
  for (let y = 0; y < Y; y++)
    for (let z = 0; z < Z; z++)
      for (let x = 0; x < X; x++) {
        if (d.blocks[(y * Z + z) * X + x] === 0) continue;
        const c = [x, y, z];
        for (let k = 0; k < 3; k++) {
          if (c[k]! < min[k]!) min[k] = c[k]!;
          if (c[k]! > max[k]!) max[k] = c[k]!;
        }
      }
  if (max[0]! < 0) return null;
  const size: [number, number, number] = [max[0]! - min[0]! + 1, max[1]! - min[1]! + 1, max[2]! - min[2]! + 1];
  const [SX, SY, SZ] = size;
  const remap = new Map<number, number>([[0, 0]]);
  const palette = [AIR];
  const raw = new Uint32Array(SX * SY * SZ);
  const order = d.order ? new Uint32Array(raw.length) : null;
  // 方块实体数据按裁剪后的下标重编号（循环按新下标递增，所以结果是排好的）
  const entities = readEntities(d as StructureData);
  const blockEntities: { index: number; data: BlockEntityData }[] = [];
  for (let y = 0; y < SY; y++)
    for (let z = 0; z < SZ; z++)
      for (let x = 0; x < SX; x++) {
        const from = ((y + min[1]!) * Z + (z + min[2]!)) * X + (x + min[0]!);
        const to = (y * SZ + z) * SX + x;
        const p = d.blocks[from]!;
        let q = remap.get(p);
        if (q === undefined) {
          q = palette.length;
          palette.push(d.palette[p] ?? AIR);
          remap.set(p, q);
        }
        raw[to] = q;
        if (order) order[to] = p === 0 ? 0 : (d.order![from] ?? 0);
        const data = p === 0 ? undefined : entities.get(from);
        if (data) blockEntities.push({ index: to, data });
      }
  const biomes = d.biomes ? cropBiomes(d.biomes, d.size, min, size) : undefined;
  return { size, palette, blocks: palette.length <= 0xffff ? Uint16Array.from(raw) : raw, order, ...(blockEntities.length > 0 ? { blockEntities } : {}), ...(biomes ? { biomes } : {}) };
}

/** 保存会替换外层结构对象，但一份编辑中的格子数据保持同一引用。 */
function sameEditor(start: EditorState, request: number): boolean {
  const now = useStructureEditor.getState();
  return now.open && !now.loading && request === openRequest && now.revision === start.revision && now.structure?.data === start.structure?.data;
}

function projectVersion() {
  const { epoch, revision } = useProjectStore.getState();
  return { epoch, revision };
}

function sameProject(target: ReturnType<typeof projectVersion>): boolean {
  const now = useProjectStore.getState();
  return now.epoch === target.epoch && now.revision === target.revision;
}

/** 存当前结构（裁到方块的包围盒）；成功后编辑器记住它的 ID（之后“用在动画里”用这个 ID） */
export function saveStructure(name: string, mode: SaveMode = 'auto'): Promise<SaveStructureResult | null> {
  return saveCurrent(name, mode, projectVersion());
}

async function saveCurrent(name: string, mode: SaveMode, target: ReturnType<typeof projectVersion>): Promise<SaveStructureResult | null> {
  const start = useStructureEditor.getState();
  const requestId = openRequest;
  const { structure: s, edits } = start;
  if (!s || !start.open || start.loading) return null;
  const d = s.data;
  const cropped = cropToBlocks(d);
  if (!cropped) return null;
  const inv = useInventory.getState();
  const request = { name: name.trim() || 'structure', ...cropped, dataVersion: d.dataVersion, inventory: toSavedInventory(inv, inv.mode, inv.skin) };
  // 覆盖原结构（打开的是用户结构时）：后端还没有这个接口时退到另存为（library.ts）
  const source = s.sourceId;
  const replace = mode !== 'saveAs' && source !== null && source.startsWith('user:') ? await structureLibrary.replace(source, request) : null;
  const r = replace ?? (await structureLibrary.saveAs(request));
  if (r.ok) {
    forgetStructure(r.structure.id);
    if (!sameEditor(start, requestId) || useStructureEditor.getState().structure !== s) return r;
    d.name = r.structure.name;
    // 保存期间继续搭建时，磁盘里只有按下保存时的版本；之后的改动仍然要留草稿。
    useStructureEditor.setState({ structure: { ...s, sourceId: r.structure.id }, savedEdits: edits });
    // 覆盖保存换了 ID（ID 是内容哈希）：工程里还指着旧 ID 的结构参数换成新的
    if (replace && source && r.structure.id !== source) await retargetProject(source, r.structure.id, target);
  }
  return r;
}

/** 工程里值是 from 的结构参数改成 to（覆盖保存后用；进撤销历史） */
async function retargetProject(from: string, to: string, target: ReturnType<typeof projectVersion>): Promise<void> {
  const i18n = (await import('i18next')).default;
  if (!sameProject(target)) return;
  const p = useProjectStore.getState();
  const defs = p.template?.params ?? [];
  const patch: Record<string, string> = {};
  for (const d of defs) if (d.type === 'structure' && p.params[d.key] === from) patch[d.key] = to;
  if (Object.keys(patch).length > 0) {
    p.setParams(patch, i18n.language);
    // 只接纳自己提交的这一步，不能把同步订阅者随后改的参数也算作本次保存。
    target.revision++;
  }
}

/** 保存方式：auto（打开的是用户结构时覆盖、否则新存）、saveAs（总是存成新的） */
export type SaveMode = 'auto' | 'saveAs';

/** 当前能不能覆盖原结构：打开的是用户结构，后端也有覆盖的接口 */
export function canReplace(): boolean {
  const src = useStructureEditor.getState().structure?.sourceId ?? null;
  return src !== null && src.startsWith('user:') && structureLibrary.supports().replace;
}

/** “用在动画里”和导出都只能交付点按钮时的版本。排队但还没改格子的操作也不能漏掉。 */
async function savedVersion(name: string, target = projectVersion()) {
  const st = useStructureEditor.getState();
  if (!st.structure || !st.open || st.loading) return null;
  const request = openRequest;
  const pending = queue;
  const unchanged = () => sameEditor(st, request) && queue === pending && useStructureEditor.getState().edits === st.edits;
  await pending;
  if (!unchanged()) return null;
  let id = st.structure.sourceId;
  if (!id || !id.startsWith('user:') || st.savedEdits !== st.edits) {
    const r = await saveCurrent(name, 'auto', target);
    if (!r || !r.ok) return null;
    id = r.structure.id;
  }
  const current = () => {
    const now = useStructureEditor.getState();
    return unchanged() && now.savedEdits === st.edits && now.structure?.sourceId === id;
  };
  return { id, current };
}

/** 导出成 .schem / .litematic：没存的先存，再交给后端（宿主没有这个接口时报 unsupported） */
export async function exportStructure(name: string, format: ExportFormat): Promise<ExportStructureResult> {
  const version = await savedVersion(name);
  if (!version) return { ok: false, error: 'failed' };
  if (!version.current()) return { canceled: true };
  return structureLibrary.exportFile(version.id, format);
}

/** 结构登场模板的 ID（按搭建顺序回放、镜头预设、路径点都在这个模板里） */
export const REVEAL_TEMPLATE_ID = 'allay.builtin.structure-reveal';
/** 用在动画里时设的参数：选中这个结构，一块块搭起来，按搭建时的顺序；自己搭的东西要看全，不剖开 */
export function revealParamsFor(id: string): Record<string, string | boolean> {
  return { structure: id, entrance: 'build', buildOrder: 'build', cutRoof: false, cutNearWalls: false };
}

/**
 * “用在动画里”（docs/structures.md 13.4，T-STR-ANIM-4）：没存的先存，然后把当前工程切到结构登场模板并选中它
 * （已经是这个模板时只改这三个参数，别的参数不动）。工程的改动进撤销历史。返回是否成功
 */
export async function sendToAnimation(name: string, locale: string): Promise<boolean> {
  const target = projectVersion();
  const version = await savedVersion(name, target);
  if (!version) return false;
  const current = () => version.current() && sameProject(target);
  if (!current()) return false;
  if (useProjectStore.getState().template?.ref.id === REVEAL_TEMPLATE_ID) {
    useProjectStore.getState().setParams(revealParamsFor(version.id), locale);
  } else {
    const { useTemplateStore } = await import('../../stores/templateStore');
    const entries = useTemplateStore.getState().entries.length > 0 ? useTemplateStore.getState().entries : await useTemplateStore.getState().refresh();
    const entry = entries.filter((e) => e.id === REVEAL_TEMPLATE_ID && !e.baseMissing).at(-1);
    if (!entry) return false;
    const { selectTemplate } = await import('../templates/actions');
    if (!current() || !(await selectTemplate(entry.id, entry.version, locale, revealParamsFor(version.id), 'edit', current))) return false;
  }
  // 工程状态的订阅者也可能同步打开新结构。切换模板是预期行为，此处只复查编辑器。
  if (!version.current()) return false;
  closeStructureEditor();
  const { notify } = await import('../../stores/noticeStore');
  const i18n = (await import('i18next')).default;
  notify('info', i18n.t('structureEditor.save.usedNotice'));
  return true;
}
