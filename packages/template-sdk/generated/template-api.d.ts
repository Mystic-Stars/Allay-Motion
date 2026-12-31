// 模板接口的类型定义（自包含，不依赖任何包）。
// 由 pnpm templates:api 从 packages/template-sdk/src/runtime.ts 和 scripts/template-api/three-surface.d.ts 生成，不要直接改。
//
// 用法：放在模板文件夹里，与 template.js 同级；在 template.js 的默认导出上加
//   /** @type {import('./template-api').TemplateModule} */
// 编辑器就能对 ctx 补全。ctx.THREE 只声明了模板常用的类和成员（与真实的 three.js 兼容），
// 没列出的成员运行时照样可用，只是没有补全。

/** 参数值。具体类型由 manifest 的参数定义决定（4.4） */
export type ParamValue = number | string | boolean | null | ParamValue[] | { [key: string]: ParamValue };
export type ParamValues = Record<string, ParamValue>;

export interface StageInfo {
  /** 设计单位：短边恒为 1080（02-engine.md 2.5） */
  width: number;
  height: number;
  aspect: number;
  fps: number;
  /** 输出短边像素 / 1080 */
  pixelScale: number;
}

export interface Rng {
  /** [0, 1) */
  next(): number;
  /** [a, b) */
  range(a: number, b: number): number;
  /** [a, b] 内的整数 */
  int(a: number, b: number): number;
  /** 从数组里等概率取一个 */
  pick<T>(items: readonly T[]): T;
  /** 原地打乱并返回同一个数组 */
  shuffle<T>(items: T[]): T[];
}

export type EaseFn = (x: number) => number;

export type EasingName =
  | 'linear'
  | 'quadIn' | 'quadOut' | 'quadInOut'
  | 'cubicIn' | 'cubicOut' | 'cubicInOut'
  | 'quartIn' | 'quartOut' | 'quartInOut'
  | 'quintIn' | 'quintOut' | 'quintInOut'
  | 'expoIn' | 'expoOut' | 'expoInOut'
  | 'circIn' | 'circOut' | 'circInOut'
  | 'backIn' | 'backOut' | 'backInOut'
  | 'elasticOut' | 'bounceOut';

/** easing 参数的值：预设名或三次贝塞尔控制点 */
export type EasingValue = EasingName | readonly [number, number, number, number];

export type EaseLibrary = Readonly<Record<EasingName, EaseFn>> & {
  bezier(x1: number, y1: number, x2: number, y2: number): EaseFn;
  /** 把 easing 参数的值变成函数；认不出的值退回 linear */
  from(value: unknown): EaseFn;
};

export interface MathHelpers {
  /** 把 x 钳制到 [min, max] */
  clamp(x: number, min: number, max: number): number;
  /** a + (b − a) × t */
  lerp(a: number, b: number, t: number): number;
  /** lerp 的反函数：(x − a) / (b − a) */
  invLerp(a: number, b: number, x: number): number;
  /** 把 x 从 [inMin, inMax] 线性映射到 [outMin, outMax] */
  remap(x: number, inMin: number, inMax: number, outMin: number, outMax: number): number;
  /** x 在 [edge0, edge1] 之间的平滑过渡（三次 Hermite），两端钳制到 0 和 1 */
  smoothstep(edge0: number, edge1: number, x: number): number;
}

/** 贴图放大时的过滤：像素画用 nearest（默认），非像素画用 linear（docs/04-templates.md 4.5） */
export type TextureFilter = 'nearest' | 'linear';

/** 用户选中的视频。只读画面，直通 alpha 的 sRGB 贴图由引擎持有和释放。 */
export interface VideoHandle {
  /** 宽高比，按原视频的编码尺寸计算。 */
  readonly aspect: number;
  readonly texture: THREE.Texture;
  /**
   * 在每个可见的 update(t) 调用。传入局部秒数，引擎按参数的偏移、速度和循环选帧，
   * 在本子帧绘制前填好贴图。不调用时不取帧。一个句柄每个子帧只使用最后指定的时刻。
   */
  sample(t: number): void;
}

/** 每个子帧按模板时间求值。相机局部坐标的 -Z 指向镜头前方。 */
export interface ShaderScene {
  /** 光影读取的群系和天气。animation 跟随正在显示的雨雪图层，强度 0–1。 */
  climate?: { biome?: string; weather: 'animation' | 'clear' | 'rain' | 'snow' | 'thunder'; strength: number };
  /** 一天 24000 刻，speed 是每秒推进的刻数，0 表示固定。 */
  worldTime?: { start: number; speed: number };
  /** 建议启用光影的闭区间（秒）。工程中的显式设置优先。 */
  interval?: { from: number; to: number };
  /** 镜头相对位置，亮度 0–15，颜色 #RRGGBB。 */
  light?: { position: [number, number, number]; level: number; color?: string };
}

/** 为整棵子树指定光影通道，overlay 保留原材质，最后叠加。 */
export type ShaderLayer = 'overlay' | 'terrain' | 'entities' | 'block' | 'hand' | 'textured' | 'basic' | 'skybasic' | 'skytextured' | 'water';

export interface SetupContext {
  /** setup 时声明场景光照，传纯函数可逐帧计算关键帧。没有本机光影包时仍可使用镜头灯。 */
  setShaderScene(scene: ShaderScene | ((t: number) => ShaderScene)): void;
  /** 返回工程指定的时间、区间和灯光副本。可在 update(t) 读取，不包含包标识、选项或文件。 */
  getShaderScene(): ShaderScene;
  /** 指定物体所在的光影通道，可附游戏资源 ID。普通界面和文字默认不参与。 */
  setShaderLayer(object: THREE.Object3D, layer: ShaderLayer, id?: string): void;
  /** three.js（r187）。只声明了常用的类和成员，见本文件末尾的 THREE 命名空间；没列出的成员运行时照样可用 */
  THREE: typeof THREE;
  /** 动画编辑器里写的脚本（动画自己的代码，另成一个模块）。普通模板恒为 null */
  readonly script: ((api: unknown) => unknown) | null;
  /** 参数值（manifest 的 params 声明）。已经清洗过：类型不对的回到默认值，越界的钳制，缺的补默认值 */
  params: Readonly<ParamValues>;
  /** 舞台：设计单位下的宽高（短边恒为 1080，原点在中心，+y 向上）、宽高比、帧率、像素比例 */
  stage: Readonly<StageInfo>;
  /** 往里加东西的场景。setup 结束后引擎回收场景里剩下的几何体和材质 */
  scene: THREE.Scene;
  /** 当前相机。默认是正交相机，刚好覆盖整个舞台 */
  camera: THREE.Camera;
  /** 换相机（比如换成 createStageCamera 建的透视相机） */
  setCamera(camera: THREE.Camera): void;
  /** 建一台透视相机（fov 是垂直视角，度），位置已算好，z = 0 平面恰好填满舞台 */
  createStageCamera(opts: { fov: number }): THREE.PerspectiveCamera;
  /** 贴图、方块、物品。都在 setup 里 await 完，update 里不要再取 */
  resources: {
    /** setup 时传入 video 参数；未选或本机缺失时返回 null。参考底片仅供交互预览。 */
    video(value: ParamValue | undefined, opts?: { referenceOnly?: boolean }): Promise<VideoHandle | null>;
    /**
     * 已设好过滤和色彩空间的贴图；缺失时返回占位图并记一条警告。.mcmeta 动画由引擎按 t 自动播放。
     * filter：放大时的过滤，'nearest'（默认，像素画放大后是清楚的方块）或 'linear'（非像素画的贴图，例如手绘风格的界面框、图标，
     * 放大后平滑）。缩小时两种都用多级纹理。同一张贴图两种过滤会得到两个不同的贴图对象
     */
    texture(id: string, opts?: { filter?: TextureFilter }): Promise<THREE.Texture>;
    /**
     * 可选贴图：资源栈里没有时返回 null，不记警告。用来按游戏版本依次试几个路径
     * （例如先试 1.20.2 起的 gui/sprites/…，没有再退回旧的图集），或者在缺素材时换一种画法
     */
    texture(id: string, opts: { optional: true; filter?: TextureFilter }): Promise<THREE.Texture | null>;
    /**
     * 可选方块：方块目录里没有这个 ID，或者它用到的贴图（按方块目录：六个面和侧面叠加层）在资源栈里不全时返回 null，
     * 不记警告。没有原版素材时换一种画法（例如纯色的立方体），而不是一片品红黑的占位图
     */
    block(id: string, opts: { shading?: boolean; optional: true; textures?: TextureSwaps; clean?: number; color?: string }): Promise<BlockHandle | null>;
    /** 方块目录里的方块；不认识的 ID 用占位贴图的立方体并记一条警告。textures 换掉其中几张贴图；clean 同 StructureOptions.clean；color（#RRGGBB）是染色，草方块、树叶这些只染按群系着色的面，别的整块染 */
    block(id: string, opts?: { shading?: boolean; textures?: TextureSwaps; clean?: number; color?: string }): Promise<BlockHandle>;
    /**
     * 这个方块掉碎屑时用的贴图（模型里的 particle，没有时用方块底面的），color 是要乘上的颜色。
     * state 可以带方块状态。没有素材时是占位贴图
     */
    blockParticle(state: string, opts?: { textures?: TextureSwaps }): Promise<BlockParticle>;
    /**
     * 可选物品：物品目录和方块目录里都没有这个 ID，或者它用到的贴图（物品按物品目录的那一张，方块 ID 按方块的全部贴图）
     * 在资源栈里不全时返回 null，不记警告
     */
    item(id: string, opts: { optional: true; textures?: TextureSwaps }): Promise<ItemHandle | null>;
    /** 物品目录里的物品（方块 ID 按方块渲染）；不认识的 ID 用占位贴图并记一条警告。textures 换掉其中几张贴图 */
    item(id: string, opts?: { textures?: TextureSwaps }): Promise<ItemHandle>;
    /**
     * 贴图的 .mcmeta 动画（同步，setup 和 update 里都能调）：在自己的着色器里采样动画贴图时，按它算 t 时刻取哪一帧。
     * 不是动画贴图（没有 .mcmeta 动画、占位图、不是 texture() 给的贴图）时为 null
     */
    animation(texture: THREE.Texture): TextureAnimation | null;
    /**
     * 可选结构（docs/structures.md 6.2）：结构不存在（这台电脑上没有这个导入的结构、没有原版素材）、读不了或超出网格预算时
     * 返回 null，不记警告。模板据此换一种画法。只有超出预算时才调用 onBudgetExceeded，便于提示图层和修正办法
     */
    structure(id: string, opts: StructureOptions & { optional: true; onBudgetExceeded?: (kind: 'triangles' | 'drawCalls', limit: number) => void }): Promise<StructureHandle | null>;
    /** 结构：id 可以直接是 structure 参数的值。不存在或超出预算时装载失败并给出原因 */
    structure(id: string, opts?: StructureOptions): Promise<StructureHandle>;
    /** 用户的模型（.bbmodel，docs/model-editor.md）：id 是模型库里的 ID。这台电脑上没有、读不了时返回 null，不记警告 */
    model(id: string, opts: { optional: true }): Promise<ModelHandle | null>;
    /** 同上，没有时装载失败 */
    model(id: string, opts?: { optional?: false }): Promise<ModelHandle>;
    /** 仅在 setup 中 await。用资源栈的放置模型搭建结构，缺模型的格子显示黑紫占位并记入 warnings。 */
    buildStructure(input: StructureInput, opts?: StructureOptions): Promise<StructureHandle>;
    /**
     * 玩家模型（皮肤的头、身体、手臂、腿和外套层，游戏实体的明暗）。skin 可以直接是 skin 参数的值（皮肤库里的用户皮肤或默认皮肤），
     * 也可以是贴图 ID；null 是粗手臂的默认皮肤。默认皮肤运行时从资源栈取（粗手臂 entity/player/wide/steve，细手臂 entity/player/slim/alex）。
     * 旧版 64 × 32 皮肤照游戏补成 64 × 64。细手臂默认跟着皮肤的 model，opts.slim 可以改。
     * 用户皮肤不在了（被删了）时用同一种手臂的默认皮肤并记一条警告（工程里的引用不动）；
     * 默认皮肤或贴图取不到时，可选的返回 null、不记警告。opts.hideBody 为 true 时跳过皮肤读取，只显示装备。
     */
    player(skin: PlayerSkin, opts: PlayerOptions & { optional: true }): Promise<PlayerHandle | null>;
    /** 玩家模型；皮肤取不到时用占位贴图并记一条警告 */
    player(skin: PlayerSkin, opts?: PlayerOptions): Promise<PlayerHandle>;
    /**
     * 生物和实体渲染的方块（箱子、潜影盒、头颅、床、旗帜、盾牌、潮涌核心、饰纹陶罐、钟、铜傀儡雕像）的模型（F5）：id 如 'minecraft:zombie'、'minecraft:chest'、'minecraft:dragon_head'、'minecraft:bed'、'minecraft:banner'、'minecraft:shield'、'minecraft:copper_golem_statue'（变种是姿势，氧化了的写 'exposed/sitting'），变种见 EntityOptions.variant，玩家头的皮肤见 EntityOptions.skin，旗帜、盾牌的图案见 EntityOptions.patterns，人形怪的盔甲见 EntityOptions.armor，手里拿的东西见 EntityOptions.items。
     * 贴图运行时从资源栈取（用户游戏的原版素材）。不认识的 id 或变种：可选的返回 null，否则装载失败；
     * 贴图取不到时：可选的返回 null、不记警告，否则用占位贴图并记一条警告
     */
    entity(id: string, opts: EntityOptions & { optional: true }): Promise<EntityHandle | null>;
    /** 实体模型；贴图取不到时用占位贴图并记一条警告 */
    entity(id: string, opts?: EntityOptions): Promise<EntityHandle>;
  };
  /** 用资源栈里的字体排一段文字 */
  text: {
    /** 建一个文字对象；字体已在 setup 之前载好，所以是同步的 */
    create(opts: TextOptions): TextObject;
    /**
     * 取字形的像素（同步）：和 create 同一套排版、字体和退回，返回内容框里每一格有没有墨（TextBitmap）。
     * 只算正文：粗体、删除线算墨（下划线画在内容框下面，不在结果里）；阴影、描边不算；斜体不错切；乱码字按原字形。
     * 用来拿文字拼方块、粒子这类效果
     */
    rasterize(opts: TextRasterOptions): TextBitmap;
  };
  /** 贴图四边形，可带九宫格 */
  sprite: { /** 用一张贴图建精灵；中心在原点 */ create(texture: THREE.Texture, opts?: SpriteOptions): SpriteObject };
  /**
   * 离屏合成（预合成、轨道遮罩；docs/02-engine.md 2.12）：一组子对象先画进引擎管的离屏缓冲，再作为一个平面显示，
   * 整体不透明度、混合方式、遮罩作用在压平之后的结果上。只能在 setup 里创建
   */
  compositions: CompositionApi;
  /**
   * 将 manifest.templateLayers 里声明的确切版本放进独立合成。只能在 setup 时创建一层，不能递归。
   * 预览遇到缺失的依赖返回 null 并报告，导出会拒绝该工程。实例随父模板释放。
   */
  templates?: {
    /** 按已声明的模板 ID 和版本创建独立实例。参数取自该图层，素材限定在对应版本的资源中。 */
    create(ref: { id: string; version: string }, params: ParamValues): Promise<LayerTemplateInstance | null>;
  };
  /** 带种子的随机数（种子取模板的 seed 参数）。同一个 key 总是给出同一串数，不同 key 互不影响。在 setup 里预先算好，update 里只查表 */
  random(key?: string): Rng;
  /** 带种子的连续二维噪声（simplex），值约在 [-1, 1]；同样的输入总是同样的输出 */
  noise2D(x: number, y: number, key?: string): number;
  /** 缓动函数：预设名（如 ease.cubicInOut）、bezier(x1, y1, x2, y2)、from(easing 参数的值) */
  ease: EaseLibrary;
  /** 常用的数学小工具 */
  math: MathHelpers;
  /** 时间工具 */
  time: { /** t 在 [start, start + duration] 里的进度，钳制到 [0, 1] */ segment(t: number, start: number, duration: number): number };
  /** 音频提示 */
  audio: { /** 在时刻 at（秒）播放音效事件；只能在 setup 里调用。sound 为 null 时什么也不做 */ cue(sound: string | null, at: number, opts?: AudioCueOptions): void };
  /** 记一条警告，显示在应用里（一次装载最多 50 条） */
  warn(message: string): void;
}

/**
 * ctx.audio.cue 的选项。position 是可选的空间音效字段（2026-11 反馈）：声源相对听者的位置，单位是格（方块），
 * +x 右、+y 上、-z 正前方。宿主打开“空间音效”时按原版的规则处理：线性衰减（默认 16 格外听不到）、按左右方位定声像；
 * 只对单声道音效生效。模板自己决定画面怎样对应到格（例如把舞台的半宽当作 8 格、听者站在画面前 6 格）。
 * 不给 position 的 cue 和以前一样，不做空间处理。
 */
export interface AudioCueOptions {
  gain?: number;
  rate?: number;
  pan?: number;
  /** 从音频文件中略过多少秒再开始播放，不受播放速率影响 */
  offset?: number;
  /** 对应模板图层已裁去的播放秒数，按最终播放速率和变体音高换算源文件入点，不重新淡入 */
  trimStart?: number;
  /** 在时间轴上最多播多少秒。不写时播到文件末尾 */
  duration?: number;
  /** 在线性增益上淡入、淡出的时间轴秒数 */
  fadeIn?: number;
  fadeOut?: number;
  /** 最多 256 个音量关键帧。t 从声音开始计秒，严格递增。v 是 0–2 倍的线性增益，叠乘在 gain 和淡入淡出上。 */
  gainKeys?: readonly { t: number; v: number }[];
  position?: { x: number; y: number; z: number };
}

/**
 * 动画贴图（.mcmeta）：整张图按行优先排着若干帧。引擎给的贴图是整张图、各帧原样，引擎自己的材质（精灵、方块、物品）
 * 按 t 自动播放。自己写着色器时：uv = offset(帧) + 帧内坐标（0–1）× repeat；interpolate 的贴图再按 mix 混合下一帧：
 * mix(texture(tex, offset(index) + f × repeat), texture(tex, offset(next) + f × repeat), mix)。
 * 引擎自己播放时在 8 位 sRGB 值上混（同游戏），着色器里采样出来是线性值，混出来的中间调和引擎的会差一两个 8 位值。
 */
export interface TextureAnimation {
  /** 一帧的宽高（像素） */
  readonly frameWidth: number;
  readonly frameHeight: number;
  /** 图里的帧数 */
  readonly frameCount: number;
  /** .mcmeta 的 interpolate：两帧之间按游戏刻混合 */
  readonly interpolate: boolean;
  /** 一帧占整张贴图的比例（UV） */
  readonly repeat: readonly [number, number];
  /** 第 index 帧左下角的 UV（three 的 UV，v 向上）；index 是图里的帧序号，越界抛 RangeError */
  offset(index: number): [number, number];
  /** t 时刻（秒）的帧：t 的纯函数，和引擎自己播放时一致 */
  frameAt(t: number): TextureFrame;
}

export interface TextureFrame {
  /** 显示的帧（图里的序号） */
  index: number;
  /** interpolate 时是播放序列里的下一帧，否则同 index */
  next: number;
  /** next 的权重（0 ≤ mix < 1）：interpolate 时每个游戏刻（1/20 秒）跳一次，帧内第 0 刻是 0；否则恒为 0 */
  mix: number;
}

/** 方块的六个面：上、下、北（-z）、南（+z，朝向默认相机）、东（+x）、西（-x） */
export type BlockFace = 'up' | 'down' | 'north' | 'south' | 'east' | 'west';

/** 方块碎屑的样子：在 texture 上随便裁一小块。贴图是引擎缓存里的，模板不要释放 */
export interface BlockParticle {
  texture: THREE.Texture;
  /** #RRGGBB */
  color: string;
}

export interface BlockHandle {
  /** 边长为 1 的方块，中心在原点，模板自己缩放 */
  single(): THREE.Object3D;
  /** 建 count 个实例（一次绘制）；用 setMatrix 等摆放，每帧改完调用一次 commit() */
  instanced(count: number): BlockInstances;
  /**
   * 方块某个面用的贴图（按方块目录；不含草方块侧面的叠加层，不带面明暗和着色），供着色器平铺等用途。
   * 返回引擎缓存里的贴图：模板不要释放它，也不要改它的属性（例如 wrapS）。
   */
  faceTexture(face: BlockFace): THREE.Texture;
}

export type PlayerPartName = 'head' | 'body' | 'rightArm' | 'leftArm' | 'rightLeg' | 'leftLeg';

/** 一个部件的转动（度，在玩家自己的坐标里：x 往前抬手为负，y 左右，z 侧摆） */
export interface PartRotation {
  x?: number;
  y?: number;
  z?: number;
}

/**
 * 玩家的姿势（度）：bodyYaw 是整个人的朝向（和游戏的 yaw 一样：0 朝南 +z，90 朝西 −x）；headYaw、headPitch 是头相对身体的转动
 * （低头为正）；parts 是各部件额外的转动
 */
export interface PlayerPose {
  bodyYaw?: number;
  headYaw?: number;
  headPitch?: number;
  parts?: Partial<Record<PlayerPartName, PartRotation>>;
  /**
   * 穿着鞘翅时翅膀张开的程度（0–1）：0 是站着时收拢的样子（默认），1 是平飞时完全张开；中间的值照游戏线性插值
   * （游戏里俯冲越陡越收拢：张开程度 = 1 − (下降速度在速度里的比例)^1.5）。没穿鞘翅时不起作用
   */
  elytraSpread?: number;
  /**
   * 蹲下（游戏的潜行姿势）：身体前倾、头和手臂跟着下来、腿往后，整个人矮 2 像素；pose.parts 的转动加在蹲下的姿势上。
   * 穿着鞘翅时翅膀换成蹲下的样子（这时 elytraSpread 不起作用，同游戏）
   */
  crouch?: boolean;
  /** 肘和膝盖弯多少度（0–150，0 是伸直）；创建时要写 bend: true，否则不起作用 */
  bends?: LimbBends;
  /** 手里的东西在原来的放法上再挪、再转、再放大 */
  grip?: HeldGrip;
  /** 手和脚要够到的地方：在别的姿势都摆好以后，肘和膝自己弯过去；创建时要写 bend: true，否则不起作用 */
  reach?: LimbGoals;
  /** 表情；创建时要写 face，否则不起作用 */
  face?: FacePose;
  /** 披风怎么飘；创建时要写 cape，否则不起作用。不写时自然垂着 */
  cape?: CapePose;
  /** 部件再转一点 */
  swing?: PartSwings;
  /** 受伤的红色（0–1）：皮肤和五官变红，盔甲、披风和手里的东西不变，和游戏一样 */
  hurt?: number;
  fall?: FallPose;
}

/**
 * 部件或骨骼名 → 在别的姿势都摆好以后再绕自己的关节转多少：转轴方向 × 度数，方向是 handle.object 的父坐标（同 anchor）。
 * 头发、尾巴跟着晃用；下级跟着上级一起转。手脚要够到目标时先转再够
 */
export type PartSwings = Readonly<Record<string, readonly [number, number, number]>>;
/** 披风：贴图 ID（披风的 64 × 32 格式，或任何一张图，整张铺上去）；不给或取不到时是一块纯色 */
export interface PlayerCape {
  texture?: string;
  /** #RRGGBB，默认暗红 */
  color?: string;
}
/** 披风的样子：[往后抬多少度（0 贴着后背，90 水平），往角色左边歪多少度]。上下两头分开给，中间均匀变过去，就弯了 */
export interface CapePose {
  top?: readonly [number, number];
  bottom?: readonly [number, number];
}
/** 倒下：绕脚底转到躺平。朝向是角色自己的前后左右 */
export interface FallPose {
  /** 0 站着，1 躺平；可以稍微过头 */
  amount: number;
  to?: 'left' | 'right' | 'front' | 'back';
  /** 身体中线到着地那一面多远（格）：倒下时抬起这么多，不陷进地里。默认 0 */
  half?: number;
}
/** 脸上的一块（皮肤像素）：[x, y, 宽, 高]，脸的左上角是 (0, 0)、一共 8 × 8，从正面看 */
export type FaceRect = readonly [number, number, number, number];
/** 会动的五官：在脸前面贴小方块盖住皮肤上画的眼睛和嘴。不做表情时除了眉毛什么都不画，还是皮肤原来的脸 */
export interface PlayerFace {
  /** 皮肤上右眼（画面左边）、左眼、嘴在哪里；默认是史蒂夫的位置 */
  rightEye?: FaceRect;
  leftEye?: FaceRect;
  mouth?: FaceRect;
  /** false：不画眉毛（皮肤自己画了的时候）。默认画，颜色是头发 */
  brows?: boolean;
  /** 五官画在头的外套层（帽子）前面：眼睛画在外套上的皮肤用 */
  over?: boolean;
  /** 颜色（#RRGGBB）；不写的从皮肤上取，嘴、牙齿、舌头有固定的默认色 */
  colors?: { white?: string; iris?: string; lid?: string; lash?: string; brow?: string; mouth?: string; teeth?: string; tongue?: string };
}
/** 这一刻的表情；都不写就是皮肤原来的脸。左右是角色自己的左右 */
export interface FacePose {
  /** 眼珠：x −1 往角色的右边（画面左边）、1 往左边；y 1 往上 */
  eyeX?: number;
  eyeY?: number;
  /** 眼皮：0 睁着，1 闭上 */
  lidRight?: number;
  lidLeft?: number;
  /** 眉毛：1 抬起，−1 压低 */
  browRight?: number;
  browLeft?: number;
  /** 1 皱眉（生气），−1 八字眉（难过） */
  browTilt?: number;
  /** 嘴：张开 0–1；宽 −1（嘟嘴）到 1（咧开）；嘴角 −1（往下）到 1（笑） */
  mouthOpen?: number;
  mouthWide?: number;
  smile?: number;
}

/** 手（手臂末端的中心）或脚（脚底的中心）要够到的一点 */
export interface LimbGoal {
  /** 在 handle.object 所在的坐标系里；object 没动过时单位是格，和 object 的坐标一样 */
  point: readonly [number, number, number];
  /** 0 是原来的姿势，1 是够到目标（默认 1），中间混合 */
  weight?: number;
  /** 肘或膝绕“肩到手、胯到脚”的连线转多少度 */
  pole?: number;
}
export interface LimbGoals {
  rightHand?: LimbGoal;
  leftHand?: LimbGoal;
  rightFoot?: LimbGoal;
  leftFoot?: LimbGoal;
  /** 脚伸直了还够不到时，身体往下沉到够得着（最多半格） */
  settle?: boolean;
}

/** 弯肘、弯膝（度，0–150）：前臂往前弯，小腿往后弯。游戏的模型没有关节，这是把手臂和腿从中间切开做的 */
export interface LimbBends {
  rightElbow?: number;
  leftElbow?: number;
  rightKnee?: number;
  leftKnee?: number;
}

/** 手里一件东西的微调：绕握着的地方，在游戏的放法之后加。位移的单位是皮肤像素（1/16 格），按手臂垂下时角色自己的方向：x 往角色的左边、y 往上、z 往前；转角是度，和部件的转动同向 */
export interface HandGrip {
  x?: number;
  y?: number;
  z?: number;
  rotX?: number;
  rotY?: number;
  rotZ?: number;
  scale?: number;
}
export interface HeldGrip {
  mainHand?: HandGrip;
  offHand?: HandGrip;
}

/** ctx.resources.player() 的选项 */
/** player() 的皮肤：skin 参数的值、贴图 ID，或 null（粗手臂的默认皮肤） */
export type PlayerSkin = string | { source: 'default'; model: 'wide' | 'slim' } | { source: 'user'; id: string; model: 'wide' | 'slim' } | { source: 'preset'; texture: string; model: 'wide' | 'slim' } | null;
export interface PlayerOptions {
  /** 细手臂（3 像素宽，Alex 那种）；默认 false */
  slim?: boolean;
  /** 一开始的姿势 */
  pose?: PlayerPose;
  /** 只展示装备，保留姿势和脚底原点，不读取皮肤或创建身体网格。默认 false。 */
  hideBody?: boolean;
  /** 盔甲（头盔、胸甲、护腿、靴子），贴图运行时从资源栈取；取不到的那件跳过并记一条警告 */
  armor?: PlayerArmor;
  /** 手里拿的东西（右手是主手）；拿着东西的那只手按游戏的 ITEM 姿势往前抬 18°（加在 pose.parts 上） */
  items?: HeldItems;
  /** 给四肢加上肘和膝盖（pose.bends）。默认 false，几何和游戏一样 */
  bend?: boolean;
  /** 会动的五官（pose.face）；没有身体网格时不起作用 */
  face?: PlayerFace;
  /** 皮肤的“净面”，0–1，默认 0：相近的颜色并成一种，五官、发际线和衣服的边界不动。只管皮肤，不管盔甲和物品 */
  clean?: number;
  /** 披风（pose.cape）；穿着鞘翅时不画，和游戏一样 */
  cape?: PlayerCape;
  /** 换掉盔甲、鞘翅、手里和头上物品的几张贴图（皮肤用 skin）；物品自己写了 textures 时以它的为准 */
  textures?: TextureSwaps;
}

/**
 * 换掉的贴图：原来的贴图 ID（如 'minecraft:item/iron_sword'）→ 换成的贴图 ID。只影响这一个句柄；
 * 尺寸和原来一样时沿用原来的 .mcmeta 动画；换成的那张取不到时用原来的并记一条警告。最多 64 张
 */
export type TextureSwaps = Readonly<Record<string, string>>;
/** 手里拿的一件物品：物品 ID（带命名空间，如 'minecraft:iron_sword'），或 { id, enchanted }（enchanted 不写时按物品自带的光效，同 item().single 的 glint） */
export type HeldItem = string | { id: string; enchanted?: boolean; textures?: TextureSwaps };
/** 两只手里的东西：mainHand 在右手（游戏默认的主手），offHand 在左手。物品按资源栈里的物品模型画（盾牌、旗帜、头颅这些按实体模型），放法照游戏的第三人称 */
export interface HeldItems {
  mainHand?: HeldItem;
  offHand?: HeldItem;
}

/** 盔甲材质（海龟壳只有头盔；鞘翅只能穿在胸部，代替胸甲，翅膀的张开程度见 PlayerPose.elytraSpread） */
export type ArmorMaterial = 'leather' | 'chainmail' | 'iron' | 'gold' | 'diamond' | 'netherite' | 'copper' | 'turtle_scute' | 'elytra';
/** 一件盔甲：材质名，或带染色、附魔的写法（color 是 #RRGGBB，只对皮革有效，默认 #A06540；enchanted 为真时有附魔光效） */
export type ArmorPiece = ArmorMaterial | { material: ArmorMaterial; color?: string; enchanted?: boolean };
export interface PlayerArmor {
  /**
   * 头上：盔甲（材质名或 { material, … }），或戴在头上的物品 { item }（游戏里头盔和头颅、雕刻过的南瓜是同一个槽）——
   * 头颅（'minecraft:zombie_head' 这些）按头颅模型放大 1.1875 倍，别的物品按物品模型的 head 视角（同游戏的 CustomHeadLayer）
   */
  head?: ArmorPiece | { item: HeldItem };
  chest?: ArmorPiece;
  legs?: ArmorPiece;
  feet?: ArmorPiece;
}

/** 部位上的哪一点：pivot 是关节（骨骼的轴心），center 是这个部位的正中，end 是它离关节最远那一面的中心（手掌、脚底），under 是静止时朝下那一面的中心（头的下巴底下） */
export type AnchorAt = 'pivot' | 'center' | 'end' | 'under';

/** 玩家模型：object 加进场景（1 格 = 1 单位，脚底中心在原点，y 朝上）；setPose 随时改姿势（在 update 里按 t 算） */
export interface PlayerHandle {
  readonly object: THREE.Group;
  setPose(pose: PlayerPose): void;
  /** 站着时手臂的轻微摆动（游戏的样子），age 是 tick 数（t × 20）；返回的转动可以放进 pose.parts */
  idleArms(age: number): { rightArm: PartRotation; leftArm: PartRotation };
  /**
   * 这个部位现在在哪里（按最近一次 setPose，含弯肘弯膝和 reach）：在 object 的父坐标里的矩阵，写进 out 并返回。
   * 朝向从静止姿势算起，站直时就是 object 自己的朝向。at 默认 'pivot'；没有这个部位时返回 null
   */
  anchor(part: PlayerPartName, at?: AnchorAt, out?: THREE.Matrix4): THREE.Matrix4 | null;
}

/** ctx.resources.entity() 的选项 */
export interface EntityOptions {
  /** 变种（箱子 'normal'、'trapped'、'christmas'、'ender'、铜箱子；潜影盒、潜影贝的 16 种颜色或 'default'；床、旗帜是 16 种颜色，盾牌是 'default'（没有图案）或底色）；不写时用第一个 */
  variant?: string;
  /** 幼年：有专门幼年模型的生物按幼年的模型和贴图画（游戏里的大小），别的整体缩小一半 */
  baby?: boolean;
  /** 染色（#RRGGBB）：羊毛的颜色 */
  color?: string;
  /**
   * 旗帜（minecraft:banner、minecraft:wall_banner）、盾牌（minecraft:shield，变种是底色时）的图案，按顺序叠在底色上，最多 16 层。
   * pattern 是图案名（'stripe_bottom'、'creeper'…，贴图在 entity/banner/ 或 entity/shield/ 下），color 是 16 种染料的名字（'red'、'light_blue'…）
   */
  patterns?: readonly { pattern: string; color: string }[];
  /** 换掉本体、各层、盔甲、手里和头上物品的几张贴图；物品自己写了 textures 时以它的为准 */
  textures?: TextureSwaps;
  /** 玩家头（minecraft:player_head）的皮肤，取值和 player() 的一样；不写是默认的粗手臂皮肤。别的实体不认这一项 */
  skin?: PlayerSkin;
  /**
   * 盔甲，写法同 player() 的 armor：人形的怪（僵尸、尸壳、溺尸、僵尸村民、巨人，骷髅、流浪者、沼骸、凋灵骷髅、焦骸，猪灵、猪灵蛮兵、僵尸猪灵）按各自的盔甲网格穿上，
   * 跟着部件动；别的实体不认这一项（记一条警告）
   */
  armor?: PlayerArmor;
  /**
   * 手里拿的东西（右手是主手），放法照游戏的 ItemInHandLayer：人形的怪（僵尸、骷髅、猪灵几家、僵尸村民）和灾厄村民一家；
   * 手臂姿势照各自的渲染器（僵尸照旧平举；骷髅 aggressive 时主手拿弓就端弓，控制量 bow 跟着手里的物品，pose.controls 写了以写的为准；
   * 灾厄村民、猪灵的手势仍用 armPose）。卫道士只在 armPose 不是交叉时、唤魔者只在施法时、幻术师只在施法或拉弓时画手里的东西（同游戏）。
   * 狐狸、海豚叼在嘴里，熊猫坐着时抱在爪子里（只认 mainHand，按物品掉在地上的样子画）。别的实体不认这一项（记一条警告）
   */
  items?: HeldItems;
  /** 给四肢加上肘和膝盖（pose.bends）：只有人形的（有 right_arm、left_arm、right_leg、left_leg）能用，别的记一条警告 */
  bend?: boolean;
  pose?: EntityPose;
  optional?: boolean;
}

/** 实体的姿势：模板在 update(t) 里按 t 算好再给（不按真实时间自己动） */
export interface EntityPose {
  /** 身体朝向（度，顺时针，0 时正面朝 +z） */
  yaw?: number;
  /** 有名字的控制量（见 handle.controls）：箱子 lid、潜影盒 open、潜影贝 peek（0–1）；生物 headYaw、headPitch（度）、walk（走路的相位，走过的格数左右）、walkAmount（0–1） */
  controls?: Readonly<Record<string, number>>;
  /** 在控制量算出的姿势上再加的部件转动（度，部件名见 handle.parts） */
  parts?: Readonly<Record<string, PartRotation>>;
  /** 受伤的红色（0–1） */
  hurt?: number;
  /** 弯肘、弯膝，同 PlayerPose.bends（创建时要写 bend: true） */
  bends?: LimbBends;
  /** 手里的东西的微调，同 PlayerPose.grip（叼在嘴里、抱在爪子里的不认） */
  grip?: HeldGrip;
  /** 手和脚要够到的地方，同 PlayerPose.reach */
  reach?: LimbGoals;
  /** 部件再转一点，同 PlayerPose.swing */
  swing?: PartSwings;
  fall?: FallPose;
}

/** 实体模型：object 加进场景（1 格 = 1 单位，底面中心在原点，y 朝上，正面朝 +z，和 player() 一样） */
export interface EntityHandle {
  readonly id: string;
  readonly variant: string;
  readonly object: THREE.Group;
  readonly parts: readonly string[];
  readonly controls: readonly string[];
  setPose(pose: EntityPose): void;
  /** 部件（见 parts）现在在哪里，同 PlayerHandle.anchor */
  anchor(part: string, at?: AnchorAt, out?: THREE.Matrix4): THREE.Matrix4 | null;
}

/** 模型播放到哪里：模板在 update(t) 里按 t 算好再给。不写 animation 时是静止姿势 */
export interface ModelPlayback {
  /** 动作名（见 handle.animations） */
  animation?: string;
  /** 从动作开头起过了几秒；小于 0 时是静止姿势 */
  seconds?: number;
  /** 不写时照文件里的设置：once 播完回到静止姿势，hold 停在最后，loop 循环 */
  loop?: 'once' | 'loop' | 'hold';
  /** 按骨骼名加在动作（没有动作时是静止姿势）上的姿势；重名的骨骼一起动 */
  bones?: Readonly<Record<string, ModelBonePose>>;
  /** 骨骼名 → 它的末端要够到的地方：这块骨骼和上一层的骨骼一起转过去，在动作和 bones 都算好以后。骨骼没有上一层骨骼时不起作用 */
  reach?: Readonly<Record<string, ModelBoneGoal>>;
  /** 骨骼再转一点，同 PlayerPose.swing；在 bones 之后、reach 之前 */
  swing?: PartSwings;
}

export interface ModelBoneGoal extends LimbGoal {
  /** 末端在哪里：从骨骼的轴心算起，模型像素，方向同 ModelBonePose。不写时是这块骨骼的形状离轴心最远那一面的中心 */
  tip?: readonly [number, number, number];
}

/** 一块骨骼的增量，方向和 handle.object 一致：+x 右、+y 上、+z 是模型的正面 */
export interface ModelBonePose {
  /** 模型像素（16 个是 1 格） */
  position?: readonly [number, number, number];
  /** 度，绕骨骼自己的轴心 */
  rotation?: readonly [number, number, number];
  /** 一个数是等比；三个数是骨骼自己的左右、上下、前后 */
  scale?: number | readonly [number, number, number];
}

/** 用户的模型：object 加进场景（1 格 = 16 个模型像素 = 1 单位，模型的原点在原点，y 朝上，正面朝 +z，和 entity() 一样） */
export interface ModelHandle {
  readonly id: string;
  readonly object: THREE.Group;
  /** 骨骼名，按文件里的顺序；可能重名 */
  readonly bones: readonly string[];
  readonly animations: readonly { name: string; length: number; loop: 'once' | 'loop' | 'hold' }[];
  /** 静止时的范围（格） */
  readonly bounds: { readonly min: readonly [number, number, number]; readonly max: readonly [number, number, number] };
  setPose(playback?: ModelPlayback): void;
  /** 骨骼（见 bones，重名时取第一块）现在在哪里，同 PlayerHandle.anchor；骨骼放大时矩阵也放大 */
  anchor(bone: string, at?: AnchorAt, out?: THREE.Matrix4): THREE.Matrix4 | null;
  /** 画很多份：每次 set 用 object 那一刻的姿势，所以各份的姿势可以不同 */
  copies(count: number): ObjectCopies;
}

/**
 * 同一个结构或模型的很多份，网格和贴图只有一份。只在 setup 里建；最多 256 份，三角形、半透明的面太多时抛错。
 * 各份不可见时传不透明度 0。StructureMesh.object、ModelHandle.object 本身照旧，不在这些份里
 */
export interface ObjectCopies {
  /** 加到场景里 */
  object: THREE.Object3D;
  count: number;
  /** 第 index 份放在哪儿、不透明度（0–1，默认 1；没设过的不画） */
  set(index: number, matrix: THREE.Matrix4, opacity?: number): void;
  /** 一帧里改完所有份后调用一次 */
  commit(): void;
}

/** 即时结构。使用与导入结构相同的尺寸、状态、方块实体和绘制预算。 */
export interface StructureInput {
  /** 格数 X、Y、Z。每轴 1–1024，体积不超过 256³。 */
  size: readonly [number, number, number];
  /** 第 0 项必须是空气。例：['air', 'oak_stairs[facing=east,half=bottom]']。 */
  palette: readonly string[];
  /** 恰好 X × Y × Z 个调色板下标，格 (x,y,z) 的下标为 (y * Z + z) * X + x。 */
  blocks: ArrayLike<number>;
  /** 每格至多一项，data 使用导入结构的方块实体白名单，例如 { kind: 'chest' }。 */
  blockEntities?: readonly { index: number; data: Readonly<Record<string, unknown>> }[];
}

/** ctx.resources.structure() 和 buildStructure() 的选项 */
export interface StructureOptions {
  /** 面明暗，默认 true */
  shading?: boolean;
  /** 再隐藏这些方块名（例如 'minecraft:water'） */
  hide?: readonly string[];
  /**
   * 剖开看（docs/structures.md 13.7）：不剔除方块之间互相挡住的面，用 setBlock 藏起一部分方块（顶盖、近处的墙、某层以上）时
   * 露出来的是里面方块的面而不是空洞。三角形大约多 3–6 倍，默认 false
   */
  cutaway?: boolean;
  /**
   * 带上每个方块的发光等级（灯笼、荧石、点着的熔炉……），默认 false。放进带灯光的合成时，Composition.setSurface 的 emission
   * 只加在会发光的方块上，按等级 ÷ 15 折算；不开时加在整个结构上
   */
  luminance?: boolean;
  /** 换掉其中几张贴图：用到它们的方块都跟着变 */
  textures?: TextureSwaps;
  /**
   * “净面”，0–1，默认 0：把方块贴图的碎噪点压成大片纯色，留下砖缝、木板缝、矿点这些成片的结构和零星几个点，树叶的洞填实。
   * 按资源栈里的贴图现算，带动画的和边长超过 128 的不动。小于 1 时和原贴图混合
   */
  clean?: number;
  /**
   * 能单独动的格子（docs/structures.md 6.6），最多 256 个：从整个结构的网格里拿出来单独画，用 StructureMesh.cells 控制，
   * 露出来的邻居照常有面。at 是格坐标（可以是空气，那时要给 states）；states 是除了原来的样子以外要换成的方块状态，
   * 和原来是同一种方块时可以只写变了的状态。门的上下两半、床、大箱子按一个算。和 copies() 不能一起用；
   * 和 cutaway 一起用时，这些格子也留在整个结构的网格里
   */
  movable?: readonly { at: readonly [number, number, number]; states?: readonly string[] }[];
}

/** 结构（导入的 .litematic、.schem、.nbt 或原版结构；docs/structures.md 6.2） */
export interface StructureHandle {
  readonly id: string;
  /** 格数 X、Y、Z */
  readonly size: readonly [number, number, number];
  /** 画出来的方块数（不含空气、隐藏的、一个面都看不见的） */
  readonly blockCount: number;
  /** 解析和烘焙的提示（隐藏了哪些方块、哪些用了近似画法） */
  readonly warnings: readonly string[];
  /** 整个结构的网格：原点在结构的最小角，1 格 = 1 单位。每次调用给一个新的对象，几何体和贴图共享 */
  mesh(): StructureMesh;
  /**
   * 第 i 个方块（0 ≤ i < blockCount）的格坐标、方块名和搭建时的步号；按 y、z、x 递增的顺序，只读、同步。
   * step 是在结构编辑器里搭的第几步（从 1 起，同一步放下的方块步号相同）；导入的、原版的结构不知道，为 0
   */
  block(i: number): { x: number; y: number; z: number; name: string; step: number };
  /** 从正上方看下来每一柱的最高表面有多高（格）：第 z · size[0] + x 个；那一柱上没有朝上的面时是 −1。花草不算 */
  tops(): Float32Array;
  /**
   * 从点 (x, y, z)（格，原点在最小角）往下看到的第一个朝上的面有多高，正好在面上也算；没有时是 −1。
   * 花草、水不算；点在整块的方块里面时看到的是它下面的
   */
  surface(x: number, y: number, z: number): number;
  /** 点 (x, y, z)（格）在不在一个整块的方块里面 */
  solid(x: number, y: number, z: number): boolean;
}

/** 结构的网格。逐方块的变换和 BlockInstances 一样：改完一帧里所有的方块后调用一次 commit */
export interface StructureMesh {
  /** 加到场景里 */
  object: THREE.Object3D;
  /** 第 i 个方块相对原位的平移（格）、绕方块中心的等比缩放（0 时看不见）、不透明度（0–1，默认 1） */
  setBlock(index: number, offset: readonly [number, number, number], scale: number, opacity?: number): void;
  /** 整体不透明度（0–1） */
  setOpacity(opacity: number): void;
  commit(): void;
  /** 画很多份；不能和 setBlock、setOpacity 一起用 */
  copies(count: number): ObjectCopies;
  /** 次序同 StructureOptions.movable；不在结构里、什么都没有的为 null。同一扇门的两半是同一个对象 */
  readonly cells: readonly (StructureCell | null)[];
  /** 释放这个网格自己的逐方块数据（几何体和贴图归引擎管） */
  dispose(): void;
}

/** 结构里能单独动的一格（或成对的两格） */
export interface StructureCell {
  /** 改它的 position、rotation、scale 就是动这一格：单位是格，原点在格子（成对时是两格）的中心，方向同结构 */
  readonly object: THREE.Object3D;
  /** 占着结构里的哪几格（一格，或门、床、大箱子的两格） */
  readonly cells: readonly (readonly [number, number, number])[];
  /** 中心在结构里的坐标 */
  readonly center: readonly [number, number, number];
  /** 结构里原来的方块状态，空气为空串 */
  readonly state: string;
  /** 原来的方块能不能开合 */
  readonly opens: boolean;
  /**
   * 换样子，没写的回到原样。state 是 movable 里写过的一个；open 是打开到几成（0 合着、1 全开，可以稍微过头，−0.5 到 1.5）：
   * 箱子、潜影盒、门、活板门、栅栏门、拉杆、按钮平滑地动，木桶过半时换成打开的样子，不能开合的方块不变，null 照方块原来的状态；
   * opacity 0 时不画。update 里会改 opacity 的，先在 setup 里用 0 到 1 之间的 opacity 调一次：逐方块的数据那时才建
   */
  set(look?: { state?: string; open?: number | null; opacity?: number }): void;
}

export interface BlockInstances {
  /** 加到场景里 */
  object: THREE.Object3D;
  /** 实例个数 */
  count: number;
  /** 第 index 个实例的变换 */
  setMatrix(index: number, matrix: THREE.Matrix4): void;
  /** 0–1 */
  setOpacity(index: number, opacity: number): void;
  /** 第 index 个实例的染色（与贴图相乘） */
  setTint(index: number, color: THREE.ColorRepresentation): void;
  /** 一帧里改完所有实例后调用一次 */
  commit(): void;
}

/**
 * 物品。kind 是 'block' 时这个 ID 不在物品目录里、按方块渲染（方块目录里的方块）；其余是 'item'（物品目录里的物品，
 * 以及两份目录里都没有、用占位图的 ID）。
 */
export interface ItemHandle {
  readonly kind: 'block' | 'item';
  /**
   * view 省略或为 'model'：物品是高度为 1、厚度为 1/16、中心在原点的平面物品；方块是边长为 1 的立方体（同 BlockHandle.single()）。
   *
   * view 为 'gui'：游戏物品栏、快捷栏、合成格里的画法，物品格子（16 像素）的边长为 1，中心在原点，正对默认相机（−z 方向看）。
   * 平面物品和 'model' 相同；方块是斜视角的小方块：按游戏的 display.gui 绕 X 轴 30°、绕 Y 轴 225°（看得见顶、东、北三面），
   * 缩到 0.625，三面明暗按游戏界面里的光照（顶 1、左 0.65、右 0.4，sRGB 系数）。返回的是一个 Group，
   * 模板设它的位置、缩放、朝向不会盖掉里面的视角。游戏的界面是正交投影（同默认相机）；换成透视相机时方块会略有透视。
   *
   * glint：附魔光效（游戏的样子：光效贴图斜着滚动、叠加上去，随模板时间 t 走）。不写时按物品自带的：附魔金苹果、附魔书、
   * 成书、附魔之瓶、下界之星、末影水晶、调试棒默认就有。没有原版素材时不画光效。
   *
   * shading：面明暗（同 BlockHandle 的 shading），默认 true；放进带灯光的合成、由灯光决定明暗时传 false。
   */
  single(opts?: { view?: 'model' | 'gui'; glint?: boolean; shading?: boolean }): THREE.Object3D;
}

/**
 * 文字的字体和样式，也就是 font 参数的值（4.4）。family 的写法见 manifest 的 isFontFamily：
 * minecraft:default、minecraft:uniform、minecraft:alt、minecraft:illageralt 等资源栈里的字体，system:sans（系统字体），
 * user:<哈希>（用户导入的字体文件），以及随应用内嵌的 Unifont 的两种模式：
 * embedded:default（普通模式：Mojangles 优先，它没有的字形如中文用内嵌 Unifont）和
 * embedded:uniform（强制 Unicode 模式：所有字形都用内嵌 Unifont）。有没有原版素材、换不换机器，内嵌 Unifont 的字形都一样。样式与游戏的文字样式对应：粗体（向右重描一次）、斜体（错切）、下划线、删除线、
 * 阴影（右下偏移、颜色 × 1/4），描边（发光墨囊告示牌的八方向描边；有描边时不画阴影）。
 */
export interface FontStyle {
  family: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  shadow?: boolean;
  /** 描边颜色 #RRGGBB；null 或不给为不描边 */
  outline?: string | null;
}

/**
 * 一段文字里的一段（ctx.text.create 的 text 给数组时）：各段按顺序接在一起排版、换行，各用各的颜色和样式，
 * 相当于游戏聊天格式码 §0–§f、§l、§o、§n、§m、§k。段里没写的字段取整段的（TextOptions 的 color 和样式、font 对象里的样式）。
 * 阴影、描边只能整段设；阴影颜色按各段自己的颜色算（× 1/4）。
 */
export interface TextSpan {
  text: string;
  /** #RRGGBB */
  color?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  /**
   * 乱码字（§k）：每个游戏刻（floor(t × 20)）把每个字换成一个前进宽度相同的字形（在可见 ASCII 里挑），
   * 由模板实例的种子和刻决定，是 t 的纯函数；排版和宽度不变。只对位图字体（资源栈字体、内嵌 Unifont、导入的 BDF）生效，
   * 系统字体和导入的矢量字体照原样画
   */
  obfuscated?: boolean;
}

/** 平面标题的字面处理。尺寸与描边一样用字体像素，整层只有一份可编辑的正文。 */
export interface TitleStyle {
  /** 上色取正文的 color，下色和厚度侧面的颜色为 #RRGGBB */
  bottom: string;
  side: string;
  /** 侧面厚度 0–3、倒角宽 0–1、笔画增粗 0–0.5 */
  depth: number;
  bevel: number;
  weight: number;
  /** 高光、投影强度 0–1 */
  gloss: number;
  shade: number;
  /** 上沿向右倾斜的角度，−25 到 25 */
  slant: number;
  /** 方角外轮廓，适合点阵字 */
  square: boolean;
  /** 外框的最大宽度（设计单位），长标题等比缩小 */
  fit?: number;
}

export interface TextOptions {
  /** 一段文字，或者分段数组（TextSpan，最多 1000 段；整段最多 10000 个字符，多的截掉） */
  text: string | readonly TextSpan[];
  /** 一个字体像素对应多少设计单位 */
  size: number;
  /** #RRGGBB，默认白色 */
  color?: string;
  shadow?: boolean;
  align?: 'left' | 'center' | 'right';
  /** 设计单位；超过时按空格（中日韩字符逐字）换行 */
  maxWidth?: number;
  /**
   * 字体：字体族 ID，或者整个 font 参数的值。给对象时，对象里写了的样式优先于下面几个同名字段（用户在参数里选的为准）。
   * 不给时用 minecraft:default。资源栈里没有这个字体时退回 minecraft:default，缺的字形再退回系统字体；
   * 连 minecraft:default 都没有（没有原版素材）时整段用系统字体。
   * embedded:default、embedded:uniform 不看资源栈里的 unihex：中日韩等字形一律取内嵌的 Unifont，内嵌的也没有才用系统字体；
   * 没有原版素材时 embedded:default 等于全部用 Unifont。宿主没有内嵌字体（官网）时退回 minecraft:default 并记一条警告。
   * 只有出现在 font 参数里（含默认值）和 minecraft:default 的字体会在 setup 之前载入（system:sans 不用载入）；
   * 代码里临时写的其他字体族 ID 当作没载入，退回 minecraft:default 并记一条警告。
   */
  font?: string | FontStyle;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  /** 描边颜色 #RRGGBB */
  outline?: string | null;
  /**
   * 描边画几个方向（有描边时才有用）：8（默认）是周围一圈 8 个方向，发光墨囊告示牌的画法；
   * 4 是上下左右各偏 1 个字体像素，字形的外角缺一个像素，游戏画经验等级数字的画法。别的值抛 RangeError
   */
  outlineDirections?: 4 | 8;
  /**
   * 粗描边的宽度（字体像素，0–16；有描边颜色时才有用）。给了大于 0 的值时，描边按输出像素画成一圈连续、圆滑的外轮廓
   * （到正文的欧氏距离不超过这个宽度的地方），不再是 outlineDirections 的若干份偏移；不画阴影。不给或 0 时是原来的画法。
   * 视频封面的粗描边标题用它（docs/cover-maker.md 4）
   */
  outlineWidth?: number;
  /** 封面字效（只用于平面文字）。启用时用正文颜色和 outline 做渐变、棱边、立体侧面和投影。 */
  titleStyle?: TitleStyle;
  /**
   * true 时每个输出像素只按它的中心取一次样（游戏的画法）：字边落在半个输出像素上时
   * （奇数界面缩放下的 Unifont、半个字体像素的阴影和粗体、位置不在整像素上）是硬边，不被抗锯齿成半透明，
   * 笔画宽度会像游戏里一样 2、3 个像素不均匀。默认 false（边缘按覆盖面积抗锯齿）
   */
  crisp?: boolean;
  /**
   * 立体字的厚度（字体像素，0–64；换算成设计单位再乘 size），以文字所在的平面为中心前后各一半。0 是没有厚度的一片，正反面都看得见。
   * 写了就是立体字：放进带灯光的合成（compositions.create({ lighting: true })）时受光、投影子，不透明度和自发光用 setSurface 设。
   * 描边跟着变厚；shadow 不画（影子由灯投），crisp 不起作用；有乱码字的分段会抛 TypeError。不写时是平面文字
   */
  depth?: number;
}

export interface TextRasterOptions extends TextOptions {
  /**
   * 每个字体像素切成几格：1（默认，一格一个字体像素；内嵌 Unifont 的半像素字形按 2 × 2 里至少一半有墨算）或
   * 2（一格半个字体像素：内嵌 Unifont 的中日韩字形按它自己的 16 × 16 点阵，位图字的每个像素是 2 × 2 格）。
   * 系统字体和导入的矢量字体按每格一个画布像素画出来、alpha 过半算有墨
   */
  cells?: 1 | 2;
}

/** 文字的墨迹：内容框（和 TextObject 的 width、height 同一个框）切成的格子。一格是 size ÷ cells 设计单位 */
export interface TextBitmap {
  /** 格数 */
  width: number;
  height: number;
  /** width × height 个，行优先、第一行是顶部；1 有墨，0 没有 */
  data: Uint8Array;
}

/** 文字对象。原点：水平方向按 align（左边、中点、右边），垂直方向在整段文字的中线 */
export interface TextObject {
  /** 加到场景里 */
  object: THREE.Object3D;
  /** 设计单位 */
  width: number;
  height: number;
  /** 0–1 */
  setOpacity(opacity: number): void;
}

export interface SpriteOptions {
  /** 九宫格边框 [左, 上, 右, 下]，单位是贴图像素。不给时用贴图 .mcmeta 里的 gui.scaling（若有） */
  nineSlice?: [number, number, number, number];
  /** 一个贴图像素对应多少设计单位，默认 1 */
  pixelSize?: number;
  /**
   * 九宫格的四边和中间怎么填满（没有九宫格时不起作用）：
   * 'stretch'（默认）四边和中间都拉伸；
   * 'tile' 照游戏的界面九宫格精灵：四个角不变，四条边按贴图像素的原大小平铺（横边从左往右、竖边从上往下，最后一块截短），
   * 中间按 stretchInner 拉伸或平铺。中间拉伸、且宽（或高）正好等于贴图的逻辑尺寸时，照游戏把中间那一整列（行）拉伸。
   * 一个精灵最多 16384 块，再多时这一尺寸退回拉伸并记一条警告。别的值抛 RangeError
   */
  nineSliceFill?: 'stretch' | 'tile';
  /** 只在 nineSliceFill 为 'tile' 时有用：中间拉伸（true）还是平铺（false）。不给时取贴图 .mcmeta 的 gui.scaling.stretch_inner（自己给 nineSlice 时不取），没写就平铺（同游戏） */
  stretchInner?: boolean;
}

/** 精灵：中心在原点的贴图四边形 */
export interface SpriteObject {
  /** 加到场景里 */
  object: THREE.Object3D;
  /** 设计单位 */
  setSize(width: number, height: number): void;
  /** 0–1 */
  setOpacity(opacity: number): void;
}

/** 离屏合成的上限（docs/02-engine.md 2.12） */
export interface CompositionLimits {
  /** 一个模板实例里的合成总数。没画到的合成不占缓冲，限制同一刻画多少的是 maxPixels */
  readonly maxCount: number;
  /**
   * 嵌套层数：显示在 ctx.scene 里的合成是第 1 层，它的 scene 里的合成是第 2 层，依此类推；
   * 遮罩源和用它的合成算同一层。渲染时超过就是 update 诊断 composition-depth
   */
  readonly maxDepth: number;
  /** 所有合成的面积（width × height）之和最多是舞台面积的几倍 */
  readonly maxArea: number;
  /** 一个合成的宽、高最多是舞台对应边的几倍 */
  readonly maxSide: number;
  /**
   * 同一个子帧里画到的合成，缓冲像素（含 2 × 2 超采样）之和的上限。一个合成在导出时约占
   * round(width × pixelScale × 2) × round(height × pixelScale × 2) 个像素（每像素 12 字节：RGBA16F 加深度），
   * 所以能同时画几个舞台大小的合成取决于输出分辨率（1080p 约 11 个，4K 2 个）。超出时不降低分辨率，
   * 那一帧是 update 诊断 composition-memory；总面积不到 8 个舞台、但全部同时画会超出的，装载结果里有一条警告
   */
  readonly maxPixels: number;
}

/** ctx.compositions.create 的选项 */
export interface CompositionOptions {
  /** 合成画面的宽、高（设计单位），默认舞台的宽、高 */
  width?: number;
  height?: number;
  /**
   * 合成的相机：'ortho'（默认）是刚好覆盖 width × height 的正交相机，原点在合成中心、+y 向上，和舞台的默认相机同一种放法；
   * { fov } 是透视相机，同 ctx.createStageCamera，使 z = 0 平面恰好填满合成
   */
  camera?: 'ortho' | { fov: number };
  /**
   * 带灯光的合成：场景里引擎做的方块、结构、物品、玩家和生物按 setLighting 给的灯着色，可以互相投影子；
   * 半透明改用有序抖动，前后遮挡与添加的顺序无关。模板自己做的材质照原样画。默认 false
   */
  lighting?: boolean;
}

/** 灯的颜色是 0xRRGGBB（sRGB，缺省白色），强度 0–64（缺省 1，光在线性空间里相加） */
export interface CompositionLighting {
  /** 环境光：各面均匀地亮，带着游戏的面明暗（顶 1、底 0.5、南北 0.8、东西 0.6）。最多 8 个，加在一起 */
  ambient?: readonly { color?: number; intensity?: number }[];
  /**
   * 平行光（太阳、月亮），最多 4 个。direction 是光射去的方向。castShadow 投影子，一个合成里最多一个；
   * shadowDistance 是影子画到离镜头多远（舞台单位，缺省 4000），越远影子的边越粗
   */
  directional?: readonly { direction: readonly [number, number, number]; color?: number; intensity?: number; castShadow?: boolean; shadowDistance?: number }[];
  /** 点光源，最多 16 个：在 position 处最亮，到 range 外为 0（(1 − (d / range)²)²）。castShadow 投影子，同一刻最多 4 个：再多时取离镜头最近的 4 个 */
  point?: readonly { position: readonly [number, number, number]; range: number; color?: number; intensity?: number; castShadow?: boolean }[];
  /**
   * 聚光灯：从 position 朝 direction 照出一个锥，和点光源合计最多 16 个，衰减、影子的规则也相同。angle 是整个张角（度，1–170，缺省 45），
   * softness 是边缘多软（0–1，缺省 0.3：从锥边往里三成的地方渐变）
   */
  spot?: readonly { position: readonly [number, number, number]; direction: readonly [number, number, number]; range: number; angle?: number; softness?: number; color?: number; intensity?: number; castShadow?: boolean }[];
  /**
   * 面光：中心在 position、朝 direction 一面发光的矩形，最多 4 个。right 是宽的方向，width、height 是舞台单位。贴着发光面最亮（intensity），
   * 越远按看上去的大小减弱，没有范围；面越大光越柔。castShadow 投软影，同一刻最多 2 个（取离镜头最近的）。发光面自己不画出来
   */
  area?: readonly { position: readonly [number, number, number]; direction: readonly [number, number, number]; right: readonly [number, number, number]; width: number; height: number; color?: number; intensity?: number; castShadow?: boolean }[];
}

/**
 * 带灯光的合成的画面处理，按场景的深度做，顺序固定：天空和雾 → 景深 → 微粒 → 泛光 → 色温、暗角、高光压缩。
 * 太阳的方向和颜色取自投影子的平行光（没有时取第一盏平行光）。颜色是 0xRRGGBB（sRGB），长度是设计单位；
 * 不写的部分不做。云和微粒是 time（秒）的纯函数
 */
export interface CompositionLook {
  /** 云的飘动、微粒用的时刻，缺省 0 */
  time?: number;
  /** 天空铺满场景的背景：地平线 horizon 往上过渡到 top、往下过渡到 ground（缺省同 horizon） */
  sky?: {
    top: number;
    horizon: number;
    ground?: number;
    /** 0–1，缺省 1；0 时背景保持透明 */
    opacity?: number;
    /** 太阳盘的半径（度，0–45）、太阳周围的光晕（0–4），缺省 0 */
    sunSize?: number;
    sunGlow?: number;
    /** 太阳那一侧的天空换成这个颜色，多少由 sunGlow（到 1 为止）定，范围 glowSize 0–1（缺省 0.5）；不给时只有太阳周围的光晕 */
    glowColor?: number;
    glowSize?: number;
    /** horizon 往上过渡到 top 的快慢（0.1–4，缺省 0.55），越大地平线的颜色伸得越高 */
    curve?: number;
    /** 云量 0–1，缺省 0；soft 是拉长的薄云，blocky 是方块云；cloudShift 是云的平移 */
    clouds?: number;
    cloudColor?: number;
    cloudStyle?: 'soft' | 'blocky';
    cloudShift?: readonly [number, number];
  };
  /** 雾：离镜头 near 开始、到 far 接近最浓，最多盖住 amount（0–1）。不给 color 时跟着天空的地平线和太阳走 */
  fog?: {
    amount: number;
    color?: number;
    near?: number;
    far?: number;
    /** 高出 base 每 height 就淡到约三分之一；0（缺省）是不分高低 */
    height?: number;
    base?: number;
    /** 朝太阳看过去时雾有多亮（0–4，缺省 0） */
    scatter?: number;
    /**
     * 近、中、远三层，各有颜色和浓淡（amount 0–1，缺省 0.2、0.55、1，再乘上面的 amount）；给了就不看 color。
     * 近、中两层的 distance 从 near 算起，缺省是 near 到 far 的两成和一半；远的一层在 far
     */
    layers?: { near: { color: number; distance?: number; amount?: number }; mid: { color: number; distance?: number; amount?: number }; far: { color: number; amount?: number } };
  };
  /** 景深：distance 是对焦面离镜头多远，aperture 是无穷远处糊开的半径（设计单位，0–96） */
  focus?: { distance: number; aperture: number };
  /** 泛光：比 threshold（缺省 1）亮的地方向四周漫开。strength 0–8，radius 0–1（缺省 0.6） */
  bloom?: { strength: number; threshold?: number; radius?: number };
  /**
   * 空中的微粒：镜头周围边长 spread 的范围里 count 个（最多 20000），按 drift（每秒的位移）飘。
   * shape 是圆点（缺省）或方块；stretch 沿运动方向拖长，长度是这么多秒里飘过的路（0–2，缺省 0）；离镜头比 near 近的逐渐淡掉（缺省 0，不淡）
   */
  motes?: { brightness: number; count?: number; size?: number; spread?: number; color?: number; drift?: readonly [number, number, number]; seed?: number; shape?: 'round' | 'square'; stretch?: number; near?: number };
  /** 环境光遮蔽：缝隙、墙角、脚下压暗。strength 0–4，radius 是多远以内的东西算挡住（设计单位，缺省 60） */
  occlusion?: { strength: number; radius?: number };
  /** 边缘亮边：朝太阳的棱角和轮廓被照亮一条。strength 0–8，width 是宽度（设计单位，缺省 3）。要有平行光 */
  edge?: { strength: number; width?: number };
  /**
   * 倒角亮边：方块凸出来的每条棱当成削掉了窄窄一条，照到这条斜面上的光（所有的灯，带影子）画成细亮边。相邻方块同一个面之间的缝不算棱。
   * strength 0–8，width 是一侧的宽度（设计单位，缺省 2）
   */
  bevel?: { strength: number; width?: number };
  /**
   * 光柱：空气里的灰尘接住光，投影子的平行光和所有的聚光灯在空中看得见，被东西挡住的地方没有。strength 0–8；
   * distance 是光在空气里走多远散掉大半（设计单位，缺省 2000），越小近处越浓；forward 0–0.9 越大朝着光看时越亮（缺省 0.4，0 是各个方向一样）
   */
  shafts?: { strength: number; distance?: number; forward?: number };
  /**
   * 倒影，画在水平面 height 上，镜头要在它上面。'ground' 让这个高度上已有的地面反光；'water' 在这个高度铺一片望不到边的水，露出水面的东西照常看得见。
   * amount 0–2，缺省 1（地面反光一半，水按看的角度）；roughness 0–1 越大越糊（缺省地面 0.15、水 0）；ripple 是波纹的强弱 0–1（缺省地面 0、水 0.3），
   * rippleSize 是波纹的大小（缺省 200），rippleSpeed 是快慢（缺省 1），随 time 流动；color 是水的颜色，clarity 是看得见多深（缺省 300）
   */
  reflection?: { kind: 'ground' | 'water'; amount?: number; height?: number; roughness?: number; ripple?: number; rippleSize?: number; rippleSpeed?: number; color?: number; clarity?: number };
  /**
   * 描边线稿：世界里的东西的轮廓、折边、材质交界处画线。amount 是浓淡 0–1（缺省 1），width 是线宽（设计单位，缺省 2，不随远近变），color 缺省黑色；
   * angle 是两个面夹角多少度以上才算折边（缺省 40）；silhouette、crease、material 分别关掉三种线（缺省都画）；离镜头比 fade 远的线逐渐变细（缺省 4000，0 是不变细）
   */
  lines?: { amount?: number; width?: number; color?: number; angle?: number; silhouette?: boolean; crease?: boolean; material?: boolean; fade?: number };
  /** 盔甲、金属和附魔物品的高光和天空倒影 0–4，缺省 0 */
  shine?: number;
  /** 曝光（档，±8）、色温（−1 冷 – 1 暖）、暗角（0–1），缺省 0 */
  exposure?: number;
  warmth?: number;
  vignette?: number;
  /** 'soft'（缺省）压住 0.8 以上的高光；'clip' 直接截断 */
  tone?: 'soft' | 'clip';
}

/** 带灯光的合成里一个对象的表面 */
export interface CompositionSurface {
  /** 不透明度 0–1（影子也跟着变淡），缺省 1 */
  opacity?: number;
  /** 自发光：不靠灯也有自己颜色的这么多倍亮，0–64，缺省 0 */
  emission?: number;
}

/** 合成显示时的混合方式，在线性、预乘 alpha 的画面上算：相加 src + dst，相乘 src·dst + dst·(1 − a)，滤色 src·(1 − dst) + dst；叠加、柔光、差值按 W3C 的可分离混合公式，另用一张背景缓冲；alpha 一律按普通叠加 */
export type CompositionBlend = 'normal' | 'add' | 'multiply' | 'screen' | 'overlay' | 'softLight' | 'difference';

/**
 * 合成画面上的效果，长度是合成的设计单位，0 或不写是关。顺序固定：先模糊，再在模糊后的画面上加发光。
 * blur：高斯模糊半径（≈ 2σ，0–512）。glow：发光强度（0–8），把画面按 glowRadius（0–512，缺省 24）模糊后乘以强度加回去。
 * 缓冲外当作透明；效果在遮罩之后、整体不透明度之前做
 */
export interface CompositionEffects {
  blur?: number;
  glow?: number;
  glowRadius?: number;
  /** 调色（在 sRGB 编码上算，显示时做，不另占缓冲）：亮度、对比度 −1–1，色相 −180–180 度，饱和度 −1–1（−1 是灰度） */
  brightness?: number;
  contrast?: number;
  hue?: number;
  saturation?: number;
  /** 着色强度 0–1：按亮度映射到 tintColor（0xRRGGBB，sRGB，缺省白色） */
  tint?: number;
  tintColor?: number;
  /** 投影不透明度 0–1；shadowColor 0xRRGGBB（缺省黑色）；shadowX、shadowY 偏移（设计单位，±1000，+y 向上）；shadowRadius 模糊半径（0–512，缺省 12） */
  shadow?: number;
  shadowColor?: number;
  shadowX?: number;
  shadowY?: number;
  shadowRadius?: number;
}

/** 轨道遮罩：'alpha' 保留遮罩源不透明的地方，'alphaInverted' 保留透明的地方 */
export type MatteMode = 'alpha' | 'alphaInverted';

/**
 * 一个离屏合成。每个子帧在 update(t) 之后，引擎从 ctx.scene 出发，把可见（自己和祖先都 visible）、不透明度大于 0 的合成
 * 和它们的遮罩源画进各自的缓冲（先画里层），同一个子帧里只画一次；画面只取决于 t。缓冲是线性、预乘 alpha 的，
 * 每个设计单位的像素数和主画面相同：舞台大小、正交相机的合成放在原位显示时，和直接画在 ctx.scene 里逐像素一样。
 */
export interface Composition {
  /** 设计单位 */
  readonly width: number;
  readonly height: number;
  /** 合成自己的场景：子对象放在这里，坐标同舞台（原点在合成中心） */
  readonly scene: THREE.Scene;
  /** 渲染这个合成用的相机；setCamera 换掉后取最新的 */
  readonly camera: THREE.Camera;
  setCamera(camera: THREE.Camera): void;
  /**
   * 显示合成画面的平面：width × height，中心在原点，正面朝 +z（背面也画）。加进 ctx.scene，或者加进另一个合成的 scene（嵌套）。
   * 位置、旋转、缩放、matrix、renderOrder、visible 由模板设；不要改它的材质和几何体
   */
  readonly object: THREE.Object3D;
  /** 整体不透明度（0–1），乘在压平之后的画面上：重叠的不透明子对象整体变成均匀的半透明 */
  setOpacity(opacity: number): void;
  setBlend(mode: CompositionBlend): void;
  /**
   * 轨道遮罩：本合成的画面逐像素乘上 source 最终画面（含 source 自己的遮罩）的 alpha × source 的不透明度
   * （'alphaInverted' 乘 1 减它），按本合成的 UV 对齐，所以两者应当同尺寸、同相机。
   * 遮罩源自己不显示（即使它的 object 在场景里）；它的 object 可不可见、在不在场景里都不影响它当遮罩。
   * 一个遮罩源可以给多个合成用，也可以再有遮罩（链式）；null 去掉遮罩。
   * 每个子帧 update(t) 结束后检查环（自遮罩、A↔B 互为遮罩、遮罩源的场景里有以它为遮罩的合成），与可见性无关，
   * 有环时这一帧是 update 诊断 composition-cycle；update 里切换来源的中间态不检查
   */
  setMatte(source: Composition | null, mode?: MatteMode): void;
  /**
   * 设置效果（见 CompositionEffects），每个子帧可以改；取值超出范围时钳住，非有限数当 0。
   * 开着效果时这个合成另要一到两个同尺寸的缓冲，计入 limits.maxPixels
   */
  setEffects(effects: CompositionEffects): void;
  /**
   * 设置灯，每个子帧可以改（可以一直传同一个对象，引擎抄一份）。只有 { lighting: true } 的合成能调。
   * null（也是初始值）：没有灯，保留烘在方块、物品、生物上的明暗。给了灯时明暗全由灯决定，所以方块、结构、物品要用
   * { shading: false } 取。投影子要一张 4096 × 4096 的阴影贴图，全部合成共用，计入 limits.maxPixels
   */
  setLighting(lighting: CompositionLighting | null): void;
  /**
   * 设置画面处理（见 CompositionLook），每个子帧可以改（可以一直传同一个对象，引擎抄一份）；null 是关。只有 { lighting: true } 的合成能调。
   * 开着时另要约一到两个同尺寸的缓冲，全部合成共用，计入 limits.maxPixels
   */
  setLook(look: CompositionLook | null): void;
  /** 设置 object（含子对象）里引擎材质的不透明度和自发光。只有 { lighting: true } 的合成能调 */
  setSurface(object: THREE.Object3D, surface: CompositionSurface): void;
  /**
   * 释放缓冲、显示用的材质和几何体，以及 scene 里的几何体和材质（贴图归引擎或模板自己管），并把 object 从父对象上摘下；
   * 用它当遮罩的合成随之去掉遮罩。之后再调用它的方法会抛错。不调也行：实例销毁时引擎释放所有合成
   */
  dispose(): void;
}

export interface CompositionApi {
  readonly limits: CompositionLimits;
  /** 只能在 setup 里调用；超出数量、面积或单边的上限时抛 RangeError */
  create(opts?: CompositionOptions): Composition;
}

export interface LayerTemplateInstance {
  readonly composition: Composition;
  readonly cameraCuts?: readonly number[];
  readonly duration: number;
  readonly cutTime: number | null;
  readonly cues: readonly { sound: string; at: number; options: AudioCueOptions }[];
  update(t: number): void;
  pending(): Promise<void> | null;
}

export interface TemplateInstance {
  /** 秒，0.1–300 */
  duration: number;
  /** 转场类必填 */
  cutTime?: number | null;
  /** 硬切时刻（秒，严格递增，均在片头和片尾之间）。运动模糊只采当前镜头内的时间。 */
  cameraCuts?: readonly number[];
  /** 子合成有非线性时间映射时，直接判断子帧和帧中心是否在同一镜头内。须是时间的纯函数。 */
  sameShot?(center: number, sample: number): boolean;
  /** 把画面摆到时刻 t（秒）。只能依赖 t 和 setup 时建立的状态；引擎可能按任意顺序、多次调用 */
  update(t: number): void;
  /**
   * 用到才装的内容（可选，docs/02-engine.md 2.14）。引擎在每次 update(t) 之后调用：这个时刻要画的都装好了就返回 null；
   * 还有没装好的，返回一个装好时兑现的 Promise，引擎等它、把同一时刻的 update 重来一遍，再画。装不上时让它拒绝，这一帧就报错。
   * 装没装好不能影响同一时刻的画面
   */
  pending?(): Promise<void> | null;
  /**
   * 编辑器要在画面上标出的内容（可选，不影响画面）。引擎只在宿主问起时调用，量出每个 id 的包围盒。
   * 量的是 object 的子物体在 object 自己坐标里的范围，object 自己的位置和旋转不算
   */
  content?(): Iterable<ContentPart>;
  /** 动画脚本控制了哪些属性、输出了什么（可选，只给动画编辑器用） */
  script?(): { controlled: Record<string, string[]>; logs: string[] };
  /** 脚本在这几个时刻写出的值，转成关键帧用（可选，只给动画编辑器用） */
  scriptSamples?(times: readonly number[]): {
    known: number;
    tracks: { layer: string; copy: number; prop: string; values: Float64Array<ArrayBuffer> }[];
    copies: { layer: string; copy: number; delay: number; offset: [number, number, number]; plain: boolean; block?: string }[];
  };
  /** 释放 setup 里自己创建的几何体、材质、贴图 */
  dispose?(): void;
}

export interface ContentPart {
  id: string;
  object: THREE.Object3D;
  /** 这一部分再乘的变换：同一个 id 分成几个物体时各自的摆放 */
  offset?: THREE.Matrix4;
}

/** 模板文件的默认导出 */
export interface TemplateModule {
  /** 建场景、取资源、预先算好随机数，返回实例。可以是 async 的 */
  setup(ctx: SetupContext): TemplateInstance | Promise<TemplateInstance>;
}

// ---- ctx.THREE 的最小类型面 ----

export declare namespace THREE {
  type ColorSpace = '' | 'srgb' | 'srgb-linear' | 'display-p3' | 'display-p3-linear';
  type ColorRepresentation = Color | string | number;

  const SRGBColorSpace: 'srgb';
  const LinearSRGBColorSpace: 'srgb-linear';
  const NoColorSpace: '';

  const FrontSide: 0;
  const BackSide: 1;
  const DoubleSide: 2;
  type Side = 0 | 1 | 2;

  const NoBlending: 0;
  const NormalBlending: 1;
  const AdditiveBlending: 2;
  const SubtractiveBlending: 3;
  const MultiplyBlending: 4;
  type Blending = 0 | 1 | 2 | 3 | 4 | 5 | 6;

  /** 深度比较方式：AlwaysDepth 是不比较、总是通过（只写深度的遮挡层用） */
  const AlwaysDepth: 1;
  type DepthModes = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

  const NearestFilter: 1003;
  const LinearFilter: 1006;
  const LinearMipmapLinearFilter: 1008;
  type MagnificationTextureFilter = 1003 | 1006;
  type MinificationTextureFilter = 1003 | 1004 | 1005 | 1006 | 1007 | 1008;

  const RepeatWrapping: 1000;
  const ClampToEdgeWrapping: 1001;
  const MirroredRepeatWrapping: 1002;
  type Wrapping = 1000 | 1001 | 1002;

  const UnsignedByteType: 1009;
  const FloatType: 1015;
  const HalfFloatType: 1016;
  const RedFormat: 1028;
  const RGFormat: 1030;
  const RGBAFormat: 1023;

  namespace MathUtils {
    const DEG2RAD: number;
    const RAD2DEG: number;
    function clamp(value: number, min: number, max: number): number;
    function lerp(x: number, y: number, t: number): number;
    function inverseLerp(x: number, y: number, value: number): number;
    function mapLinear(x: number, a1: number, a2: number, b1: number, b2: number): number;
    function smoothstep(x: number, min: number, max: number): number;
    function degToRad(degrees: number): number;
    function radToDeg(radians: number): number;
    function euclideanModulo(n: number, m: number): number;
  }

  class Vector2 {
    constructor(x?: number, y?: number);
    x: number;
    y: number;
    set(x: number, y: number): this;
    setScalar(scalar: number): this;
    copy(v: Vector2): this;
    clone(): Vector2;
    add(v: Vector2): this;
    sub(v: Vector2): this;
    multiplyScalar(s: number): this;
    lerp(v: Vector2, alpha: number): this;
    length(): number;
    normalize(): this;
    dot(v: Vector2): number;
  }

  class Vector3 {
    constructor(x?: number, y?: number, z?: number);
    x: number;
    y: number;
    z: number;
    set(x: number, y: number, z: number): this;
    setScalar(scalar: number): this;
    copy(v: Vector3): this;
    clone(): Vector3;
    add(v: Vector3): this;
    sub(v: Vector3): this;
    addVectors(a: Vector3, b: Vector3): this;
    subVectors(a: Vector3, b: Vector3): this;
    multiplyScalar(s: number): this;
    applyQuaternion(q: Quaternion): this;
    applyMatrix4(m: Matrix4): this;
    lerp(v: Vector3, alpha: number): this;
    lerpVectors(v1: Vector3, v2: Vector3, alpha: number): this;
    length(): number;
    normalize(): this;
    dot(v: Vector3): number;
    cross(v: Vector3): this;
  }

  class Vector4 {
    constructor(x?: number, y?: number, z?: number, w?: number);
    x: number;
    y: number;
    z: number;
    w: number;
    set(x: number, y: number, z: number, w: number): this;
    copy(v: Vector4): this;
    clone(): Vector4;
  }

  class Euler {
    constructor(x?: number, y?: number, z?: number, order?: 'XYZ' | 'YXZ' | 'ZXY' | 'ZYX' | 'YZX' | 'XZY');
    x: number;
    y: number;
    z: number;
    set(x: number, y: number, z: number, order?: 'XYZ' | 'YXZ' | 'ZXY' | 'ZYX' | 'YZX' | 'XZY'): this;
    copy(e: Euler): this;
  }

  class Quaternion {
    constructor(x?: number, y?: number, z?: number, w?: number);
    x: number;
    y: number;
    z: number;
    w: number;
    set(x: number, y: number, z: number, w: number): this;
    identity(): this;
    copy(q: Quaternion): this;
    setFromAxisAngle(axis: Vector3, angle: number): this;
    setFromEuler(euler: Euler): this;
    multiply(q: Quaternion): this;
    premultiply(q: Quaternion): this;
    slerp(qb: Quaternion, t: number): this;
  }

  class Matrix4 {
    constructor();
    elements: number[];
    identity(): this;
    copy(m: Matrix4): this;
    compose(position: Vector3, quaternion: Quaternion, scale: Vector3): this;
    decompose(position: Vector3, quaternion: Quaternion, scale: Vector3): this;
    multiply(m: Matrix4): this;
    premultiply(m: Matrix4): this;
    makeTranslation(x: number, y: number, z: number): this;
    makeRotationX(theta: number): this;
    makeRotationY(theta: number): this;
    makeRotationZ(theta: number): this;
    makeRotationAxis(axis: Vector3, angle: number): this;
    makeScale(x: number, y: number, z: number): this;
    /** 只改平移部分（不动旋转、缩放），常接在 makeScale 后面给 InstancedMesh.setMatrixAt 用 */
    setPosition(x: number, y: number, z: number): this;
  }

  /** 轴对齐包围盒：setFromObject 量一个物体（连子物体、按世界坐标）占的范围 */
  class Box3 {
    constructor(min?: Vector3, max?: Vector3);
    min: Vector3;
    max: Vector3;
    setFromObject(object: Object3D, precise?: boolean): this;
    getSize(target: Vector3): Vector3;
    getCenter(target: Vector3): Vector3;
  }

  class Color {
    constructor(color?: ColorRepresentation);
    constructor(r: number, g: number, b: number);
    r: number;
    g: number;
    b: number;
    set(...args: [color: ColorRepresentation] | [r: number, g: number, b: number]): this;
    setRGB(r: number, g: number, b: number, colorSpace?: ColorSpace): this;
    setHSL(h: number, s: number, l: number, colorSpace?: ColorSpace): this;
    setStyle(style: string, colorSpace?: ColorSpace): this;
    copy(color: Color): this;
    clone(): Color;
    lerp(color: Color, alpha: number): this;
    multiplyScalar(s: number): this;
    getHex(colorSpace?: ColorSpace): number;
    getHexString(colorSpace?: ColorSpace): string;
  }

  class Object3D {
    constructor();
    readonly isObject3D: boolean;
    name: string;
    parent: Object3D | null;
    children: Object3D[];
    readonly position: Vector3;
    readonly rotation: Euler;
    readonly quaternion: Quaternion;
    readonly scale: Vector3;
    matrix: Matrix4;
    matrixAutoUpdate: boolean;
    visible: boolean;
    renderOrder: number;
    frustumCulled: boolean;
    userData: Record<string, unknown>;
    add(...object: Object3D[]): this;
    remove(...object: Object3D[]): this;
    clear(): this;
    traverse(callback: (object: Object3D) => unknown): void;
    lookAt(x: number, y: number, z: number): void;
    rotateX(angle: number): this;
    rotateY(angle: number): this;
    rotateZ(angle: number): this;
    updateMatrix(): void;
    /** 按父子关系算出世界矩阵（force 为真时连没变的也重算）；量包围盒、换算坐标之前调用 */
    updateMatrixWorld(force?: boolean): void;
    /** 把这个物体局部坐标里的点换成世界坐标（就地改 vector 并返回它）；先 updateMatrixWorld */
    localToWorld(vector: Vector3): Vector3;
    /** 复制一份，recursive 默认为 true（连子对象一起复制）。Mesh 的副本和原件共用几何体和材质 */
    clone(recursive?: boolean): this;
  }

  class Group extends Object3D {
    constructor();
    readonly isGroup: boolean;
  }

  class Scene extends Object3D {
    constructor();
    readonly isScene: boolean;
  }

  class Camera extends Object3D {
    constructor();
    readonly isCamera: boolean;
  }

  class PerspectiveCamera extends Camera {
    constructor(fov?: number, aspect?: number, near?: number, far?: number);
    readonly isPerspectiveCamera: boolean;
    fov: number;
    aspect: number;
    near: number;
    far: number;
    zoom: number;
    updateProjectionMatrix(): void;
  }

  class OrthographicCamera extends Camera {
    constructor(left?: number, right?: number, top?: number, bottom?: number, near?: number, far?: number);
    readonly isOrthographicCamera: boolean;
    left: number;
    right: number;
    top: number;
    bottom: number;
    near: number;
    far: number;
    zoom: number;
    updateProjectionMatrix(): void;
  }

  type TypedArray = Int8Array | Uint8Array | Uint8ClampedArray | Int16Array | Uint16Array | Int32Array | Uint32Array | Float32Array | Float64Array;

  /** 从几何体里取出来的属性（getAttribute、getIndex 的结果）：只读着用 */
  interface GeometryAttribute {
    readonly count: number;
    readonly itemSize: number;
    needsUpdate: boolean;
    getX(index: number): number;
    getY(index: number): number;
    getZ(index: number): number;
    getW(index: number): number;
    setXY(index: number, x: number, y: number): this;
    setXYZ(index: number, x: number, y: number, z: number): this;
  }

  /** 顶点属性：自己建几何体时用（位置 3 个一组、uv 2 个一组、颜色 3 或 4 个一组）。改了 array 之后把 needsUpdate 设为 true */
  class BufferAttribute {
    constructor(array: TypedArray, itemSize: number, normalized?: boolean);
    array: TypedArray;
    readonly count: number;
    readonly itemSize: number;
    needsUpdate: boolean;
    getX(index: number): number;
    getY(index: number): number;
    getZ(index: number): number;
    getW(index: number): number;
    setX(index: number, x: number): this;
    setY(index: number, y: number): this;
    setXY(index: number, x: number, y: number): this;
    setXYZ(index: number, x: number, y: number, z: number): this;
    setXYZW(index: number, x: number, y: number, z: number, w: number): this;
  }

  /** 每个实例一份的属性（InstancedMesh 的矩阵和颜色，或自己写的实例化着色器的输入） */
  class InstancedBufferAttribute extends BufferAttribute {
    constructor(array: TypedArray, itemSize: number, normalized?: boolean, meshPerAttribute?: number);
    readonly isInstancedBufferAttribute: boolean;
  }

  class BufferGeometry {
    constructor();
    readonly isBufferGeometry: boolean;
    groups: Array<{ start: number; count: number; materialIndex?: number | undefined }>;
    getAttribute(name: string): GeometryAttribute | undefined;
    setAttribute(name: string, attribute: BufferAttribute): this;
    getIndex(): GeometryAttribute | null;
    /** 三角形的顶点序号；传数组时 three 自己选 16 位或 32 位 */
    setIndex(index: BufferAttribute | number[] | null): this;
    setDrawRange(start: number, count: number): void;
    computeBoundingBox(): void;
    computeBoundingSphere(): void;
    /** 按三角形算顶点法线（受光的材质需要；引擎给的物品、方块模型已带法线时不用） */
    computeVertexNormals(): void;
    translate(x: number, y: number, z: number): this;
    scale(x: number, y: number, z: number): this;
    rotateX(angle: number): this;
    rotateY(angle: number): this;
    rotateZ(angle: number): this;
    dispose(): void;
  }

  class PlaneGeometry extends BufferGeometry {
    constructor(width?: number, height?: number, widthSegments?: number, heightSegments?: number);
  }

  class BoxGeometry extends BufferGeometry {
    constructor(width?: number, height?: number, depth?: number, widthSegments?: number, heightSegments?: number, depthSegments?: number);
  }

  class CircleGeometry extends BufferGeometry {
    constructor(radius?: number, segments?: number, thetaStart?: number, thetaLength?: number);
  }

  interface MaterialParameters {
    opacity?: number | undefined;
    transparent?: boolean | undefined;
    side?: Side | undefined;
    blending?: Blending | undefined;
    depthTest?: boolean | undefined;
    depthWrite?: boolean | undefined;
    alphaTest?: number | undefined;
    toneMapped?: boolean | undefined;
    vertexColors?: boolean | undefined;
    depthFunc?: DepthModes | undefined;
    colorWrite?: boolean | undefined;
  }

  class Material {
    constructor();
    readonly isMaterial: boolean;
    opacity: number;
    transparent: boolean;
    side: Side;
    blending: Blending;
    depthTest: boolean;
    depthWrite: boolean;
    alphaTest: number;
    toneMapped: boolean;
    vertexColors: boolean;
    depthFunc: DepthModes;
    /** 为假时只写深度、不写颜色（遮挡层） */
    colorWrite: boolean;
    visible: boolean;
    needsUpdate: boolean;
    /**
     * 编译着色器之前调用：可以改内置材质的着色器源码、加 uniform（例如整幅褪色时在末尾混进灰度）。
     * 改了它要同时改 customProgramCacheKey，否则改过和没改过的材质会共用同一个着色器程序
     */
    onBeforeCompile(shader: { uniforms: { [uniform: string]: IUniform }; vertexShader: string; fragmentShader: string }, renderer: unknown): void;
    /** 复制材质。贴图仍共享，编译回调需要调用者显式保留。 */
    clone(): this;
    /** 着色器程序的缓存键，配合 onBeforeCompile 用 */
    customProgramCacheKey(): string;
    dispose(): void;
  }

  interface MeshBasicMaterialParameters extends MaterialParameters {
    color?: ColorRepresentation | undefined;
    map?: Texture | null | undefined;
    alphaMap?: Texture | null | undefined;
  }

  class MeshBasicMaterial extends Material {
    constructor(parameters?: MeshBasicMaterialParameters);
    readonly isMeshBasicMaterial: boolean;
    color: Color;
    map: Texture | null;
    alphaMap: Texture | null;
  }

  interface MeshLambertMaterialParameters extends MaterialParameters {
    color?: ColorRepresentation | undefined;
    map?: Texture | null | undefined;
    emissive?: ColorRepresentation | undefined;
    emissiveIntensity?: number | undefined;
  }

  /** 受光的材质（漫反射）：配合 AmbientLight、PointLight 用；几何体要有法线 */
  class MeshLambertMaterial extends Material {
    constructor(parameters?: MeshLambertMaterialParameters);
    readonly isMeshLambertMaterial: boolean;
    color: Color;
    map: Texture | null;
    /** 自发光的颜色和强度：不受光照影响地加亮 */
    emissive: Color;
    emissiveIntensity: number;
  }

  interface IUniform<T = unknown> {
    value: T;
  }

  interface ShaderMaterialParameters extends MaterialParameters {
    uniforms?: { [uniform: string]: IUniform } | undefined;
    vertexShader?: string | undefined;
    fragmentShader?: string | undefined;
    defines?: { [key: string]: unknown } | undefined;
  }

  class ShaderMaterial extends Material {
    constructor(parameters?: ShaderMaterialParameters);
    readonly isShaderMaterial: boolean;
    uniforms: { [uniform: string]: IUniform };
    vertexShader: string;
    fragmentShader: string;
  }

  class Mesh extends Object3D {
    constructor(geometry?: BufferGeometry, material?: Material | Material[]);
    readonly isMesh: boolean;
    geometry: BufferGeometry;
    material: Material | Material[];
  }

  /**
   * 同一个几何体画很多份（一次绘制）。每帧用 setMatrixAt、setColorAt 改完后，
   * 把 instanceMatrix.needsUpdate（以及 instanceColor.needsUpdate）设为 true。方块用 ctx.resources.block().instanced() 更省事
   */
  class InstancedMesh extends Mesh {
    constructor(geometry: BufferGeometry | undefined, material: Material | Material[] | undefined, count: number);
    readonly isInstancedMesh: boolean;
    count: number;
    instanceMatrix: InstancedBufferAttribute;
    instanceColor: InstancedBufferAttribute | null;
    setMatrixAt(index: number, matrix: Matrix4): void;
    setColorAt(index: number, color: Color): void;
    dispose(): void;
  }

  /** 环境光：各个方向一样亮；只对受光的材质（MeshLambertMaterial）起作用 */
  class AmbientLight extends Object3D {
    constructor(color?: ColorRepresentation, intensity?: number);
    readonly isAmbientLight: boolean;
    color: Color;
    intensity: number;
  }

  /** 点光源：放在 position 上往四面照；distance 为 0 时不限距离，decay 为 0 时不随距离变暗。只对受光的材质起作用 */
  class PointLight extends Object3D {
    constructor(color?: ColorRepresentation, intensity?: number, distance?: number, decay?: number);
    readonly isPointLight: boolean;
    color: Color;
    intensity: number;
    distance: number;
    decay: number;
  }

  class Texture {
    readonly isTexture: boolean;
    /** 图像数据（类型与 three 一致是 unknown）。引擎给的贴图都有 width、height（像素），读之前自己断言类型 */
    image: unknown;
    magFilter: MagnificationTextureFilter;
    minFilter: MinificationTextureFilter;
    wrapS: Wrapping;
    wrapT: Wrapping;
    colorSpace: string;
    generateMipmaps: boolean;
    flipY: boolean;
    readonly offset: Vector2;
    readonly repeat: Vector2;
    needsUpdate: boolean;
    dispose(): void;
  }

  class DataTexture extends Texture {
    constructor(data?: ArrayBufferView | null, width?: number, height?: number, format?: number, type?: number);
    readonly isDataTexture: boolean;
  }
}
