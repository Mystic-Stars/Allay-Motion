// D018。以箱底中心为原点，局部坐标用 1080p 参考像素。投影后 +y 向上。
import type { ParamValue, ParamValues, StageInfo } from '@allay/template-sdk';
import { DUNGEONS_VIEW } from '../../_lib/src/dungeons/camera';
import { refBlock } from '../../_lib/src/dungeons/layout';
import type { Anchor } from '../../_lib/src/gui';
import { num, str } from '../../_lib/src/gui-kit';
import { progress, transitionWindows } from '../../_lib/src/timing';

export const CHESTS = {
  normal: { variant: 'normal', light: '#FFB339', core: '#FFF2A8', wood: '#994520', trim: '#F9BE4D', rate: 1 },
  supply: { variant: 'trapped', light: '#4EDEAA', core: '#D5FFDF', wood: '#297676', trim: '#F1E9C9', rate: 1.15 },
  obsidian: { variant: 'ender', light: '#AF64FF', core: '#F6D5FF', wood: '#412953', trim: '#CA94FF', rate: 0.78 },
} as const;

export type ChestKind = keyof typeof CHESTS;
export const FIELD = { width: 840, above: 490, below: 264, chest: 218, floor: 424, captionY: -211 };
export const MAX_LOOT = 5;
const ANCHORS: readonly Anchor[] = ['topLeft', 'top', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottom', 'bottomRight'];

export function chestKind(value: ParamValue | undefined): ChestKind {
  return value === 'obsidian' || value === 'supply' ? value : 'normal';
}

// 物品清单是文本。允许短名和资源包命名空间，空项、路径穿越和文件引用不进入资源栈。
export function lootIds(value: ParamValue | undefined): string[] {
  const result: string[] = [];
  for (const token of str(value, '').split(/[\s,，]+/)) {
    if (!token) continue;
    const id = token.includes(':') ? token : 'minecraft:' + token;
    if (id.length > 256 || !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id)) continue;
    const [namespace, path = ''] = id.split(':');
    if (namespace === 'file' || namespace === 'asset' || namespace === '.' || namespace === '..') continue;
    if (path.split('/').some(part => !part || part === '.' || part === '..')) continue;
    result.push(id);
    if (result.length === MAX_LOOT) break;
  }
  return result;
}

export function chestLayout(stage: Pick<StageInfo, 'width' | 'height'>, params: Readonly<ParamValues>) {
  const second = params.generation === '2';
  const view = DUNGEONS_VIEW[second ? 2 : 1];
  const block = refBlock(stage, FIELD.width, FIELD.above + FIELD.below, {
    anchor: ANCHORS.find(anchor => anchor === params.anchor) ?? 'center',
    margin: num(params.margin, 36),
    scale: num(params.scale, 1.22),
  });
  const origin = block.point(FIELD.width / 2, FIELD.above);
  const pitch = view.pitch * Math.PI / 180;
  const mouth = FIELD.chest * 0.63 * Math.cos(pitch);
  const center = { x: origin.x, y: origin.y + block.k * mouth };
  const radius = Math.hypot(stage.width / 2 + Math.abs(center.x), stage.height / 2 + Math.abs(center.y));
  return { view, pitch, block, origin, center, mouth, radius, second, worldPerUnit: view.viewHeight / stage.height };
}

export type ChestLayout = ReturnType<typeof chestLayout>;

/** 以结构外接盒的顶面中心为支点，限制底部投影，避免高台盖到下方标题。 */
export function floorScale(size: readonly number[], pitch: number): number {
  const [width = 1, height = 1, depth = 1] = size;
  const diagonal = Math.hypot(width, depth);
  const lower = diagonal * Math.sin(pitch) / 2 + height * Math.cos(pitch);
  return Math.min(FIELD.floor / Math.max(1, diagonal), 172 / Math.max(1, lower));
}

export function chestTiming(fps: number, params: Readonly<ParamValues>) {
  const win = transitionWindows(fps, num(params.inDuration, 1.5), num(params.hold, 0.28), num(params.outDuration, 0.78));
  const at = (fraction: number) => win.in.start + fraction * (win.in.end - win.in.start);
  return {
    ...win,
    arrive: { start: win.in.start, end: at(0.19) },
    shake: { start: at(0.14), end: at(0.36) },
    lid: { start: at(0.34), end: at(0.55) },
    burst: { start: at(0.42), end: at(0.89) },
    flood: { start: at(0.56), end: win.in.end },
  };
}

export type ChestTiming = ReturnType<typeof chestTiming>;

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => x * x * (3 - 2 * x);

export function chestAt(plan: ChestTiming, t: number) {
  const arrive = progress(t, plan.arrive);
  const shake = progress(t, plan.shake);
  const lid = progress(t, plan.lid);
  const burst = progress(t, plan.burst);
  const exit = progress(t, plan.out);
  const tremor = Math.sin(shake * 8 * Math.PI) * Math.sin(shake * Math.PI);
  const settle = 1 - (1 - arrive) ** 3 + 0.1 * Math.sin(arrive * Math.PI) * arrive;
  const collapse = smooth(clamp(exit / 0.66));
  const charge = smooth(clamp(0.26 * shake + 0.74 * lid * 2));
  return {
    visible: t > plan.in.start && t < plan.out.end,
    lid, burst, exit, tremor,
    age: Math.max(0, t - plan.burst.start),
    size: settle * (1 - collapse),
    floor: smooth(arrive) * (1 - collapse),
    flash: Math.sin(Math.PI * clamp(burst * 2.7)),
    light: charge * (1 - smooth(exit)),
    spread: smooth(progress(t, plan.flood)) * (1 - smooth(exit)),
    label: smooth(clamp((burst - 0.4) / 0.6)) * (1 - smooth(clamp(exit * 4))),
  };
}

export type ChestFrame = ReturnType<typeof chestAt>;

/** 出箱先快后慢，扇面两侧低于中间；转过一周后露出正面，剪辑时仍能辨认物品。 */
export function lootAt(frame: ChestFrame, layout: ChestLayout, index: number, count: number) {
  const side = count === 1 ? 0 : (2 * index) / (count - 1) - 1;
  const outer = Math.abs(side);
  const lag = 0.14 * outer;
  const u = clamp((frame.burst - lag) / (1 - lag));
  const glide = 1 - (1 - u) ** 2;
  const lift = 4 * u * (1 - u);
  const vanish = smooth(clamp(frame.exit / 0.48));
  const span = (count - 1) * (count === 2 ? 135 : count === 3 ? 111 : count === 4 ? 91 : 77);
  const target = 378 - outer * outer * (layout.second ? 84 : 125);
  const sway = Math.sin(frame.age * 5.2 + side * 2);
  return {
    x: side * span * glide * (1 + 0.06 * vanish),
    y: layout.mouth + (target - layout.mouth) * glide + 54 * lift + glide * (7 * sway + 25 * vanish),
    size: (count >= 4 ? 101 : 117) * (1 - 0.13 * outer) * smooth(clamp(u * 4)) * (1 - vanish),
    yaw: (side < 0 ? -1 : 1) * (2 * Math.PI * (1 - glide) + 0.2 * sway + 0.15),
    roll: -side * (0.22 + 0.48 * (1 - glide)) + 0.11 * sway,
  };
}
