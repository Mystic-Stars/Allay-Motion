// D014。多行模式把每一行收敛成与单件选择器相同的数据，再统一排版、装载资源。
import type { ParamValues } from '@allay/template-sdk';
import { bool, linesOf, num, str } from '../../_lib/src/gui-kit';
import { readRarity, type Rarity } from '../../_lib/src/dungeons/rarity';

export const MAX_CARDS = 4;

export interface Reward {
  id: string;
  name: string;
  type: string;
  power: number;
  rarity: Rarity;
  gilded: boolean;
}

// 文本输入没有物品选择器的 ID 校验。补齐短名并在调用资源栈前拦住路径、文件引用和超长输入。
function itemId(value: string): string {
  const id = value.includes(':') ? value : 'minecraft:' + value;
  if (id.length > 256 || !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id)) return '';
  const [ns, path = ''] = id.split(':');
  if (ns === 'asset' || ns === 'file' || ns === '.' || ns === '..') return '';
  return path.split('/').every(part => part !== '' && part !== '.' && part !== '..') ? id : '';
}

function powerOf(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(9999, Math.round(value))) : 0;
}

function field(value: string): string {
  return Array.from(value.replace(/[\r\n]+/g, ' ').trim()).slice(0, 60).join('');
}

export function parseReward(line: string): Reward {
  // 竖线或制表符分隔时允许名字里有逗号。
  const separator = /[|｜\t]/.test(line) ? /[|｜\t]/ : /[,，]/;
  const [icon = '', name = '', type = '', power = '', rarity = '', gilded = ''] =
    line.split(separator, 6).map(value => value.trim());
  const id = itemId(icon);
  const shortName = id.slice(id.lastIndexOf(':') + 1).replace(/_/g, ' ');
  const tier = rarity === '独特' ? 'unique' : rarity === '稀有' ? 'rare' : rarity.toLowerCase();
  return {
    id,
    name: field(name || shortName),
    type: field(type),
    power: powerOf(Number(power)),
    rarity: readRarity(tier),
    gilded: ['gilded', '镀金', 'true', '1'].includes(gilded.toLowerCase()),
  };
}

export function rewards(params: Readonly<ParamValues>): Reward[] {
  if (params.mode === 'single') {
    return [{
      id: itemId(str(params.item, '')),
      name: field(str(params.name, '')),
      type: field(str(params.itemType, '')),
      power: powerOf(num(params.power, 0)),
      rarity: readRarity(params.rarity),
      gilded: bool(params.gilded, false),
    }];
  }
  return linesOf(params.items, MAX_CARDS)
    .map(parseReward)
    .filter(row => row.id || row.name || row.type);
}
