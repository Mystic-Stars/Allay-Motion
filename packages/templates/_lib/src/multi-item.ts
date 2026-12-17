// 几件物品各走各的轨迹（ccleaf-234 P02 的卡：并排出示、四角样品、三拍拾取……，docs/ccleaf-234-plan.md）。
// 每件物品一条按参考片帧号量出的关键帧折线：图标中心（参考片像素，1920 × 1080，y 向下）、相对停留时的缩放、
// 相对原版贴图自己朝向的转角（量的时候按贴图的质心和长轴校正过，见各卡 layout.ts）。三段（进入、停留、退出）各自按比例换算（ref-track.ts），停留拉长时一起伸缩。
// 物品本身用 item-track.ts 的 trackedItem（有厚度、右下一层投影）。在 setup 里建；update 里只按 t 改姿态（硬性规则 2）。
import type { SetupContext } from '@allay/template-sdk';

type Object3D = InstanceType<SetupContext['THREE']['Object3D']>;
import { num, str } from './gui-kit';
import { trackedItem, type ItemPose } from './item-track';
import { lerpKeys, refFrameAt, timeAtRef, type Keys, type RefSegments } from './ref-track';
import type { Windows } from './timing';

/** 一件物品的轨迹（参考片帧号 → 值） */
export interface ItemKeys {
  /** 图标中心（参考片像素，y 向下） */
  x: Keys;
  y: Keys;
  /** 相对停留时的缩放（0 = 不见） */
  s: Keys;
  /** 相对原版贴图自己朝向的转角（度，顺时针为正） */
  tilt: Keys;
  /** 方块模式：在固定的视角上再绕竖直轴多转的角度（度；出场时转进来） */
  spin?: Keys;
}

/** 参考片像素（1920 × 1080，y 向下）换成设计单位（原点在画面中心，y 向上），H 是画高 */
export function refPoint(x: number, y: number, H: number): [number, number] {
  const k = H / 1080;
  return [(x - 960) * k, (540 - y) * k];
}

/** 参考片第 f 帧时这件物品的姿态（H 是画高）；轨迹之外 scale = 0 */
export function keysPose(k: ItemKeys, f: number, H: number): ItemPose {
  const s = lerpKeys(k.s, f);
  if (!(s > 0)) return { x: 0, y: 0, scale: 0, tilt: 0, width: 1 };
  const [x, y] = refPoint(lerpKeys(k.x, f), lerpKeys(k.y, f), H);
  return { x, y, scale: s, tilt: lerpKeys(k.tilt, f), width: 1 };
}

/** t 时刻第 i 件的姿态；首末帧（时间窗之外）全不见 */
export function multiPoseAt(tracks: readonly ItemKeys[], i: number, t: number, win: Windows, seg: RefSegments, H: number): ItemPose {
  const k = tracks[i];
  if (!k || t <= win.in.start || t >= win.out.end) return { x: 0, y: 0, scale: 0, tilt: 0, width: 1 };
  return keysPose(k, refFrameAt(t, win, seg), H);
}

/** 第 i 件开始出现的时刻（缩放离开 0 的那一刻；音效用） */
export function itemAppearAt(tracks: readonly ItemKeys[], i: number, win: Windows, seg: RefSegments): number {
  const s = tracks[i]?.s ?? [];
  let first = seg.inStart;
  for (const [f, v] of s) {
    if (v > 0) break;
    first = f;
  }
  return Math.max(win.in.start, timeAtRef(first, win, seg));
}

/** 一件物品的参数和摆法 */
export interface MultiItemSlot {
  /** 参数名和默认物品 */
  param: string;
  fallback: string;
  /** 先把贴图转多少度再按轨迹转（度，顺时针为正）；轨迹的角度已经相对原版贴图量，一般是 0 */
  spriteTilt: number;
  /** 这一件相对图标边长的大小（参考片里各件大小不一时；默认 1） */
  size?: number;
  /** 前后位置（设计单位，越大越靠前；参考片里叠在一起时谁挡谁，默认 0） */
  z?: number;
}

export interface MultiItemOptions {
  slots: readonly MultiItemSlot[];
  tracks: readonly ItemKeys[];
  seg: RefSegments;
  /** 停留时一个图标边长占画高的比例（参考片量出的） */
  unitRatio: number;
  /** 厚度、投影的默认值 */
  thickness: number;
  shadow: number;
  /** 参考片里朝向和原版贴图相反时左右翻过来 */
  mirror?: boolean;
  /**
   * 方块模式：每件是一个有面明暗的立方体（ctx.resources.block），以固定的视角斜着看（yaw 绕竖直轴、pitch 往下看，度），
   * 轨迹的 spin 再绕竖直轴加转角。unitRatio 是立方体边长占画高的比例。不画投影
   */
  block?: { yaw: number; pitch: number };
  /**
   * 方块模式里每件是潜影盒（实体模型 minecraft:shulker_box，盖子合着）：slots[i].param 是染料颜色（'default' 是原色），
   * 不是物品 ID；取不到实体时退回 fallbackBlock
   */
  shulker?: { fallbackBlock: string };
}

export interface MultiItems {
  update(t: number, win: Windows): void;
  /** 每件第一次出现的时刻（只算建出来的） */
  appearTimes(win: Windows): number[];
  dispose(): void;
}

/**
 * 建几件物品（参数 slots[i].param 是物品 ID；空字符串表示这一格不放）。
 * 用的是参数 scale（整体大小）、thickness、shadow。轨迹的角度按默认物品的贴图量，换成朝向不同的物品
 * （竖着画的换成斜着画的）会跟着歪：文档里写明各格按什么朝向的物品摆。
 */
export async function multiItems(ctx: SetupContext, opts: MultiItemOptions): Promise<MultiItems> {
  const { stage, params } = ctx;
  const unit = stage.height * opts.unitRatio * num(params.scale, 1);
  const thickness = num(params.thickness, opts.thickness);
  const shadow = num(params.shadow, opts.shadow);
  // 前后位置按画高换算（和位置一样以 1080 为基准）
  const zOf = (slot: MultiItemSlot) => ((slot.z ?? 0) * stage.height) / 1080;
  // 每件：按姿态和参考片帧号（时间窗之外是 NaN）摆
  const items: { i: number; item: { update(p: ItemPose, f: number): void; dispose(): void } }[] = [];
  for (let i = 0; i < opts.slots.length; i++) {
    const slot = opts.slots[i]!;
    const id = str(params[slot.param], slot.fallback).trim();
    if (id === '' || !opts.tracks[i]) continue;
    const size = unit * (slot.size ?? 1);
    if (opts.block) {
      items.push({ i, item: trackedBlock(ctx, await blockObject(ctx, id, opts.shulker), size, opts.block, opts.tracks[i]!, zOf(slot)) });
      continue;
    }
    // 照常取句柄：资源栈里没有这件物品时引擎画占位图并记警告（换了资源包少了东西时看得出来）
    const handle = await ctx.resources.item(id);
    const tracked = trackedItem(ctx, handle, { spriteTilt: slot.spriteTilt, unit: size, z: zOf(slot), thickness, shadow, ...(opts.mirror ? { mirror: true } : {}) });
    items.push({ i, item: { update: (p) => tracked.update(p), dispose: () => tracked.dispose() } });
  }
  return {
    update(t, win) {
      const f = t <= win.in.start || t >= win.out.end ? Number.NaN : refFrameAt(t, win, opts.seg);
      for (const { i, item } of items) item.update(multiPoseAt(opts.tracks, i, t, win, opts.seg, stage.height), f);
    },
    appearTimes(win) {
      return items.map(({ i }) => itemAppearAt(opts.tracks, i, win, opts.seg));
    },
    dispose() {
      for (const { item } of items) item.dispose();
    },
  };
}

/** 方块模式的一件立方体：中心在原点、边长 1 */
async function blockObject(ctx: SetupContext, id: string, shulker: MultiItemOptions['shulker']): Promise<Object3D> {
  if (!shulker) return (await ctx.resources.block(id, { shading: true })).single();
  const e = await ctx.resources.entity('minecraft:shulker_box', { variant: id, optional: true });
  if (!e) return (await ctx.resources.block(shulker.fallbackBlock, { shading: true })).single();
  // 实体模型的原点在底面中心、一格一个单位：往下挪半格，中心对到原点
  const holder = new ctx.THREE.Group();
  e.object.position.y = -0.5;
  holder.add(e.object);
  return holder;
}

/** 方块模式的一件：root（位置、缩放、平面转角）→ view（固定视角 + spin）→ 立方体 */
function trackedBlock(ctx: SetupContext, cube: Object3D, unit: number, view: { yaw: number; pitch: number }, keys: ItemKeys, z: number): { update(p: ItemPose, f: number): void; dispose(): void } {
  const { THREE, scene } = ctx;
  const root = new THREE.Group();
  const orient = new THREE.Group();
  orient.add(cube);
  root.add(orient);
  scene.add(root);
  const D = Math.PI / 180;
  return {
    update(p, f) {
      root.visible = p.scale > 0;
      if (!root.visible) return;
      root.position.set(p.x, p.y, z);
      root.scale.setScalar(unit * p.scale);
      root.rotation.z = -p.tilt * D;
      const spin = keys.spin && Number.isFinite(f) ? lerpKeys(keys.spin, f) : 0;
      orient.rotation.set(view.pitch * D, (view.yaw + spin) * D, 0);
    },
    dispose() {
      scene.remove(root);
    },
  };
}
