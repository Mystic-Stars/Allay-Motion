// 物品的提示框（创造物品栏、生存背包；主控 2026-12-09“提示框都要对”）：名字按稀有度上色，下面按游戏的顺序加组件的行
// （画、乐器、烟花飞行时长、药水效果、唱片、附魔书、不祥之瓶、迷之炖菜）。文字取游戏的语言表（资源栈里的 zh_cn / en_us），
// 格式和颜色按游戏 26.1.2 代码（本机核对，只取规则）。语言表不在时名字退回方块面板的名字或 ID，组件的行不画。
// 武器、工具、盔甲的属性行（“在主手时：”）按游戏的 ItemAttributeModifiers.Display.Default。
// 还没做：锻造模板、旗帜图案等物品自带的说明。
import { itemAttributes, CURSE_ENCHANTMENTS, ENCHANTMENT_MAX_LEVEL, MOB_EFFECTS, PAINTING_AUTHORS, PAINTING_SIZES, POTIONS, potionBaseName, RARITY_COLOR, stackRarity, type CreativeStack } from '@allay/assets';

export interface TooltipLine {
  text: string;
  color: string;
}

/** 游戏的格式化颜色 */
export const FORMAT = { darkGreen: '#00AA00', gray: '#AAAAAA', blue: '#5555FF', red: '#FF5555', darkPurple: '#AA00AA', yellow: '#FFFF55', white: '#FFFFFF' } as const;

/** 语言表：键 → 文字（没有为 null） */
export type Lang = (key: string) => string | null;

/** 按游戏的 Java 格式串代入参数：%s、%1$s、%% */
export function formatLang(pattern: string, args: readonly string[]): string {
  let next = 0;
  return pattern.replace(/%(?:(\d+)\$)?([sd%])/g, (_m, pos: string | undefined, kind: string) => {
    if (kind === '%') return '%';
    const i = pos ? Number(pos) - 1 : next++;
    return args[i] ?? '';
  });
}

const short = (id: string) => id.replace(/^minecraft:/, '');

/** 游戏的 StringUtil.formatTickDuration（tickrate 20）：mm:ss，超过一小时 hh:mm:ss */
export function formatTicks(ticks: number): string {
  let s = Math.floor(ticks / 20);
  let m = Math.floor(s / 60);
  s %= 60;
  const h = Math.floor(m / 60);
  m %= 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${p(h)}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
}

/** 游戏的 DecimalFormat("#.##") */
function decimal(v: number): string {
  return String(Math.round(v * 100) / 100);
}

const POTION_ITEMS = /^(potion|splash_potion|lingering_potion|tipped_arrow)$/;

/** 物品名字的语言键：物品自己的（item.minecraft.*）优先，没有时用方块的（block.minecraft.*） */
export function nameKey(stack: CreativeStack, lang: Lang): string {
  const id = short(stack.id);
  const c = stack.components;
  if (c?.ominousBanner) return 'block.minecraft.ominous_banner';
  if (POTION_ITEMS.test(id)) return `item.minecraft.${id}.effect.${potionBaseName(c?.potion ?? 'water')}`;
  return lang(`item.minecraft.${id}`) !== null ? `item.minecraft.${id}` : `block.minecraft.${id}`;
}

/** 药水效果的几行（游戏的 PotionContents.addPotionTooltip）：效果名、等级、时长，空一行“饮用后：”和属性的变化 */
export function potionLines(effects: readonly { effect: string; duration: number; amplifier: number }[], scale: number, lang: Lang): TooltipLine[] {
  const gameText = (k: string, ...a: string[]) => formatLang(lang(k) ?? k, a);
  const out: TooltipLine[] = [];
  const mods: { attribute: string; amount: number; op: string }[] = [];
  for (const e of effects) {
    const def = MOB_EFFECTS[e.effect];
    for (const m of def?.mods ?? []) mods.push({ attribute: m.attribute, amount: m.amount * (e.amplifier + 1), op: m.op });
    let line = gameText(`effect.minecraft.${e.effect}`);
    if (e.amplifier > 0) line = gameText('potion.withAmplifier', line, gameText(`potion.potency.${e.amplifier}`));
    // 20 刻以内结束的（瞬间效果）不写时长
    if (e.duration > 20) line = gameText('potion.withDuration', line, formatTicks(Math.floor(e.duration * scale)));
    out.push({ text: line, color: def?.category === 'harmful' ? FORMAT.red : FORMAT.blue });
  }
  if (effects.length === 0) out.push({ text: gameText('effect.none'), color: FORMAT.gray });
  if (mods.length > 0) {
    out.push({ text: '', color: FORMAT.white });
    out.push({ text: gameText('potion.whenDrank'), color: FORMAT.darkPurple });
    const opId: Record<string, number> = { ADD_VALUE: 0, ADD_MULTIPLIED_BASE: 1, ADD_MULTIPLIED_TOTAL: 2 };
    for (const m of mods) {
      const op = opId[m.op] ?? 0;
      const shown = op === 0 ? m.amount : m.amount * 100;
      const name = gameText(`attribute.name.${m.attribute}`);
      if (m.amount > 0) out.push({ text: gameText(`attribute.modifier.plus.${op}`, decimal(shown), name), color: FORMAT.blue });
      else if (m.amount < 0) out.push({ text: gameText(`attribute.modifier.take.${op}`, decimal(-shown), name), color: FORMAT.red });
    }
  }
  return out;
}

/** 装备部位的顺序（游戏的 EquipmentSlotGroup） */
const SLOT_GROUPS = ['any', 'mainhand', 'offhand', 'hand', 'feet', 'legs', 'chest', 'head', 'armor', 'body', 'saddle'] as const;
/** 玩家的基础攻击伤害、攻击速度（游戏的 Player.createAttributes） */
const PLAYER_BASE: Record<string, number> = { attack_damage: 1, attack_speed: 4 };
const OP_ID: Record<string, number> = { add_value: 0, add_multiplied_base: 1, add_multiplied_total: 2 };

/**
 * 属性的几行（游戏的 ItemStack.addAttributeTooltips）：每个装备部位空一行、灰色的“在主手时：”，
 * 然后每条修饰一行。基础攻击伤害和速度加上玩家的基础值，深绿色、前面一个空格；别的正数蓝色、负数红色，击退抗性乘 10
 */
export function attributeLines(id: string, lang: Lang): TooltipLine[] {
  const gameText = (k: string, ...a: string[]) => formatLang(lang(k) ?? k, a);
  const mods = itemAttributes(id);
  const out: TooltipLine[] = [];
  for (const slot of SLOT_GROUPS) {
    const list = mods.filter((m) => m.slot === slot);
    if (list.length === 0) continue;
    out.push({ text: '', color: FORMAT.white });
    out.push({ text: gameText(`item.modifiers.${slot}`), color: FORMAT.gray });
    for (const m of list) {
      const op = OP_ID[m.op] ?? 0;
      const amount = m.amount + (m.base ? (PLAYER_BASE[m.attribute] ?? 0) : 0);
      const shown = op !== 0 ? amount * 100 : m.attribute === 'knockback_resistance' ? amount * 10 : amount;
      const name = gameText(`attribute.name.${m.attribute}`);
      if (m.base) out.push({ text: ` ${gameText(`attribute.modifier.equals.${op}`, decimal(shown), name)}`, color: FORMAT.darkGreen });
      else if (amount > 0) out.push({ text: gameText(`attribute.modifier.plus.${op}`, decimal(shown), name), color: FORMAT.blue });
      else if (amount < 0) out.push({ text: gameText(`attribute.modifier.take.${op}`, decimal(-shown), name), color: FORMAT.red });
    }
  }
  return out;
}

/** 药水一类的时长倍数：滞留药水 1/4，药箭 1/8 */
function potionScale(id: string): number {
  return id === 'lingering_potion' ? 0.25 : id === 'tipped_arrow' ? 0.125 : 1;
}

/**
 * 提示框的几行（游戏的 ItemStack.getTooltipLines，创造模式、不开高级提示）。
 * fallbackName：语言表没有时用的名字；category：搜索、物品栏标签页里加的类别名（蓝色）
 */
export function tooltipLines(stack: CreativeStack, lang: Lang | null, fallbackName: string, category?: string | null): TooltipLine[] {
  const rarity = RARITY_COLOR[stackRarity(stack)];
  const cat = category ? [{ text: category, color: FORMAT.blue }] : [];
  if (!lang) return [{ text: fallbackName, color: rarity }, ...cat];
  const gameText = (k: string, ...a: string[]) => formatLang(lang(k) ?? k, a);
  const id = short(stack.id);
  const c = stack.components ?? {};
  const out: TooltipLine[] = [{ text: lang(nameKey(stack, lang)) ?? fallbackName, color: rarity }];
  // 物品自己的说明：画
  if (id === 'painting') {
    const v = c.paintingVariant;
    const size = v ? PAINTING_SIZES.get(v) : undefined;
    if (v && size) {
      out.push({ text: gameText(`painting.minecraft.${v}.title`), color: FORMAT.yellow });
      const author = PAINTING_AUTHORS[v];
      if (author) out.push({ text: gameText(author), color: FORMAT.gray });
      out.push({ text: gameText('painting.dimensions', String(size.width), String(size.height)), color: FORMAT.white });
    } else out.push({ text: gameText('painting.random'), color: FORMAT.gray });
  }
  if (c.instrument) out.push({ text: gameText(`instrument.minecraft.${c.instrument}`), color: FORMAT.gray });
  if (c.flightDuration) out.push({ text: `${gameText('item.minecraft.firework_rocket.flight')} ${c.flightDuration}`, color: FORMAT.gray });
  if (POTION_ITEMS.test(id)) out.push(...potionLines(POTIONS.get(c.potion ?? 'water') ?? [], potionScale(id), lang));
  if (id.startsWith('music_disc_')) out.push({ text: gameText(`jukebox_song.minecraft.${id.slice('music_disc_'.length)}`), color: FORMAT.gray });
  for (const ench of [c.storedEnchantments, c.enchantments]) {
    if (!ench) continue;
    for (const [e, level] of Object.entries(ench)) {
      let line = gameText(`enchantment.minecraft.${e}`);
      if (level !== 1 || ENCHANTMENT_MAX_LEVEL[e] !== 1) line += ` ${gameText(`enchantment.level.${level}`)}`;
      out.push({ text: line, color: CURSE_ENCHANTMENTS.has(e) ? FORMAT.red : FORMAT.gray });
    }
  }
  out.push(...attributeLines(stack.id, lang));
  if (c.ominousAmplifier !== undefined) out.push(...potionLines([{ effect: 'bad_omen', duration: 120000, amplifier: c.ominousAmplifier }], 1, lang));
  // 迷之炖菜：只在创造模式显示（编辑器的物品栏都按创造模式的提示）
  if (c.stewEffects) out.push(...potionLines(c.stewEffects.map((s) => ({ effect: s.id, duration: s.duration, amplifier: 0 })), 1, lang));
  return [...out, ...cat];
}
