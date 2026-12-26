// 本地连接能查的素材目录（docs/code-editing-and-mcp-plan.md 第 10 节）：只有编号、名字和变种。
// 不含文件内容、路径、资源包名字，也不含用户导入的字体、音效、皮肤、视频和结构。
import { COVER_FONT_FAMILIES, EASING_NAMES, EMBEDDED_DEFAULT_FONT_ID, EMBEDDED_SANS_FONT_ID, EMBEDDED_UNIFORM_FONT_ID } from '@allay/template-sdk';
import { FLAGS } from '../../shared/animation/creatures';
import { hasVariant, isHumanoid, jointsOf, ROLES } from '../../shared/animation/roles';
import type { ASSET_KINDS, AssetEntry } from '../../shared/local-animation';
import { GameLangSchema, StackCatalogSchema } from '../../shared/resources';
import { useSoundLibraryStore } from '../audio/sound-library';
import { creatureNames } from '../features/animation/creatureLabels';
import { buildBlockEntries, buildItemEntries, GAME_FONTS } from '../features/params/picker-catalog';
import { useResourceStore } from '../stores/resourceStore';

type Kind = (typeof ASSET_KINDS)[number];
const TEXTURES = 'assets/minecraft/textures/';

/** 方块和物品的清单按资源栈缓存：客户端翻页时不用每页重算 */
let cached: { stamp: string | undefined; entries: Promise<{ block: AssetEntry[]; item: AssetEntry[] }> } | undefined;
function stackEntries() {
  const stamp = useResourceStore.getState().state?.stamp;
  if (cached && cached.stamp === stamp) return cached.entries;
  const load = async () => {
    const [catalog, lang] = await Promise.all([window.allay.resources.catalog(), window.allay.resources.gameLang?.()]);
    const stack = StackCatalogSchema.parse(catalog);
    const tables = lang ? GameLangSchema.parse(lang) : null;
    const entry = ({ id, names }: ReturnType<typeof buildItemEntries>[number]): AssetEntry => ({ id, name: names.en.slice(0, 300), nameZh: names['zh-CN'].slice(0, 300) });
    return { block: buildBlockEntries(stack, tables).map(entry), item: buildItemEntries(stack, tables).map(entry) };
  };
  const mine = { stamp, entries: load() };
  cached = mine;
  mine.entries.catch(() => { if (cached === mine) cached = undefined; });
  return mine.entries;
}

/** 一种生物有什么：变种、姿势、开关、能转的部件、能带的东西 */
export function creatureEntry({ id, name, nameZh }: ReturnType<typeof creatureNames>[number]): AssetEntry {
  const { variants, picks, poses, flags, gait, size, baby, hands, mouth, armor, hat } = ROLES[id];
  const gear = [...(hands ? ['mainHand', 'offHand'] : mouth ? ['mainHand'] : []), ...(armor ? ['armor'] : []), ...(hat ? ['headItem'] : [])];
  const all = variants.reduce<string[]>((heads, axis) => heads.flatMap((h) => axis.map((v) => h + v)), ['']).filter((v) => hasVariant(id, v));
  const joints = jointsOf({ type: 'entity', entity: id });
  return {
    id, name, nameZh, size: [size[0], size[1], size[2]], baby: !!baby,
    ...(all.length > 64 ? { variantParts: variants.map((axis) => [...axis]) } : all.length > 1 && { variants: all }),
    ...(gait && { gait: gait.kind }),
    ...(poses && { poses: poses.map((p) => p.key) }),
    ...(flags && { flags: FLAGS.filter((f) => flags[f] !== undefined) }),
    ...(picks && { picks: Object.fromEntries(Object.entries(picks).map(([key, [options]]) => [key, [...options]])) }),
    ...(joints.length > 0 && { joints }),
    ...(gear.length > 0 && { gear }),
    ...(isHumanoid(id) && { humanoid: true }),
    ...(ROLES[id].reach && { ik: true }),
  };
}

async function entriesOf(kind: Kind): Promise<AssetEntry[]> {
  switch (kind) {
    case 'block':
    case 'item':
      return (await stackEntries())[kind];
    case 'entity':
      return creatureNames().map(creatureEntry);
    case 'easing':
      return [...EASING_NAMES, 'hold'].map((id) => ({ id }));
    case 'font':
      return [...GAME_FONTS, EMBEDDED_DEFAULT_FONT_ID, EMBEDDED_UNIFORM_FONT_ID, EMBEDDED_SANS_FONT_ID, ...COVER_FONT_FAMILIES, 'system:sans'].map((id) => ({ id }));
    case 'sound':
      return useSoundLibraryStore.getState().events
        .filter((e) => !e.id.startsWith('allay_user:'))
        .map((e) => ({ id: e.id, ...(e.names?.en && { name: e.names.en.slice(0, 300) }), ...(e.names?.['zh-CN'] && { nameZh: e.names['zh-CN'].slice(0, 300) }) }));
    case 'structure':
      return (await window.allay.structures.list()).vanilla.ids.map((id) => ({ id }));
    case 'texture':
      return (await window.allay.resources.list(TEXTURES))
        .filter((path) => path.startsWith(TEXTURES) && path.endsWith('.png'))
        .map((path) => ({ id: `minecraft:${path.slice(TEXTURES.length, -4)}` }));
  }
}

export async function listAssets({ kind, query = '', offset = 0, limit = 50 }: { kind: Kind; query?: string | undefined; offset?: number | undefined; limit?: number | undefined }) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = (await entriesOf(kind)).filter((e) => {
    const text = `${e.id} ${e.name ?? ''} ${e.nameZh ?? ''}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
  return { total: found.length, offset, items: found.slice(offset, offset + limit) };
}
