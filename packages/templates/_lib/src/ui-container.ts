// 容器界面（第 2 批加入）：176 × 166 的面板（工作台、熔炉、铁砧……），格子里的物品和数量。
// 面板贴图是 gui/container/<名字>.png 左上角的 176 × 166（图集按 256 × 256 写）；没有贴图时画浅灰的面板和深灰的格子。
import type { FontStyle, SetupContext, TextObject } from '@allay/template-sdk';
import type { Gui, Quads } from './gui-kit';

type Object3D = InstanceType<SetupContext['THREE']['Object3D']>;

/** 容器面板的宽高（界面像素） */
export const CONTAINER_W = 176;
export const CONTAINER_H = 166;
/** 一格的边长和物品图标的边长（格子比物品大 2：物品在格子里面 (1, 1) 处） */
export const SLOT = 18;
export const ITEM = 16;

/** 面板下半的玩家物品栏：三行九列的格子从 (8, 84) 起，快捷栏一行在 y = 142（物品的左上角） */
export function inventorySlots(): [number, number][] {
  const out: [number, number][] = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 9; c++) out.push([8 + c * SLOT, 84 + r * SLOT]);
  for (let c = 0; c < 9; c++) out.push([8 + c * SLOT, 142]);
  return out;
}

/** 没有贴图时的纯色（看着接近的近似值） */
export const PANEL_PLAIN = '#C6C6C6';
export const SLOT_PLAIN = '#8B8B8B';

export interface ContainerDef {
  /** 面板贴图，例如 minecraft:gui/container/crafting_table */
  texture: string;
  /** 物品格子的左上角（物品的位置，界面像素，相对面板）：纯色回退时画成 16 × 16 的深灰格子 */
  slots: readonly (readonly [number, number])[];
  /** 大格子（工作台、熔炉的成品格 26 × 26）：[x, y, w, h]，纯色回退时画深灰 */
  bigSlots?: readonly (readonly [number, number, number, number])[];
}

export interface Panel {
  kind: 'texture' | 'plain';
  object: Object3D;
  setOpacity(a: number): void;
  dispose(): void;
}

/** 面板画在界面坐标 (gx, gy)（左上角）。贴图用可选贴图试，缺了不记警告 */
export async function containerPanel(ctx: SetupContext, gui: Gui, def: ContainerDef, gx: number, gy: number, z = 0): Promise<Panel> {
  const texture = await ctx.resources.texture(def.texture, { optional: true });
  let quads: Quads;
  if (texture) {
    quads = gui.quads(1, texture, z);
    quads.rect(0, gx, gy, CONTAINER_W, CONTAINER_H);
    quads.region(0, [0, 0, CONTAINER_W, CONTAINER_H]);
  } else {
    const big = def.bigSlots ?? [];
    quads = gui.quads(1 + def.slots.length + big.length, null, z);
    quads.rect(0, gx, gy, CONTAINER_W, CONTAINER_H);
    quads.color(0, PANEL_PLAIN);
    // 每格画成物品大小（16 × 16）：格子是挨着的（间距 18），画满 18 × 18 会连成一整块，看不出格子
    def.slots.forEach(([x, y], i) => {
      quads.rect(1 + i, gx + x, gy + y, ITEM, ITEM);
      quads.color(1 + i, SLOT_PLAIN);
    });
    big.forEach(([x, y, w, h], i) => {
      quads.rect(1 + def.slots.length + i, gx + x, gy + y, w, h);
      quads.color(1 + def.slots.length + i, SLOT_PLAIN);
    });
  }
  quads.commit();
  return { kind: texture ? 'texture' : 'plain', object: quads.object, setOpacity: (a) => quads.setOpacity(a), dispose: () => quads.dispose() };
}

/**
 * 格子里的物品：16 × 16 个界面像素，左上角在 (gx, gy)。id 为空时没有物品（返回 null）。
 * 用可选句柄和物品格子里的画法（ItemHandle.single({ view: 'gui' })：平面物品正对镜头，方块是斜视角的小方块）；
 * 没有素材、或这个物品的贴图不全时返回 null，不画占位图、不记警告
 */
export async function slotItem(ctx: SetupContext, gui: Gui, id: string, gx: number, gy: number, z = 0): Promise<Object3D | null> {
  if (id.trim() === '') return null;
  const handle = await ctx.resources.item(id, { optional: true });
  if (!handle) return null;
  const obj = handle.single({ view: 'gui' });
  obj.scale.setScalar(ITEM * gui.unit);
  gui.put(obj, gx + ITEM / 2, gy + ITEM / 2, z);
  return obj;
}

/** 数量文字的位置：右边对齐到物品右边再往右 1（x + 17），上边在物品上边下方 9（游戏里白字带阴影） */
export const COUNT_RIGHT = 17;
export const COUNT_TOP = 9;

/** 物品数量（大于 1 时才画）：白字、带阴影，右对齐；返回文字对象，数量不大于 1 时是 null */
export function itemCount(ctx: SetupContext, gui: Gui, count: number, gx: number, gy: number, font: FontStyle, z = 0): TextObject | null {
  if (!(count > 1)) return null;
  const text = ctx.text.create({ text: String(Math.round(count)), size: gui.unit, color: '#FFFFFF', align: 'right', font: { ...font, shadow: font.shadow ?? true } });
  gui.putText(text, gx + COUNT_RIGHT, gy + COUNT_TOP, z);
  return text;
}

/** 1.21.2 起悬停格子的高亮：两张 24 × 24 的九宫格精灵，物品下面一张、上面一张，比物品大一圈（左上角在物品左上角 (−4, −4)） */
export const SLOT_HIGHLIGHT_BACK = 'minecraft:gui/sprites/container/slot_highlight_back';
export const SLOT_HIGHLIGHT_FRONT = 'minecraft:gui/sprites/container/slot_highlight_front';
export const SLOT_HIGHLIGHT_SIZE = 24;
/** 更早的版本（和没有这两张贴图时）：物品上面盖一块 16 × 16、50% 的白 */
export const SLOT_HIGHLIGHT_PLAIN = { color: '#FFFFFF', alpha: 0x80 / 255 } as const;

export interface SlotHighlight {
  kind: 'sprite' | 'plain';
  /** 高亮物品左上角在 (gx, gy) 的那一格；null 时不高亮 */
  at(pos: readonly number[] | null): void;
  setOpacity(a: number): void;
  dispose(): void;
}

/**
 * 悬停格子的高亮。zBack 在物品下面、zFront 在物品上面（旧样式只用 zFront）。
 * 两张精灵要齐，缺一张就用旧样式的白块（资源包只换了一张时不混着画）
 */
export async function slotHighlight(ctx: SetupContext, gui: Gui, zBack: number, zFront: number): Promise<SlotHighlight> {
  const back = await ctx.resources.texture(SLOT_HIGHLIGHT_BACK, { optional: true });
  const front = back ? await ctx.resources.texture(SLOT_HIGHLIGHT_FRONT, { optional: true }) : null;
  if (back && front) {
    const G = gui.unit;
    // 写成对象而不是元组：打包后的 JS 没有类型标注，checkJs 下数组字面量推不成元组（docs/templates/batch-1.md）
    const layers = [
      { tex: back, z: zBack },
      { tex: front, z: zFront },
    ].map(({ tex, z }) => {
      const sprite = ctx.sprite.create(tex, { pixelSize: G });
      sprite.setSize(SLOT_HIGHLIGHT_SIZE * G, SLOT_HIGHLIGHT_SIZE * G);
      sprite.object.visible = false;
      gui.put(sprite.object, 0, 0, z);
      return { sprite, z };
    });
    return {
      kind: 'sprite',
      at(pos) {
        for (const { sprite, z } of layers) {
          sprite.object.visible = pos !== null;
          if (pos) sprite.object.position.set((pos[0]! - 4 + SLOT_HIGHLIGHT_SIZE / 2) * G, -(pos[1]! - 4 + SLOT_HIGHLIGHT_SIZE / 2) * G, z);
        }
      },
      setOpacity(a) {
        for (const { sprite } of layers) sprite.setOpacity(a);
      },
      dispose() {},
    };
  }
  const quads = gui.quads(1, null, zFront);
  quads.color(0, SLOT_HIGHLIGHT_PLAIN.color, SLOT_HIGHLIGHT_PLAIN.alpha);
  quads.hide(0);
  quads.commit();
  return {
    kind: 'plain',
    at(pos) {
      if (pos) quads.rect(0, pos[0]!, pos[1]!, ITEM, ITEM);
      else quads.hide(0);
      quads.commit();
    },
    setOpacity: (a) => quads.setOpacity(a),
    dispose: () => quads.dispose(),
  };
}
