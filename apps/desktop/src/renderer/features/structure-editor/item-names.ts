// 物品的名字和提示框用的语言表：游戏的语言表（资源栈里的 zh_cn / en_us，主进程按前缀白名单读，`resources.gameLang`），
// 资源栈的 stamp 变了就重新取。中文表里没有的键退回英文表（游戏也是这样）。两份都没有时为 null：
// 名字退回方块面板的名字（方块）、物品目录的名字，再不行用 ID 拼一个；提示框只画名字。
import { displayName, type CreativeStack } from '@allay/assets';
import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { create } from 'zustand';
import { GameLangSchema, type GameLang } from '../../../shared/resources';
import { useResourceStore } from '../../stores/resourceStore';
import { blockDisplayName, isRegisteredBlock } from './blocks';
import { tooltipLines, type Lang } from './item-tooltip';

const useTables = create<{ stamp: string | null; tables: GameLang }>(() => ({ stamp: null, tables: { zh: null, en: null } }));
let loading: string | null = null;

function load(stamp: string): void {
  if (loading === stamp) return;
  loading = stamp;
  const fetchLang = window.allay.resources.gameLang;
  if (!fetchLang) return;
  void fetchLang()
    .then((raw) => GameLangSchema.parse(raw))
    .catch((): GameLang => ({ zh: null, en: null }))
    .then((tables) => {
      if (loading === stamp) useTables.setState({ stamp, tables });
    });
}

/** 两份表按界面语言合成的查找（测试也用）；都没有时为 null */
export function langOf(tables: GameLang, language: string): Lang | null {
  const first = language.startsWith('zh') ? tables.zh : tables.en;
  const second = tables.en;
  if (!first && !second) return null;
  return (k) => first?.[k] ?? second?.[k] ?? null;
}

/** 两种语言的游戏语言表（当前资源栈的）；还没取到时为 null（物品、方块选择器也用） */
export function useGameLangTables(): GameLang | null {
  const stamp = useResourceStore((s) => s.state?.stamp ?? '');
  const current = useTables();
  useEffect(() => {
    if (current.stamp !== stamp) load(stamp);
  }, [stamp, current.stamp]);
  return current.stamp === stamp ? current.tables : null;
}

/** 当前界面语言对应的游戏语言表；还没取到或资源栈里没有时为 null */
export function useGameLang(): Lang | null {
  const { i18n } = useTranslation();
  const tables = useGameLangTables();
  return useMemo(() => (tables ? langOf(tables, i18n.language) : null), [tables, i18n.language]);
}

/** 语言表不在时的名字 */
export function fallbackName(stack: CreativeStack, language: string): string {
  if (isRegisteredBlock(stack.id)) return blockDisplayName(stack.id, language);
  const key = stack.id;
  const n = displayName(key, language.startsWith('zh') ? 'zh-CN' : 'en');
  if (n !== key) return n;
  const path = key.slice(key.indexOf(':') + 1);
  return path.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/** 物品的名字和颜色（游戏的 getStyledHoverName：按稀有度上色）：快捷栏上方的名字用 */
export function styledName(stack: CreativeStack, lang: Lang | null, language: string): { text: string; color: string } {
  return tooltipLines(stack, lang, fallbackName(stack, language))[0]!;
}
