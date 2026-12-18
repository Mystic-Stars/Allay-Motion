// 地下城物品的稀有度（docs/template-catalog-dungeons.md 2.3）：普通、稀有、独特三档，镀金是额外的修饰。
// 所有带稀有度的模板（D013–D017、D022）从这一张表取颜色，参数统一是 rarity（common / rare / unique）加 gilded 开关。
// D3 批（2026-12-08）照网络截图取色：
// - 普通：商人界面截图（refs/dungeons/steam-5.jpg，1920 × 1080）右侧详情里“普通”标签的灰底 #adadab，字是近黑；
// - 稀有：wiki 的镀金物品截图（https://minecraft.wiki/images/Gilded_Items.png，1212 × 431，浏览器里取色、没保存）
//   第二行中间那格（镐）的青绿边框 #51aa96–#75ad9c，格子里是近黑的底；
// - 独特：同一张截图“UNIQUE”标签的橙底 #ea7a1f；独特、没镀金的格子长什么样那张图里没有（凭记忆：橙边暗底）；
// - 镀金：同一张截图“GILDED”标签的黄底 #f8d971，镀金物品的格子整格是金黄 #fcc935–#f1bf2f 的底。
// 光（glow）的颜色没有参考，按主色调亮。
import type { ParamValue } from '@allay/template-sdk';

export type Rarity = 'common' | 'rare' | 'unique';
export const RARITIES: readonly Rarity[] = ['common', 'rare', 'unique'];

export interface RarityStyle {
  /** 名字、边框的主色 */
  color: string;
  /** 柔光、光柱的颜色（比主色亮、饱和） */
  glow: string;
  /** 卡片、图标底框的暗色 */
  back: string;
  /** 默认文字（游戏里的叫法，中英两种语言；凭记忆，未对照游戏） */
  label: { 'zh-CN': string; en: string };
}

export const RARITY_STYLES: Readonly<Record<Rarity, RarityStyle>> = {
  common: { color: '#adadab', glow: '#ffffff', back: '#141215', label: { 'zh-CN': '普通', en: 'Common' } },
  rare: { color: '#5cb39c', glow: '#7cf5dc', back: '#111816', label: { 'zh-CN': '稀有', en: 'Rare' } },
  unique: { color: '#ea7a1f', glow: '#ffb45c', back: '#1e130c', label: { 'zh-CN': '独特', en: 'Unique' } },
};

/** 镀金的修饰：标签底色 color、格子的金底 fill（上亮下暗两色）、光 */
export const GILDED = { color: '#f8d971', fill: ['#fcc935', '#f1bf2f'], glow: '#fff0a8', label: { 'zh-CN': '镀金', en: 'Gilded' } } as const;

/** 参数值 → 稀有度；不认识的当 common */
export function readRarity(v: ParamValue | undefined): Rarity {
  return v === 'rare' || v === 'unique' ? v : 'common';
}

/** 一件物品的配色：主色、光、底色，镀金时描边换成金色 */
export function rarityColors(rarity: Rarity, gilded: boolean): { color: string; glow: string; back: string; edge: string } {
  const s = RARITY_STYLES[rarity];
  return { color: s.color, glow: s.glow, back: s.back, edge: gilded ? GILDED.color : s.color };
}
