// 光影设定的纯逻辑（2026-12-15）：选光影包、游戏时间、光影选项的默认值与预设、本机缺光影包的提示。
// 界面（ShaderPanel）和工程读写（project/actions）共用；不碰引擎，引擎按 projectStore.shader 渲染。
// 第二版（2026-12-16）：全局设定跨重启保存在设置里（startShaderPersistence），打开工程时的提示合成一条（openedShaderNotices）。
import { sameValue, shaderSettingsSchema, type ShaderPackInfo, type ShaderSettings } from '@allay/template-sdk';
import i18next from 'i18next';
import { notify } from '../../stores/noticeStore';
import { useProjectStore } from '../../stores/projectStore';
import { useShaderStore, type ShaderOptionsInfo } from '../../stores/shaderStore';
import { useUiStore } from '../../stores/uiStore';

/** 还没有选光影包时也能先设置游戏时间、区间和光源。 */
export const EMPTY_SHADER: ShaderSettings = { packId: '', name: '', enabled: false, options: {} };

/** 一个游戏日的 tick 数 */
export const DAY_TICKS = 24000;
/** 游戏正常速度：每秒 20 tick */
export const GAME_SPEED = 20;
/** 没设游戏时间时按正午固定显示（与引擎的缺省一致） */
export const DEFAULT_WORLD_TIME = { start: 6000, speed: 0 } as const;
/** 新开方块光源时的位置（镜头正前方 3 格）和亮度 */
export const DEFAULT_LIGHT = { position: [0, 0, -3] as [number, number, number], level: 15 };

/** /time set 的几个时刻（游戏里的叫法，玩家熟悉） */
export const TIME_PRESETS = [
  { key: 'sunrise', tick: 23000 },
  { key: 'noon', tick: 6000 },
  { key: 'sunset', tick: 12000 },
  { key: 'midnight', tick: 18000 },
] as const;

export function wrapTick(tick: number): number {
  return ((Math.round(tick) % DAY_TICKS) + DAY_TICKS) % DAY_TICKS;
}

/** tick → 游戏里的钟点（tick 0 是早上 6 点） */
export function tickClock(tick: number): string {
  const minutes = Math.floor((wrapTick(tick) / 1000) * 60) + 6 * 60;
  const h = Math.floor(minutes / 60) % 24;
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * 随时间推移时，模板这段时长里太阳走过的范围，用一天里的比例表示（可能跨过一天的末尾，所以是若干段）。
 * 走满一天及以上时是整条
 */
export function sweepSegments(start: number, speed: number, duration: number): { from: number; to: number }[] {
  const span = speed * duration;
  if (!Number.isFinite(span) || span === 0) return [];
  if (Math.abs(span) >= DAY_TICKS) return [{ from: 0, to: 1 }];
  const a = span > 0 ? start : start + span;
  const lo = ((a % DAY_TICKS) + DAY_TICKS) % DAY_TICKS;
  const hi = lo + Math.abs(span);
  if (hi <= DAY_TICKS) return [{ from: lo / DAY_TICKS, to: hi / DAY_TICKS }];
  return [
    { from: lo / DAY_TICKS, to: 1 },
    { from: 0, to: (hi - DAY_TICKS) / DAY_TICKS },
  ];
}

/**
 * 选一个光影包并启用：选项、游戏时间、生效区间、方块光源都保留（第二版：换包保留选项）。
 * 选项按名字存：新包里同名的选项直接沿用，没有的名字和不在可选值里的值按默认值算（effectiveOptions），换回原来的包时还在
 */
export function selectPack(current: ShaderSettings | undefined, pack: Pick<ShaderPackInfo, 'id' | 'name'>): ShaderSettings {
  return { options: {}, ...current, packId: pack.id, name: pack.name, enabled: true };
}

export type ShaderOptionDef = ShaderOptionsInfo['options'][number];

/** 开关类的选项（值只有 true / false） */
export function isToggle(def: ShaderOptionDef): boolean {
  return def.values.length === 2 && def.values.includes('true') && def.values.includes('false');
}

/** 每个选项现在的值：工程里改过的用改过的（不在可选值里的不算），其余用默认值 */
export function effectiveOptions(defs: readonly ShaderOptionDef[], options: Readonly<Record<string, string>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const d of defs) {
    const v = options[d.name];
    out[d.name] = v !== undefined && d.values.includes(v) ? v : d.defaultValue;
  }
  return out;
}

/** 工程里只存与默认值不同的选项（同参数的做法，1.9）；光影包里没有的选项原样保留，换回原来的版本时还在 */
export function setOption(defs: readonly ShaderOptionDef[], options: Readonly<Record<string, string>>, name: string, value: string): Record<string, string> {
  const def = defs.find((d) => d.name === name);
  const next = { ...options };
  if (!def || value === def.defaultValue) delete next[name];
  else next[name] = value;
  return next;
}

/** 套用一个预设（profile）：预设里写到的选项用预设的值，其余回到默认值 */
export function applyProfile(defs: readonly ShaderOptionDef[], profile: Readonly<Record<string, string>>): Record<string, string> {
  let next: Record<string, string> = {};
  for (const [name, value] of Object.entries(profile)) next = setOption(defs, next, name, value);
  return next;
}

/** 现在的选项正好是哪个预设；都不是时为 null */
export function matchProfile(defs: readonly ShaderOptionDef[], profiles: Readonly<Record<string, Readonly<Record<string, string>>>>, options: Readonly<Record<string, string>>): string | null {
  const now = effectiveOptions(defs, options);
  for (const [name, profile] of Object.entries(profiles)) {
    const want = effectiveOptions(defs, applyProfile(defs, profile));
    if (defs.every((d) => want[d.name] === now[d.name])) return name;
  }
  return null;
}

/** 改过的选项个数（只数光影包里有的） */
export function changedCount(defs: readonly ShaderOptionDef[], options: Readonly<Record<string, string>>): number {
  const now = effectiveOptions(defs, options);
  return defs.filter((d) => now[d.name] !== d.defaultValue).length;
}

/** 工程用的光影包在本机列表里没有；列表还没读到时不算缺 */
export function missingShaderPack(shader: ShaderSettings | undefined, packs: readonly ShaderPackInfo[] | null): boolean {
  return !!shader?.packId && !!packs && !packs.some((p) => p.id === shader.packId);
}

/** 两份光影设定是否相同（与键的顺序无关；设置文件和工程文件读出来的键序不一定一样） */
export function sameShaderSettings(a: ShaderSettings | null | undefined, b: ShaderSettings | null | undefined): boolean {
  return sameValue(a ?? null, b ?? null);
}

/**
 * 全局光影设定跨重启保存（第二版）：启动时把设置里记着的设定放回 projectStore（在装载初始模板之前调用，
 * 初始模板的 reset 不带 shader，会沿用它），之后 projectStore.shader 一变就写回设置。返回取消订阅的函数。
 * 恢复不算工程的改动（不动 revision），设置里的值已经过 schema，这里再校验一遍防御。
 */
export function startShaderPersistence(): () => void {
  const saved = shaderSettingsSchema.safeParse(useUiStore.getState().settings.shader);
  if (saved.success && !useProjectStore.getState().shader) useProjectStore.setState({ shader: saved.data });
  return useProjectStore.subscribe((s, prev) => {
    if (!sameShaderSettings(s.shader, prev.shader)) useUiStore.getState().setShader(s.shader ?? null);
  });
}

/**
 * 打开工程时关于光影的提示（已翻译，按显示顺序）。工程没有光影设定（旧工程）时沿用全局设定，什么都不提示；
 * 有设定时一律提示已采用工程设定，首次打开或与当前设定相同也提示。由调用方和其他提示合成一条显示。
 */
export async function openedShaderNotices(shader: ShaderSettings | undefined): Promise<string[]> {
  if (!shader) return [];
  const name = shader.packId ? shader.name : i18next.t('shaders.buttonNone');
  const out = [i18next.t('shaders.projectOverride', { name })];
  if (await reportMissingShaderPack(shader, { silent: true })) out.push(i18next.t('shaders.missingOnOpen', { name: shader.name }));
  return out;
}

/** 几条已翻译的提示合成一条：没有句末标点的（如缺图片的提示以参数名结尾）补上；中文不加空格 */
export function joinNotices(texts: readonly string[]): string {
  const zh = i18next.language.startsWith('zh');
  return texts
    .map((text, i) => (i < texts.length - 1 && !/[.!?。！？]$/.test(text) ? `${text}${zh ? '。' : '.'}` : text))
    .join(zh ? '' : ' ');
}

/**
 * 查一次本机有没有工程用的光影包。没有时提示一次（silent 时不提示，由调用方合进别的通知），
 * 不改工程里的设定：引擎读不到光影包时按无光影显示，模板自己的内建效果照常。返回是否缺
 */
export async function reportMissingShaderPack(shader: ShaderSettings | undefined, opts: { silent?: boolean } = {}): Promise<boolean> {
  if (!shader?.packId) return false;
  const packs = await useShaderStore.getState().refresh();
  const missing = missingShaderPack(shader, packs);
  if (missing && !opts.silent) notify('info', i18next.t('shaders.missingOnOpen', { name: shader.name }));
  return missing;
}
