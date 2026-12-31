// 动画文档（docs/animation-editor.md 第 3 节）：自建动画唯一的真相，是一份可读的 JSON 文本。
// 可视化编辑和代码编辑改的都是它；预览、导出、“转为模板”都从它生成一份普通的模板代码（compile.ts），
// 经与内置模板、用户模板同一条装载路径交给引擎 Worker（AGENTS.md 硬性规则 2、3、5）。
// 文件、进程、线程边界都用这里的 zod schema 校验。
import { FORMULA_MAX, FORMULA_NAMES, isInputName, parseFormula, type FormulaErrorCode } from './formula';
import { ModelIdSchema } from '../models';
import { motionMirrorName, motionPartOf } from './motion-math';
import { AudioGainKeysSchema, MAX_LAYER_TEMPLATES } from '@allay/template-sdk';
import { layerTemplates, templateBindingKind, TemplateLayerFields, TemplateParamKeySchema, TemplateParamValueSchema } from './template-layer';
import { FLAGS, PICKS } from './creatures';
import { EventSequenceSchema } from './event-plan';
import { ACTIONS, allowsArmor, allowsControl, ARMOR, BENDS, CREATURES, FACE_PROPS, FALLS, hasGaze, hasVariant, isWoolColor, JOINTS, jointsOf, LIMB_NAMES, OVERLAY_SLOTS, POSE_PROPS, ROLES, ROLE_DEFAULTS, ROLE_PROPS, ROTATIONS, socketsOf } from './roles';
import { BlockStatePropsSchema } from '@allay/assets';
import { HeadItemSchema, HeldItemsSchema, EASING_NAMES, FILE_REF_RE, FontDefaultSchema, isAssetRef, isResourceId, USER_TEXTURE_RE, isStructureId, LocalizedStringSchema, MAX_DURATION_SECONDS, PARAM_KEY_RE, SkinValueSchema, TitleStyleSchema, VideoValueSchema } from '@allay/template-sdk';
import { z } from 'zod';
import { FX_KINDS, isRainfall, MAX_FX_PARTICLES, MAX_SPLASHES, MAX_WEATHER_DROPS, ROPE_STYLES } from './fx';
import { PathPointSchema, PathSchema } from './path';
import { MAX_SCRIPT_CHARS, MAX_SCRIPT_PARAMS, SCRIPT_PARAM_KEY_RE } from './script';

export const ANIMATION_KIND = 'allay-animation';
/**
 * 格式版本。2（2026-11 第三轮）：值可以绑定到参数（{"$param": 键}）、参数表、音效的 id / 速率 / 空间位置。
 * 3（2026-12 三维场景，docs/animation-editor.md 第 12 节）：整组合成可以是三维场景（scene3d），新增结构和灯光图层、
 * 自发光和灯的属性、方块图层的方块状态。
 * 旧版本读入时逐版迁移（1 → 2 给音效补上 id，2 → 3 只改版本号；旧写法在新版里都合法，画面不变）。更高的版本拒绝
 */
export const ANIMATION_FORMAT_VERSION = 3;
export const MAX_PARAMS = 32;
/**
 * 编辑时的预览模板把文档放在这个隐藏的参数里（docs/animation-editor.md 第 8 节）：改文档只是改参数值，
 * 预览走 setParams 快速路径，不重新装载代码。动画自己的参数不能用这个键
 */
export const DOC_PARAM = 'animationSource';
/** 文本上限：正常的动画不过几十 KB */
export const MAX_ANIMATION_CHARS = 4 * 1024 * 1024;
/** 整条动画的图层总数。够 300 秒的片子用；画不画得动看同一刻有多少，不看总数 */
export const MAX_LAYERS = 1000;
/**
 * 同一刻可见的整幅离屏合成最多几份（compositionPeak），任何画布都不超过这个数；整条动画里的总数不限。
 * 编辑时按画布算的上限更小，见 compositionLimit
 */
export const MAX_LIVE_COMPOSITIONS = 32;
/** 任何画布都至少放得下的份数：以前一律是 8，那时的工程都在这个数以内 */
const MIN_LIVE_COMPOSITIONS = 8;
/** 引擎给合成缓冲的像素上限（packages/engine 的 COMPOSITION_LIMITS.maxPixels，T-ANIM-167 核对两边一致）；缓冲按两倍边长超采样 */
export const COMPOSITION_PIXELS = 120_000_000;
/** 引擎在这个画布上同一刻真正画得出几份（没开投影子、模糊这些时）。3840 × 2160 是 3，比编辑时的上限还小 */
export const compositionCapacity = (canvas: { width: number; height: number }): number => Math.max(1, Math.floor(COMPOSITION_PIXELS / (canvas.width * canvas.height * 4)));
/** 编辑时这个画布同一刻最多几份整幅合成：1920 × 1080 是 14，1280 × 720 是 32，2560 × 1440 以上是 8 */
export const compositionLimit = (canvas: { width: number; height: number }): number =>
  Math.min(MAX_LIVE_COMPOSITIONS, Math.max(MIN_LIVE_COMPOSITIONS, compositionCapacity(canvas)));
export const compositionLimitError = (limit: number): string =>
  `at most ${limit} full-stage compositions at the same time. Put characters, structures and models inside a 3D scene (they share one), or set from and to so that fewer are visible together`;

/** 算占用时用到的字段；出入点、时间偏移可能绑定了参数，那时不是数字 */
interface TimedLayer {
  id: string;
  type: string;
  parent?: string | undefined;
  hidden?: boolean | undefined;
  from?: unknown;
  to?: unknown;
  repeat?: unknown;
  chars?: unknown;
  composite?: boolean | undefined;
  scene3d?: boolean | undefined;
  blend?: string | undefined;
  offset?: unknown;
  length?: unknown;
  remap?: unknown;
  matte?: { source: string } | undefined;
}

type Span = readonly [from: number, to: number];

/** 各占一份整幅离屏合成的图层：场景外的角色、结构、模型，整组合成，调整层，要离屏的混合，遮罩的两边 */
export function offscreenLayers(layers: readonly TimedLayer[]): Set<string> {
  const byId = new Map(layers.map((l) => [l.id, l]));
  const inScene = (l: TimedLayer) => {
    let p = l.parent === undefined ? undefined : byId.get(l.parent);
    for (let i = 0; p && i < layers.length; i++) {
      if (p.type === 'group' && p.composite) return p.scene3d === true;
      p = p.parent === undefined ? undefined : byId.get(p.parent);
    }
    return false;
  };
  const out = new Set<string>();
  for (const l of layers) {
    if (l.type === 'template' || (['player', 'entity', 'structure', 'model'].includes(l.type) && !inScene(l))) out.add(l.id);
    if (l.blend === 'overlay' || l.blend === 'softLight' || l.blend === 'difference') out.add(l.id);
    if ((l.type === 'group' && l.composite) || l.type === 'adjust') out.add(l.id);
    if (l.matte) out.add(l.id).add(l.matte.source);
  }
  return out;
}

/**
 * ids 这些离屏合成里，同一刻最多有几份要画。只看出入点、隐藏和上层合成的时间，不看不透明度；
 * 算不准的（绑定了参数、时间重映射、错开播放的份）按一直可见算，所以只会多算，不会漏算
 */
export function compositionPeak(layers: readonly TimedLayer[], ids: ReadonlySet<string> = offscreenLayers(layers)): number {
  if (ids.size <= MIN_LIVE_COMPOSITIONS && !layers.some((l) => l.type === 'template')) return ids.size;
  return timedCompositionPeak(layers, ids);
}

/** 性能读数需要实际考虑时间范围，哪怕只有几层也不能把错开出现的合成全算在同一帧上。 */
export function timedCompositionPeak(layers: readonly TimedLayer[], ids: ReadonlySet<string>): number {
  let live = 0;
  let peak = 0;
  for (const [, step] of compositionEdges(layers, ids)) peak = Math.max(peak, (live += step));
  return peak;
}

/** at 前后还能再放一份的一段时间；at 那一刻已经满了时返回 null。没有边界的一侧是无穷 */
export function compositionRoom(layers: readonly TimedLayer[], at: number, limit: number): Span | null {
  let live = 0;
  let from = -Infinity;
  for (const [t, step] of compositionEdges(layers, offscreenLayers(layers))) {
    const was = live;
    live += step;
    if (was < limit && live >= limit && t > at) return [from, t];
    if (was >= limit && live < limit) {
      if (t > at) return null;
      from = t;
    }
  }
  return live < limit ? [from, Infinity] : null;
}

/** 合成预算和素材预检共用可见时间范围。遮罩跟随使用它的图层，不能判断的重映射宁可多检。 */
export function layerWindows(layers: readonly TimedLayer[]): (id: string) => Span[] {
  const byId = new Map(layers.map((l) => [l.id, l]));
  const own = (l: TimedLayer): Span => [typeof l.from === 'number' ? l.from : -Infinity, l.repeat || l.chars || typeof l.to !== 'number' ? Infinity : l.to];
  const window = (start: TimedLayer): Span | null => {
    if (start.hidden) return null;
    let [from, to] = own(start);
    let p = start.parent === undefined ? undefined : byId.get(start.parent);
    for (let i = 0; p && i < layers.length; i++) {
      if (p.hidden) return null;
      if (p.composite) {
        // 组内的时刻换算成组所在时间轴的时刻
        if (typeof p.length === 'number') [from, to] = [Math.max(from, 0), Math.min(to, p.length)];
        if (from >= to) return null;
        const shift = p.offset === undefined ? 0 : p.offset;
        [from, to] = p.remap || typeof shift !== 'number' ? [-Infinity, Infinity] : [from + shift, to + shift];
      }
      const [a, b] = own(p);
      [from, to] = [Math.max(from, a), Math.min(to, b)];
      p = p.parent === undefined ? undefined : byId.get(p.parent);
    }
    return from < to ? [from, to] : null;
  };
  // 遮罩源不单独画：用它的图层画的时候它才画
  const users = new Map<string, TimedLayer[]>();
  for (const l of layers) if (l.matte) users.set(l.matte.source, [...(users.get(l.matte.source) ?? []), l]);
  const collect = (id: string, seen: Set<string>, out: Span[]): Span[] => {
    if (seen.has(id)) return out;
    seen.add(id);
    const by = users.get(id);
    if (by) for (const u of by) collect(u.id, seen, out);
    else {
      const l = byId.get(id);
      const span = l && window(l);
      if (span) out.push(span);
    }
    return out;
  };
  return (id) => collect(id, new Set(), []);
}

/** 每份合成出现和消失的时刻，按时间排好；同一刻先消失后出现 */
function compositionEdges(layers: readonly TimedLayer[], ids: ReadonlySet<string>): [at: number, step: 1 | -1][] {
  const spans = layerWindows(layers);
  const edges: [at: number, step: 1 | -1][] = [];
  // 模板本身占一份；变换后再做遮罩还要一份与父合成同坐标的画面，作为遮罩源时一样。
  const sources = new Set(layers.flatMap((l) => l.matte ? [l.matte.source] : []));
  const extra = layers.filter((l) => l.type === 'template' && ids.has(l.id) && (l.matte || sources.has(l.id))).map((l) => l.id);
  for (const id of extra.length ? [...ids, ...extra] : ids) {
    let open: [number, number] | null = null;
    for (const [from, to] of spans(id).sort((a, b) => a[0] - b[0])) {
      if (open && from <= open[1]) open[1] = Math.max(open[1], to);
      else {
        if (open) edges.push([open[0], 1], [open[1], -1]);
        open = [from, to];
      }
    }
    if (open) edges.push([open[0], 1], [open[1], -1]);
  }
  // 首尾相接的不算重叠；换算带来的浮点误差按 1e-6 秒让开
  const key = ([at, step]: [number, number]) => (step < 0 ? at - 1e-6 : at);
  return edges.sort((a, b) => (key(a) === key(b) ? a[1] - b[1] : key(a) - key(b)));
}
export const MAX_KEYS = 256;
/** 时间轴标记和图层共用语义色名，主题切换不改文档。 */
export const TAG_COLORS = ['green', 'blue', 'amber', 'violet', 'rose'] as const;
export type TagColor = (typeof TAG_COLORS)[number];
export const MAX_ANIMATION_DURATION = MAX_DURATION_SECONDS;
/** 一段动画最多几个音效 */
export const MAX_SOUNDS = 256;
/** 音轨从 1 开始计数。没设置过轨道的旧工程全部在第一轨。 */
export const MAX_AUDIO_TRACKS = 16;
export const MAX_ANIMATION_MARKERS = 64;

const finite = z.number().refine(Number.isFinite, 'must be a finite number');
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'must be #RRGGBB');
const resourceId = z.string().max(256).refine(isResourceId, 'must be a resource id like minecraft:stone');
/** 图层自己的纹理：原来的贴图 ID → 用户画的那一张（只在这台电脑上，换电脑时用回原来的） */
const textures = z.record(resourceId, z.string().regex(USER_TEXTURE_RE)).refine((r) => Object.keys(r).length <= 64, 'too many textures').optional();
/** 贴图：资源栈里的贴图 ID（minecraft:block/stone、minecraft:gui/sprites/…）、模板包里的 asset:路径，或空（不画） */
const textureRef = z.string().max(256).refine((v) => v === '' || isResourceId(v) || isAssetRef(v), 'must be a texture id, asset:path or empty');
/** 图片图层还可以是用户选的本机图片（file:引用，这次运行签发的；工程保存时记下路径，打开时重新签发） */
const imageRef = z.string().max(256).refine((v) => v === '' || isResourceId(v) || isAssetRef(v) || FILE_REF_RE.test(v), 'must be a texture id, asset:path, file reference or empty');

/** 缓动：预设名、三次贝塞尔控制点，或 hold（保持到下一个关键帧再跳变） */
export const AnimEasingSchema = z.union([z.enum(EASING_NAMES), z.literal('hold'), z.tuple([finite, finite, finite, finite])]);
export type AnimEasing = z.infer<typeof AnimEasingSchema>;

// ---- 参数绑定（第 2 版）----

/** 绑定到参数：{"$param": "title"}。转成模板后这个值就是 manifest 里的参数，用户在属性面板里改 */
export const ParamRefSchema = z.strictObject({ $param: z.string().max(64).regex(PARAM_KEY_RE, 'param key must match ^[a-z][a-zA-Z0-9]*$') });
export type ParamRef = z.infer<typeof ParamRefSchema>;
export const isParamRef = (v: unknown): v is ParamRef => typeof v === 'object' && v !== null && !Array.isArray(v) && typeof (v as { $param?: unknown }).$param === 'string';
const bindable = <T extends z.ZodType>(s: T) => z.union([s, ParamRefSchema]);

/** 关键帧：t 秒时取值 v（可以绑定到数值参数）；ease 是从这个关键帧到下一个的缓动（缺省 linear） */
export const KeyframeSchema = z.strictObject({
  t: finite.min(0).max(MAX_ANIMATION_DURATION),
  v: bindable(finite),
  ease: AnimEasingSchema.optional(),
});
export type Keyframe = z.infer<typeof KeyframeSchema>;

/** 首尾键之外怎么循环：repeat 从头重复；pingpong 来回；accumulate 每一轮接着上一轮的终点走 */
export const LOOP_MODES = ['repeat', 'pingpong', 'accumulate'] as const;
export type LoopMode = (typeof LOOP_MODES)[number];
/** before 管首键之前，after 管末键之后；没写的一侧照旧保持端值 */
export const TrackLoopSchema = z
  .strictObject({ before: z.enum(LOOP_MODES).optional(), after: z.enum(LOOP_MODES).optional() })
  .refine((l) => l.before !== undefined || l.after !== undefined, 'loop needs before or after');
export type TrackLoop = z.infer<typeof TrackLoopSchema>;

/** 一条属性轨：常量（可以绑定到数值参数），或按时间排好序的关键帧（可以在首尾键之外循环） */
export const TrackSchema = z.union([
  finite,
  ParamRefSchema,
  z.strictObject({ keys: z.array(KeyframeSchema).min(1).max(MAX_KEYS), loop: TrackLoopSchema.optional() }).refine((tr) => tr.keys.every((k, i) => i === 0 || k.t > tr.keys[i - 1]!.t), 'keys must be sorted by t without duplicates'),
]);
export type Track = z.infer<typeof TrackSchema>;
export type KeyedTrack = Extract<Track, { keys: unknown }>;
/** 有关键帧的轨道（常量、绑定到参数的常量都不是） */
export const isKeyed = <T extends { keys: readonly unknown[] }>(track: number | ParamRef | T | undefined): track is T => typeof track === 'object' && track !== null && 'keys' in track;

/** 每个图层都有的可动画属性：位置（设计单位，原点在画面中心，+y 向上）、旋转（度）、缩放、不透明度 */
/** progress（第三轮）：沿路径走到哪里（0–1），只在图层有路径时有意义 */
/** facing：移动时朝前进方向转的程度（0–1，缺省 1），只在图层有 face 时有意义 */
/** draw：描边绘制（0–1，缺省 1 是画全）。线从左端画出，矩形、椭圆的描边沿轮廓逆时针画出，填充不受影响 */
/** blur、glow：整组合成和调整层的效果（模糊半径，设计单位 0–512；发光强度 0–8），缺省 0 是关 */
/**
 * 调色与投影（同样只给整组合成和调整层，缺省 0 是关）：brightness 亮度 −1–1，contrast 对比度 −1–1，hue 色相旋转 −180–180 度，
 * saturation 饱和度 −1–1（−1 是灰度），tint 着色强度 0–1（颜色是字段 tintColor），shadow 投影不透明度 0–1（样式是字段 shadowStyle）
 */
/**
 * 三维场景里用的属性：emission 自发光（0–64，缺省 0；结构图层只加在会发光的方块上）；intensity 灯的强度（0–64，缺省 1）；
 * colorMix 灯的颜色从 color 过渡到 colorTo（0–1，缺省 0）
 */
export const LIGHT_PROPS = ['intensity', 'colorMix'] as const;
/**
 * 三维场景的画面处理（字段 look，docs/animation-editor.md 12.7）里能做关键帧的：天空的不透明度、天空和雾换到第二组颜色、太阳光晕的强度（乘在 sunGlow 上）和换色、云量、云的平移、
 * 雾的浓度、对焦的前后偏移（设计单位）、景深糊开的半径、泛光强度、微粒亮度、环境光遮蔽、边缘亮边、盔甲和物品的高光、描边、倒角亮边、光柱、曝光（档）、色温、暗角。只有 look 里开了对应的部分才起作用
 */
export const LOOK_PROPS = ['sky', 'skyMix', 'halo', 'haloMix', 'clouds', 'cloudShift', 'fog', 'focus', 'aperture', 'bloom', 'motes', 'ao', 'edge', 'shine', 'reflect', 'lines', 'bevel', 'shafts', 'exposure', 'warmth', 'vignette'] as const;
/** 骨骼图层的 ik（手脚目标，docs/animation-editor.md 6.23）用的：够到目标的强度、目标点、肘或膝转多少度 */
export const BONE_IK_PROPS = ['ik', 'goalX', 'goalY', 'goalZ', 'pole'] as const;
/** 微粒最多几颗：和引擎的 LOOK_LIMITS.motes 相同，按 1050 Ti 上的耗时定（docs/decisions.md“微粒的形状和数量”） */
export const MAX_MOTES = 20_000;
export const EFFECT_PROPS = ['blur', 'glow', 'brightness', 'contrast', 'hue', 'saturation', 'tint', 'shadow'] as const;
/**
 * 拉伸（docs/animation-editor.md 3.3）：scaleX、scaleY、scaleZ 是图层自己三个方向的倍数，乘在 scale 上。
 * stretch 是挤压拉伸：高乘它，宽和厚除以它的平方根，体积不变；1 是不变，小于 1 压扁
 */
export const STRETCH_PROPS = ['scaleX', 'scaleY', 'scaleZ', 'stretch'] as const;
export const ANIM_PROPS = ['x', 'y', 'z', 'rotX', 'rotY', 'rotZ', 'scale', ...STRETCH_PROPS, 'opacity', 'progress', 'facing', 'draw', ...EFFECT_PROPS, 'emission', ...LIGHT_PROPS, ...LOOK_PROPS, ...ROLE_PROPS, ...BONE_IK_PROPS, 'open', 'crack', 'slack', 'amount'] as const;
export type AnimProp = (typeof ANIM_PROPS)[number];
export const PROP_DEFAULTS: Record<AnimProp, number> = {
  ...ROLE_DEFAULTS,
  x: 0, y: 0, z: 0, rotX: 0, rotY: 0, rotZ: 0, scale: 1, scaleX: 1, scaleY: 1, scaleZ: 1, stretch: 1, opacity: 1, progress: 0, facing: 1, draw: 1,
  blur: 0, glow: 0, brightness: 0, contrast: 0, hue: 0, saturation: 0, tint: 0, shadow: 0,
  ik: 1, goalX: 0, goalY: 0, goalZ: 0, pole: 0,
  // 开合：单独的方块和方块格用，没写时照方块原来的状态
  open: 0,
  // 挖掘的裂纹：0 没有，到 1 是原版的第十级
  crack: 0,
  // 绳子比两头的直线长多少：0 绷直
  slack: 0.1,
  // 雨、雪下得多大：0 停了，1 是写着的滴数
  amount: 1,
  emission: 0, intensity: 1, colorMix: 0,
  sky: 1, skyMix: 0, halo: 1, haloMix: 0, clouds: 0.4, cloudShift: 0, fog: 0.8, focus: 0, aperture: 8, bloom: 0.5, motes: 4, ao: 1, edge: 1, shine: 1, reflect: 1, lines: 1, bevel: 1, shafts: 1, exposure: 0, warmth: 0, vignette: 0,
};

const PropsSchema = z
  .strictObject(Object.fromEntries(ANIM_PROPS.map((p) => [p, TrackSchema.optional()])) as Record<AnimProp, z.ZodOptional<typeof TrackSchema>>)
  .default({});

export const LAYER_ID_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;

// ---- 复制器（第三轮）----

/** 方块排列（同方块擦除、方块坠落模板的“方块排列”参数，docs/decisions.md“方块排列顺序”） */
export const ARRANGEMENT_NAMES = ['random', 'columns', 'rows', 'diagonal', 'checker', 'rings'] as const;
export const REPEAT_MODES = ['grid', 'linear', 'radial'] as const;
export const REPEAT_ORDERS = ['index', 'reverse', 'center', 'random'] as const;
/** 方块的各份共用一组实例；其他图层每一份各画一次，上限低得多（docs/decisions.md“复制器的第三个方向和份数”） */
export const MAX_COPIES = 4096;
export const MAX_DRAWN_COPIES = 256;
export const MAX_GRID_SIDE = 256;
export const copyCount = (r: { mode: string; count: number; cols: number; rows: number; layers: number }): number => (r.mode === 'grid' ? r.cols * r.rows * r.layers : r.count);

/**
 * 复制器：把这个图层复制成一组（网格、一条线、一圈），每一份按序号错开 stagger 秒播放这个图层自己的动画。
 * 随机（抖动、random 顺序、random 方块排列）都来自 ctx.random('repeat:<图层 id 或 randomGroup>:<seed>')，画面只取决于 t（硬性规则 2）。
 * blocks + arrangement 只对方块图层有效：每一份放方块列表里的哪一种，规则同模板的“方块排列”。
 */
export const RepeatSchema = z
  .strictObject({
    mode: z.enum(REPEAT_MODES),
    /** 一条线、一圈的份数 */
    count: z.int().min(1).max(MAX_COPIES).default(8),
    /** 网格的列数（x）、行数（y，第一行在最上面）、层数（z，第一层离镜头最远） */
    cols: z.int().min(1).max(MAX_GRID_SIDE).default(4),
    rows: z.int().min(1).max(MAX_GRID_SIDE).default(3),
    layers: z.int().min(1).max(MAX_GRID_SIDE).default(1),
    /** 网格的格距；一条线时是每一份相对上一份的位移（设计单位） */
    spacing: z.strictObject({ x: finite.min(-4000).max(4000), y: finite.min(-4000).max(4000), z: finite.min(-4000).max(4000).default(0) }).default({ x: 200, y: 200, z: 0 }),
    /** 一圈的半径、展开的角度（度，360 是整圈）、每一份是否朝外转 */
    radius: finite.min(0).max(4000).default(300),
    arc: finite.min(1).max(360).default(360),
    orient: z.boolean().default(true),
    /** 每一份比上一份晚多少秒开始（按 order 排的名次） */
    stagger: finite.min(0).max(5).default(0),
    order: z.enum(REPEAT_ORDERS).default('index'),
    seed: z.int().min(0).max(2 ** 31 - 1).default(1),
    /** 名字相同的几个图层共用同一份随机，第几份就和别的图层的第几份一样；种子用其中排在最前的图层的 */
    randomGroup: z.string().regex(LAYER_ID_RE).optional(),
    /** 每一份的随机偏移的幅度：位置（设计单位）、旋转（度，rot 绕 Z、rotY 绕 Y）、缩放（比例，0.2 是 ±20%） */
    jitter: z.strictObject({ x: finite.min(0).max(4000), y: finite.min(0).max(4000), rot: finite.min(0).max(180), scale: finite.min(0).max(1), z: finite.min(0).max(4000).default(0), rotY: finite.min(0).max(180).default(0) }).optional(),
    blocks: z.array(z.strictObject({ id: resourceId, weight: finite.min(0).max(1000) })).min(1).max(16).optional(),
    arrangement: z.enum(ARRANGEMENT_NAMES).optional(),
  })
  .refine((r) => r.mode !== 'grid' || copyCount(r) <= MAX_COPIES, { message: `a grid may have at most ${MAX_COPIES} copies`, path: ['cols'] });
export type Repeat = z.infer<typeof RepeatSchema>;

/** 图层属性链接只描述数值运算。原轨道留在 props 中，断开链接后恢复。 */
export const PropertyLinkSchema = z.strictObject({
  source: z.string().regex(LAYER_ID_RE),
  prop: z.enum(ANIM_PROPS),
  factor: finite.min(-10000).max(10000).default(1),
  offset: finite.min(-1000000).max(1000000).default(0),
});
export type PropertyLink = z.infer<typeof PropertyLinkSchema>;

const FORMULA_ERRORS: Record<FormulaErrorCode, string> = {
  long: `the formula is longer than ${FORMULA_MAX.chars} characters`,
  complex: `the formula has more than ${FORMULA_MAX.nodes} parts or ${FORMULA_MAX.depth} levels of brackets`,
  empty: 'the formula is empty',
  char: 'this character is not allowed in a formula',
  end: 'the formula ends too early; something is missing at the end',
  syntax: 'unexpected here',
  name: 'unknown name; use t, pi or a name from inputs',
  call: `unknown function; use ${FORMULA_NAMES.join(', ')}`,
  args: 'wrong number of arguments for this function',
  delay: 'the first argument of delay must be a name from inputs',
  zero: 'division by zero',
};
const FormulaInputSchema = z.strictObject({ source: z.string().regex(LAYER_ID_RE), prop: z.enum(ANIM_PROPS) });
/** 用算式代替倍数和偏移。只存文字，求值只认 formula.js 里列出的运算；输入记图层 id，不写在算式里，复制、删除图层时照样跟着改 */
export const FormulaLinkSchema = z
  .strictObject({
    formula: z.string().max(FORMULA_MAX.chars, FORMULA_ERRORS.long),
    inputs: z.record(z.string().refine(isInputName, 'input names are letters and digits, start with a letter and differ from t, pi and the functions'), FormulaInputSchema).default({}),
  })
  .superRefine((l, ctx) => {
    if (Object.keys(l.inputs).length > FORMULA_MAX.inputs) ctx.addIssue({ code: 'custom', path: ['inputs'], message: `a formula has at most ${FORMULA_MAX.inputs} inputs` });
    const parsed = parseFormula(l.formula, Object.keys(l.inputs));
    if (!parsed.ok) ctx.addIssue({ code: 'custom', path: ['formula'], message: `${FORMULA_ERRORS[parsed.code]}${parsed.token && ` ("${parsed.token}")`}, at character ${parsed.at + 1}` });
  });
export type FormulaLink = z.infer<typeof FormulaLinkSchema>;
export type AnyLink = PropertyLink | FormulaLink;

/** 一条链接读哪些图层的哪些属性；是原对象，可以直接改 source */
export const linkSources = (link: AnyLink): { source: string; prop: AnimProp }[] => ('formula' in link ? Object.values(link.inputs) : [link]);

/** 链接一个接一个最多接多长 */
const MAX_LINK_CHAIN = 1000;

const LayerBase = {
  links: z.partialRecord(z.enum(ANIM_PROPS), z.union([PropertyLinkSchema, FormulaLinkSchema])).optional(),
  id: z.string().regex(LAYER_ID_RE, 'id must be lower-case letters, digits and dashes'),
  name: z.string().trim().min(1).max(60),
  /** 图层在 [from, to) 秒内可见；缺省是整段 */
  from: finite.min(0).max(MAX_ANIMATION_DURATION).optional(),
  to: finite.min(0).max(MAX_ANIMATION_DURATION).optional(),
  props: PropsSchema,
  /** 父级图层的 id（第三轮）：这个图层的变换接在父级的变换后面，不透明度乘以父级的，父级不可见时它也不可见 */
  parent: z.string().regex(LAYER_ID_RE).optional(),
  /** 挂在父级的哪个部位上（docs/animation-editor.md 6.27）：父级是玩家、生物时写部位名，是模型时写骨骼名。不写时跟着整个父级走 */
  attach: z.string().min(1).max(256).optional(),
  /** 轨道遮罩取同一合成内另一层的最终透明度。源层不再单独绘制。 */
  matte: z.strictObject({ source: z.string().regex(LAYER_ID_RE), mode: z.enum(['alpha', 'alphaInverted']).default('alpha') }).optional(),
  /** 隐藏：不画（预览和导出都不画） */
  hidden: z.boolean().optional(),
  tagColor: z.enum(TAG_COLORS).optional(),
  /** 独显：有图层独显时只画独显的图层和它们的子图层（预览和导出都是） */
  solo: z.boolean().optional(),
  /** 锁定：界面上不能选中拖动、不能改（画面不受影响） */
  locked: z.boolean().optional(),
  /** 不受镜头影响：运镜时留在画面原位，和镜头不动时一样；对组打开时里面的一起生效（docs/animation-editor.md 6.20） */
  pinned: z.boolean().optional(),
  /** 复制器（第三轮）：组图层不能复制 */
  repeat: RepeatSchema.optional(),
  /** 路径动画（第三轮）：位置沿这条路径走（progress 属性是走到哪里），x、y 是相对路径的偏移 */
  path: PathSchema.optional(),
};

export const LAYER_TYPES = ['block', 'item', 'player', 'entity', 'text', 'rect', 'ellipse', 'line', 'shape', 'image', 'template', 'structure', 'model', 'bone', 'cell', 'light', 'fx', 'group', 'adjust', 'null'] as const;
/** 三维场景里能放的图层（docs/animation-editor.md 12.2）：有厚度的东西、灯，和只传递变换的组、空对象 */
export const SCENE_LAYER_TYPES: readonly LayerType[] = ['block', 'item', 'text', 'player', 'entity', 'structure', 'model', 'bone', 'cell', 'light', 'fx', 'group', 'null'];
/** 骨骼图层起作用的属性：位置（模型像素）、旋转（度）、缩放，都加在原来的姿势上 */
export const BONE_PROPS = ['x', 'y', 'z', 'rotX', 'rotY', 'rotZ', 'scale', ...STRETCH_PROPS] as const;
/** 方块格图层起作用的属性：位置（格）、旋转（度）、缩放、不透明度、开合 */
export const CELL_PROPS = [...BONE_PROPS, 'opacity', 'open', 'crack'] as const;
/** 只有方块图层和方块格图层有的属性 */
export const BLOCK_PROPS = ['open', 'crack'] as const;
/** 一个结构最多单独动几格（引擎的 MovableCellsSchema 是同一个数） */
export const MAX_CELLS = 256;
/** 只改父级里的一部分、自己不画也不占地方的图层：模型的骨骼、结构的方块格。它们跟着父级一起删，不能当父级、目标、遮罩 */
export const isPartLayer = (type: string): type is 'bone' | 'cell' => type === 'bone' || type === 'cell';
const NOT_TARGETS: ReadonlySet<string> = new Set(['adjust', 'bone', 'cell']);
/** 模型图层的动作怎么循环：file 照 .bbmodel 里的设置 */
export const MODEL_LAYER_LOOPS = ['file', 'once', 'loop', 'hold'] as const;
export const LIGHT_KINDS = ['ambient', 'directional', 'point', 'spot', 'area'] as const;
export type LightKind = (typeof LIGHT_KINDS)[number];
/** 有位置的灯：可以拖、可以走路径 */
export const placedLight = (kind: LightKind): boolean => kind === 'point' || kind === 'spot' || kind === 'area';
/** 聚光灯、面光自己的字段没写时的值（字段缺省不写进文档，旧文档读写不变） */
export const LIGHT_DEFAULTS = Object.freeze({ angle: 45, softness: 0.3, width: 400, height: 400 });
/** 一个三维场景里每种灯最多几个（同引擎的上限） */
export const MAX_SCENE_LIGHTS: Readonly<Record<(typeof LIGHT_KINDS)[number], number>> = { ambient: 8, directional: 4, point: 16, spot: 16, area: 4 };
/** 点光源和聚光灯合计 */
export const MAX_SCENE_LAMPS = 16;
/** 一个三维场景里投影子的灯最多几盏。只有平行光有限制：点光源和聚光灯同一刻由引擎取离镜头最近的 4 盏，面光取 2 盏 */
export const MAX_SHADOW_LIGHTS = { directional: 1, point: MAX_SCENE_LIGHTS.point, spot: MAX_SCENE_LIGHTS.spot, area: MAX_SCENE_LIGHTS.area } as const;

// ---- 形状的填充、描边，和混合方式（第三轮）----

/** 渐变填充：linear 沿 angle（度，0 是从左到右、90 是从下到上）由 from 过渡到 to；radial 从中心的 from 到边缘的 to */
export const GradientSchema = z.strictObject({ type: z.enum(['linear', 'radial']), from: hex, to: hex, angle: finite.min(-360).max(360).default(90) });
export type Gradient = z.infer<typeof GradientSchema>;
/** 描边：画在形状里面（不改变外框），width 是设计单位 */
export const StrokeSchema = z.strictObject({ color: hex, width: finite.min(0.5).max(400) });
/** 混合方式：在线性、预乘 alpha 的画面上算（docs/animation-editor.md 4.6）。方块和组没有 */
export const BLEND_MODES = ['normal', 'add', 'multiply', 'screen', 'overlay', 'softLight', 'difference'] as const;
const blend = z.enum(BLEND_MODES).optional();
/** 图片和形状的局部遮罩。大小、偏移按本层宽高的百分比给，随图层尺寸变化。 */
const mask = z.strictObject({
  shape: z.enum(['rect', 'ellipse']),
  width: finite.min(1).max(400).default(80),
  height: finite.min(1).max(400).default(80),
  x: finite.min(-200).max(200).default(0),
  y: finite.min(-200).max(200).default(0),
  feather: finite.min(0).max(100).default(0),
  invert: z.boolean().default(false),
}).optional();
const shapeFill = { mask, color: bindable(hex).default('#3CB7F4'), gradient: GradientSchema.optional(), stroke: StrokeSchema.optional() };
/** 投影的样式：distance 设计单位，angle 度（光从这个方向来，投影落在反方向；135 是左上来光、投影在右下），radius 模糊半径 */
export const ShadowStyleSchema = z.strictObject({
  color: hex.default('#000000'),
  distance: finite.min(0).max(1000).default(16),
  angle: finite.min(-360).max(360).default(135),
  radius: finite.min(0).max(512).default(12),
});
export type ShadowStyle = z.infer<typeof ShadowStyleSchema>;

/**
 * 三维场景的画面处理（第 3 版）：写了哪一部分就开哪一部分，都不写时只有曝光、色温、暗角。带 To 的是第二组颜色，按 skyMix 属性过渡。
 * 太阳的方向和颜色跟着场景里投影子的平行光（没有时是第一盏平行光）。长度是设计单位
 */
export const SceneLookSchema = z.strictObject({
  sky: z.strictObject({
    top: hex.default('#78A7FF'),
    horizon: hex.default('#C0D8FF'),
    ground: hex.default('#8A9AA8'),
    topTo: hex.optional(),
    horizonTo: hex.optional(),
    groundTo: hex.optional(),
    /** 太阳盘的半径（度，0 是不画）、周围的光晕 */
    sunSize: finite.min(0).max(45).default(1.5),
    sunGlow: finite.min(0).max(4).default(0.6),
    /** 太阳那一侧换成的颜色；不写时只有光晕。glowSize 是范围，curve 越大地平线的颜色伸得越高 */
    glowColor: hex.optional(),
    /** haloMix 属性从 glowColor 过渡到它 */
    glowColorTo: hex.optional(),
    glowSize: finite.min(0).max(1).default(0.5),
    curve: finite.min(0.1).max(4).default(0.55),
    /** soft 是拉长的薄云，blocky 是方块云；cloudSpeed 是每秒飘多少（0.01 是慢慢飘） */
    cloudStyle: z.enum(['soft', 'blocky']).default('soft'),
    cloudColor: hex.default('#FFFFFF'),
    cloudSpeed: finite.min(-2).max(2).default(0.01),
  }).optional(),
  fog: z.strictObject({
    /** 不写时跟着天空的地平线和太阳走 */
    color: hex.optional(),
    colorTo: hex.optional(),
    near: finite.min(0).max(100_000).default(600),
    far: finite.min(1).max(1_000_000).default(8000),
    /** 高出 base 每 height 淡到约三分之一；0 是不分高低 */
    height: finite.min(0).max(100_000).default(0),
    base: finite.min(-100_000).max(100_000).default(0),
    scatter: finite.min(0).max(4).default(0.4),
    /** 近、中、远三层，写了就不看 color、colorTo。近、中两层的 distance 从 near 算起，远的一层在 far；amount 再乘 fog 属性 */
    layers: z.strictObject({
      near: z.strictObject({ color: hex.default('#7FB8B0'), distance: finite.min(0).max(1_000_000).default(1500), amount: finite.min(0).max(1).default(0.2) }).prefault({}),
      mid: z.strictObject({ color: hex.default('#9ED3CB'), distance: finite.min(0).max(1_000_000).default(3700), amount: finite.min(0).max(1).default(0.55) }).prefault({}),
      far: z.strictObject({ color: hex.default('#C4EAE4'), amount: finite.min(0).max(1).default(1) }).prefault({}),
    }).optional(),
  }).optional(),
  /** 景深：对焦在 target 图层的原点上，不写时对焦在场景的原点；再加上 focus 属性的偏移 */
  focus: z.strictObject({ target: z.string().regex(LAYER_ID_RE).optional() }).optional(),
  bloom: z.strictObject({ threshold: finite.min(0).max(64).default(1), radius: finite.min(0).max(1).default(0.6) }).optional(),
  motes: z.strictObject({
    count: z.int().min(1).max(MAX_MOTES).default(200),
    size: finite.min(0.1).max(200).default(3),
    spread: finite.min(10).max(100_000).default(2000),
    color: hex.default('#FFE2B0'),
    /** 每秒飘多远 */
    drift: z.strictObject({ x: finite.min(-10_000).max(10_000), y: finite.min(-10_000).max(10_000), z: finite.min(-10_000).max(10_000) }).default({ x: 12, y: 8, z: 0 }),
    seed: z.int().min(0).max(2 ** 31 - 1).default(1),
    shape: z.enum(['round', 'square']).default('round'),
    /** 沿运动方向拖长：长度是这么多秒里飘过的路，0 是不拖 */
    stretch: finite.min(0).max(2).default(0),
    /** 离镜头比这近的逐渐淡掉，0 是不淡 */
    near: finite.min(0).max(100_000).default(0),
  }).optional(),
  /** 净面：方块和结构的贴图压掉碎噪点、只留大色块。amount 是方块压掉多少，skin 是人物皮肤压掉多少；装载时算好，不能打关键帧 */
  clean: z.strictObject({ amount: finite.min(0).max(1).default(1), skin: finite.min(0).max(1).default(1) }).optional(),
  /** 环境光遮蔽：radius 是多远以内的东西算挡住；边缘亮边：width 是亮边的宽度；高光：盔甲、金属和附魔物品 */
  ao: z.strictObject({ radius: finite.min(1).max(10_000).default(60) }).optional(),
  edge: z.strictObject({ width: finite.min(0.1).max(200).default(3) }).optional(),
  shine: z.strictObject({}).optional(),
  /** 倒角亮边：方块凸出来的棱接住光的一条细亮边，width 是一侧的宽度 */
  bevel: z.strictObject({ width: finite.min(0.1).max(200).default(2) }).optional(),
  /** 光柱：投影子的平行光和聚光灯在空气里看得见。distance 是走多远散掉大半，forward 越大朝着光看时越亮 */
  shafts: z.strictObject({ distance: finite.min(10).max(1_000_000).default(2000), forward: finite.min(0).max(0.9).default(0.4) }).optional(),
  /**
   * 倒影：ground 让 height 这个高度上已有的地面反光，water 在这个高度铺一片望不到边的水。镜头要在它上面。
   * 粗糙和波纹不写时按种类取（REFLECT_DEFAULTS）；color 是水的颜色，clarity 是看得见多深
   */
  reflect: z.strictObject({
    kind: z.enum(['ground', 'water']).default('ground'),
    height: finite.min(-100_000).max(100_000).default(0),
    roughness: finite.min(0).max(1).optional(),
    ripple: finite.min(0).max(1).optional(),
    rippleSize: finite.min(1).max(100_000).default(200),
    rippleSpeed: finite.min(-20).max(20).default(1),
    color: hex.default('#3F76E4'),
    clarity: finite.min(1).max(100_000).default(300),
  }).optional(),
  /** 描边线稿：轮廓、折边、材质交界。width 是线宽（设计单位）；夹角大过 angle 度才算折边；离镜头比 fade 远的线逐渐变细，0 是不变细 */
  lines: z.strictObject({
    width: finite.min(0.1).max(64).default(2),
    color: hex.default('#000000'),
    angle: finite.min(1).max(180).default(40),
    silhouette: z.boolean().default(true),
    crease: z.boolean().default(true),
    material: z.boolean().default(true),
    fade: finite.min(0).max(1_000_000).default(4000),
  }).optional(),
  /** soft 压住过亮的高光，clip 直接截断 */
  tone: z.enum(['soft', 'clip']).default('soft'),
});
export type SceneLook = z.infer<typeof SceneLookSchema>;
/** 和引擎的同名常量相同（T-ANIM-3D-R1 核对） */
export const REFLECT_DEFAULTS = Object.freeze({ ground: Object.freeze({ roughness: 0.15, ripple: 0 }), water: Object.freeze({ roughness: 0, ripple: 0.3 }) });

/** 手脚的目标：给了 target 时目标点从那个图层的原点算起、跟着它走；不给时和这个角色自己的 X、Y、Z 在同一个坐标里 */
const LimbAimSchema = z.strictObject({ target: z.string().regex(LAYER_ID_RE).optional() });

/**
 * 移动时朝前进方向转身（docs/animation-editor.md 6.21.1）：按 x、z 和路径的位移算，转角加在 rotY 上，停下时保持最后的朝向。
 * smooth 是一次转弯摊在多少秒里，lead 是提前多少秒转。程度是属性 facing
 */
const face = z.strictObject({ smooth: finite.min(0).max(5).default(0.35), lead: finite.min(0).max(2).default(0) }).optional();

const ClipKeysSchema = z
  .array(z.strictObject({ t: finite.min(0).max(MAX_ANIMATION_DURATION), v: finite, ease: AnimEasingSchema.optional() }))
  .min(1)
  .max(MAX_KEYS)
  .refine((keys) => keys.every((k, i) => i === 0 || k.t > keys[i - 1]!.t), 'keys must be sorted by t without duplicates');

/** 整体位移按格存，z 是正面，x 是角色自己的左边。 */
export const CLIP_ROOT_PROPS = ['x', 'y', 'z', 'rotX', 'rotY', 'rotZ'] as const;
const ClipTracksSchema = z.partialRecord(z.enum([...CLIP_ROOT_PROPS, ...POSE_PROPS, ...FACE_PROPS]), ClipKeysSchema);
/** 左右脚着地时长、右脚的着地时刻，都是原速单轮时长的比例。 */
const MotionContactsSchema = z.strictObject({ left: finite.positive().lt(1), right: finite.positive().lt(1), offset: finite.min(0).lt(1) });
/** 片段实例始终保留原速、未镜像的一轮。source 只是内置动作的提示，不参与求值。 */
export const MOTION_PARTS = ['root', ...JOINTS, 'grip', 'stride', 'face'] as const;
export const MAX_MOTION_CLIPS = 64;
export const MotionSettingsSchema = z.strictObject({
  name: z.string().trim().min(1).max(60),
  at: finite.min(0).max(MAX_ANIMATION_DURATION),
  speed: finite.min(0.1).max(10).default(1),
  repeat: z.int().min(1).max(100).default(1),
  mirror: z.boolean().default(false),
  inPlace: z.boolean().default(false),
  fadeIn: finite.min(0).max(10).default(0.15),
  hold: finite.min(0).max(MAX_ANIMATION_DURATION).default(0),
  fadeOut: finite.min(0).max(10).default(0.2),
  mode: z.enum(['replace', 'add']).default('replace'),
  weight: finite.min(0).max(1).default(1),
  mask: z.array(z.enum(MOTION_PARTS)).min(1).max(MOTION_PARTS.length).refine((parts) => new Set(parts).size === parts.length, 'duplicate motion part').optional(),
  off: z.boolean().optional(),
});
export const MotionClipSchema = MotionSettingsSchema.extend({
  id: z.string().regex(LAYER_ID_RE),
  source: z.string().regex(LAYER_ID_RE).optional(),
  rig: z.enum(['human', 'animal', 'generic']).default('generic'),
  contacts: MotionContactsSchema.optional(),
  length: finite.positive().max(MAX_ANIMATION_DURATION),
  tracks: ClipTracksSchema,
  keep: z.array(z.enum(CLIP_ROOT_PROPS)).max(CLIP_ROOT_PROPS.length).default([]),
  /** 放置时的朝向和按目标体型换算的倍率。图层尺寸仍由参数决定。 */
  yaw: finite.default(0),
  scale: finite.default(1),
}).refine((clip) => {
  const tracks = Object.values(clip.tracks);
  return tracks.length > 0 && tracks.every((keys) => keys.length > 0 && keys[keys.length - 1]!.t <= clip.length + 1e-6);
}, 'motion keys must fit one cycle').refine((clip) => {
  if (!clip.mask) return true;
  const parts = new Set(Object.keys(clip.tracks).map((p) => motionPartOf(clip.mirror ? motionMirrorName(p) : p)));
  return clip.mask.every((p) => parts.has(p));
}, 'a motion mask must refer to parts of the clip');
export type MotionClip = z.infer<typeof MotionClipSchema>;
export type MotionPart = (typeof MOTION_PARTS)[number];
export const MotionListSchema = z.array(MotionClipSchema).min(1).max(MAX_MOTION_CLIPS).refine((list) => new Set(list.map((o) => o.id)).size === list.length, 'duplicate motion id');

/**
 * 动作叠加层（docs/animation-editor.md 6.22.2）：叠在角色原来动作上的一段关节关键帧，t 从 0 起，从 at 开始。强度是属性 overlay1–overlay4（slot 对应哪一条）。
 * parts 是只影响哪些部位，不写是片段里有的全部。先写的先叠
 */
export const OVERLAY_POSE = [...ROTATIONS, ...BENDS] as const;
const OverlaySchema = z.strictObject({
  slot: z.int().min(1).max(OVERLAY_SLOTS),
  name: z.string().trim().min(1).max(60),
  at: finite.min(0).max(MAX_ANIMATION_DURATION),
  // 旧工程已展开，length 是整段。新工程只存一轮，按采样时刻折回，重复次数不占关键帧预算。
  length: finite.positive().max(MAX_ANIMATION_DURATION),
  repeat: z.int().min(1).max(100).optional(),
  speed: finite.min(0.1).max(10).optional(),
  mode: z.enum(['replace', 'add']).default('replace'),
  parts: z.array(z.enum(JOINTS)).min(1).max(JOINTS.length).optional(),
  off: z.boolean().optional(),
  tracks: z.partialRecord(z.enum(OVERLAY_POSE), ClipKeysSchema),
});
export type Overlay = z.infer<typeof OverlaySchema>;
export type OverlayTracks = Overlay['tracks'];

/** 角色图层复用 template-sdk 的公开资源句柄，文档只保存可校验的描述。 */
const armorPiece = (materials: readonly string[]) => {
  const material = z.enum(materials);
  return z.union([material, z.strictObject({ material, color: hex.optional(), enchanted: z.boolean().optional() })]);
};
/**
 * 延迟跟随（docs/animation-editor.md 6.30）：部件或骨骼的末端晚一点才跟上，头发、尾巴、挂件就会晃。只由时间算，不累积。
 * amount 幅度；lag 大约晚多少秒；bounce 0 不回弹、1 来回荡很久；hang 往正下方垂的程度（挂件用 1）；limit 最多偏多少度
 */
export const SwaySchema = z.strictObject({
  amount: finite.min(0).max(3).default(1),
  lag: finite.min(0.02).max(1).default(0.15),
  bounce: finite.min(0).max(1).default(0.5),
  hang: finite.min(0).max(1).default(0),
  limit: finite.min(1).max(120).default(60),
});
export type Sway = z.infer<typeof SwaySchema>;

/** 接触求解记录。只给编辑器判断哪些结果该重算、哪些键已经被人改过。 */
export const CONTACT_PROPS = ['y', 'rightFootGoalX', 'rightFootGoalY', 'rightFootGoalZ', 'leftFootGoalX', 'leftFootGoalY', 'leftFootGoalZ', 'rightFootIk', 'leftFootIk'] as const;
const contactHash = z.string().regex(/^[a-z0-9]{1,14}$/);
const contactTime = finite.min(0).max(MAX_ANIMATION_DURATION);
const contactEvent = z.tuple([z.string().regex(LAYER_ID_RE), contactTime, contactHash]);
const ContactBakeSchema = z.strictObject({
  spans: z.array(z.strictObject({
    from: contactTime, to: contactTime, kind: z.enum(['feet', 'markers', 'sounds']), input: contactHash,
  }).refine((s) => s.to > s.from)).max(128),
  // -1 表示常量，非负数是关键帧时刻。
  tracks: z.partialRecord(z.enum(CONTACT_PROPS), z.array(z.tuple([z.union([z.literal(-1), contactTime]), contactHash])).max(MAX_KEYS)),
  baseY: z.union([finite, z.strictObject({ keys: ClipKeysSchema })]).optional(),
  sounds: z.array(contactEvent).max(MAX_SOUNDS).optional(),
  /** 指定音效的引用仍只留在普通声音事件里。 */
  override: z.boolean().optional(),
  markers: z.array(contactEvent).max(MAX_ANIMATION_MARKERS).optional(),
});
export type ContactBake = z.infer<typeof ContactBakeSchema>;

const roleFields = {
  ...LayerBase, blend, face,
  size: bindable(finite.min(1).max(4000)).default(200),
  action: z.enum(ACTIONS).default('idle'),
  speed: finite.min(0).max(4).default(1),
  armor: z.strictObject({
    head: z.union([armorPiece([...ARMOR, 'turtle_scute']), HeadItemSchema]).optional(),
    chest: armorPiece([...ARMOR, 'elytra']).optional(),
    legs: armorPiece(ARMOR).optional(), feet: armorPiece(ARMOR).optional(),
  }).optional(),
  items: HeldItemsSchema.optional(),
  /** 生物本体、盔甲、手里和头上东西的纹理（玩家的皮肤用 skin） */
  textures,
  /** 手脚够到目标（docs/animation-editor.md 6.23）：写了哪只就用它的 Ik、GoalX… 属性。settle：脚够不着时身体往下沉 */
  ik: z.strictObject({ rightHand: LimbAimSchema.optional(), leftHand: LimbAimSchema.optional(), rightFoot: LimbAimSchema.optional(), leftFoot: LimbAimSchema.optional(), settle: z.boolean().optional() }).optional(),
  contacts: ContactBakeSchema.optional(),
  /**
   * 头看向目标（docs/animation-editor.md 6.28）：强度和目标点是 gaze、gazeX… 属性。limit 头最多转多少度；body 身体分担多少（0–1）；
   * delay 目标动了以后头大约晚多少秒跟上
   */
  gaze: LimbAimSchema.extend({ limit: finite.min(0).max(180).default(75), body: finite.min(0).max(1).default(0.2), delay: finite.min(0).max(2).default(0.15) }).optional(),
  /** 往哪边倒（6.31）：角色自己的左右前后，不写是右边，和游戏一样；倒多少是属性 fall */
  fallTo: z.enum(FALLS).optional(),
  /** 哪些部件晚一点跟上（6.30） */
  sway: z.partialRecord(z.enum(JOINTS), SwaySchema).optional(),
  motionClips: MotionListSchema.optional(),
  overlays: z.array(OverlaySchema).min(1).max(OVERLAY_SLOTS).refine((list) => new Set(list.map((o) => o.slot)).size === list.length, 'each overlay needs its own slot').optional(),
};

/** 脸上的一块：[x, y, 宽, 高]，左上角 (0, 0)，一共 8 × 8 */
const FaceRectSchema = z.tuple([z.int().min(0).max(7), z.int().min(0).max(7), z.int().min(1).max(8), z.int().min(1).max(8)])
  .refine(([x, y, w, h]) => x + w <= 8 && y + h <= 8, 'the rectangle must stay inside the 8 x 8 face');
const FaceSchema = z.strictObject({
  rightEye: FaceRectSchema.optional(), leftEye: FaceRectSchema.optional(), mouth: FaceRectSchema.optional(),
  /** false：不画眉毛 */
  brows: z.boolean().optional(),
  /** 画在头的外套层前面 */
  over: z.boolean().optional(),
  /** 不写的从皮肤上取 */
  colors: z.strictObject({ iris: hex.optional(), white: hex.optional(), lid: hex.optional(), brow: hex.optional(), mouth: hex.optional() }).optional(),
  /** 自动眨眼：平均几秒一次；不写不眨。seed 不写时按图层 ID 来，几个角色不会一起眨 */
  blink: z.strictObject({ every: finite.min(0.5).max(60).default(3.5), seed: z.int().min(0).max(2 ** 31 - 1).optional() }).optional(),
});

/** 口型重算时只替换上一次原样写入的键。基准和 props 同用图层的局部时刻，不参与求值。 */
const lipKeys = (min: number) => z.array(z.strictObject({ t: finite.min(0).max(MAX_ANIMATION_DURATION), v: finite.min(min).max(1) }))
  .max(MAX_KEYS).refine((keys) => keys.every((k, i) => !i || k.t > keys[i - 1]!.t), 'lip keys must be strictly ordered');
const LipSyncSchema = z.strictObject({ mouthOpen: lipKeys(0), mouthWide: lipKeys(-1) });
const DialogueSchema = z.strictObject({
  speaker: z.string().regex(LAYER_ID_RE).optional(),
  voice: z.string().trim().min(1).max(60).optional(),
  /** 可选的人工口型提示。m 包含闭唇的 b 和 p。 */
  hint: z.enum(['a', 'i', 'o', 'u', 'm']).optional(),
});

/** 整组合成和调整层的效果字段：发光半径、着色颜色、投影样式 */
const effectFields = {
  /** 发光的模糊半径（设计单位），缺省 24 */
  glowRadius: finite.min(0).max(512).optional(),
  /** 着色把画面按亮度映射到这个颜色，缺省白色（即灰度） */
  tintColor: hex.optional(),
  shadowStyle: ShadowStyleSchema.optional(),
};
export type LayerType = (typeof LAYER_TYPES)[number];

/** 透视镜头的 z 是相对初始相机的位移。全片镜头的关键帧用主合成时钟，场景自己的镜头用场景这一层的时钟。 */
const cameraOffset = finite.min(-100000).max(100000).default(0);
const cameraAngle = finite.min(-3600).max(3600).default(0);
const CameraPoseSchema = z.strictObject({
  x: cameraOffset, y: cameraOffset, z: cameraOffset,
  pitch: cameraAngle, yaw: cameraAngle, roll: cameraAngle, orbit: cameraAngle,
  fov: finite.min(5).max(120),
  /** 看向目标的程度：1 对准目标，0 只用自己的俯仰和偏航；没有目标时不起作用 */
  aim: finite.min(0).max(1).optional(),
  /** 慢漂移的强度：1 是镜头轨设定的幅度，0 不漂；镜头轨没有漂移时不起作用 */
  drift: finite.min(0).max(1).optional(),
});
/**
 * 慢速手持漂移：位置和角度都缓慢游走，是时间和种子的纯函数。时刻用镜头关键帧的时钟；
 * 不写 from / to 时一直漂，fadeIn 从 from（没写是 0）算起，fadeOut 到 to 为止
 */
export const CameraDriftSchema = z.strictObject({
  /** 位置最多偏多少（设计单位，沿镜头的左右和上下；前后是六成） */
  amount: finite.min(0).max(500).default(8),
  /** 俯仰和偏航最多偏多少度；滚转是一半 */
  angle: finite.min(0).max(45).default(0.6),
  /** 快慢（赫兹） */
  speed: finite.min(0.05).max(2).default(0.3),
  seed: z.int().min(0).max(2 ** 31 - 1).default(1),
  from: finite.min(0).max(MAX_ANIMATION_DURATION).optional(),
  to: finite.min(0).max(MAX_ANIMATION_DURATION).optional(),
  fadeIn: finite.min(0).max(MAX_ANIMATION_DURATION).default(0),
  fadeOut: finite.min(0).max(MAX_ANIMATION_DURATION).default(0),
})
  .refine((d) => d.to === undefined || d.to > (d.from ?? 0), { path: ['to'], message: 'must be later than from' })
  .refine((d) => d.fadeOut === 0 || d.to !== undefined, { path: ['fadeOut'], message: 'needs to, the time the drift ends' });
export type CameraDrift = z.infer<typeof CameraDriftSchema>;
export const CAMERA_CURVES = ['linear', 'smooth', 'hermite'] as const;
const CameraKeySchema = CameraPoseSchema.extend({ t: finite.min(0).max(MAX_ANIMATION_DURATION) });
const PerspectiveSchema = z.strictObject({
  type: z.literal('perspective'), fov: finite.min(5).max(120),
  motion: z.strictObject({
    keys: z.array(CameraKeySchema).min(1).max(MAX_KEYS).refine((keys) => keys.every((k, i) => !i || k.t > keys[i - 1]!.t), 'camera keys must be strictly ordered'),
    curve: z.enum(CAMERA_CURVES).default('linear'),
    target: z.string().regex(LAYER_ID_RE).optional(),
    /** 看向目标原点旁边的一点（设计单位，世界方向）：角色的原点在身体中间，看脸就往上挪 */
    targetOffset: z.strictObject({ x: cameraOffset.default(0), y: cameraOffset.default(0), z: cameraOffset.default(0) }).optional(),
    /** 跟着目标走：关键帧里的位置从目标算起，不从舞台原点算起 */
    follow: z.boolean().optional(),
    shake: finite.min(0).max(200).default(0),
    drift: CameraDriftSchema.optional(),
  }).optional(),
});

/** 场景已有的 camera 始终是 main。机位的键跟着场景，切点固定在主时间轴，第一段从零开始。 */
export const MAX_SHOT_CAMERAS = 16;
export const MAIN_CAMERA = 'main';
const shotName = z.string().trim().min(1).max(60);
export const ShotBoardSchema = z.strictObject({
  main: shotName,
  cameras: z.array(z.strictObject({ id: z.string().regex(LAYER_ID_RE), name: shotName, camera: PerspectiveSchema })).min(1).max(MAX_SHOT_CAMERAS - 1),
  cuts: z.array(z.strictObject({ t: finite.min(0).max(MAX_ANIMATION_DURATION), camera: z.string().regex(LAYER_ID_RE) })).min(1).max(MAX_KEYS),
}).superRefine(({ cameras, cuts }, ctx) => {
  const ids = new Set([MAIN_CAMERA]);
  cameras.forEach(({ id }, i) => {
    if (ids.has(id)) ctx.addIssue({ code: 'custom', path: ['cameras', i, 'id'], message: 'duplicate camera id' });
    ids.add(id);
  });
  cuts.forEach(({ t, camera }, i) => {
    if (i === 0 ? t !== 0 : t <= cuts[i - 1]!.t) ctx.addIssue({ code: 'custom', path: ['cuts', i, 't'], message: 'cuts must start at zero and be strictly ordered' });
    if (!ids.has(camera)) ctx.addIssue({ code: 'custom', path: ['cuts', i, 'camera'], message: 'unknown camera' });
  });
});
export type ShotBoard = z.infer<typeof ShotBoardSchema>;

/**
 * 碎裂（docs/animation-editor.md 第 14 节）：图层在 at 碎成小块飞开。轨迹是时间的闭式，随机来自 ctx.random('shatter:<id>:<seed>')。
 * 长度是设计单位，时间是秒，角度是度
 */
export const ShatterSchema = z.strictObject({
  /** 图层入点之后多少秒碎开 */
  at: finite.min(0).max(MAX_ANIMATION_DURATION).default(1),
  /** 沿最长的一边切几块；总数超过 1000 时自动少切。模型按盒子裂开，盒子大过一块的再切。结构不用（一个方块一块） */
  pieces: z.int().min(1).max(30).default(4),
  /** 往外飞的初速度；往上抛的初速度 */
  speed: finite.min(0).max(20_000).default(500),
  lift: finite.min(0).max(20_000).default(400),
  gravity: finite.min(0).max(20_000).default(1800),
  /** 每秒最多转多少度。结构不用 */
  spin: finite.min(0).max(3600).default(360),
  /** 地面在所在合成里的高度（y）；不写时一直往下掉 */
  ground: finite.min(-100_000).max(100_000).optional(),
  /** 落地弹起来时剩下几成速度，0 是不弹 */
  bounce: finite.min(0).max(0.9).default(0.3),
  /** 碎开以后多久消失；不写时一直在 */
  life: finite.min(0.1).max(MAX_ANIMATION_DURATION).optional(),
  seed: z.int().min(0).max(2 ** 31 - 1).default(1),
});
export type Shatter = z.infer<typeof ShatterSchema>;

// 内容字段都可以绑定到参数（第 2 版）：方块、物品、文字、颜色、字体、大小
export const LayerSchema = z.discriminatedUnion('type', [
  /** 模板层按入点和出点等比播放，在自己的合成中更新，只引用模板库里已经安装的版本。 */
  z.strictObject({
    ...LayerBase, type: z.literal('template'), ...TemplateLayerFields, blend,
    params: z.record(TemplateParamKeySchema, bindable(TemplateParamValueSchema)).refine((x) => Object.keys(x).length <= 128).default({}),
  }),
  /** 方块：边长 size 设计单位的立方体。color 乘在贴图上（物品也一样），不写是原样。state 是方块状态（{ "facing": "north" }，校验同结构的调色板），不写时用默认状态 */
  z.strictObject({ ...LayerBase, type: z.literal('block'), block: bindable(resourceId), state: BlockStatePropsSchema.optional(), color: bindable(hex).optional(), textures, size: bindable(finite.min(1).max(4000)).default(160), shatter: ShatterSchema.optional() }),
  /** 物品：高 size 设计单位。mode：dropped 是掉在地上的（慢慢转、上下浮，amount 多了叠成几份），thrown 是扔出去的（总是正对镜头） */
  z.strictObject({
    ...LayerBase, type: z.literal('item'), item: bindable(resourceId), color: bindable(hex).optional(), textures, size: bindable(finite.min(1).max(4000)).default(200), blend, shatter: ShatterSchema.optional(),
    mode: z.enum(['dropped', 'thrown']).optional(), amount: z.int().min(1).max(64).optional(),
  }),
  z.strictObject({
    ...roleFields, type: z.literal('player'),
    skin: bindable(SkinValueSchema).default({ source: 'default', model: 'wide' }),
    crouch: z.boolean().default(false),
    elytraSpread: finite.min(0).max(1).default(0),
    /** 表情（docs/animation-editor.md 6.29）：五官在皮肤的哪里、什么颜色；动的是 eyeX、mouthOpen… 属性 */
    expression: FaceSchema.optional(),
    lipSync: LipSyncSchema.optional(),
    /** 披风（6.30）：贴图是披风的格式或任何一张图，不写时是 color 的纯色；怎么飘自动算，amount 是幅度 */
    cape: z.strictObject({ texture: imageRef.default(''), color: hex.default('#A12722'), amount: finite.min(0).max(3).default(1) }).optional(),
  }),
  z.strictObject({
    ...roleFields, type: z.literal('entity'), entity: z.enum(CREATURES),
    variant: z.string().max(32).optional(), baby: z.boolean().default(false), color: hex.optional(),
    /** 每种生物有哪些，见 shared/animation/creatures.ts */
    controls: z.strictObject({
      ...Object.fromEntries(FLAGS.map((k) => [k, z.boolean().optional()])) as Record<typeof FLAGS[number], z.ZodOptional<z.ZodBoolean>>,
      ...Object.fromEntries([...PICKS, 'pose' as const].map((k) => [k, z.int().min(0).max(31).optional()])) as Record<typeof PICKS[number] | 'pose', z.ZodOptional<z.ZodInt>>,
    }).optional(),
  }).superRefine((l, ctx) => {
    const issue = (key: string) => ctx.addIssue({ code: 'custom', path: [key], message: `unsupported ${key} for ${l.entity}` });
    const rig = ROLES[l.entity];
    if (l.variant !== undefined && !hasVariant(l.entity, l.variant)) issue('variant');
    if (l.baby && !rig.baby) issue('baby');
    if ((l.action === 'walk' || l.action === 'run') && !rig.gait) issue('action');
    if (l.color && (l.entity !== 'minecraft:sheep' || !isWoolColor(l.color))) issue('color');
    for (const [key, value] of Object.entries(l.controls ?? {})) if (value !== undefined && !allowsControl(l, key, value)) issue(key);
    if (l.items && !rig.hands && (!rig.mouth || l.items.offHand)) issue('items');
    if (l.armor && (!allowsArmor(l.entity, l.armor) || l.armor.chest === 'elytra' || (typeof l.armor.chest === 'object' && l.armor.chest.material === 'elytra'))) issue('armor');
  }),
  /** 文字：size 是一个字体像素对应多少设计单位；font 是 font 参数的值（字体族与样式），不给时用 minecraft:default */
  z.strictObject({
    ...LayerBase,
    type: z.literal('text'),
    text: bindable(z.string().min(1).max(500)),
    /** 字幕沿用文字、可见区间和样式，单独记说话人和口型提示。 */
    dialogue: DialogueSchema.optional(),
    size: bindable(finite.min(0.5).max(100)).default(8),
    color: bindable(hex).default('#FFFFFF'),
    shadow: z.boolean().default(true),
    /** 文字描边的颜色（封面，docs/cover-maker.md 4）：引擎的 TextOptions.outline，一个字体像素宽、8 个方向 */
    outline: hex.optional(),
    /** 描边的宽度（字体像素，0.25–16）：给了就是连续、圆滑的粗描边（引擎的 TextOptions.outlineWidth），不给是原版式的一像素八方向描边 */
    outlineWidth: finite.min(0.25).max(16).optional(),
    titleStyle: TitleStyleSchema.optional(),
    align: z.enum(['left', 'center', 'right']).default('center'),
    /** 三维场景里的厚度（字体像素，0 是一片平面，不写是 1）；场景外不起作用 */
    depth: finite.min(0).max(64).optional(),
    font: bindable(FontDefaultSchema).optional(),
    blend,
    shatter: ShatterSchema.optional(),
    /** 逐字动画（第三轮）：每个字一份，按名次晚 stagger 秒播放这个图层自己的动画（随机名次来自 ctx.random('chars:<id>:<seed>')）；不能和复制器同时用 */
    chars: z.strictObject({ stagger: finite.min(0).max(5).default(0.05), order: z.enum(REPEAT_ORDERS).default('index'), seed: z.int().min(0).max(2 ** 31 - 1).default(1) }).optional(),
  }),
  /** 矩形色块：radius 是圆角半径（超过短边一半时按一半算） */
  z.strictObject({
    ...LayerBase,
    type: z.literal('rect'),
    width: bindable(finite.min(1).max(8000)).default(400),
    height: bindable(finite.min(1).max(8000)).default(240),
    radius: bindable(finite.min(0).max(4000)).optional(),
    ...shapeFill,
    blend,
  }),
  /** 椭圆（宽高相等是圆） */
  z.strictObject({ ...LayerBase, type: z.literal('ellipse'), width: bindable(finite.min(1).max(8000)).default(240), height: bindable(finite.min(1).max(8000)).default(240), ...shapeFill, blend }),
  /** 线段：沿 x 方向长 width、粗 height，中心在原点；round 时两端是半圆 */
  z.strictObject({
    ...LayerBase,
    type: z.literal('line'),
    width: bindable(finite.min(1).max(8000)).default(400),
    height: bindable(finite.min(0.5).max(400)).default(12),
    color: bindable(hex).default('#FFFFFF'),
    gradient: GradientSchema.optional(),
    cap: z.enum(['butt', 'round']).default('round'),
    mask,
    blend,
  }),
  /**
   * 自由贝塞尔形状：points 在图层自己的坐标里（原点是图层的位置），手柄相对所在的点。closed 时首尾相接并填充；
   * 开放时不填充，只画描边。描边以曲线为中心线、两侧各一半宽度（不像矩形、椭圆那样画在里面）
   */
  z.strictObject({ ...LayerBase, type: z.literal('shape'), points: z.array(PathPointSchema).min(2).max(64), closed: z.boolean().default(true), ...shapeFill, blend }),
  /**
   * 图片（第三轮）：原版贴图、GUI 精灵、模板包里的图片或用户选的本机图片，铺成 width × height 的四边形。
   * nineSlice 是九宫格边框 [左, 上, 右, 下]（贴图像素，GUI 按钮、面板拉伸时边框不变形），pixelSize 是边框一个贴图像素多大
   */
  z.strictObject({
    ...LayerBase,
    type: z.literal('image'),
    image: bindable(imageRef),
    /** 所选视频优先于图片。参考底片仅供预览，不能借图片回退进入成片。 */
    video: bindable(VideoValueSchema).optional(),
    referenceOnly: z.boolean().optional(),
    mask,
    width: bindable(finite.min(1).max(8000)).default(256),
    height: bindable(finite.min(1).max(8000)).default(256),
    nineSlice: z.tuple([z.int().min(0).max(512), z.int().min(0).max(512), z.int().min(0).max(512), z.int().min(0).max(512)]).optional(),
    pixelSize: finite.min(0.25).max(100).default(8),
    blend,
  }),
  /**
   * 结构（第 3 版）：导入的、在应用里搭的或原版的结构，一格 size 设计单位，原点在底面中心，当一个整体做动画。
   * 工程里只记结构的 ID（同结构参数）：没选、这台电脑上没有时不画。不能复制
   */
  z.strictObject({ ...LayerBase, type: z.literal('structure'), structure: bindable(z.string().max(256).refine((v) => v === '' || isStructureId(v), 'must be a structure id or empty')).default(''), textures, size: bindable(finite.min(1).max(4000)).default(80), shatter: ShatterSchema.optional() }),
  /**
   * 用户的模型（docs/model-editor.md）：模型库里的一个 .bbmodel，一格（16 个模型像素）size 设计单位，原点是模型文件的原点。
   * 工程里只记 ID：没选、这台电脑上没有时不画；库里的模型换了内容，这里跟着变。animation 是动作名，不写时是静止姿势；
   * 动作从图层的入点开始放，loop 是 file 时照文件里的设置。不能复制
   */
  z.strictObject({
    ...LayerBase,
    type: z.literal('model'),
    model: z.string().max(64).refine((v) => v === '' || ModelIdSchema.safeParse(v).success, 'must be a model id or empty').default(''),
    size: bindable(finite.min(1).max(4000)).default(80),
    animation: z.string().min(1).max(256).optional(),
    loop: z.enum(MODEL_LAYER_LOOPS).default('file'),
    speed: finite.min(0).max(8).default(1),
    face,
    shatter: ShatterSchema.optional(),
  }),
  /**
   * 模型的一块骨骼（docs/model-editor.md）：父级是模型图层，自己不画东西，只在可见区间里把 BONE_PROPS 加在这块骨骼原来的姿势
   * （静止的样子，或模型正在放的动作）上。同一块骨骼可以有几个，依次叠加。模型里没有这个名字的骨骼时不起作用
   */
  z.strictObject({
    ...LayerBase,
    type: z.literal('bone'),
    bone: z.string().max(256).default(''),
    /** 让这块骨骼的末端够到目标，上一层的骨骼跟着弯。tip 是末端离轴心的位置（模型像素），不写时按形状算 */
    ik: LimbAimSchema.extend({ tip: z.tuple([finite, finite, finite]).optional() }).optional(),
    /** 晚一点跟上（6.30） */
    sway: SwaySchema.optional(),
  }),
  /**
   * 方块格（docs/animation-editor.md 12.12）：父级是结构图层，单独动结构里的一格，自己不画东西。at 是格坐标（从结构的最小角数起，0 开始）；
   * 门、床、大箱子的两格算一个，写哪一格都行。只在可见区间里起作用，出了区间回到原样：CELL_PROPS 加在这一格上（x、y、z 的单位是格，
   * 绕这一格的中心转），open 开合，opacity 隐藏和出现。block、state 换成别的方块；只写 state 是只换那几个状态。
   * 同一格可以有几个，依次叠加
   */
  z.strictObject({ ...LayerBase, type: z.literal('cell'), at: z.tuple([z.int().min(0).max(1023), z.int().min(0).max(1023), z.int().min(0).max(1023)]).default([0, 0, 0]), block: resourceId.optional(), state: BlockStatePropsSchema.optional() }),
  /**
   * 灯光（第 3 版）：只能放在三维场景里，只照亮那个场景。ambient 环境光；directional 平行光，不转时从正上方往下照，按图层的旋转转向；
   * point 点光源，在图层的位置，照到 range（设计单位，乘上图层的缩放）为止；spot 聚光灯，在图层的位置朝平行光同样的方向照出一个锥；
   * area 面光，width × height 的矩形，朝同样的方向发光，不转时宽沿左右、高沿前后。颜色 color（有 colorTo 时按 colorMix 过渡），亮度是属性 intensity
   */
  z.strictObject({
    ...LayerBase,
    type: z.literal('light'),
    kind: z.enum(LIGHT_KINDS).default('point'),
    color: bindable(hex).default('#FFFFFF'),
    colorTo: hex.optional(),
    /** 环境光不投影子。一个场景里最多一盏平行光投影子；点光源和聚光灯同一刻取离镜头最近的 4 盏，面光（软影）取 2 盏 */
    castShadow: z.boolean().default(false),
    /** 影子画到离镜头多远（设计单位）：越远影子的边越粗 */
    shadowDistance: finite.min(100).max(100_000).default(4000),
    range: bindable(finite.min(1).max(100_000)).default(800),
    /** 聚光灯的整个张角（度），缺省 45 */
    angle: bindable(finite.min(1).max(170)).optional(),
    /** 聚光灯边缘多软：0 是硬边，1 从中心就开始变暗，缺省 0.3 */
    softness: bindable(finite.min(0).max(1)).optional(),
    /** 面光的宽和高（设计单位，乘上图层的缩放），缺省 400。越大影子越软 */
    width: bindable(finite.min(1).max(20_000)).optional(),
    height: bindable(finite.min(1).max(20_000)).optional(),
  }),
  /**
   * 特效（docs/animation-editor.md 第 13 节）：爆炸、烟、火花、拖尾、光束。每颗粒子的位置由出生时刻、种子和时间直接算出来。
   * 数值不写时用这种特效的缺省值（fx.ts 的 FX_DEFAULTS），单位也写在那里。粒子从图层所在的位置朝自己的 +Y 冒出来，出来以后不再跟着图层动。
   * target 是同一合成里的另一个图层：粒子从它身上冒出来（图层自己的 x、y、z 是相对它的偏移），光束则指向它
   */
  z.strictObject({
    ...LayerBase,
    type: z.literal('fx'),
    kind: z.enum(FX_KINDS).default('explosion'),
    texture: textureRef.optional(),
    color: bindable(hex).default('#FFFFFF'),
    /** 粒子消失时的颜色；不写时不变色。光束不用 */
    colorTo: hex.optional(),
    count: z.int().min(1).max(MAX_WEATHER_DROPS).optional(),
    size: finite.min(1).max(4000).optional(),
    speed: finite.min(0).max(20_000).optional(),
    life: finite.min(0.05).max(60).optional(),
    emit: finite.min(0).max(MAX_ANIMATION_DURATION).optional(),
    spread: finite.min(0).max(360).optional(),
    radius: finite.min(0).max(20_000).optional(),
    gravity: finite.min(-20_000).max(20_000).optional(),
    drag: finite.min(0).max(20).optional(),
    reach: finite.min(1).max(100_000).optional(),
    /** 碎屑：是哪种方块的；掉到图层下面多远停住 */
    block: resourceId.optional(),
    state: BlockStatePropsSchema.optional(),
    rest: finite.min(0).max(100_000).optional(),
    target: z.string().regex(LAYER_ID_RE).optional(),
    /** 绳子：什么样子；起点接在哪个图层上（图层自己的位置就是相对它的偏移），不写时从图层自己的位置开始 */
    rope: z.enum(ROPE_STYLES).optional(),
    start: z.string().regex(LAYER_ID_RE).optional(),
    /** 绳子的两头接在那个图层的哪个部位上（同 attach）；不写时是图层的原点 */
    startPart: z.string().min(1).max(256).optional(),
    targetPart: z.string().min(1).max(256).optional(),
    /** 天气：意思见 fx.ts 的 FxNumbers；ground 是图层自己的高度也当作地面，雨在那里溅起来 */
    splash: z.int().min(0).max(MAX_SPLASHES).optional(),
    overcast: finite.min(0).max(1).optional(),
    flash: finite.min(0).max(8).optional(),
    every: finite.min(0).max(60).optional(),
    ground: z.boolean().optional(),
    /** 一开始空中就已经有粒子了，不从零冒起；爆炸和光束不用 */
    prewarm: z.boolean().optional(),
    /** 受不受三维场景的灯影响；不写时烟受影响，火光、火花、拖尾不受 */
    lit: z.boolean().optional(),
    seed: z.int().min(0).max(2 ** 31 - 1).default(1),
    blend,
  }),
  /** 空对象只传递变换和可见性，不绘制也不创建合成。 */
  z.strictObject({ ...LayerBase, type: z.literal('null') }),
  /** 组：只有变换，不画任何东西；子图层用 parent 指向它 */
  /** composite 时子层用组自己的时间轴：子层时刻 = 外层时刻 − offset */
  z.strictObject({
    ...LayerBase,
    type: z.literal('group'),
    composite: z.boolean().optional(),
    /** 双人战斗、挖矿的可编辑参数；画面和声音只读已经生成的普通图层与音效。 */
    eventSequence: EventSequenceSchema.optional(),
    /** 三维场景（第 3 版，只用于整组合成）：子层放在同一个空间里，按深度互相遮挡，由场景里的灯照亮、互相投影子 */
    scene3d: z.boolean().optional(),
    /** 三维场景的画面处理：天空、雾、景深、泛光、微粒、曝光 */
    look: SceneLookSchema.optional(),
    /** 场景自己的镜头（docs/animation-editor.md 12.10）：有它时场景不用全片的镜头。关键帧的 t 和组自己的关键帧用同一条时间轴 */
    camera: PerspectiveSchema.optional(),
    shots: ShotBoardSchema.optional(),
    offset: finite.min(-MAX_ANIMATION_DURATION).max(MAX_ANIMATION_DURATION).optional(),
    /** 整组合成自己的时长（秒，组内时刻）：组内时刻落在 [0, length) 之外时子层不画 */
    length: finite.min(1 / 240).max(MAX_ANIMATION_DURATION).optional(),
    /** 时间重映射：键的 t 是组所在的时间轴，v 是组内时刻。相同的值是凝固，递减是倒放。有它时不用 offset */
    remap: z
      .strictObject({ keys: z.array(z.strictObject({ t: finite.min(0).max(MAX_ANIMATION_DURATION), v: finite.min(0).max(MAX_ANIMATION_DURATION), ease: AnimEasingSchema.optional() })).min(1).max(MAX_KEYS) })
      .refine((tr) => tr.keys.every((k, i) => i === 0 || k.t > tr.keys[i - 1]!.t), 'keys must be sorted by t without duplicates')
      .optional(),
    ...effectFields,
  }),
  /**
   * 调整层：自己不画东西，把同一合成里画在它下面的图层先压平，再按它的效果属性（模糊、发光、调色、投影）处理。
   * 只在可见区间里起作用，不透明度乘在效果的强度上。父级只决定它在哪个合成里；变换、复制器、路径、遮罩对它都不适用
   */
  z.strictObject({ ...LayerBase, type: z.literal('adjust'), ...effectFields }),
]);
export type Layer = z.infer<typeof LayerSchema>;

/** 轨道属性通过音量传给引擎。静音和独听不会删事件或改变其变体序号。 */
export const AudioTrackSchema = z.strictObject({
  name: z.string().trim().min(1).max(60).optional(),
  gain: finite.min(0).max(2).optional(),
  muted: z.boolean().optional(),
  solo: z.boolean().optional(),
});
export type AudioTrack = z.infer<typeof AudioTrackSchema>;

/**
 * 音效：at 秒时播放。id 在第 2 版里加上（界面里选中、拖动要用；第 1 版的文档迁移时按序号补上）。
 * position 是空间音效的声源位置（单位是格，+x 右、+y 上、-z 正前方，同 ctx.audio.cue 的 position）
 */
export const AnimSoundSchema = z.strictObject({
  id: z.string().regex(LAYER_ID_RE, 'id must be lower-case letters, digits and dashes').optional(),
  at: finite.min(0).max(MAX_ANIMATION_DURATION),
  sound: bindable(resourceId),
  gain: finite.min(0).max(2).default(1),
  /** 相对声音入点的线性音量倍率。裁剪手柄外的关键帧仍保留。 */
  gainKeys: AudioGainKeysSchema.optional(),
  rate: finite.min(0.5).max(2).optional(),
  track: z.int().min(1).max(MAX_AUDIO_TRACKS).optional(),
  pan: finite.min(-1).max(1).optional(),
  muted: z.boolean().optional(),
  /** 源文件中的入点（源秒）。其余时间为时间轴秒，duration 省略时播到文件末尾。 */
  offset: finite.min(0).optional(),
  duration: finite.positive().max(MAX_ANIMATION_DURATION).optional(),
  fadeIn: finite.min(0).max(MAX_ANIMATION_DURATION).optional(),
  fadeOut: finite.min(0).max(MAX_ANIMATION_DURATION).optional(),
  position: z.strictObject({ x: finite.min(-64).max(64), y: finite.min(-64).max(64), z: finite.min(-64).max(64) }).optional(),
});
export type AnimSound = z.infer<typeof AnimSoundSchema>;

// ---- 参数表（第 2 版）：转成模板时就是 manifest 的 params ----

const paramBase = {
  key: z.string().max(64).regex(PARAM_KEY_RE, 'key must match ^[a-z][a-zA-Z0-9]*$'),
  label: LocalizedStringSchema,
  group: z.string().max(64).optional(),
};
export const ANIM_PARAM_TYPES = ['number', 'duration', 'block', 'item', 'text', 'color', 'font', 'sound', 'texture', 'skin', 'video', 'structure'] as const;
export type AnimParamType = (typeof ANIM_PARAM_TYPES)[number];
export const AnimParamSchema = z.discriminatedUnion('type', [
  z.strictObject({ ...paramBase, type: z.literal('number'), default: finite, min: finite, max: finite, step: finite.positive().optional(), unit: z.string().max(16).optional() }),
  /** 整段动画的时长：所有时刻按“新时长 ÷ 默认时长”等比伸缩 */
  z.strictObject({ ...paramBase, type: z.literal('duration'), default: finite.min(0.1).max(MAX_ANIMATION_DURATION), min: finite.min(0.1).max(MAX_ANIMATION_DURATION), max: finite.min(0.1).max(MAX_ANIMATION_DURATION) }),
  z.strictObject({ ...paramBase, type: z.literal('block'), default: resourceId }),
  z.strictObject({ ...paramBase, type: z.literal('item'), default: resourceId }),
  z.strictObject({ ...paramBase, type: z.literal('text'), default: z.string().min(1).max(500), multiline: z.boolean().optional() }),
  z.strictObject({ ...paramBase, type: z.literal('color'), default: hex }),
  z.strictObject({ ...paramBase, type: z.literal('font'), default: FontDefaultSchema }),
  z.strictObject({ ...paramBase, type: z.literal('skin'), default: SkinValueSchema }),
  z.strictObject({ ...paramBase, type: z.literal('video'), default: VideoValueSchema }),
  z.strictObject({ ...paramBase, type: z.literal('sound'), default: resourceId }),
  /** 结构参数（第 3 版，结构图层用） */
  z.strictObject({ ...paramBase, type: z.literal('structure'), default: z.string().max(256).refine(isStructureId, 'must be a structure id') }),
  /** 贴图参数（第三轮，图片图层用）：转为模板后用户可以从资源栈选，或选本机图片（manifest 里 allowFile） */
  z.strictObject({ ...paramBase, type: z.literal('texture'), default: textureRef }),
]);
export type AnimParam = z.infer<typeof AnimParamSchema>;

/** 逐版迁移：1 → 2 音效按序号补上 id；2 → 3 只改版本号。其他版本、不是对象的原样交给 schema（照常报错） */
export function migrateAnimation(raw: unknown): unknown {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return raw;
  const doc = raw as Record<string, unknown>;
  if (doc.formatVersion !== 1 && doc.formatVersion !== 2 && doc.formatVersion !== 3) return raw;
  const current = doc.formatVersion === 3 ? doc : { ...doc, formatVersion: 3 };
  // 代码窗口和外部工具也可省略音效 id。没有它时声音能播却无法在轨道中选取或剪裁。
  if (!Array.isArray(doc.sounds) || doc.sounds.length > MAX_SOUNDS) return current;
  const entries: unknown[] = doc.sounds;
  const taken = new Set(entries.map((s) => s && typeof s === 'object' && 'id' in s ? s.id : null));
  let n = 1;
  const sounds = entries.map((s) => {
    if (!s || typeof s !== 'object' || Array.isArray(s) || 'id' in s) return s;
    while (taken.has(`sound-${n}`)) n++;
    return { id: `sound-${n++}`, ...s };
  });
  return n > 1 ? { ...current, sounds } : current;
}

export const CameraSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('ortho'), saved: PerspectiveSchema.optional() }),
  PerspectiveSchema,
]);
export type CameraPose = z.infer<typeof CameraPoseSchema>;
export type Perspective = Extract<z.infer<typeof CameraSchema>, { type: 'perspective' }>;
export type CameraMotion = NonNullable<Perspective['motion']>;

export const MAX_CLIPS = 64;
export type ClipKey = z.infer<typeof ClipKeysSchema>[number];
/** 动作片段（docs/animation-editor.md 6.22）：存下来的一段关键帧，t 从 0 起。画面不用它，放到图层上时烘成关键帧 */
export const ClipSchema = z.strictObject({
  id: z.string().regex(LAYER_ID_RE, 'id must be lower-case letters, digits and dashes'),
  name: z.string().trim().min(1).max(60),
  contacts: MotionContactsSchema.optional(),
  length: finite.positive().max(MAX_ANIMATION_DURATION),
  tracks: ClipTracksSchema,
  /** 模型的骨骼：按名字对应 */
  bones: z.record(z.string().min(1).max(256), z.partialRecord(z.enum(BONE_PROPS), ClipKeysSchema)).optional(),
});
export type Clip = z.infer<typeof ClipSchema>;
export type ClipTracks = Clip['tracks'];

export const AnimScriptSchema = z.strictObject({
  code: z.string().max(MAX_SCRIPT_CHARS),
  values: z.record(z.string().regex(SCRIPT_PARAM_KEY_RE), z.union([finite, z.boolean(), z.string().max(500)])).refine((v) => Object.keys(v).length <= MAX_SCRIPT_PARAMS, 'too many script values').optional(),
});

/** 有原始构图时，换画幅可以只调整各层的站位，保留编辑过的文案和造型。 */
const CoverLayoutRef = z.strictObject({ id: z.string().regex(/^[a-z0-9-]{1,64}$/), vanilla: z.boolean() });
const CoverFrameSchema = z.strictObject({
  t: finite.min(0).max(MAX_ANIMATION_DURATION),
  layout: CoverLayoutRef.optional(),
  /** “保留背景”可能把两套不同的构图组合在一起。 */
  foreground: CoverLayoutRef.optional(),
});

const SingleAnimationDocShape = z
  .strictObject({
    kind: z.literal(ANIMATION_KIND),
    formatVersion: z.literal(ANIMATION_FORMAT_VERSION),
    name: z.string().trim().min(1).max(60),
    category: z.enum(['transition', 'overlay', 'title']).default('overlay'),
    /** 秒；可以绑定到 duration 参数 */
    duration: bindable(finite.min(0.1).max(MAX_ANIMATION_DURATION)),
    /** 转场类必填：剪辑点（秒） */
    cutTime: finite.min(0).max(MAX_ANIMATION_DURATION).nullable().default(null),
    /** 正交相机（默认，2D 排版），或透视相机（fov 是垂直视角，度） */
    camera: CameraSchema.default({ type: 'ortho' }),
    /** 后面的图层画在前面 */
    layers: z.array(LayerSchema).max(MAX_LAYERS).default([]),
    sounds: z.array(AnimSoundSchema).max(MAX_SOUNDS).default([]),
    audioTracks: z.array(AudioTrackSchema).max(MAX_AUDIO_TRACKS).optional(),
    /** 暴露给模板用户的参数（第 2 版） */
    params: z.array(AnimParamSchema).max(MAX_PARAMS).default([]),
    /** 时间轴的标记点（第三轮，只是编辑用：吸附、跳转；画面不用） */
    markers: z
      .array(z.strictObject({ id: z.string().regex(LAYER_ID_RE, 'id must be lower-case letters, digits and dashes'), t: finite.min(0).max(MAX_ANIMATION_DURATION), label: z.string().max(60).optional(), tagColor: z.enum(TAG_COLORS).optional() }))
      .max(MAX_ANIMATION_MARKERS)
      .optional(),
    /** 工作区范围（第三轮，只是编辑用：预览在这一段里循环播放；画面、导出不受影响） */
    workArea: z
      .strictObject({ from: finite.min(0).max(MAX_ANIMATION_DURATION), to: finite.min(0).max(MAX_ANIMATION_DURATION) })
      .refine((w) => w.to > w.from, { message: 'workArea.to must be after workArea.from' })
      .optional(),
    /** 存下来的动作片段（只是编辑用，画面不用） */
    clips: z.array(ClipSchema).max(MAX_CLIPS).refine((clips) => new Set(clips.map((c) => c.id)).size === clips.length, 'duplicate clip id').optional(),
    /** 封面（docs/cover-maker.md）：有它时这份文档是一张封面，导出封面取 t 这一刻（秒）。画面本身不用它 */
    cover: CoverFrameSchema.optional(),
    /** 脚本（docs/animation-editor.md 第 15 节）。写到一半、有错误的也照存；values 是在检查器里调过的参数 */
    script: AnimScriptSchema.optional(),
  })
  .superRefine((doc, ctx) => {
    if (doc.cover && typeof doc.duration === 'number' && doc.cover.t > doc.duration) ctx.addIssue({ code: 'custom', path: ['cover', 't'], message: 'cover.t must not be after the end' });
    const markerIds = new Set<string>();
    (doc.markers ?? []).forEach((m, i) => {
      if (markerIds.has(m.id)) ctx.addIssue({ code: 'custom', path: ['markers', i, 'id'], message: `duplicate marker id "${m.id}"` });
      markerIds.add(m.id);
    });
    const params = new Map<string, AnimParam>();
    doc.params.forEach((p, i) => {
      if (params.has(p.key)) ctx.addIssue({ code: 'custom', path: ['params', i, 'key'], message: `duplicate param key "${p.key}"` });
      if (p.key === DOC_PARAM) ctx.addIssue({ code: 'custom', path: ['params', i, 'key'], message: `"${DOC_PARAM}" is reserved` });
      params.set(p.key, p);
      if ((p.type === 'number' || p.type === 'duration') && !(p.min <= p.default && p.default <= p.max)) ctx.addIssue({ code: 'custom', path: ['params', i, 'default'], message: 'default must be within [min, max]' });
    });
    if (layerTemplates(doc).length > MAX_LAYER_TEMPLATES) ctx.addIssue({ code: 'custom', path: ['layers'], message: `at most ${MAX_LAYER_TEMPLATES} distinct layer templates` });
    // 每个绑定都指向存在、类型对得上的参数
    for (const site of bindingSites(doc)) {
      const p = params.get(site.value.$param);
      const allowed: readonly AnimParamType[] = BINDABLE_TYPES[site.kind];
      if (!p) ctx.addIssue({ code: 'custom', path: site.path, message: `unknown param "${site.value.$param}"` });
      else if (!allowed.includes(p.type)) ctx.addIssue({ code: 'custom', path: site.path, message: `param "${p.key}" is a ${p.type} param; this value needs ${allowed.join(' or ')}` });
    }
    const durationParam = isParamRef(doc.duration) ? params.get(doc.duration.$param) : undefined;
    const duration = isParamRef(doc.duration) ? (durationParam?.type === 'duration' ? durationParam.default : null) : doc.duration;
    if (doc.category === 'transition' && doc.cutTime === null) ctx.addIssue({ code: 'custom', path: ['cutTime'], message: 'a transition needs a cutTime' });
    if (doc.cutTime !== null && duration !== null && doc.cutTime > duration) ctx.addIssue({ code: 'custom', path: ['cutTime'], message: 'cutTime must not exceed duration' });
    doc.layers.forEach((l, i) => {
      if (l.type === 'template') {
        if (l.repeat) ctx.addIssue({ code: 'custom', path: ['layers', i, 'repeat'], message: 'duplicate a template layer to create another independent instance' });
        if (l.to !== undefined && l.to <= (l.from ?? 0)) ctx.addIssue({ code: 'custom', path: ['layers', i, 'to'], message: 'a template layer must end after its start' });
        for (const [key, value] of Object.entries(l.params)) {
          const kind = templateBindingKind(l.paramTypes[key]);
          if (isParamRef(value) && !kind) ctx.addIssue({ code: 'custom', path: ['layers', i, 'paramTypes', key], message: 'a bound template parameter needs a compatible paramType' });
          if (kind === 'texture' && !isParamRef(value) && !imageRef.safeParse(value).success) ctx.addIssue({ code: 'custom', path: ['layers', i, 'params', key], message: 'invalid template texture reference' });
          if (typeof value === 'string' && FILE_REF_RE.test(value) && kind !== 'texture') ctx.addIssue({ code: 'custom', path: ['layers', i, 'params', key], message: 'file references require a texture parameter' });
        }
      }
      if (l.repeat && l.type === 'text' && l.chars) ctx.addIssue({ code: 'custom', path: ['layers', i, 'chars'], message: 'per-character animation cannot be combined with a replicator' });
      if (l.repeat && (l.type === 'group' || l.type === 'null' || l.type === 'player' || l.type === 'entity' || isPartLayer(l.type) || l.type === 'light' || l.type === 'fx')) ctx.addIssue({ code: 'custom', path: ['layers', i, 'repeat'], message: 'this layer cannot be repeated' });
      if ('shatter' in l && l.shatter && (l.repeat || (l.type === 'text' && l.chars))) ctx.addIssue({ code: 'custom', path: ['layers', i, 'shatter'], message: 'shatter cannot be combined with a replicator or per-character animation' });
      if (l.repeat && l.type !== 'block' && copyCount(l.repeat) > MAX_DRAWN_COPIES) ctx.addIssue({ code: 'custom', path: ['layers', i, 'repeat'], message: `only block layers may have more than ${MAX_DRAWN_COPIES} copies` });
      if (l.type === 'adjust' && (l.repeat || l.path)) ctx.addIssue({ code: 'custom', path: ['layers', i], message: 'an adjustment layer cannot have a replicator or a path' });
      if (l.type === 'bone') {
        if (doc.layers.find((p) => p.id === l.parent)?.type !== 'model') ctx.addIssue({ code: 'custom', path: ['layers', i, 'parent'], message: 'the parent of a bone must be a model layer' });
        if (l.path) ctx.addIssue({ code: 'custom', path: ['layers', i, 'path'], message: 'a bone cannot follow a path' });
        const extra = ANIM_PROPS.find((p) => !BONE_PROPS.some((b) => b === p) && !BONE_IK_PROPS.some((b) => b === p) && (l.props[p] !== undefined || l.links?.[p]));
        if (extra) ctx.addIssue({ code: 'custom', path: ['layers', i, 'props', extra], message: `a bone only has ${[...BONE_PROPS, ...BONE_IK_PROPS].join(', ')}` });
      }
      if (l.type === 'cell') {
        const home = doc.layers.find((p) => p.id === l.parent);
        if (home?.type !== 'structure') ctx.addIssue({ code: 'custom', path: ['layers', i, 'parent'], message: 'the parent of a cell must be a structure layer' });
        else if (home.repeat) ctx.addIssue({ code: 'custom', path: ['layers', i, 'parent'], message: 'the blocks of a repeated structure cannot be animated one by one' });
        if (l.path) ctx.addIssue({ code: 'custom', path: ['layers', i, 'path'], message: 'a cell cannot follow a path' });
        const extra = ANIM_PROPS.find((p) => !CELL_PROPS.some((b) => b === p) && (l.props[p] !== undefined || l.links?.[p]));
        if (extra) ctx.addIssue({ code: 'custom', path: ['layers', i, 'props', extra], message: `a cell only has ${CELL_PROPS.join(', ')}` });
      }
      const own = l.type === 'cell' ? undefined : BLOCK_PROPS.find((p) => l.props[p] !== undefined || l.links?.[p]);
      if (own) {
        if (l.type !== 'block') ctx.addIssue({ code: 'custom', path: ['layers', i, 'props', own], message: `${own} belongs on a block or a cell` });
        else if (l.repeat && copyCount(l.repeat) > MAX_DRAWN_COPIES) ctx.addIssue({ code: 'custom', path: ['layers', i, 'repeat'], message: `blocks that open or crack may have at most ${MAX_DRAWN_COPIES} copies` });
      }
      if (l.repeat?.blocks && l.type !== 'block') ctx.addIssue({ code: 'custom', path: ['layers', i, 'repeat', 'blocks'], message: 'only block layers can use a block list' });
    });
    const cells = new Map<string, number>();
    doc.layers.forEach((l, i) => {
      if (l.type !== 'cell' || l.parent === undefined) return;
      const n = (cells.get(l.parent) ?? 0) + 1;
      cells.set(l.parent, n);
      if (n === MAX_CELLS + 1) ctx.addIssue({ code: 'custom', path: ['layers', i, 'parent'], message: `at most ${MAX_CELLS} cell layers on one structure` });
    });
    const seen = new Set<string>();
    doc.layers.forEach((l, i) => {
      if (seen.has(l.id)) ctx.addIssue({ code: 'custom', path: ['layers', i, 'id'], message: `duplicate layer id "${l.id}"` });
      seen.add(l.id);
    });
    // 父级：要存在，不能是自己，不能成环
    const parentOf = new Map(doc.layers.map((l) => [l.id, l.parent]));
    doc.layers.forEach((l, i) => {
      if (l.parent === undefined) {
        if (l.attach !== undefined) ctx.addIssue({ code: 'custom', path: ['layers', i, 'attach'], message: 'attach needs a player, entity or model as parent' });
        return;
      }
      if (doc.layers.some((p) => p.id === l.parent && p.type === 'adjust')) ctx.addIssue({ code: 'custom', path: ['layers', i, 'parent'], message: 'an adjustment layer cannot be a parent' });
      if (doc.layers.some((p) => p.id === l.parent && isPartLayer(p.type))) ctx.addIssue({ code: 'custom', path: ['layers', i, 'parent'], message: 'a bone or a cell cannot be a parent' });
      if (l.attach !== undefined) {
        const on = doc.layers.find((p) => p.id === l.parent);
        const known = on?.type === 'model' || ((on?.type === 'player' || on?.type === 'entity') && socketsOf(on).some((s) => s === l.attach));
        if (NOT_TARGETS.has(l.type) || !known) ctx.addIssue({ code: 'custom', path: ['layers', i, 'attach'], message: on?.type === 'player' || on?.type === 'entity' ? `unknown part "${l.attach}"; this character has ${socketsOf(on).join(', ')}` : 'attach needs a player, entity or model as parent' });
      }
      if (!parentOf.has(l.parent)) ctx.addIssue({ code: 'custom', path: ['layers', i, 'parent'], message: `unknown parent layer "${l.parent}"` });
      else if (l.parent === l.id) ctx.addIssue({ code: 'custom', path: ['layers', i, 'parent'], message: 'a layer cannot be its own parent' });
      else {
        const visited = new Set<string>([l.id]);
        for (let p: string | undefined = l.parent; p !== undefined; p = parentOf.get(p)) {
          if (visited.has(p)) {
            ctx.addIssue({ code: 'custom', path: ['layers', i, 'parent'], message: 'parent layers form a cycle' });
            break;
          }
          visited.add(p);
        }
      }
    });
    // 与引擎共用舞台大小的缓冲。每个离屏组或参与遮罩的图层各占一份，共用源只算一次。
    const byId = new Map(doc.layers.map((l) => [l.id, l]));
    const aim = (doc.camera.type === 'perspective' ? doc.camera : doc.camera.saved)?.motion?.target;
    doc.layers.forEach((l, i) => {
      if (l.type === 'text' && l.dialogue?.speaker && byId.get(l.dialogue.speaker)?.type !== 'player')
        ctx.addIssue({ code: 'custom', path: ['layers', i, 'dialogue', 'speaker'], message: 'dialogue speaker must be a player layer' });
    });
    if (aim && (!byId.has(aim) || NOT_TARGETS.has(byId.get(aim)!.type))) {
      const path = doc.camera.type === 'ortho' ? ['camera', 'saved', 'motion', 'target'] : ['camera', 'motion', 'target'];
      ctx.addIssue({ code: 'custom', path, message: 'invalid camera target' });
    }
    // 按属性查环，允许两层的不同属性互相引用。算式可以读几个属性，延迟读取时没有缓存，所以另外限制一共读多少次
    const checked = new Map<string, { reads: number; depth: number }>();
    const open = new Set<string>();
    const leaf = { reads: 1, depth: 0 };
    const follow = (layer: Layer, prop: AnimProp, path: PropertyKey[], level: number): { reads: number; depth: number } => {
      const link = layer.links?.[prop];
      if (!link) return leaf;
      const key = `${layer.id}.${prop}`;
      const known = checked.get(key);
      if (known) return known;
      const fail = (message: string) => {
        ctx.addIssue({ code: 'custom', path, message });
        return leaf;
      };
      if (open.has(key)) return fail('property links form a cycle');
      if (level > MAX_LINK_CHAIN) return fail(`property links are chained more than ${MAX_LINK_CHAIN} deep`);
      open.add(key);
      const parsed = 'formula' in link ? parseFormula(link.formula, Object.keys(link.inputs)) : null;
      const from = 'formula' in link ? Object.entries(link.inputs).map(([name, input]) => ({ ...input, times: parsed?.ok ? (parsed.reads.get(name) ?? 0) : 0 })) : [{ ...link, times: 1 }];
      const out = { reads: 1, depth: 0 };
      for (const { source: id, prop: read, times } of from) {
        const source = byId.get(id);
        if (!source || (ROLE_PROPS.some((p) => p === read) && source.type !== 'player' && source.type !== 'entity')) {
          fail(`unknown property source "${id}.${read}"`);
          continue;
        }
        const next = follow(source, read, path, level + 1);
        out.reads = Math.min(1e9, out.reads + next.reads * times);
        out.depth = Math.max(out.depth, next.depth + 1);
      }
      if (parsed && out.reads > FORMULA_MAX.reads) fail(`this formula reads more than ${FORMULA_MAX.reads} values, counting the formulas it depends on`);
      if (out.depth > MAX_LINK_CHAIN) fail(`property links are chained more than ${MAX_LINK_CHAIN} deep`);
      open.delete(key);
      checked.set(key, out);
      return out;
    };
    doc.layers.forEach((layer, i) => {
      for (const prop of ANIM_PROPS) if (layer.links?.[prop]) follow(layer, prop, ['layers', i, 'links', prop], 0);
    });
    const container = (id: string) => {
      let parent = parentOf.get(id);
      for (let i = 0; parent && i < doc.layers.length; i++) {
        const layer = byId.get(parent);
        if (layer?.type === 'group' && layer.composite) return parent;
        parent = parentOf.get(parent);
      }
      return undefined;
    };
    const lights = new Map<string, Record<(typeof LIGHT_KINDS)[number], number>>();
    const shadowed = new Map<string, Record<Exclude<LightKind, 'ambient'>, number>>();
    doc.layers.forEach((l, i) => {
      const box = container(l.id);
      const parentBox = box === undefined ? undefined : byId.get(box);
      const scene = parentBox?.type === 'group' && parentBox.scene3d ? parentBox.id : null;
      if (l.type === 'group' && l.scene3d && !l.composite) ctx.addIssue({ code: 'custom', path: ['layers', i, 'scene3d'], message: 'a 3D scene needs a composite group' });
      const look = l.type === 'group' ? l.look : undefined;
      if (look && !(l.type === 'group' && l.scene3d)) ctx.addIssue({ code: 'custom', path: ['layers', i, 'look'], message: 'look needs a 3D scene' });
      // 关掉画面处理时关键帧留着，所以组上没有 look 也合法，只是不起作用
      if (l.type !== 'group' && LOOK_PROPS.some((p) => l.props[p] !== undefined || l.links?.[p])) ctx.addIssue({ code: 'custom', path: ['layers', i, 'props'], message: `${LOOK_PROPS.join(', ')} belong on a 3D scene` });
      if (look?.focus?.target && NOT_TARGETS.has(byId.get(look.focus.target)?.type ?? 'adjust')) ctx.addIssue({ code: 'custom', path: ['layers', i, 'look', 'focus', 'target'], message: 'invalid focus target' });
      const lens = l.type === 'group' ? l.camera : undefined;
      if (lens && !(l.type === 'group' && l.scene3d)) ctx.addIssue({ code: 'custom', path: ['layers', i, 'camera'], message: 'a camera of its own needs a 3D scene' });
      if (lens?.motion?.target && NOT_TARGETS.has(byId.get(lens.motion.target)?.type ?? 'adjust')) ctx.addIssue({ code: 'custom', path: ['layers', i, 'camera', 'motion', 'target'], message: 'invalid camera target' });
      if (l.type === 'group' && l.shots) {
        if (!lens || !l.scene3d) ctx.addIssue({ code: 'custom', path: ['layers', i, 'shots'], message: 'shots need a 3D scene with its own camera' });
        l.shots.cameras.forEach(({ camera }, j) => {
          const target = camera.motion?.target;
          if (target && NOT_TARGETS.has(byId.get(target)?.type ?? 'adjust')) ctx.addIssue({ code: 'custom', path: ['layers', i, 'shots', 'cameras', j, 'camera', 'motion', 'target'], message: 'invalid camera target' });
        });
      }
      if (look?.fog && look.fog.far <= look.fog.near) ctx.addIssue({ code: 'custom', path: ['layers', i, 'look', 'fog', 'far'], message: 'fog.far must be greater than fog.near' });
      const layers = look?.fog?.layers;
      if (look?.fog && layers && !(layers.near.distance < layers.mid.distance && layers.mid.distance < look.fog.far - look.fog.near))
        ctx.addIssue({ code: 'custom', path: ['layers', i, 'look', 'fog', 'layers'], message: 'fog.layers distances are measured from fog.near and must grow: near.distance < mid.distance < far - near' });
      if (l.type !== 'light' && LIGHT_PROPS.some((p) => l.props[p] !== undefined || l.links?.[p])) ctx.addIssue({ code: 'custom', path: ['layers', i, 'props'], message: 'intensity and colorMix require a light' });
      if (l.type === 'light') {
        if (scene === null) ctx.addIssue({ code: 'custom', path: ['layers', i, 'parent'], message: 'a light must be inside a 3D scene' });
        else {
          const n = lights.get(scene) ?? { ambient: 0, directional: 0, point: 0, spot: 0, area: 0 };
          lights.set(scene, n);
          if (++n[l.kind] > MAX_SCENE_LIGHTS[l.kind]) ctx.addIssue({ code: 'custom', path: ['layers', i, 'kind'], message: `at most ${MAX_SCENE_LIGHTS[l.kind]} ${l.kind} lights in a 3D scene` });
          else if ((l.kind === 'point' || l.kind === 'spot') && n.point + n.spot > MAX_SCENE_LAMPS) ctx.addIssue({ code: 'custom', path: ['layers', i, 'kind'], message: `at most ${MAX_SCENE_LAMPS} point and spot lights together in a 3D scene` });
          if (l.kind !== 'ambient' && l.castShadow) {
            const used = shadowed.get(scene) ?? { directional: 0, point: 0, spot: 0, area: 0 };
            shadowed.set(scene, used);
            if (++used[l.kind] > MAX_SHADOW_LIGHTS[l.kind]) ctx.addIssue({ code: 'custom', path: ['layers', i, 'castShadow'], message: `at most ${MAX_SHADOW_LIGHTS[l.kind]} ${l.kind} light(s) in a 3D scene can cast shadows` });
          }
        }
      }
      if (l.type === 'fx') for (const end of ['target', 'start'] as const) {
        const other: string | undefined = l[end];
        const target: Layer | null | undefined = other === undefined ? null : byId.get(other);
        if (target === undefined || (target && (target === l || NOT_TARGETS.has(target.type) || container(target.id) !== box))) ctx.addIssue({ code: 'custom', path: ['layers', i, end], message: `${end} must be another layer in the same composition` });
      }
      if (l.type === 'fx') for (const end of ['target', 'start'] as const) {
        const part = l[`${end}Part`];
        if (part === undefined) continue;
        const on = l.kind === 'rope' && l[end] !== undefined ? byId.get(l[end]) : undefined;
        const has: readonly string[] | null = on?.type === 'player' || on?.type === 'entity' ? socketsOf(on) : null;
        if (on?.type !== 'model' && !has?.includes(part)) ctx.addIssue({ code: 'custom', path: ['layers', i, `${end}Part`], message: has ? `unknown part "${part}"; this character has ${has.join(', ')}` : `${end}Part belongs on kind rope and needs a player, entity or model as ${end}` });
      }
      if (l.type === 'fx' && l.kind !== 'rope' && (l.rope || l.start)) ctx.addIssue({ code: 'custom', path: ['layers', i, l.rope ? 'rope' : 'start'], message: 'rope and start belong on kind rope' });
      const falls = l.type === 'fx' && isRainfall(l.kind);
      if (l.type === 'fx' && !falls && (l.count ?? 0) > MAX_FX_PARTICLES) ctx.addIssue({ code: 'custom', path: ['layers', i, 'count'], message: `at most ${MAX_FX_PARTICLES} particles; only rain and snow take more` });
      if (l.type === 'fx' && !falls && (l.splash ?? l.overcast ?? l.ground) !== undefined) ctx.addIssue({ code: 'custom', path: ['layers', i, 'kind'], message: 'splash, overcast and ground belong on kind rain or snow' });
      if (l.type === 'fx' && l.kind !== 'lightning' && (l.flash ?? l.every) !== undefined) ctx.addIssue({ code: 'custom', path: ['layers', i, 'kind'], message: 'flash and every belong on kind lightning' });
      if (!falls && (l.props.amount !== undefined || l.links?.amount)) ctx.addIssue({ code: 'custom', path: ['layers', i, 'props', 'amount'], message: 'amount belongs on rain or snow (an fx layer of kind rain or snow)' });
      if (!(l.type === 'fx' && l.kind === 'rope') && (l.props.slack !== undefined || l.links?.slack)) ctx.addIssue({ code: 'custom', path: ['layers', i, 'props', 'slack'], message: 'slack belongs on a rope (an fx layer of kind rope)' });
      if (scene !== null) {
        // 三维场景里的东西直接画进场景的深度里，压平之后才能做的混合、遮罩、嵌套合成都不适用
        if (!SCENE_LAYER_TYPES.includes(l.type) || (l.type === 'group' && l.composite)) ctx.addIssue({ code: 'custom', path: ['layers', i, 'parent'], message: `a ${l.type === 'group' ? 'composite group' : l.type} layer cannot be inside a 3D scene` });
        if ('blend' in l && l.blend !== undefined && l.blend !== 'normal') ctx.addIssue({ code: 'custom', path: ['layers', i, 'blend'], message: 'layers inside a 3D scene cannot use blend modes' });
        if (l.matte) ctx.addIssue({ code: 'custom', path: ['layers', i, 'matte'], message: 'layers inside a 3D scene cannot use track mattes' });
      }
      if (l.type !== 'player' && l.type !== 'entity' && ROLE_PROPS.some((p) => l.props[p] !== undefined || l.links?.[p])) ctx.addIssue({ code: 'custom', path: ['layers', i, 'props'], message: 'pose tracks require a character' });
      if (l.type !== 'bone' && BONE_IK_PROPS.some((p) => l.props[p] !== undefined || l.links?.[p])) ctx.addIssue({ code: 'custom', path: ['layers', i, 'props'], message: `${BONE_IK_PROPS.join(', ')} belong on a bone` });
      if (l.type === 'item' && l.mode && l.shatter) ctx.addIssue({ code: 'custom', path: ['layers', i, 'mode'], message: 'a dropped or thrown item cannot shatter' });
      if (l.type === 'entity' && l.ik && !ROLES[l.entity].reach) ctx.addIssue({ code: 'custom', path: ['layers', i, 'ik'], message: `unsupported ik for ${l.entity}` });
      if (l.type !== 'player' && FACE_PROPS.some((p) => l.props[p] !== undefined || l.links?.[p])) ctx.addIssue({ code: 'custom', path: ['layers', i, 'props'], message: 'face tracks require a player' });
      if ((l.type === 'player' || l.type === 'entity') && l.sway) for (const j of Object.keys(l.sway)) if (!jointsOf(l).some((k) => k === j)) ctx.addIssue({ code: 'custom', path: ['layers', i, 'sway', j], message: `this character has no ${j}` });
      if (l.type === 'entity' && l.gaze && !hasGaze(l)) ctx.addIssue({ code: 'custom', path: ['layers', i, 'gaze'], message: `unsupported gaze for ${l.entity}: it has no head to turn` });
      for (const { path, aim } of limbAims(l)) {
        const goal = aim.target === undefined ? undefined : byId.get(aim.target);
        if (aim.target !== undefined && (!goal || goal.id === l.id || NOT_TARGETS.has(goal.type) || container(goal.id) !== box)) ctx.addIssue({ code: 'custom', path: ['layers', i, ...path, 'target'], message: 'a target must be another layer in the same composition, not a bone, cell or adjustment layer' });
      }
      if (l.type === 'group' && l.offset && !l.composite) ctx.addIssue({ code: 'custom', path: ['layers', i, 'offset'], message: 'offset needs a composite group' });
      if (l.type === 'group' && l.length !== undefined && !l.composite) ctx.addIssue({ code: 'custom', path: ['layers', i, 'length'], message: 'length needs a composite group' });
      if (l.type === 'group' && l.remap && !l.composite) ctx.addIssue({ code: 'custom', path: ['layers', i, 'remap'], message: 'time remapping needs a composite group' });
      if (l.type === 'group' && l.remap && l.offset) ctx.addIssue({ code: 'custom', path: ['layers', i, 'offset'], message: 'use either offset or time remapping' });
      if (!l.matte) return;
      const src = byId.get(l.matte.source);
      const path = ['layers', i, 'matte', 'source'];
      if (!src || l.type === 'null' || src.type === 'null' || l.type === 'group' || src.type === 'group' || l.type === 'adjust' || src.type === 'adjust' || l.type === 'light' || src.type === 'light' || isPartLayer(l.type) || isPartLayer(src.type) || container(l.id) !== container(src.id)) {
        ctx.addIssue({ code: 'custom', path, message: 'matte needs a drawing layer in the same composition' });
        return;
      }
      const visited = new Set([l.id]);
      for (let id: string | undefined = src.id; id; id = byId.get(id)?.matte?.source) {
        if (visited.has(id)) {
          ctx.addIssue({ code: 'custom', path, message: 'matte layers form a cycle' });
          break;
        }
        visited.add(id);
      }
    });
    if (compositionPeak(doc.layers) > MAX_LIVE_COMPOSITIONS) ctx.addIssue({ code: 'custom', path: ['layers'], message: compositionLimitError(MAX_LIVE_COMPOSITIONS) });
    const soundIds = new Set<string>();
    doc.sounds.forEach((snd, i) => {
      if (snd.id === undefined) return;
      if (soundIds.has(snd.id)) ctx.addIssue({ code: 'custom', path: ['sounds', i, 'id'], message: `duplicate sound id "${snd.id}"` });
      soundIds.add(snd.id);
    });
  });

/** 图层上的一张图：图片图层的图、玩家的披风。本机图片（file:）在保存、做成模板时要换掉，都从这里找 */
export function layerImage(l: { type: string }): { get(): string; set(v: string): void } | null {
  const [holder, key] = l.type === 'image' ? [l, 'image'] : l.type === 'player' ? [(l as { cape?: object }).cape, 'texture'] : [];
  const at = holder as Record<string, unknown> | undefined;
  return at && key && typeof at[key] === 'string' ? { get: () => at[key] as string, set: (v) => (at[key] = v) } : null;
}

/** 图层上写着的手脚目标、头看着的目标，和它们在图层里的位置 */
export function limbAims(l: { type: string; ik?: unknown; gaze?: unknown }): { path: string[]; aim: { target?: string | undefined } }[] {
  const ik = l.ik as Record<string, unknown> | undefined;
  if (l.type === 'bone') return ik ? [{ path: ['ik'], aim: ik }] : [];
  const limbs = LIMB_NAMES.flatMap((limb) => (ik?.[limb] ? [{ path: ['ik', limb], aim: ik[limb] as { target?: string } }] : []));
  return l.gaze ? [...limbs, { path: ['gaze'], aim: l.gaze as { target?: string } }] : limbs;
}

/** 版本只允许存一层。快照沿用整份动画的校验，不允许在其 cover 中再套版本。 */
export const MAX_COVER_VERSIONS = 8;
const CoverLabel = z.string().trim().min(1).max(40);
export const CoverVersionSchema = z.strictObject({
  id: z.string().regex(/^v[1-9]\d{0,7}$/),
  name: CoverLabel,
  width: z.int().min(16).max(8192),
  height: z.int().min(16).max(8192),
  fps: z.union([z.literal(24), z.literal(25), z.literal(30), z.literal(50), z.literal(60)]),
  doc: SingleAnimationDocShape.refine((doc) => !!doc.cover, 'a version needs a cover frame'),
});
export type CoverVersion = z.infer<typeof CoverVersionSchema>;
export const AnimationDocShape = SingleAnimationDocShape.safeExtend({
  cover: CoverFrameSchema.extend({
    label: CoverLabel.optional(),
    versions: z.array(CoverVersionSchema).max(MAX_COVER_VERSIONS).optional(),
  }).refine(({ versions = [], label }) =>
    new Set(versions.map((v) => v.id)).size === versions.length &&
    new Set([label, ...versions.map((v) => v.name)]).size === versions.length + 1,
  'duplicate cover version').optional(),
}).refine((doc) => !doc.cover?.versions?.length || JSON.stringify(doc).length <= MAX_ANIMATION_CHARS, 'cover versions exceed document size');

/** 读入时先逐版迁移旧版本，再校验 */
export const AnimationDocSchema = z.preprocess(migrateAnimation, AnimationDocShape);
export type AnimationDoc = z.infer<typeof AnimationDocShape>;

// ---- 绑定的位置与类型 ----

/** 各处的值能绑定到哪些类型的参数 */
export const BINDABLE_TYPES = {
  number: ['number'],
  duration: ['duration'],
  block: ['block'],
  item: ['item'],
  text: ['text'],
  color: ['color'],
  font: ['font'],
  sound: ['sound'],
  texture: ['texture'],
  skin: ['skin'],
  video: ['video'],
  structure: ['structure'],
} as const satisfies Record<string, readonly AnimParamType[]>;
export type BindingKind = keyof typeof BINDABLE_TYPES;

export interface BindingSite {
  path: (string | number)[];
  value: ParamRef;
  kind: BindingKind;
}

/** 文档里所有绑定到参数的地方（校验、实时预览、界面显示用） */
export function bindingSites(doc: Pick<AnimationDoc, 'duration' | 'layers' | 'sounds'>): BindingSite[] {
  const out: BindingSite[] = [];
  const at = (path: (string | number)[], value: unknown, kind: BindingKind) => {
    if (isParamRef(value)) out.push({ path, value, kind });
  };
  at(['duration'], doc.duration, 'duration');
  doc.layers.forEach((l, i) => {
    const base = ['layers', i];
    if (l.type === 'template') for (const [key, value] of Object.entries(l.params ?? {})) {
      const kind = templateBindingKind(l.paramTypes?.[key]);
      if (kind) at([...base, 'params', key], value, kind);
    }
    if (l.type === 'block') at([...base, 'block'], l.block, 'block');
    if (l.type === 'item') at([...base, 'item'], l.item, 'item');
    if (l.type === 'block' || l.type === 'item') at([...base, 'color'], l.color, 'color');
    if (l.type === 'text') {
      at([...base, 'text'], l.text, 'text');
      at([...base, 'color'], l.color, 'color');
      at([...base, 'font'], l.font, 'font');
    }
    if (l.type === 'fx') at([...base, 'color'], l.color, 'color');
    if (l.type === 'rect' || l.type === 'ellipse' || l.type === 'line') {
      at([...base, 'color'], l.color, 'color');
      at([...base, 'width'], l.width, 'number');
      at([...base, 'height'], l.height, 'number');
    }
    if (l.type === 'rect') at([...base, 'radius'], l.radius, 'number');
    if (l.type === 'image') {
      at([...base, 'image'], l.image, 'texture');
      at([...base, 'video'], l.video, 'video');
      at([...base, 'width'], l.width, 'number');
      at([...base, 'height'], l.height, 'number');
    }
    if (l.type === 'player') at([...base, 'skin'], l.skin, 'skin');
    if (l.type === 'structure') at([...base, 'structure'], l.structure, 'structure');
    if (l.type === 'light') {
      at([...base, 'color'], l.color, 'color');
      at([...base, 'range'], l.range, 'number');
      for (const k of ['angle', 'softness', 'width', 'height'] as const) at([...base, k], l[k], 'number');
    }
    if (l.type === 'block' || l.type === 'item' || l.type === 'text' || l.type === 'player' || l.type === 'entity' || l.type === 'structure' || l.type === 'model') at([...base, 'size'], l.size, 'number');
    for (const [prop, track] of Object.entries(l.props)) {
      if (isParamRef(track)) at([...base, 'props', prop], track, 'number');
      else if (isKeyed(track)) track.keys.forEach((k, j) => at([...base, 'props', prop, 'keys', j, 'v'], k.v, 'number'));
    }
  });
  doc.sounds.forEach((snd, i) => at(['sounds', i, 'sound'], snd.sound, 'sound'));
  return out;
}

/** 解析的结果：失败时带上出错的位置（JSON 语法错误给行列，schema 错误给路径和对应的行） */
export type AnimationParse =
  | { ok: true; doc: AnimationDoc }
  | { ok: false; issues: { message: string; path: string; line?: number; column?: number }[] };

/**
 * JSON 语法错误的位置。V8 的错误信息不一定带位置（新版本只给出错的片段），所以自己扫一遍找第一个出错的字符。
 * 只用于提示：扫描器认可的就交给 JSON.parse，它说不合法而扫描器没找到时不给位置（不猜）。
 */
export function jsonErrorOffset(text: string): number | null {
  let i = 0;
  const ws = () => {
    while (i < text.length && ' \t\r\n'.includes(text[i]!)) i++;
  };
  const fail = (): never => {
    throw i;
  };
  const lit = (word: string) => {
    for (const ch of word) {
      if (text[i] !== ch) fail();
      i++;
    }
  };
  const str = () => {
    i++;
    while (i < text.length && text[i] !== '"') {
      if (text.charCodeAt(i) < 0x20) fail();
      if (text[i] === '\\') {
        i++;
        if (text[i] === 'u') {
          if (!/^[0-9a-fA-F]{4}$/.test(text.slice(i + 1, i + 5))) fail();
          i += 4;
        } else if (!'"\\/bfnrt'.includes(text[i] ?? '')) fail();
      }
      i++;
    }
    if (text[i] !== '"') fail();
    i++;
  };
  const num = () => {
    const m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i));
    if (!m) fail();
    i += m![0].length;
  };
  const value = (): void => {
    ws();
    const c = text[i];
    if (c === '{') {
      i++;
      ws();
      if (text[i] === '}') return void i++;
      for (;;) {
        ws();
        if (text[i] !== '"') fail();
        str();
        ws();
        if (text[i] !== ':') fail();
        i++;
        value();
        ws();
        if (text[i] === ',') {
          i++;
          continue;
        }
        if (text[i] === '}') return void i++;
        fail();
      }
    }
    if (c === '[') {
      i++;
      ws();
      if (text[i] === ']') return void i++;
      for (;;) {
        value();
        ws();
        if (text[i] === ',') {
          i++;
          continue;
        }
        if (text[i] === ']') return void i++;
        fail();
      }
    }
    if (c === '"') return str();
    if (c === 't') return lit('true');
    if (c === 'f') return lit('false');
    if (c === 'n') return lit('null');
    return num();
  };
  try {
    value();
    ws();
    return i < text.length ? i : null;
  } catch (at) {
    return typeof at === 'number' ? Math.min(at, text.length) : null;
  }
}

function jsonErrorPosition(text: string): { line: number; column: number } | undefined {
  const at = jsonErrorOffset(text);
  return at === null ? undefined : offsetToLineColumn(text, at);
}

export function offsetToLineColumn(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let last = 0;
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) {
      line++;
      last = i + 1;
    }
  }
  return { line, column: offset - last + 1 };
}

/**
 * 粗略地找 schema 路径在文本里的行：沿路径逐段找 "key": 或数组的第 n 个元素。找不到时不给位置（不猜）。
 * 只用于提示，按格式化过的文本（serializeAnimation 的输出）最准。
 */
function pathLine(text: string, path: readonly PropertyKey[]): { line: number; column: number } | undefined {
  let from = 0;
  for (const seg of path) {
    if (typeof seg === 'number') continue;
    const i = text.indexOf(`"${String(seg)}"`, from);
    if (i < 0) return from > 0 ? offsetToLineColumn(text, from) : undefined;
    from = i;
  }
  return from > 0 ? offsetToLineColumn(text, from) : undefined;
}

export function parseAnimation(text: string): AnimationParse {
  if (text.length > MAX_ANIMATION_CHARS) return { ok: false, issues: [{ message: 'animation is too large', path: '' }] };
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, issues: [{ message, path: '', ...jsonErrorPosition(text) }] };
  }
  const parsed = AnimationDocSchema.safeParse(json);
  if (parsed.success) return { ok: true, doc: parsed.data };
  return {
    ok: false,
    issues: parsed.error.issues.slice(0, 20).map((i) => ({ message: i.message, path: i.path.join('.'), ...pathLine(text, i.path) })),
  };
}

/** 把 { "t": …, "v": …, "ease": … } 这种小对象压成一行 */
export function inlineKeys(raw: string): string {
  return raw.replace(/\{\n\s+"t": ([^\n]+),\n\s+"v": ([^\n]+?)(?:,\n\s+"ease": ([^\n]+?))?\n\s+\}/g, (_m, t: string, v: string, e?: string) => (e ? `{ "t": ${t}, "v": ${v}, "ease": ${e} }` : `{ "t": ${t}, "v": ${v} }`));
}

/** 稳定的文本形式：两格缩进；关键帧一条一行，读起来像表格 */
export function serializeAnimation(doc: AnimationDoc): string {
  const raw = JSON.stringify(doc, null, 2);
  const formatted = `${inlineKeys(raw)}\n`;
  // 接近上限时只去掉排版空白，避免展开后的代码超出解析和代码窗口的共同上限。
  return formatted.length <= MAX_ANIMATION_CHARS ? formatted : JSON.stringify(doc);
}

/** 新建动画的起点：一个居中的方块，从下方弹上来 */
export function newAnimationDoc(name: string, layerName = 'Block', options: { blank?: boolean | undefined; duration?: number | undefined; category?: AnimationDoc['category'] | undefined } = {}): AnimationDoc {
  const { duration = 2, category = 'overlay', blank = false } = options;
  // 示例随合成时长伸缩，保留末帧的精确时刻。
  const at = (fraction: number) => Math.round(duration * fraction * 10000) / 10000;
  return AnimationDocSchema.parse({
    kind: ANIMATION_KIND,
    formatVersion: ANIMATION_FORMAT_VERSION,
    name,
    category,
    duration,
    cutTime: category === 'transition' ? duration / 2 : null,
    camera: { type: 'ortho' },
    layers: blank ? [] : [
      {
        id: 'block-1',
        name: layerName,
        type: 'block',
        block: 'minecraft:grass_block',
        size: 220,
        props: {
          y: { keys: [{ t: 0, v: -700, ease: 'backOut' }, { t: at(0.3), v: 0 }] },
          rotX: 20,
          rotY: { keys: [{ t: 0, v: -45, ease: 'cubicOut' }, { t: at(0.6), v: 45 }] },
          opacity: { keys: [{ t: at(0.8), v: 1, ease: 'quadIn' }, { t: duration, v: 0 }] },
        },
      },
    ],
    sounds: [],
  });
}

// ---- 求值（编辑器里画曲线、算当前值用；Worker 里的同一套逻辑在 runtime.template.js，单元测试核对两者一致）----

export function trackKeys(track: Track | undefined): Keyframe[] | null {
  return isKeyed(track) ? track.keys : null;
}
