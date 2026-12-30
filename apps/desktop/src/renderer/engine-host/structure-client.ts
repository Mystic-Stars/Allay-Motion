// 宿主一侧的结构（docs/structures.md 5.1）：向主进程要 StructureData，再把调色板里的方块状态烘焙成面
// （方块状态和模型 JSON 经 resources.readMany 批量读，范围 B：和贴图一样走整个资源栈）。
// 结果按（结构 ID、resourceStamp）缓存；资源栈一变就清空。交给引擎 Worker 的通道在 S3 接（ctx.resources.structure）。
import { reading, ReadFailure } from './read-failure';
import { bakeBlockStates, bakedTextures, blockstatePath, buildBlockReport, createBatchedJsonReader, modelPath, resolveItemModel, StructureDataSchema, PLACEHOLDER_TEXTURE, type BakedBlock, type BlockReport, type ReadJson, type ResolvedItemModel, type StructureData, type StructureInventory } from '@allay/assets';
import { currentStamp } from '../stores/resourceStore';
import { MAX_HAS_TEXTURES } from '../../shared/resources';

export interface EngineStructure {
  data: StructureData;
  baked: (BakedBlock | null)[];
  /** 解析和烘焙的提示（隐藏了哪些方块、哪些用了近似画法） */
  warnings: string[];
  /** 随结构存的第一人称物品栏（用户结构才有；没存过为 null 或没有） */
  inventory?: StructureInventory | null;
}

let cacheStamp = '';
const cache = new Map<string, Promise<EngineStructure | null>>();
let reader: ReadJson | null = null;

/**
 * 原版方块模型最常见的父模型：读取器一建好就和第一批方块状态一起要，省掉沿父模型链一层层往返
 * （例如 oak_planks → cube_all → cube → block 原本要四轮 IPC）。资源栈里没有的读回 null，不影响结果
 */
const COMMON_PARENTS = ['block', 'cube', 'cube_all', 'cube_column', 'cube_column_horizontal', 'cube_bottom_top', 'cube_top', 'cube_mirrored_all', 'orientable', 'orientable_with_bottom', 'stairs', 'inner_stairs', 'outer_stairs', 'slab', 'slab_top', 'cross', 'tinted_cross', 'thin_block', 'leaves', 'button', 'pressure_plate_up', 'fence_post', 'fence_side', 'wall_post', 'template_wall_post', 'template_wall_side', 'door_bottom_left', 'door_top_left', 'template_glass_pane_post', 'template_glass_pane_side'];

function jsonReader(): ReadJson {
  // 模型 JSON 按资源栈缓存：栈一变，连同读取器一起换掉
  if (!reader) {
    const r = createBatchedJsonReader((paths) => reading(() => window.allay.resources.readMany(paths)), { decode: (b) => new TextDecoder().decode(b), schedule: (fn) => setTimeout(fn, 0) });
    for (const name of COMMON_PARENTS) void r(`assets/minecraft/models/block/${name}.json`);
    reader = r;
  }
  return reader;
}

export function resetStructureCache(): void {
  cache.clear();
  itemCache.clear();
  reports.clear();
  reader = null;
}

function checkStamp(): void {
  const stamp = currentStamp();
  if (stamp !== cacheStamp) {
    cacheStamp = stamp;
    resetStructureCache();
  }
}

/** 烘焙几个方块状态（结构编辑器往调色板里加新方块时用）；和结构共用同一个按资源栈缓存的读取器 */
export async function bakeStatesForEditor(states: readonly string[]): Promise<{ baked: EngineStructure['baked']; warnings: string[] }> {
  checkStamp();
  const r = await bakeBlockStates(states, jsonReader());
  return { baked: r.blocks, warnings: r.warnings };
}

/** 一个方块的方块状态 JSON（结构编辑器的状态面板用）；资源栈里没有时为 null */
export async function readBlockstateJson(blockId: string): Promise<unknown> {
  checkStamp();
  const path = blockstatePath(blockId);
  return path ? jsonReader()(path) : null;
}

/** 一个方块模型的 JSON（模型 ID，例如 minecraft:block/oak_stairs）；没有时为 null */
export async function readModelJson(modelId: string): Promise<unknown> {
  checkStamp();
  const path = modelPath(modelId);
  return path ? jsonReader()(path) : null;
}

const itemCache = new Map<string, Promise<ResolvedItemModel | null>>();

/**
 * 物品模型（F4，docs/03-assets.md 3.7.1）：按物品定义和模型 JSON 解析好的样子，和结构共用同一个按资源栈缓存的读取器。
 * 资源栈里没有这件物品、或者只有 special 画法时为 null
 */
export function loadItemModelForEngine(id: string): Promise<ResolvedItemModel | null> {
  checkStamp();
  let p = itemCache.get(id);
  if (!p) {
    p = resolveItemModel(id, jsonReader()).catch(() => null);
    itemCache.set(id, p);
    while (itemCache.size > 256) itemCache.delete(itemCache.keys().next().value!);
  }
  return p;
}

/**
 * 哪些方块画不出来、各有多少、为什么（docs/structures.md 5.7.1）。palette 是方块状态文字，counts 是各项的格数；
 * 还没存成结构的选区也能查
 */
export async function reportBlocks(palette: readonly string[], counts: ArrayLike<number>): Promise<BlockReport> {
  checkStamp();
  const baked = await bakeBlockStates(palette, jsonReader());
  const textures = [...new Set(baked.blocks.flatMap((b) => (b ? bakedTextures(b) : [])))].filter((t) => t !== PLACEHOLDER_TEXTURE);
  const missingTextures = new Set<string>();
  for (let i = 0; i < textures.length; i += MAX_HAS_TEXTURES) {
    const ids = textures.slice(i, i + MAX_HAS_TEXTURES);
    (await window.allay.resources.hasTextures(ids)).forEach((has, k) => !has && missingTextures.add(ids[k]!));
  }
  return buildBlockReport({ palette, counts, blocks: baked.blocks, issues: baked.issues, untinted: baked.untinted, missingTextures });
}

const reports = new Map<string, Promise<BlockReport | null>>();

/** 已经有的结构（导入的、原版的）的同一份查询；不存在或读不了时为 null。按资源栈缓存 */
export function reportStructure(id: string): Promise<BlockReport | null> {
  checkStamp();
  let p = reports.get(id);
  if (!p) {
    p = (async () => {
      const s = await loadStructureForEngine(id);
      if (!s) return null;
      const counts = new Uint32Array(s.data.palette.length);
      for (const index of s.data.blocks) counts[index]!++;
      return reportBlocks(s.data.palette, counts);
    })().catch(() => null);
    reports.set(id, p);
    while (reports.size > 32) reports.delete(reports.keys().next().value!);
  }
  return p;
}

/** 忘掉一个结构的缓存（存过以后：内容哈希没变时 ID 不变，但随结构存的物品栏可能变了） */
export function forgetStructure(id: string): void {
  cache.delete(id);
}

/** 读并烘焙一个结构；不存在或读不了时为 null */
export function loadStructureForEngine(id: string): Promise<EngineStructure | null> {
  return readStructureForEngine(id).catch(() => null);
}

/** 同上，但读的时候出错抛 ReadFailure：引擎要分清“没有”和“这次没读到” */
export function readStructureForEngine(id: string): Promise<EngineStructure | null> {
  checkStamp();
  let p = cache.get(id);
  if (!p) {
    p = (async () => {
      const raw = await reading(() => window.allay.structures.read(id));
      if (!raw) return null;
      const data = StructureDataSchema.parse(raw);
      const baked = await bakeBlockStates(data.palette, jsonReader());
      const inventory = (data as StructureData & { inventory?: StructureInventory | null }).inventory ?? null;
      return { data, baked: baked.blocks, warnings: [...data.warnings, ...baked.warnings], inventory };
    })().catch((error: unknown) => {
      if (!(error instanceof ReadFailure)) return null;
      cache.delete(id);
      throw error;
    });
    cache.set(id, p);
    // 只留最近几个
    while (cache.size > 4) cache.delete(cache.keys().next().value!);
  }
  return p;
}
