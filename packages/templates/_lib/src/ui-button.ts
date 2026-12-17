// 原版按钮（第 2 批加入）：三种状态（普通、悬停、不可用），贴图按“1.20.2 起的九宫格精灵 → 旧图集 gui/widgets → 纯色”取。
// 死亡画面、入睡、主菜单、游戏菜单等用。文字居中、带阴影；可用时白色，不可用时 #A0A0A0（依据见用到它的模板文档）。
import type { FontStyle, SetupContext, SpriteObject, TextObject } from '@allay/template-sdk';
import type { Gui, Quads } from './gui-kit';

type Texture = InstanceType<SetupContext['THREE']['Texture']>;

export type ButtonState = 'normal' | 'hover' | 'disabled';
export const BUTTON_STATES: readonly ButtonState[] = ['normal', 'hover', 'disabled'];

/** 按钮的高（界面像素）：游戏里的按钮都是 20 高 */
export const BUTTON_H = 20;
/** 按钮贴图的宽（新精灵和旧图集里都是 200） */
export const BUTTON_TEXTURE_W = 200;
/** 文字颜色 */
export const BUTTON_TEXT = '#FFFFFF';
export const BUTTON_TEXT_DISABLED = '#A0A0A0';

/** 1.20.2 起的精灵（九宫格写在各自的 .mcmeta 里，引擎自己读） */
export const BUTTON_SPRITES: Readonly<Record<ButtonState, string>> = {
  normal: 'minecraft:gui/sprites/widget/button',
  hover: 'minecraft:gui/sprites/widget/button_highlighted',
  disabled: 'minecraft:gui/sprites/widget/button_disabled',
};
/** 1.20.1 及更早：gui/widgets.png 里三种状态各是一条 200 × 20，左上角的 y（x 都是 0） */
export const BUTTON_ATLAS = 'minecraft:gui/widgets';
export const BUTTON_ATLAS_Y: Readonly<Record<ButtonState, number>> = { normal: 66, hover: 86, disabled: 46 };

/** 没有贴图时的纯色：边框和填充（看着接近的近似值） */
export const BUTTON_PLAIN: Readonly<Record<ButtonState, { border: string; fill: string }>> = {
  normal: { border: '#000000', fill: '#6F6F6F' },
  hover: { border: '#FFFFFF', fill: '#7A7A7A' },
  disabled: { border: '#000000', fill: '#2C2C2C' },
};

export interface ButtonSkin {
  kind: 'sprite' | 'atlas' | 'plain';
  sprites: Record<ButtonState, Texture> | null;
  atlas: Texture | null;
}

/** 三种状态的精灵要齐，缺一张就退回旧图集（资源包只换了一部分时也不会混着画） */
export async function loadButtonSkin(ctx: SetupContext): Promise<ButtonSkin> {
  const textures: Partial<Record<ButtonState, Texture>> = {};
  for (const state of BUTTON_STATES) {
    const tex = await ctx.resources.texture(BUTTON_SPRITES[state], { optional: true });
    if (!tex) break;
    textures[state] = tex;
  }
  if (textures.normal && textures.hover && textures.disabled) {
    return { kind: 'sprite', sprites: { normal: textures.normal, hover: textures.hover, disabled: textures.disabled }, atlas: null };
  }
  const atlas = await ctx.resources.texture(BUTTON_ATLAS, { optional: true });
  return atlas ? { kind: 'atlas', sprites: null, atlas } : { kind: 'plain', sprites: null, atlas: null };
}

/**
 * 旧图集里画一个宽 w 的按钮：左边取贴图最左边的 ⌊w/2⌋ 列，右边取贴图最右边的 w − ⌊w/2⌋ 列，两块拼起来，
 * 两头的边框因此都在。返回两块各自的区域 [x, y, w, h]（图集像素）、在按钮里的左边位置和宽
 */
export function atlasHalves(w: number, state: ButtonState): { region: [number, number, number, number]; dx: number; dw: number }[] {
  const y = BUTTON_ATLAS_Y[state];
  const left = Math.floor(w / 2);
  const right = w - left;
  return [
    { region: [0, y, left, BUTTON_H], dx: 0, dw: left },
    { region: [BUTTON_TEXTURE_W - right, y, right, BUTTON_H], dx: left, dw: right },
  ];
}

/**
 * 文字的上边（界面坐标）：游戏把一行字在按钮里竖直居中，原版字体下上边在按钮上边下方 (20 − 9) / 2 + 1 = 6。
 * 引擎的一行原版字高 8 个字体像素（不含行距），(20 − 8) / 2 = 6 相同；系统字体、用户字体按量出的高度居中，
 * 缩小了的文字按缩小后的高度居中
 */
export function labelTop(y: number, textHeight: number, k = 1): number {
  return y + (BUTTON_H - textHeight * k) / 2;
}

export interface ButtonOptions {
  /** 左上角和宽，界面像素；高固定 20 */
  x: number;
  y: number;
  w: number;
  label: string;
  font: FontStyle;
  state?: ButtonState;
  z?: number;
}

export interface UiButton {
  label: TextObject | null;
  setState(state: ButtonState): void;
  setOpacity(a: number): void;
  /** 整个按钮显示不显示 */
  setVisible(v: boolean): void;
  dispose(): void;
}

/** 建一个按钮：贴图、文字都加到 gui 里；状态切换只改显示哪一份，update 里不建对象 */
export function createButton(ctx: SetupContext, gui: Gui, skin: ButtonSkin, opts: ButtonOptions): UiButton {
  const G = gui.unit;
  const z = opts.z ?? 0;
  const { x, y, w } = opts;
  const sprites: Partial<Record<ButtonState, SpriteObject>> = {};
  let quads: Quads | null = null;
  if (skin.kind === 'sprite' && skin.sprites) {
    for (const state of BUTTON_STATES) {
      const s = ctx.sprite.create(skin.sprites[state], { pixelSize: G });
      s.setSize(w * G, BUTTON_H * G);
      gui.put(s.object, x + w / 2, y + BUTTON_H / 2, z);
      sprites[state] = s;
    }
  } else if (skin.kind === 'atlas' && skin.atlas) {
    quads = gui.quads(2, skin.atlas, z);
  } else {
    quads = gui.quads(2, null, z);
  }
  // 文字：居中，上边在按钮上边下方 (20 − 8) / 2 = 6
  const label =
    opts.label.trim() === ''
      ? null
      : ctx.text.create({ text: opts.label, size: G, color: BUTTON_TEXT, align: 'center', font: { ...opts.font, shadow: opts.font.shadow ?? true } });
  // 比按钮还宽的文字整体缩小（游戏里是滚动显示，模板里缩小）
  const k = label ? Math.min(1, ((w - 4) * G) / Math.max(1, label.width)) : 1;
  if (label) {
    label.object.scale.setScalar(k);
    gui.putText(label, x + w / 2, labelTop(y, label.height / G, k), z + 1);
  }
  let disabledText: TextObject | null = null;
  if (label) {
    disabledText = ctx.text.create({ text: opts.label, size: G, color: BUTTON_TEXT_DISABLED, align: 'center', font: { ...opts.font, shadow: opts.font.shadow ?? true } });
    disabledText.object.scale.setScalar(k);
    gui.putText(disabledText, x + w / 2, labelTop(y, disabledText.height / G, k), z + 1);
  }
  let opacity = 1;
  let state: ButtonState = opts.state ?? 'normal';
  let visible = true;
  const apply = () => {
    for (const s of BUTTON_STATES) {
      const sp = sprites[s];
      if (!sp) continue;
      sp.object.visible = visible && s === state;
      sp.setOpacity(opacity);
    }
    if (quads) {
      if (skin.kind === 'atlas') {
        atlasHalves(w, state).forEach((half, i) => {
          quads!.rect(i, x + half.dx, y, half.dw, BUTTON_H);
          quads!.region(i, half.region);
        });
      } else {
        // 纯色：外面一圈边框，里面填充
        const c = BUTTON_PLAIN[state];
        quads.rect(0, x, y, w, BUTTON_H);
        quads.color(0, c.border);
        quads.rect(1, x + 1, y + 1, w - 2, BUTTON_H - 2);
        quads.color(1, c.fill);
      }
      quads.commit();
      quads.object.visible = visible;
      quads.setOpacity(opacity);
    }
    if (label && disabledText) {
      const dis = state === 'disabled';
      label.object.visible = visible && !dis;
      disabledText.object.visible = visible && dis;
      label.setOpacity(opacity);
      disabledText.setOpacity(opacity);
    }
  };
  apply();
  return {
    label,
    setState(s) {
      if (s === state) return;
      state = s;
      apply();
    },
    setOpacity(a) {
      opacity = a;
      apply();
    },
    setVisible(v) {
      visible = v;
      apply();
    },
    dispose() {
      quads?.dispose();
    },
  };
}
