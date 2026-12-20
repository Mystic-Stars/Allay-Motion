import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 48, outStart: 180, outEnd: 236 };
const ARRIVALS = [53, 56, 59, 62, 66, 70, 74, 78, 81];

export function events(filled: number) {
  const inputs = ARRIVALS.slice(0, filled);
  return { inputs, result: inputs[inputs.length - 1]! + 7 };
}

// 按物品栏图标留白校正，用户自选的未知物品给足过冲空间。
export function iconSize(id: unknown, output: boolean) {
  if (output) return id === 'minecraft:golden_spear' ? 65 : 68;
  if (id === 'minecraft:spyglass') return 43;
  if (id === 'minecraft:fire_charge') return 45;
  if (id === 'minecraft:nether_star') return 40;
  if (id === 'minecraft:gold_block' || id === 'minecraft:crimson_hyphae') return 42.1;
  return 41.36;
}

// 成品第 8–11 帧达到约 74 像素，随后回落到约 65 像素。
const RESULT_SCALE = [
  [0, .1], [1, .24], [2, .41], [3, .56], [4, .75], [5, .9], [6, 1.02],
  [7, 1.12], [8, 1.145], [11, 1.145], [13, 1.12], [15, 1.07], [18, 1.045],
  [22, 1.017], [27, 1.006], [35, 1],
] as const;

export function scaleAt(f: number, frame: number, start: number, result: boolean) {
  if (frame + 1e-6 < start) return 0;
  return result
    ? lerpKeys(RESULT_SCALE, f - start)
    : lerpKeys([[0, 0.42], [1, 0.715], [2, 0.825], [3, 0.9], [4, 0.95], [6, 0.99], [8, 1]], f - start);
}
