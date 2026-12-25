// 生物、变种和各种选项在界面上叫什么（anim.creatures.*）。和吉祥物同名的那一种，名字在品牌目录里（硬性规则 9）。
import { CREATURES, type Creature } from '../../../shared/animation/creatures';
import i18next from 'i18next';
import { resources } from '../../i18n';

const { en, 'zh-CN': zh } = resources;
/** 两种语言的名称：选择器两种都能搜，本地连接的素材目录两种都给 */
export function creatureNames(): { id: Creature; name: string; nameZh: string }[] {
  const names = (table: typeof en | typeof zh): Record<string, string> => ({ ...table.translation.anim.creatures.names, allay: table.translation.brand.creature });
  return CREATURES.map((id) => ({ id, name: names(en)[id.slice(10)]!, nameZh: names(zh)[id.slice(10)]! }));
}

/** 现在的语言里的名称，给新图层用 */
export const creatureTitle = (id: Creature) => { const c = creatureNames().find((x) => x.id === id)!; return i18next.language.startsWith('zh') ? c.nameZh : c.name; };

type T = (key: string | string[]) => string;
/** 变种的一段或几选一的一项：先找这种生物自己的叫法，再找通用的，最后是染料色 */
export function optionLabel(t: T, id: Creature, value: string): string {
  const key = value.replace(/^[/_]/, '') || 'none';
  return t([`anim.creatures.variants.${id.slice(10)}.${key}`, `anim.creatures.variants.common.${key}`, `editor.color.dye.${key}`]);
}
