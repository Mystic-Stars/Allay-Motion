// 一行物品格依次升起、停住、依次落下（P07 的格子件；docs/ccleaf-234-plan.md）。
// C212、C213、C214、C215、C236 五张卡的参考片（114、202、200、198、203）动作完全相同、只是格框画法不同：
// 五格一行、格心相距 319.5 像素 / 1080，从画面下边依次升起（每格比前一格晚 4 帧），停住，再从左到右依次落下去。
// 轨迹按参考片 114 的帧号逐帧量（60 fps；和第 0 帧做差，每格单独求包围盒）。格框用纯色矩形拼（像素画的斜面框），
// 不依赖任何贴图；格里的物品用 ItemHandle 的物品格画法。
import type { SetupContext } from '@allay/template-sdk';
import { createGui, type Gui, type Quads } from './gui-kit';
import { lerpKeys, refFrameAt, type Keys, type RefSegments } from './ref-track';
import { softRectTexture } from './soft-texture';
import type { Windows } from './timing';
import { slotItem } from './ui-container';

type Object3D = InstanceType<SetupContext['THREE']['Object3D']>;
type Texture = InstanceType<SetupContext['THREE']['Texture']>;

/** 参考片的三段（五格时）：第 0.5 帧第一格开始升，第 74 帧最后一格停稳；第 104 帧第一格开始落，第 182 帧最后一格落出画面 */
export const ROW_SEG: RefSegments = { inStart: 0.5, inEnd: 74, outStart: 104, outEnd: 182 };
/** 默认五格 */
export const ROW_DEFAULT_COUNT = 5;
/** 格心的间距（像素 / 1080） */
export const ROW_PITCH = 319.5;
/** 一行的中心（屏幕像素，y 向下） */
export const ROW_CENTER: readonly [number, number] = [957, 539.5];
/** 五格时相邻两格错开的帧数；格数不同时让整行仍在同样的帧数里进出完（见 rowStagger） */
const STAGGER_SPAN = 16;
/** 安全宽：整行（含格框）最多占画面宽的这么多，超出时整行等比缩小 */
const SAFE_WIDTH = 0.94;

/**
 * 第一格的格心 y（屏幕像素，向下）随它自己的帧号：第 0–58 帧升起（先快后慢），停住，第 104–166 帧落下（先慢后快）。
 * 画面下边截掉的几帧按格框上边加半格高补出格心。
 */
const SLOT_Y_KEYS: Keys = [
  [0, 1340], [2, 1211], [4, 1087], [6, 973], [8, 893], [10, 833], [12, 787], [14, 751], [16, 722], [18, 696], [20, 675], [22, 656],
  [24, 640], [26, 626], [28, 613], [30, 603], [32, 593], [34, 585], [36, 577], [38, 571], [40, 565], [42, 560], [44, 555], [46, 551],
  [48, 549], [50, 545], [52, 543], [54, 541], [58, 539.5], [104, 539.5], [106, 540], [108, 541], [110, 542], [112, 544], [114, 546],
  [116, 549], [118, 551], [120, 555], [122, 559], [124, 563], [126, 568], [128, 574], [130, 581], [132, 588], [134, 596], [136, 605],
  [138, 615], [140, 627], [142, 640], [144, 655], [146, 672], [148, 691], [150, 714], [152, 741], [154, 771], [156, 810], [158, 857],
  [160, 921], [162, 1007], [164, 1123], [166, 1253],
];

/** 相邻两格错开的帧数：五格时 4 帧；格数变了，首格到末格的总错开仍是 16 帧，整行进出的帧数不变 */
export function rowStagger(count: number): number {
  return count > 1 ? STAGGER_SPAN / (count - 1) : 0;
}

/** 参考片第 f 帧时第 i 格（共 count 格）的格心 y（屏幕像素，向下） */
export function slotScreenY(f: number, i: number, count: number): number {
  return lerpKeys(SLOT_Y_KEYS, f - i * rowStagger(count));
}

/** 第 i 格的格心 x（设计单位，原点在画面中心）；scale 是整行的缩放 */
export function slotX(i: number, count: number, scale: number): number {
  return (ROW_CENTER[0] - 960 + (i - (count - 1) / 2) * ROW_PITCH * scale);
}

/** 整行放得下的缩放：设计宽 designWidth（1080 高时的画面宽），格框边长 framePx（像素 / 1080） */
export function rowFit(count: number, framePx: number, designWidth: number): number {
  const width = (count - 1) * ROW_PITCH + framePx;
  return Math.min(1, (designWidth * SAFE_WIDTH) / width);
}

/** 一圈斜面：宽 w 个格框像素，上边和左边用 tl 色，下边和右边用 br 色 */
export interface BevelRing {
  w: number;
  tl: string;
  br: string;
}

/** 像素画的格框：size × size 个格框像素；外描边（可切掉四个角的一个像素，像游戏的面板）、由外往里的几圈斜面、中间的底色 */
export interface BevelFrame {
  size: number;
  outline: string | null;
  round: boolean;
  rings: readonly BevelRing[];
  fill: string | null;
}

/** 格框里的一块：左上角 (x, y)、宽高（格框像素），颜色 */
export interface FrameRect {
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
}

/** 把格框拆成矩形（纯函数，从底往上画：后面的盖前面的） */
export function bevelRects(frame: BevelFrame): FrameRect[] {
  const out: FrameRect[] = [];
  const n = frame.size;
  let o = 0;
  if (frame.outline) {
    const c = frame.outline;
    const r = frame.round ? 1 : 0;
    out.push({ x: r, y: 0, w: n - 2 * r, h: 1, color: c }, { x: r, y: n - 1, w: n - 2 * r, h: 1, color: c });
    out.push({ x: 0, y: r, w: 1, h: n - 2 * r, color: c }, { x: n - 1, y: r, w: 1, h: n - 2 * r, color: c });
    o = 1;
  }
  for (const ring of frame.rings) {
    const s = n - 2 * o;
    if (s <= 0) break;
    // 先画下、右（br），再画上、左（tl）：左下、右上两个角归 tl，和游戏的斜面一样
    out.push({ x: o, y: o + s - ring.w, w: s, h: ring.w, color: ring.br }, { x: o + s - ring.w, y: o, w: ring.w, h: s, color: ring.br });
    out.push({ x: o, y: o, w: s - ring.w, h: ring.w, color: ring.tl }, { x: o, y: o, w: ring.w, h: s - ring.w, color: ring.tl });
    o += ring.w;
  }
  if (frame.fill && n - 2 * o > 0) out.push({ x: o, y: o, w: n - 2 * o, h: n - 2 * o, color: frame.fill });
  // 切角时在内侧补一个像素（最后画，盖住斜面），描边连成圆角
  if (frame.outline && frame.round) for (const [x, y] of [[1, 1], [n - 2, 1], [1, n - 2], [n - 2, n - 2]] as const) out.push({ x, y, w: 1, h: 1, color: frame.outline });
  return out;
}

export interface SlotSpec {
  /** 纯色矩形拼的格框（有 sprite 且贴图在时不画；null 时不画框） */
  frame: BevelFrame | null;
  /** 用贴图画的格框（整张铺满格框，颜色和贴图相乘）；贴图缺时退回 frame */
  sprite?: { id: string; tint: string } | null;
  /** 格里的物品 ID；空字符串时是空格 */
  item: string;
  /** 不画物品、改画一张图标贴图（比如状态效果图标），边长同物品 */
  icon?: string | null;
}

export interface SlotRowOptions {
  slots: readonly SlotSpec[];
  /** 格框边长（格框像素）；同一行的格一样大 */
  size: number;
  /** 一个格框像素多少设计单位（1080 高、整行不缩放时） */
  unit: number;
  /** 物品边长（格框像素），在格里居中 */
  itemSize?: number;
  /** 格框下面的柔和投影（黑色，最浓处的不透明度；0 时不画） */
  shadow?: number;
  /** 投影比格框大出多少（格框像素，四边各） */
  shadowSpread?: number;
  /** 画面缩放（stage.height / 1080 再乘用户的大小） */
  k: number;
  /** 1080 高时的画面宽（stage.width / stage.height × 1080） */
  designWidth: number;
}

export interface SlotRowSlot {
  /** 这一格的根（位置由 update 改） */
  object: Object3D;
  /** 这一格的界面坐标系：原点在格框左上角，一个格框像素 = gui.unit；模板可以往里加自己的东西（比如贴图格框） */
  gui: Gui;
  /** 物品（没有或缺贴图时为 null） */
  item: Object3D | null;
}

export interface SlotRow {
  slots: SlotRowSlot[];
  /** 整行的缩放（放不下时小于 1） */
  scale: number;
  /** 按参考片的帧号摆好每一格；返回是否有格在画面里 */
  update(t: number, win: Windows, seg?: RefSegments): boolean;
  /** 第 i 格开始升起的时刻（秒），供挂音效 */
  enterAt(i: number, win: Windows, seg?: RefSegments): number;
  dispose(): void;
}

/** 建一行格子；格框和物品在 setup 里建好，update 只改位置 */
export async function createSlotRow(ctx: SetupContext, opts: SlotRowOptions): Promise<SlotRow> {
  const { THREE } = ctx;
  const count = opts.slots.length;
  const scale = rowFit(count, opts.size * opts.unit, opts.designWidth);
  const unit = opts.unit * scale * opts.k;
  const itemSize = opts.itemSize ?? 16;
  const shadowAlpha = opts.shadow ?? 0;
  const spread = opts.shadowSpread ?? 3;
  const root = new THREE.Group();
  ctx.scene.add(root);
  const disposers: (() => void)[] = [];
  let shadowTex: Texture | null = null;
  if (shadowAlpha > 0) {
    shadowTex = softRectTexture(ctx, opts.size / (opts.size + 2 * spread));
    const tex = shadowTex;
    disposers.push(() => tex.dispose());
  }
  const slots: SlotRowSlot[] = [];
  for (const spec of opts.slots) {
    const object = new THREE.Group();
    root.add(object);
    const gui = createGui(ctx, unit);
    object.add(gui.root);
    // 原点在格框左上角
    gui.root.position.set((-opts.size / 2) * unit, (opts.size / 2) * unit, 0);
    if (shadowTex) {
      const side = (opts.size + 2 * spread) * unit;
      const geo = new THREE.PlaneGeometry(side, side);
      const mat = new THREE.MeshBasicMaterial({ map: shadowTex, color: 0x000000, transparent: true, opacity: shadowAlpha, depthWrite: false });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.z = -1;
      object.add(mesh);
      disposers.push(() => {
        geo.dispose();
        mat.dispose();
      });
    }
    let spriteDrawn = false;
    if (spec.sprite) {
      const tex = await ctx.resources.texture(spec.sprite.id, { optional: true });
      if (tex) {
        const quads = gui.quads(1, tex, 0);
        quads.rect(0, 0, 0, opts.size, opts.size);
        quads.color(0, spec.sprite.tint);
        quads.commit();
        disposers.push(() => quads.dispose());
        spriteDrawn = true;
      }
    }
    if (spec.frame && !spriteDrawn) {
      const rects = bevelRects(spec.frame);
      const quads: Quads = gui.quads(rects.length, null, 0);
      rects.forEach((r, j) => {
        quads.rect(j, r.x, r.y, r.w, r.h);
        quads.color(j, r.color);
      });
      quads.commit();
      disposers.push(() => quads.dispose());
    }
    let item: Object3D | null = null;
    if (spec.icon) {
      const tex = await ctx.resources.texture(spec.icon, { optional: true });
      if (tex) {
        const quads = gui.quads(1, tex, 2);
        const off = (opts.size - itemSize) / 2;
        quads.rect(0, off, off, itemSize, itemSize);
        quads.commit();
        disposers.push(() => quads.dispose());
        item = quads.object;
      }
    } else if (spec.item.trim() !== '') {
      // slotItem 按 16 个界面像素画；物品边长不是 16 时把它在格心处再缩放
      const off = (opts.size - 16) / 2;
      // 方块物品是立体的（前后各半格）：整个放到格框平面前面，否则后半截被格底盖住
      item = await slotItem(ctx, gui, spec.item, off, off, opts.size * unit);
      if (item && itemSize !== 16) item.scale.multiplyScalar(itemSize / 16);
    }
    slots.push({ object, gui, item });
  }
  const segOf = (seg?: RefSegments) => seg ?? ROW_SEG;
  return {
    slots,
    scale,
    update(t, win, seg) {
      const visible = t > win.in.start && t < win.out.end;
      root.visible = visible;
      if (!visible) return false;
      const f = refFrameAt(t, win, segOf(seg));
      slots.forEach((s, i) => {
        s.object.position.set(slotX(i, count, scale) * opts.k, (540 - slotScreenY(f, i, count)) * opts.k, 0);
      });
      return true;
    },
    enterAt(i, win, seg) {
      const s = segOf(seg);
      const f = Math.min(s.inEnd, s.inStart + i * rowStagger(count));
      return win.in.start + ((f - s.inStart) / (s.inEnd - s.inStart)) * (win.in.end - win.in.start);
    },
    dispose() {
      for (const d of disposers) d();
      ctx.scene.remove(root);
    },
  };
}
