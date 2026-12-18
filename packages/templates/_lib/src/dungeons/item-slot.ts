// 地下城的物品格（D014 获得物品、D016 背包共用；D015 的详情面板不用格子）。
// 样子照 wiki 的镀金物品截图（https://minecraft.wiki/images/Gilded_Items.png，浏览器里看、没保存）和背包截图
// （https://minecraft.wiki/images/MinecraftDungeonsInventoryExample.png 的 1920 宽缩略图）：
// - 方格，细边框按稀有度上色（普通灰、稀有青绿、独特橙），里面近黑的底；镀金的整格是金黄的底；
// - 选中的格子外面一圈粗白框；空格是暗底上两条细的对角线；
// - 右下角小字的战力数字（白色像素字），前面一个小图标（这里画成灰色小菱形）。
// 边框、底是界面框（主控批准的例外，按截图取色）；物品图标用 Java 版的物品，不照抄地下城的图标。
// 只在 setup 里建；update(t) 里只调句柄的方法。
import type { FontStyle, ItemHandle, SetupContext, TextObject } from '@allay/template-sdk';
import { createGui, type Gui } from '../gui-kit';
import { GILDED, RARITY_STYLES, type Rarity } from './rarity';

type Three = SetupContext['THREE'];
type Object3D = InstanceType<Three['Object3D']>;
type Texture = InstanceType<Three['Texture']>;

export interface SlotStyle {
  frame: string;
  fillTop: string;
  fillBottom: string;
}

/** 格子的配色（纯函数） */
export function slotStyle(rarity: Rarity, gilded: boolean): SlotStyle {
  const s = RARITY_STYLES[rarity];
  const frame = rarity === 'common' ? '#5e606d' : s.color;
  if (gilded) return { frame, fillTop: GILDED.fill[0], fillBottom: GILDED.fill[1] };
  return { frame, fillTop: rarity === 'unique' ? '#2a1a10' : '#1c1a20', fillBottom: s.back };
}

/** 格子各部分的比例（相对格子边长） */
export const SLOT_PARTS = { border: 0.035, icon: 0.62, select: 0.045, powerSize: 0.019, powerInset: 0.08 } as const;

export interface ItemSlotOptions {
  /** 边长，参考像素 */
  size: number;
  rarity: Rarity;
  gilded: boolean;
  /** 物品；null 时是空格（画对角线） */
  item: ItemHandle | null;
  /** 右下角的战力；null 不画 */
  power: number | null;
  font: FontStyle;
}

export interface ItemSlot {
  /** 格子的中心在原点；调用方加到自己的父节点下面 */
  root: Object3D;
  setOpacity(a: number): void;
  /** 选中框的不透明度 */
  setSelected(a: number): void;
  /** 只缩放图标（拿起、放下时） */
  setIconScale(s: number): void;
  /** 图标是否显示（被光标拿走时藏起来） */
  setIconVisible(v: boolean): void;
  dispose(): void;
}

/** 竖直的明暗渐变（上 1、下 0.78），乘底色用 */
function gradient(ctx: SetupContext): Texture {
  const { THREE } = ctx;
  const n = 16;
  const data = new Uint8Array(n * 4);
  // 第一行在下面
  for (let i = 0; i < n; i++) {
    const v = Math.round(255 * (0.78 + 0.22 * (i / (n - 1))));
    data.set([v, v, v, 255], i * 4);
  }
  const tex = new THREE.DataTexture(data, 1, n, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/** 一个物品格。k 是参考像素到设计单位的换算 */
export function createItemSlot(ctx: SetupContext, k: number, opts: ItemSlotOptions): ItemSlot {
  const gui: Gui = createGui(ctx, k);
  ctx.scene.remove(gui.root);
  const S = opts.size;
  const h = S / 2;
  const st = slotStyle(opts.rarity, opts.gilded);
  const b = Math.max(1.5, S * SLOT_PARTS.border);
  const frame = gui.quads(1, null, 0);
  frame.rect(0, -h, -h, S, S);
  frame.color(0, st.frame);
  frame.commit();
  const grad = gradient(ctx);
  const fill = gui.quads(1, grad, 0.05);
  fill.rect(0, -h + b, -h + b, S - 2 * b, S - 2 * b);
  fill.color(0, st.fillTop);
  fill.commit();
  // 空格的两条对角线：一串小方块
  const empty = opts.item === null;
  const dots = Math.max(8, Math.round(S / 6));
  const xq = gui.quads(empty ? dots * 2 : 1, null, 0.08);
  if (empty) {
    const span = S - 2 * b - 8;
    const d = Math.max(1, S * 0.02);
    for (let i = 0; i < dots; i++) {
      const u = (i + 0.5) / dots;
      const x = -span / 2 + span * u;
      xq.rect(i * 2, x - d / 2, -span / 2 + span * u - d / 2, d, d);
      xq.rect(i * 2 + 1, x - d / 2, span / 2 - span * u - d / 2, d, d);
      xq.color(i * 2, '#3a2a2c', 0.8);
      xq.color(i * 2 + 1, '#3a2a2c', 0.8);
    }
  } else xq.hide(0);
  xq.commit();
  // 选中框：四条粗白边，在格子外面
  const sw = Math.max(2, S * SLOT_PARTS.select);
  const sel = gui.quads(4, null, 0.3);
  sel.rect(0, -h - sw, -h - sw, S + 2 * sw, sw);
  sel.rect(1, -h - sw, h, S + 2 * sw, sw);
  sel.rect(2, -h - sw, -h, sw, S);
  sel.rect(3, h, -h, sw, S);
  for (let i = 0; i < 4; i++) sel.color(i, '#ffffff');
  sel.commit();
  sel.setOpacity(0);
  // 图标
  let icon: Object3D | null = null;
  const iconBase = S * SLOT_PARTS.icon * k;
  if (opts.item) {
    icon = opts.item.single({ view: 'gui' });
    icon.scale.setScalar(iconBase);
    icon.position.set(0, 0, 0.2);
    gui.root.add(icon);
  }
  // 战力：右下角
  let power: TextObject | null = null;
  const pq = gui.quads(1, null, 0.35);
  if (opts.power !== null) {
    const size = S * SLOT_PARTS.powerSize;
    power = ctx.text.create({ text: String(Math.round(opts.power)), size: size * k, color: '#ffffff', align: 'right', font: opts.font });
    const inset = S * SLOT_PARTS.powerInset;
    const ph = power.height / k;
    gui.putText(power, h - inset, h - inset - ph, 0.4);
    const pw = power.width / k;
    const dsz = ph * 0.7;
    pq.rect(0, h - inset - pw - dsz - 4, h - inset - ph / 2 - dsz / 2, dsz, dsz);
    pq.color(0, '#9a9aa0');
  } else pq.hide(0);
  pq.commit();
  let opacity = 1;
  let selected = 0;
  return {
    root: gui.root,
    setOpacity(a) {
      opacity = Math.min(1, Math.max(0, a));
      frame.setOpacity(opacity);
      fill.setOpacity(opacity);
      xq.setOpacity(opacity);
      pq.setOpacity(opacity);
      sel.setOpacity(opacity * selected);
      power?.setOpacity(opacity);
      gui.root.visible = opacity > 0.001;
    },
    setSelected(a) {
      selected = Math.min(1, Math.max(0, a));
      sel.setOpacity(opacity * selected);
    },
    setIconScale(s) {
      icon?.scale.setScalar(iconBase * s);
    },
    setIconVisible(v) {
      if (icon) icon.visible = v;
    },
    dispose() {
      frame.dispose();
      fill.dispose();
      xq.dispose();
      sel.dispose();
      pq.dispose();
      grad.dispose();
    },
  };
}
