// 宿主给的结构载荷（docs/structures.md 5.1）：逐项校验。单独一个文件，resources.ts 和 structures.ts 都用，不互相依赖。
import { BakedBlocksSchema, StructureDataSchema, type BakedBlock, type StructureData } from '@allay/assets';
import type * as THREE from 'three';
import { blockEntityCells, withBlockEntities } from './block-entities';
import type { MovablePlan } from './structure-cells';
import type { StructurePlan } from './structure-mesh';

export interface LoadedStructure {
  data: StructureData;
  baked: (BakedBlock | null)[];
  /** 带方块实体数据的格子自己的烘焙结果（旗帜图案、陶片），代替调色板那一项 */
  cells: Map<number, BakedBlock>;
  warnings: string[];
}

/** Worker 不信任宿主之外的任何东西，宿主也不信任主进程之外的：两边都校验 */
export function parseStructurePayload(raw: { data: unknown; baked: unknown; warnings: readonly string[] }): LoadedStructure {
  const data = StructureDataSchema.parse(raw.data);
  return prepareStructure(data, BakedBlocksSchema.parse(raw.baked), raw.warnings);
}

/** 导入和即时结构都在状态与烘焙结果分别校验后补齐方块实体。 */
export function prepareStructure(data: StructureData, models: (BakedBlock | null)[], warnings: readonly string[]): LoadedStructure {
  const baked = withBlockEntities(models);
  if (baked.length !== data.palette.length) throw new TypeError('baked blocks do not match the palette');
  const cells = blockEntityCells(data, baked, data.blockEntities ?? []);
  return { data, baked, cells, warnings: [...warnings] };
}

/** 网格规划按（结构、选项）缓存在 EngineResources 的分代里，改参数重新 setup 时不重算 */
export type PlannedStructure = { plan: StructurePlan; textures: Map<string, THREE.Texture>; movable?: MovablePlan };
export type PlanCache = Map<string, Promise<PlannedStructure>>;
