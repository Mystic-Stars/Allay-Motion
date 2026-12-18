// 地下城的物品详情面板（D015 物品详情、D016 背包右栏共用）。版式在商人界面截图上量（refs/dungeons/steam-5.jpg，
// 1920 × 1080，右侧就是物品详情），面板左上角放在截图的 (1300, 80)，下面的坐标都相对它（参考像素）：
// - 左上一个绿色小三角（比身上的好时才有，5–28 行）；战力数字白色粗像素字（字高 24：132–156 行），后面一个小图标；
// - 稀有度标签：灰底（普通 #adadab）近黑字，25 像素高，和战力同一行；镀金时后面再一个黄底的标签；
// - 物品名：白色粗像素字，字高 34（181–214 行），两行时行距 50，宽度到右边的大图为止；
// - 属性：每行一个 36 像素的灰色菱形小图标（305 列起）加白色无衬线字（1357 列起，大写约 16 像素高），行距 49；
// - 说明：白色无衬线字，行距 29；
// - 三条属性条（力量、速度、范围）：590–596 行，各宽 168、间距 199.5，暗槽 #786e6c、白色是本身的值，
//   和身上那件比多出的一段绿 #36c084、少的一段红 #f11541；条上面灰色粗体小字的名字（562–577 行）；
// - “附魔”白色粗体字居中（638–660 行），下面三个附魔槽（中心 752 行，相隔 187）；
// - 右上角一张大的物品图（约 1600–1880 列、70–380 行，游戏里是三维渲染，这里用物品图标放大）。
// 出场的节奏（逐行淡入、条从 0 涨上去）没有参考，凭记忆。
import type { FontStyle, ItemHandle, SetupContext, TextObject } from '@allay/template-sdk';
import { createGui, type Quads } from '../gui-kit';
import {
  emptySlotTexture,
  ENCHANT_COLORS,
  ENCHANT_SLOT,
  enchantIconTexture,
  type EnchantEntry,
  type EnchantSymbol,
  ENCHANT_SYMBOLS,
  petalOffsets,
  pointPetalTexture,
} from './enchant';
import { GILDED, RARITY_STYLES, type Rarity } from './rarity';

type Three = SetupContext['THREE'];
type Object3D = InstanceType<Three['Object3D']>;
type Texture = InstanceType<Three['Texture']>;

export const PANEL = {
  w: 570,
  h: 760,
  arrow: { x: 11, y: 5, w: 22, h: 23 },
  power: { x: 4, y: 52, size: 3.43 },
  chip: { y: 52, h: 25, pad: 8, size: 1.75, gap: 10 },
  name: { y: 101, size: 4.86, maxW: 330 },
  stat: { gap: 32, icon: 36, iconX: 2, textX: 57, size: 2.3, pitch: 49 },
  desc: { gap: 24, size: 2.3, maxW: 440 },
  bars: { y: 510, h: 7, x: [3, 203, 402], w: 168, labelY: 482, labelSize: 2.1 },
  enchant: { headY: 558, headSize: 2.6, cx: [97, 283, 471], cy: 672, labelY: 750, labelSize: 2 },
  art: { cx: 440, cy: 145, size: 300 },
} as const;

export const BAR_COLORS = { track: '#786e6c', value: '#fffffd', up: '#36c084', down: '#f11541', label: '#b4b4b4' } as const;

export interface PanelStat {
  symbol: EnchantSymbol;
  text: string;
}

/** “符号,文字” 或只写文字 → 一行属性 */
export function parseStat(line: string): PanelStat {
  const m = /^([a-z]+)\s*[,，]\s*(.*)$/.exec(line.trim());
  if (m && (ENCHANT_SYMBOLS as readonly string[]).includes(m[1]!)) return { symbol: m[1] as EnchantSymbol, text: m[2]! };
  return { symbol: 'sword', text: line.trim() };
}

export interface PanelBar {
  label: string;
  /** 本身的值 0–1 */
  value: number;
  /** 和身上那件比：正数多出一段绿，负数一段红（−1…1） */
  delta: number;
}

/** 一条属性条在 u（0–1 的涨的进度）时各段的长度（像素）：白、彩色段的起点和长度 */
export function barSegments(bar: PanelBar, width: number, u: number): { value: number; deltaStart: number; delta: number; up: boolean } {
  const c = Math.min(1, Math.max(0, u));
  const v = Math.min(1, Math.max(0, bar.value)) * c;
  const d = Math.max(-1, Math.min(1, bar.delta)) * c;
  if (d >= 0) {
    const len = Math.min(1 - v, d);
    return { value: v * width, deltaStart: v * width, delta: len * width, up: true };
  }
  // 比身上的差：白色是本身，红色接在后面（身上那件多出来的部分）
  const len = Math.min(1 - v, -d);
  return { value: v * width, deltaStart: v * width, delta: len * width, up: false };
}

export type SlotState = { kind: 'empty' } | { kind: 'options'; options: EnchantEntry[] } | { kind: 'chosen'; entry: EnchantEntry };

/** 一个附魔槽的参数（“符号,等级,名字”用“|”隔开最多三个；一个且等级 ≥ 1 是已选；空行是空槽） */
export function parseSlot(line: string): SlotState {
  const parts = line
    .split('|')
    .map((s) => s.trim())
    .filter((s) => s !== '' && s !== '-');
  if (parts.length === 0) return { kind: 'empty' };
  const entries = parts.slice(0, 3).map((p, i) => {
    const bits = p.split(/[,，]/).map((s) => s.trim());
    const sym = (ENCHANT_SYMBOLS as readonly string[]).includes(bits[0] ?? '') ? (bits[0] as EnchantSymbol) : ENCHANT_SYMBOLS[i % ENCHANT_SYMBOLS.length]!;
    const lv = Number.parseInt(bits[1] ?? '', 10);
    return { symbol: sym, level: Number.isFinite(lv) ? Math.min(3, Math.max(0, lv)) : 0, name: bits.slice(2).join(',') };
  });
  if (entries.length === 1 && entries[0]!.level >= 1) return { kind: 'chosen', entry: entries[0]! };
  return { kind: 'options', options: entries };
}

export interface ItemPanelOptions {
  name: string;
  rarity: Rarity;
  gilded: boolean;
  rarityLabel: string;
  gildedLabel: string;
  power: number;
  /** 比身上的好（画绿色小三角） */
  better: boolean;
  stats: PanelStat[];
  description: string;
  bars: PanelBar[];
  enchantLabel: string;
  emptyLabel: string;
  slots: SlotState[];
  item: ItemHandle | null;
  /** 大图的不透明度（0 不画） */
  art: number;
  titleFont: FontStyle;
  bodyFont: FontStyle;
}

/** 出场的各段时刻（相对开始，秒）；逐行间隔 */
export const REVEAL = { header: 0, row: 0.07, bars: 0.35, barFill: 0.5, enchant: 0.45, slot: 0.08, fade: 0.2 } as const;

export interface ItemPanel {
  /** 面板左上角在原点（y 向下的界面坐标换算成舞台坐标后），调用方摆位置 */
  root: Object3D;
  /** since：从开始出场算的秒数（< 0 时全藏）；alpha：整体不透明度 */
  update(since: number, alpha: number): void;
  /** 选中的附魔槽外圈光（D017 用；i 是槽号，a 是强度） */
  slotCenter(i: number): { x: number; y: number };
  dispose(): void;
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** 建一块详情面板。k 是参考像素到设计单位的换算 */
export function createItemPanel(ctx: SetupContext, k: number, o: ItemPanelOptions): ItemPanel {
  const { THREE } = ctx;
  const gui = createGui(ctx, k);
  ctx.scene.remove(gui.root);
  const textures: Texture[] = [];
  const quads: Quads[] = [];
  // 每个元素：出场时刻和它的淡入
  const parts: Array<{ at: number; set: (a: number) => void }> = [];
  const textPart = (t: TextObject, at: number) => parts.push({ at, set: (a) => t.setOpacity(a) });
  const q = (n: number, tex: Texture | null, z: number) => {
    const qq = gui.quads(n, tex, z);
    quads.push(qq);
    return qq;
  };

  // 大图：最先、在最后面
  let art: Object3D | null = null;
  if (o.item && o.art > 0) {
    art = o.item.single({ view: 'gui' });
    art.scale.setScalar(PANEL.art.size * k);
    gui.put(art, PANEL.art.cx, PANEL.art.cy, 0);
  }

  // 第一行：小三角、战力、标签
  let at = REVEAL.header;
  const arrowTex = (() => {
    const n = 32;
    const data = new Uint8Array(n * n * 4);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const u = (x + 0.5) / n;
        const v = (y + 0.5) / n;
        // 底边在下的三角形，下面一条横线
        const tri = v > 0.08 && v < 0.72 && Math.abs(u - 0.5) < (v - 0.08) * 0.75;
        const base = v > 0.8 && v < 0.96 && u > 0.1 && u < 0.9;
        if (tri || base) data.set([255, 255, 255, 255], ((n - 1 - y) * n + x) * 4);
      }
    const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.needsUpdate = true;
    return tex;
  })();
  textures.push(arrowTex);
  const arrow = q(1, arrowTex, 0.2);
  if (o.better) {
    arrow.rect(0, PANEL.arrow.x, PANEL.arrow.y, PANEL.arrow.w, PANEL.arrow.h);
    arrow.color(0, '#5ecc73');
  } else arrow.hide(0);
  arrow.commit();
  parts.push({ at, set: (a) => arrow.setOpacity(a) });
  const power = ctx.text.create({ text: String(Math.round(o.power)), size: PANEL.power.size * k, color: '#ffffff', align: 'left', font: o.titleFont });
  gui.putText(power, PANEL.power.x, PANEL.power.y, 0.3);
  textPart(power, at);
  const pw = power.width / k;
  const ph = PANEL.chip.h;
  // 战力后面的小图标：灰色小菱形
  const pIcon = q(1, null, 0.3);
  const pis = 14;
  pIcon.rect(0, PANEL.power.x + pw + 4, PANEL.chip.y + 2, pis, pis);
  pIcon.color(0, '#8d8d8f');
  pIcon.commit();
  parts.push({ at, set: (a) => pIcon.setOpacity(a) });
  let chipX = PANEL.power.x + pw + 4 + pis + 22;
  const chips: Array<[string, string]> = [[o.rarityLabel, o.rarity === 'common' ? '#adadab' : RARITY_STYLES[o.rarity].color]];
  if (o.gilded) chips.push([o.gildedLabel, GILDED.color]);
  const chipQ = q(chips.length, null, 0.25);
  chips.forEach(([label, color], i) => {
    const t = ctx.text.create({ text: label, size: PANEL.chip.size * k, color: '#16151a', align: 'left', font: { ...o.bodyFont, bold: true } });
    const w = t.width / k + 2 * PANEL.chip.pad;
    chipQ.rect(i, chipX, PANEL.chip.y, w, ph);
    chipQ.color(i, color);
    gui.putText(t, chipX + PANEL.chip.pad, PANEL.chip.y + (ph - t.height / k) / 2, 0.3);
    textPart(t, at);
    chipX += w + PANEL.chip.gap;
  });
  chipQ.commit();
  parts.push({ at, set: (a) => chipQ.setOpacity(a) });

  // 名字
  const name = ctx.text.create({ text: o.name, size: PANEL.name.size * k, color: '#ffffff', align: 'left', font: o.titleFont, maxWidth: PANEL.name.maxW * k });
  gui.putText(name, 0, PANEL.name.y, 0.3);
  textPart(name, at);
  let y = PANEL.name.y + name.height / k + PANEL.stat.gap;

  // 属性
  const statTex = new Map<EnchantSymbol, Texture>();
  const iconQ: Array<Quads> = [];
  for (const s of o.stats) {
    at += REVEAL.row;
    let tex = statTex.get(s.symbol);
    if (!tex) {
      tex = enchantIconTexture(ctx, s.symbol, 64, { back: '#3a3a40', fore: '#d6d6de' });
      statTex.set(s.symbol, tex);
      textures.push(tex);
    }
    const iq = q(1, tex, 0.2);
    iq.rect(0, PANEL.stat.iconX, y, PANEL.stat.icon, PANEL.stat.icon);
    iq.commit();
    iconQ.push(iq);
    parts.push({ at, set: (a) => iq.setOpacity(a) });
    const t = ctx.text.create({ text: s.text, size: PANEL.stat.size * k, color: '#ffffff', align: 'left', font: o.bodyFont, maxWidth: (PANEL.w - PANEL.stat.textX - 20) * k });
    gui.putText(t, PANEL.stat.textX, y + (PANEL.stat.icon - t.height / k) / 2, 0.3);
    textPart(t, at);
    y += PANEL.stat.pitch;
  }
  // 说明
  if (o.description.trim()) {
    at += REVEAL.row;
    const t = ctx.text.create({ text: o.description, size: PANEL.desc.size * k, color: '#e8e8e8', align: 'left', font: o.bodyFont, maxWidth: PANEL.desc.maxW * k });
    gui.putText(t, 0, y + PANEL.desc.gap - PANEL.stat.gap + 8, 0.3);
    textPart(t, at);
  }

  // 属性条
  const barAt = Math.max(at + REVEAL.row, REVEAL.bars);
  const nb = Math.min(3, o.bars.length);
  const barQ = q(Math.max(1, nb * 3), null, 0.2);
  for (let i = 0; i < nb; i++) {
    const b = o.bars[i]!;
    const t = ctx.text.create({ text: b.label, size: PANEL.bars.labelSize * k, color: BAR_COLORS.label, align: 'left', font: { ...o.bodyFont, bold: true } });
    gui.putText(t, PANEL.bars.x[i]!, PANEL.bars.labelY, 0.3);
    textPart(t, barAt);
    barQ.rect(i * 3, PANEL.bars.x[i]!, PANEL.bars.y, PANEL.bars.w, PANEL.bars.h);
    barQ.color(i * 3, BAR_COLORS.track);
    barQ.color(i * 3 + 1, BAR_COLORS.value);
    barQ.color(i * 3 + 2, b.delta >= 0 ? BAR_COLORS.up : BAR_COLORS.down);
  }
  const drawBars = (u: number) => {
    for (let i = 0; i < nb; i++) {
      const s = barSegments(o.bars[i]!, PANEL.bars.w, u);
      const x = PANEL.bars.x[i]!;
      if (s.value > 0.01) barQ.rect(i * 3 + 1, x, PANEL.bars.y, s.value, PANEL.bars.h);
      else barQ.hide(i * 3 + 1);
      if (s.delta > 0.01) barQ.rect(i * 3 + 2, x + s.deltaStart, PANEL.bars.y, s.delta, PANEL.bars.h);
      else barQ.hide(i * 3 + 2);
    }
    barQ.commit();
  };
  drawBars(0);
  parts.push({ at: barAt, set: (a) => barQ.setOpacity(a) });

  // 附魔
  const enchAt = barAt + REVEAL.enchant - REVEAL.bars;
  const head = ctx.text.create({ text: o.enchantLabel, size: PANEL.enchant.headSize * k, color: '#ffffff', align: 'center', font: { ...o.bodyFont, bold: true } });
  if (o.enchantLabel.trim()) {
    gui.putText(head, PANEL.enchant.cx[1], PANEL.enchant.headY, 0.3);
    textPart(head, enchAt);
  }
  const emptyTex = emptySlotTexture(ctx, 128);
  const pointTex = pointPetalTexture(ctx, 64);
  textures.push(emptyTex, pointTex);
  const iconTex = new Map<EnchantSymbol, Texture>();
  const iconOf = (s: EnchantSymbol) => {
    let t = iconTex.get(s);
    if (!t) {
      t = enchantIconTexture(ctx, s, 96);
      iconTex.set(s, t);
      textures.push(t);
    }
    return t;
  };
  const centers: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < 3; i++) {
    const cx = PANEL.enchant.cx[i]!;
    const cy = PANEL.enchant.cy;
    centers.push({ x: cx, y: cy });
    const st = o.slots[i] ?? { kind: 'empty' };
    const sat = enchAt + REVEAL.slot * (i + 1);
    const H = ENCHANT_SLOT.half;
    if (st.kind === 'empty') {
      const e = q(1, emptyTex, 0.2);
      e.rect(0, cx - H, cy - H, 2 * H, 2 * H);
      e.commit();
      parts.push({ at: sat, set: (a) => e.setOpacity(a) });
    } else if (st.kind === 'options') {
      const P = ENCHANT_SLOT.petal;
      const offs = petalOffsets(P);
      const pq = q(1, pointTex, 0.22);
      pq.rect(0, cx + offs[0]![0] - P, cy + offs[0]![1] - P, 2 * P, 2 * P);
      pq.commit();
      parts.push({ at: sat, set: (a) => pq.setOpacity(a) });
      st.options.slice(0, 3).forEach((opt, j) => {
        const [dx, dy] = offs[j + 1]!;
        const oq = q(1, iconOf(opt.symbol), 0.22);
        oq.rect(0, cx + dx - P, cy + dy - P, 2 * P, 2 * P);
        oq.commit();
        parts.push({ at: sat, set: (a) => oq.setOpacity(a) });
      });
      const t = ctx.text.create({ text: o.emptyLabel, size: PANEL.enchant.labelSize * k, color: ENCHANT_COLORS.label, align: 'center', font: { ...o.bodyFont, bold: true } });
      if (o.emptyLabel.trim()) {
        gui.putText(t, cx, PANEL.enchant.labelY, 0.3);
        textPart(t, sat);
      }
    } else {
      const R = H * 0.8;
      const cq = q(1, iconOf(st.entry.symbol), 0.22);
      cq.rect(0, cx - R, cy - R, 2 * R, 2 * R);
      cq.commit();
      parts.push({ at: sat, set: (a) => cq.setOpacity(a) });
      // 等级：下面三个小菱形，点亮的是金色
      const lq = q(3, null, 0.25);
      for (let j = 0; j < 3; j++) {
        const s = 9;
        lq.rect(j, cx - 26 + j * 26 - s / 2, cy + R + 10, s, s);
        lq.color(j, j < st.entry.level ? '#f3cd4e' : '#4a484b');
      }
      lq.commit();
      parts.push({ at: sat, set: (a) => lq.setOpacity(a) });
      if (st.entry.name.trim()) {
        const t = ctx.text.create({ text: st.entry.name, size: PANEL.enchant.labelSize * k, color: '#ffffff', align: 'center', font: { ...o.bodyFont, bold: true } });
        gui.putText(t, cx, PANEL.enchant.labelY + 8, 0.3);
        textPart(t, sat);
      }
    }
  }

  return {
    root: gui.root,
    update(since, alpha) {
      for (const p of parts) p.set(alpha * clamp01((since - p.at) / REVEAL.fade));
      const u = clamp01((since - barAt) / REVEAL.barFill);
      drawBars(1 - Math.pow(1 - u, 3));
      if (art) art.visible = alpha * clamp01(since / REVEAL.fade) > 0.02;
    },
    slotCenter: (i) => centers[Math.min(2, Math.max(0, i))]!,
    dispose() {
      for (const qq of quads) qq.dispose();
      for (const t of textures) t.dispose();
    },
  };
}
