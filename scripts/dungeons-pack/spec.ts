// 地下城自建素材的参数表格式（docs/template-catalog-dungeons.md 3.1；画法规则见主控的 dungeons-art-rule.md）。
// 每件素材的全部数值都写在表里：照参考截图、录屏量出来的尺寸、像素网格、描边、取色、圆角、九宫格切法、动画帧数和时长。
// 有了参考只改表里的数，不改画法代码；画法（recipes.ts）只读表。
//
// 规则（用户 2026-11-30）：必须对照地下城的真实画面量、照着画，不能凭印象。没有参考的件是“占位”（status: 'placeholder'），
// 产物照样生成（模板能先跑起来），但不能当成完成。可以量布局、比例、颜色、描边和图标的形状、配色；
// 不可以把截图里的像素裁下、描摹成贴图，也不可以从游戏文件里提取（硬性规则 1）。

/**
 * placeholder：没有参考，数值凭印象，等参考重画；measured：数值全部照参考量过；
 * colorOnly：参考的分辨率太低、量不出像素，布局、比例、颜色照参考，像素尺寸是估的；
 * copied：界面框，颜色照游戏截图逐像素还原（用户 2026-12-01 批准的例外，docs/decisions.md“地下城界面框逐像素还原例外”），
 * 形状照旧由参数画法定，像素表在 scripts/dungeons-pack/frames/
 */
export type AssetStatus = 'placeholder' | 'measured' | 'colorOnly' | 'copied';

/** 参考：用户放在 D:\GitHub\allay-hub\refs\dungeons\ 的截图或录屏（不进仓库） */
export interface RefSource {
  /** refs/dungeons/ 下的文件名；还没有参考时为 null */
  file: string | null;
  /** 哪个画面、什么状态（给人看的说明） */
  screen: string;
  generation: 1 | 2;
  kind: 'still' | 'video';
  /** 在参考画面（1920 × 1080）里量的那一块：x, y, 宽, 高；没量时 null */
  region: readonly [number, number, number, number] | null;
}

/** 取色（#rrggbb 或 #rrggbbaa，从参考里吸色） */
export interface Palette {
  /** 主色（面板底、条的填充） */
  base: string;
  /** 暗部（渐变的下端、阴影） */
  shade: string;
  /** 高光（渐变的上端、斜面的亮边） */
  highlight: string;
  /** 描边 */
  outline: string;
  /** 点缀色（角饰、铆钉、亮边）和它的暗部 */
  accent?: string;
  accentShade?: string;
  /** 柔光 */
  glow?: string;
  /** 里层（框里面的暗底、图标的内芯） */
  inner?: string;
  innerShade?: string;
}

export type Recipe =
  | 'panel'
  | 'ring'
  | 'disc'
  | 'vignette'
  | 'keycap'
  | 'gaugeFrame'
  | 'capsuleFill'
  | 'soul'
  | 'gradientBar'
  | 'tick'
  | 'halo'
  | 'star'
  // 照参考量出来的画法（2026-12-01 起）
  | 'heartFrame'
  | 'heartMask'
  | 'pixelSlot'
  | 'pixelKeycap'
  | 'statusBar'
  | 'cornerVignette'
  | 'soulGlyph'
  | 'spiralIcon';

export interface TextureSpec {
  /** assets/allay/textures/ 下的路径，不带扩展名；资源 ID 是 allay:<它> */
  path: string;
  /** 哪个模板用 */
  usedBy: string;
  status: AssetStatus;
  ref: RefSource;
  /** 贴图像素尺寸（有动画时是一帧的尺寸） */
  size: readonly [number, number];
  /** 这块在 1080p 画面上占多少屏幕像素（量的）；模板据此算 pixelSize = 屏幕 / 贴图。没量时 null */
  screenSize: readonly [number, number] | null;
  /** 像素网格：一个“美术像素”占几个贴图像素。1 = 平滑的矢量画；大于 1 时每格取格心的颜色铺满整格 */
  grid: number;
  /** 描边宽（贴图像素），0 = 没有 */
  outline: number;
  /** 主体边框宽（贴图像素） */
  border: number;
  palette: Palette;
  corner: { kind: 'none' | 'round' | 'chamfer'; size: number };
  /** 九宫格的四边（贴图像素）；null 不是九宫格 */
  nineSlice: { left: number; top: number; right: number; bottom: number } | null;
  /** 动画：帧数、每帧秒数（写进 .mcmeta 时换成刻，1 刻 = 0.05 s）；null 静态 */
  animation: { frames: number; frameTime: number } | null;
  recipe: Recipe;
  /**
   * 画法自己的数值（位置、半径、噪声种子……）。grid 大于 1 时单位是“美术像素”（画在 size / grid 的小画布上再按格放大），
   * 否则是贴图像素；照参考量的画法用屏幕像素（见 screenSize），画法里按 size / screenSize 换算
   */
  params: Readonly<Record<string, number>>;
  /** 照参考量的形状：多边形的顶点（屏幕像素，原点在 screenSize 那一块的左上角） */
  points?: Readonly<Record<string, readonly (readonly [number, number])[]>>;
  /**
   * 逐像素还原的像素表（scripts/dungeons-pack/frames/<它>.json，status 为 copied 时有）：参数画法画好形状以后，
   * 表里有颜色的格子换成表里的颜色（透明度不变），没有的格子（参考里被挡住的）保留参数画法的颜色
   */
  copy?: string;
  /** 照参考逐行吸的颜色（斜面、描边这类一行一个颜色的地方），从外往里排 */
  rows?: Readonly<Record<string, readonly string[]>>;
}

export type SoundRecipe = 'chime' | 'riser';

export interface SoundSpec {
  /** 事件名 allay:dungeons.<name>，文件 allay:dungeons/<name> */
  name: string;
  usedBy: string;
  status: AssetStatus;
  ref: RefSource;
  /** 秒 */
  duration: number;
  /** 峰值（0–1） */
  peak: number;
  recipe: SoundRecipe;
  /** chime：几个音，各自的频率（Hz）、起点（s）、起音、衰减（s） */
  notes?: readonly { freq: number; at: number; attack: number; decay: number }[];
  /** chime：每个音加一个泛音：频率倍数和音量 */
  harmonic?: { ratio: number; gain: number };
  /** riser：扫频和噪声、混响的数值 */
  riser?: { from: number; to: number; sweep: number; attack: number; decay: number; second: number; secondGain: number; noiseGain: number; noiseDecay: number; dryDuration: number; wet: number; tail: number };
}
