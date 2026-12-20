// D022 一代商店。架位和交易计划在 setup 固定，任意时刻都从同一组边界求值。
import type { ParamValues, StageInfo } from '@allay/template-sdk';
import { countAt } from '../../_lib/src/digit-slots';
import { refBlock } from '../../_lib/src/dungeons/layout';
import { readRarity, type Rarity } from '../../_lib/src/dungeons/rarity';
import type { Anchor } from '../../_lib/src/gui';
import { bool, num, str } from '../../_lib/src/gui-kit';
import { progress, type Windows } from '../../_lib/src/timing';

export interface Product {
  id: string;
  name: string;
  price: number;
  power: number;
  rarity: Rarity;
  gilded: boolean;
}

export const MERCHANTS = [
  { key: 'mystery', face: '#201925', trim: '#79538d', light: '#dc9afa', strap: '#754890' },
  { key: 'luxury', face: '#251d18', trim: '#98723a', light: '#ffd474', strap: '#c98a29' },
  { key: 'blacksmith', face: '#1a1e23', trim: '#626f81', light: '#d8e5f5', strap: '#52718d' },
  { key: 'gift', face: '#261a20', trim: '#91514e', light: '#ffb9aa', strap: '#ac4047' },
] as const;

const limit = (value: number, max: number) => Number.isFinite(value) ? Math.max(0, Math.min(max, Math.round(value))) : 0;

export function parseProduct(line: string): Product | null {
  const [key = '', name = '', price = '', rarity = '', power = ''] = line.split(/[,，]/).map((s) => s.trim());
  const id = key.includes(':') ? key : 'minecraft:' + key;
  // 价格不合法时留空位，尤其不能把写错的价格变成免费。
  if (!key || key === '-' || !/^\d{1,6}$/.test(price)) return null;
  if (id.length > 256 || !/^(?!asset:|file:)[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id)) return null;
  const path = id.slice(id.indexOf(':') + 1);
  if (path.split('/').some((s) => !s || s === '.' || s === '..')) return null;
  return {
    id,
    name: [...(name || path.replace(/_/g, ' '))].slice(0, 48).join(''),
    price: Number(price),
    rarity: readRarity(rarity.replace(/\+$/, '')),
    gilded: rarity.endsWith('+'),
    power: limit(Number(power), 9999),
  };
}

export function tradePlan(params: Readonly<ParamValues>) {
  const rows = str(params.goods, '').split('\n', 6);
  const goods = Array.from({ length: 6 }, (_, i) => parseProduct(rows[i] ?? ''));
  const buy = limit(num(params.buy, 2) - 1, 5);
  const entry = goods[buy];
  if (entry && bool(params.replace, false)) {
    entry.id = str(params.item, entry.id);
    entry.name = str(params.name, '').trim() || entry.name;
    entry.rarity = readRarity(params.rarity);
    entry.gilded = bool(params.gilded, false);
  }
  const selected = goods[buy] ?? null;
  const from = limit(num(params.emeraldsFrom, 1240), 999999);
  const accepted = selected !== null && from >= selected.price;
  const to = accepted && selected ? from - selected.price : from;
  const merchant = MERCHANTS.find((style) => style.key === params.merchant) ?? MERCHANTS[0];
  const merchantName = str(params.merchantNames, '').split('|')[MERCHANTS.indexOf(merchant)] ?? '';
  const reveal = !!selected && bool(params.reveal, true);
  return { goods, buy, selected, from, to, accepted, reveal, merchant, merchantName };
}

export type TradePlan = ReturnType<typeof tradePlan>;

export const CARD = { width: 338, height: 338, picture: 158, imageY: -53, nameY: 62, priceY: 125 } as const;
export interface Position { x: number; y: number }

export function merchantLayout(stage: Pick<StageInfo, 'width' | 'height'>, anchor: Anchor, scale: number, margin: number) {
  const aspect = stage.width / stage.height;
  const stacked = aspect <= 1.25;
  const portrait = aspect < 0.8;
  const width = stacked ? 1280 : 1920;
  const height = portrait ? 2220 : stacked ? 1860 : 1080;
  const block = refBlock(stage, width, height, { anchor, scale, margin });
  const cards = Array.from({ length: 6 }, (_, i) => ({ x: 247 + 378 * (i % 3), y: 363 + 383 * Math.floor(i / 3) }));
  const detail = portrait ? { x: 494, y: 1008, scale: 1.23 }
    : stacked ? { x: 640, y: 986, scale: 0.84 }
    : { x: 1300, y: 80, scale: 1 };
  const art = portrait ? { x: 251, y: 1448, size: 356 }
    : stacked ? { x: 324, y: 1300, size: 405 }
    : { x: 1752, y: 237, size: 205 };
  const button = { x: detail.x + 396 * detail.scale, y: height - (portrait ? 115 : 103), width: 347 * detail.scale, height: 88 * detail.scale };
  return { block, stacked, cards, detail, art, button };
}

export type MerchantLayout = ReturnType<typeof merchantLayout>;
export const TRADE = {
  point: 0.03, select: 0.18, leave: 0.27, hover: 0.43, press: 0.47,
  pay: 0.51, release: 0.555, flip: 0.57, show: 0.65, open: 0.73, settle: 0.88,
} as const;
export const eventTime = (win: Windows, p: number) => win.in.end + p * (win.out.start - win.in.end);
const smooth = (t: number) => t * t * (3 - 2 * t);
const out = (t: number) => 1 - (1 - t) ** 3;

export function tradeFrame(t: number, win: Windows, plan: TradePlan, layout: MerchantLayout) {
  const step = (a: number, b: number) => progress(t, { start: eventTime(win, a), end: eventTime(win, b) });
  const card = layout.cards[plan.buy]!;
  const button = layout.button;
  const select = smooth(step(TRADE.point, TRADE.select));
  const move = smooth(step(TRADE.leave, TRADE.hover));
  const fromX = 675 + (card.x - 675) * select;
  const fromY = 140 + (card.y - 140) * select;
  const paid = plan.accepted && t >= eventTime(win, TRADE.pay);
  const denied = !!plan.selected && !plan.accepted && t >= eventTime(win, TRADE.pay);
  const press = step(TRADE.press, TRADE.pay) * (1 - step(TRADE.pay, TRADE.release));
  const count = step(TRADE.pay, TRADE.open);
  const shake = step(TRADE.pay, TRADE.show);
  const flip = paid && plan.reveal;
  const revealed = !plan.reveal || (paid && t >= eventTime(win, TRADE.show));
  const fold = flip ? step(TRADE.flip, TRADE.show) : 0;
  const unfold = flip ? step(TRADE.show, TRADE.open) : 1;
  const burst = plan.reveal ? step(TRADE.show, TRADE.settle) : step(TRADE.pay, TRADE.open);
  const elapsed = plan.reveal ? step(TRADE.show, TRADE.settle) : step(TRADE.point, TRADE.hover);
  const bounce = Math.sin(Math.PI * burst) * (1 - burst);
  const retreat = smooth(step(TRADE.release, TRADE.open));
  return {
    paid, denied, press, revealed,
    selected: plan.selected ? select : 0,
    priceFlash: paid ? (1 - step(TRADE.pay, TRADE.flip)) ** 2 : 0,
    balance: countAt(count, plan.from, plan.to, out),
    balanceBounce: paid && plan.from !== plan.to ? Math.sin(Math.PI * count) * (1 - count) : 0,
    wobble: denied ? 10 * Math.sin(4 * Math.PI * shake) * Math.sin(Math.PI * shake) : 0,
    coverAngle: -Math.PI / 2 * fold ** 2,
    itemAngle: Math.PI / 2 * (1 - unfold) ** 2,
    itemScale: 1 + (paid ? 0.22 * bounce : 0),
    glow: paid && revealed ? 0.38 + 0.62 * (1 - burst) : 0,
    detailTime: revealed ? elapsed : -1,
    pointer: {
      x: fromX + (button.x - fromX) * move + 24 + 64 * retreat,
      y: fromY + (button.y - fromY) * move - 52 * 4 * move * (1 - move) + 12 + 32 * retreat,
      scale: 1 - 0.22 * press,
    },
  };
}

export type TradeFrame = ReturnType<typeof tradeFrame>;
