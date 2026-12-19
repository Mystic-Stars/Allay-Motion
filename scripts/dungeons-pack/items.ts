// 默认包（内置层，命名空间 allay）里的物品（docs/03-assets.md 3.3、3.7.2）：模板用到的每张自建贴图都登记成一个物品，
// 这样它们出现在物品选择器的“默认资源包”一栏，资源包也能按游戏的规矩覆盖（同名的物品定义、模型、贴图、语言键）。
// 产物是标准的资源包结构：pack.mcmeta、items/、models/item/、lang/，以后“导出默认包”直接把 resources/builtin-pack/ 打成 zip，
// 用户改完当普通资源包加回来，盖在默认包上面。
import type { TextureSpec } from './spec';
import { TEXTURES } from './textures';

/** 物品名（两种语言），按贴图路径（dungeons/...）登记；每张贴图都要有，T-DGN-P0 检查 */
export const ITEM_NAMES: Readonly<Record<string, { 'zh-CN': string; en: string }>> = {
  'dungeons/hud/bar_panel': { 'zh-CN': '状态栏面板', en: 'Status Bar Panel' },
  'dungeons/hud/health_frame': { 'zh-CN': '生命值框', en: 'Health Frame' },
  'dungeons/hud/health_mask': { 'zh-CN': '生命值遮罩', en: 'Health Mask' },
  'dungeons/hud/low_health_vignette': { 'zh-CN': '低生命值暗角', en: 'Low Health Vignette' },
  'dungeons/hud/artifact_slot': { 'zh-CN': '神器栏', en: 'Artifact Slot' },
  'dungeons/hud/key_cap': { 'zh-CN': '按键帽', en: 'Key Cap' },
  'dungeons/hud/soul_gauge_frame': { 'zh-CN': '灵魂条框', en: 'Soul Gauge Frame' },
  'dungeons/hud/soul_gauge_fill': { 'zh-CN': '灵魂条填充', en: 'Soul Gauge Fill' },
  'dungeons/icons/soul': { 'zh-CN': '灵魂（暗）', en: 'Soul (Dim)' },
  'dungeons/icons/soul_lit': { 'zh-CN': '灵魂（亮）', en: 'Soul (Lit)' },
  'dungeons/hud/counter_back': { 'zh-CN': '计数器底板', en: 'Counter Backing' },
  'dungeons/boss/bar_track': { 'zh-CN': '首领血条底槽', en: 'Boss Bar Track' },
  'dungeons/boss/bar_fill': { 'zh-CN': '首领血条填充', en: 'Boss Bar Fill' },
  'dungeons/boss/bar_trail': { 'zh-CN': '首领血条残影', en: 'Boss Bar Trail' },
  'dungeons/boss/bar_tick': { 'zh-CN': '首领血条刻度', en: 'Boss Bar Tick' },
  'dungeons/fx/level_ring': { 'zh-CN': '升级光环', en: 'Level-Up Ring' },
  'dungeons/icons/enchant_point': { 'zh-CN': '附魔点', en: 'Enchantment Point' },
};

/** 物品 ID 和贴图同路径：allay:dungeons/icons/soul */
export const itemId = (def: Pick<TextureSpec, 'path'>): string => `allay:${def.path}`;
/** 语言键：item.allay.<路径里的 / 换成 .>（同游戏） */
export const itemLangKey = (def: Pick<TextureSpec, 'path'>): string => `item.allay.${def.path.replace(/\//g, '.')}`;

/**
 * pack.mcmeta：物品定义从 1.21.4（格式 46）起才有，所以从 46 起；上限放宽，导出后放进新版游戏也认。
 * 描述用中性词（硬性规则 9：品牌词只在品牌目录里）
 */
const PACK_MCMETA = {
  pack: {
    description: 'Built-in assets (namespace allay)',
    pack_format: 46,
    supported_formats: [46, 1000],
    min_format: 46,
    max_format: 1000,
  },
};

const json = (v: unknown): string => `${JSON.stringify(v, null, 2)}\n`;

/** 默认包的物品、模型、语言文件和 pack.mcmeta：包内相对路径（相对 resources/builtin-pack/）→ 文本 */
export function packItemFiles(): Map<string, string> {
  const out = new Map<string, string>();
  const zh: Record<string, string> = {};
  const en: Record<string, string> = {};
  for (const def of TEXTURES) {
    const names = ITEM_NAMES[def.path];
    if (!names) throw new Error(`默认包物品缺名字：${def.path}（在 scripts/dungeons-pack/items.ts 的 ITEM_NAMES 里补）`);
    out.set(`assets/allay/items/${def.path}.json`, json({ model: { type: 'minecraft:model', model: `allay:item/${def.path}` } }));
    // 平面物品：直接以 builtin/generated 为父（不靠原版的 item/generated，没有原版素材时也画得出来）
    out.set(`assets/allay/models/item/${def.path}.json`, json({ parent: 'minecraft:builtin/generated', gui_light: 'front', textures: { layer0: `allay:${def.path}` } }));
    zh[itemLangKey(def)] = names['zh-CN'];
    en[itemLangKey(def)] = names.en;
  }
  out.set('assets/allay/lang/zh_cn.json', json(zh));
  out.set('assets/allay/lang/en_us.json', json(en));
  out.set('pack.mcmeta', json(PACK_MCMETA));
  return out;
}
