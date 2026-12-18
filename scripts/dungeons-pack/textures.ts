// 地下城模板的自建贴图：参数表（格式见 spec.ts，画法见 recipes.ts）。
//
// **现在每一件都是占位（status: 'placeholder'）**：数值是 D0 时凭印象定的，没有对照地下城的画面。
// 用户 2026-11-30 要求一比一照游戏画面画；拿到参考（D:\GitHub\allay-hub\refs\dungeons\，清单在主控的
// notes/dungeons-refs-needed.md）后，逐件量出尺寸、像素网格、描边、取色、圆角、九宫格、动画，改这里的数，
// status 改成 'measured'、ref.file 填参考的文件名，pnpm dungeons:gen 重新生成，并交一张并排对照图。
// 加新贴图：往 TEXTURES 里加一项（只加自己批次的），pnpm dungeons:gen。
import { readFileSync } from 'node:fs';
import { Canvas } from './raster';
import { RECIPES, upscale } from './recipes';
import type { RefSource, TextureSpec } from './spec';

/** 还没有参考：只写要哪个画面（screen），文件和量的位置都空着 */
const awaiting = (screen: string, kind: RefSource['kind'] = 'still'): RefSource => ({ file: null, screen, generation: 1, kind, region: null });


// ---------- 生命值容器（照参考量过，2026-12-01；第二轮逐像素量） ----------
// 参考：minecraft.wiki 的 MCD_4_Player_HUD.png（1918 × 1004，合作模式），左上 P3 的心形容器，原点 (21, 14)、128 × 110 屏幕像素。
// 量法：逐行找外沿亮边的像素（亮度 ≥ 95），连成多边形；框身、暗缝、液面的宽度和颜色沿水平、竖直线逐像素读（见 batch-D0.md）。
// 外沿是一像素一格的硬台阶（不是抗锯齿的斜线），所以按屏幕像素画（grid 2）、硬边（hard）。
const HEART_REF: RefSource = { file: 'MCD_4_Player_HUD.png', screen: '合作模式左上（P3）状态栏的心形生命值容器（液面没满）', generation: 1, kind: 'still', region: [21, 14, 128, 110] };
/**
 * 外沿（屏幕像素，相对 (21, 14)；左右对称，对称轴 x = 64，第三轮逐行量）：左竖边 x = 2（亮边在 23 列），斜肩每行约 1.1 像素升到鼓包的尖
 * （35.5, 1.5），往凹口降到 (64, 21.5)；竖边到 63.4，再按每行 1.4 像素斜到下面的尖 (64, 107.5)
 */
const HEART_OUTER: readonly (readonly [number, number])[] = [
  [2, 32],
  [35.5, 1.5],
  [64, 21.5],
  [92.5, 1.5],
  [126, 32],
  [126, 63.4],
  [64, 107.5],
  [2, 63.4],
];
/**
 * 开口（框身的内沿，暗缝从这里开始）：参考里开口不是外形均匀往里收的——竖边处框身 8 像素，下面斜边处横着量 14–15 像素，
 * 鼓包里只剩一小块空心。逐行读暗缝开始的位置：鼓包里的空心尖在 (35.4, 19.1)，左边每行 1.2 像素、右边每行 1.6 像素往下开，
 * 中间的脊在 32–34 行之间收住（34 行液面已经铺满，32 行脊还在 57–70 列），按 (58, 33.6)、(64, 34.4)、(70, 33.6)；竖边在 x = 10（40–59.6 行）；下面每行 1.4 像素斜到 (64, 98.3)
 */
const HEART_HOLE: readonly (readonly [number, number])[] = [
  [10, 40.3],
  [35.4, 19.1],
  [58, 33.6],
  [64, 34.4],
  [70, 33.6],
  [92.6, 19.1],
  [118, 40.3],
  [118, 59.6],
  [64, 98.3],
  [10, 59.6],
];
/**
 * 外沿下半 1 像素暗影；亮边 1.5；液面从开口左右各收 3、上面收 3（暗缝横着量处处约 3 像素：竖边处 31–33 列，液面 34 → 136 列）；
 * 渐变（行，相对原点）：9 之前 highlight，到 46 是 base，到 71 是 shade；亮边到 30 行还是最亮，到 55 行变暗（下面的斜边上参考是暗的）
 */
const HEART_PARAMS = { band: 8, gap: 3, gapTop: 3, rim: 1.5, innerW: 4, shadow: 1, hard: 1, gradTop: 9, gradMid: 46, gradBottom: 71 } as const;
/**
 * 框的明暗（第四轮，沿第 28 行、第 46 行、第 64 列、第 85 行逐像素读）：每一层按法线取 [朝上, 朝两边, 朝下] 三个颜色——
 * 外面（outerFace）：鼓包和脊的顶面 #4e4e4d–#545452，竖边 #393839，下斜边 #242424；
 * 内壁（innerFace，离开口 4 像素以内，法线背离开口）：鼓包下面朝下的 #252425，竖边 #393839，底下朝上的内沿 #424042；
 * 亮边（rim）：顶上 #9c9e97，竖边 #81817b，底下是暗影 #1a1a1b；
 * 暗缝（gap）：竖边 #1e1c1e，底下 #0b0b0d（鼓包里的空心是 #050405–#080608）
 */
const HEART_ROWS = {
  outerFace: ['#4f4f4e', '#393839', '#242424'],
  innerFace: ['#252425', '#393839', '#424042'],
  rim: ['#9c9e97', '#81817b', '#1a1a1b'],
  gap: ['#1e1c1e', '#1e1c1e', '#0b0b0d'],
} as const;

export const TEXTURES: readonly TextureSpec[] = [
  // ---------- D007 状态栏 ----------
  {
    path: 'dungeons/hud/bar_panel',
    usedBy: 'D007',
    // 颜色照游戏截图逐像素还原（用户 2026-12-01 批准的界面框例外），像素表 frames/bar_panel.json 由 pnpm dungeons:extract 写；形状照旧是下面的参数
    status: 'copied',
    copy: 'bar_panel',
    ref: { file: 'steam-20.jpg', screen: '一代单人关卡底部的整条状态栏（Steam 社区玩家截图，1920 × 1080，没有标注）', generation: 1, kind: 'still', region: [505, 1006, 869, 74] },
    // 状态栏的底在屏幕上是 505–1373 列、1006 行到屏幕底（869 × 74）；格子、心形、计数都画在它上面，是别的贴图。
    // 右头 1370–1373 列是一条黑的竖缝，再往右（1374–1415 列）是绿宝石计数的方块，属于 D010 的 counter_back，不在这张里。
    // 量法：沿 640 列竖着逐像素读颜色，左右两头逐行找灰色框身和黑条的起点（JPEG，个别像素有压缩噪声，取连续几行一致的值）。
    // 贴图只画两头和中间一小段（82 × 74 个美术像素，按两倍画），九宫格左 44、右 22 个美术像素，中间横着拉伸
    size: [164, 148],
    screenSize: [82, 74],
    grid: 2,
    outline: 0,
    border: 0,
    // 框身最上一行亮线 #525250；黑条、黑缝 #000000
    palette: { highlight: '#525250', base: '#46474c', shade: '#353535', outline: '#000000' },
    corner: { kind: 'none', size: 0 },
    nineSlice: { left: 88, top: 0, right: 44, bottom: 0 },
    animation: null,
    recipe: 'statusBar',
    // 框身从第 1 行到第 61 行渐变（1067 行以下是黑条）
    params: { bodyTop: 1, bodyBottom: 61 },
    // 框身的颜色：第 1、11、21、31、41、51、61 行（640 列）
    rows: { body: ['#4b4c50', '#4c4d51', '#45464b', '#434247', '#404040', '#3a3a3a', '#353535'] },
    points: {
      // 灰色框身（美术像素，原点 (505, 1006)，宽 82：左头 44、中间 16、右头 22）：
      // 左边 0–40 行从 0 列开始；41–48 行从 34 列；49–61 行从 43 列。右边到右沿往里 4 列（1369 列）为止
      gray: [
        [0, 0],
        [78, 0],
        [78, 62],
        [43, 62],
        [43, 49],
        [34, 49],
        [34, 41],
        [0, 41],
      ],
      // 黑条：41 行起，左头 45° 切角（从 1 列斜到 11 列），一直到屏幕底；右头最后 4 列从第 3 行起是黑缝
      black: [
        [1, 41],
        [78, 41],
        [78, 3],
        [82, 3],
        [82, 74],
        [11, 74],
        [11, 51],
      ],
    },
  },
  {
    path: 'dungeons/hud/health_frame',
    usedBy: 'D007',
    // 颜色照游戏截图逐像素还原（用户 2026-12-01 批准的界面框例外），像素表 frames/health_frame.json 由 pnpm dungeons:extract 写；形状照旧是下面的参数
    status: 'copied',
    copy: 'health_frame',
    ref: HEART_REF,
    size: [256, 220],
    screenSize: [128, 110],
    grid: 2,
    outline: 0,
    border: 0,
    // 吸色（MCD_4_Player_HUD.png 左上 P3）：上部框身 #585658、中部 #393839、下部 #262526；外沿亮边 #a0a098 → 下部 #3e3839；暗缝 #1e1c1e；空心处 #050405
    palette: { highlight: '#585658', base: '#393839', shade: '#262526', outline: '#1e1c1e', inner: '#050405', accent: '#a0a098', accentShade: '#2a2829' },
    corner: { kind: 'none', size: 0 },
    nineSlice: null,
    animation: null,
    recipe: 'heartFrame',
    params: HEART_PARAMS,
    points: { outer: HEART_OUTER, hole: HEART_HOLE },
    rows: HEART_ROWS,
  },
  {
    path: 'dungeons/hud/health_mask',
    usedBy: 'D007',
    status: 'measured',
    ref: HEART_REF,
    size: [256, 220],
    screenSize: [128, 110],
    grid: 2,
    outline: 0,
    border: 0,
    // 白色：模板在着色器里按液面高度和颜色填（单人时的红色液面吸色：主色 #af2333、上沿 #b92536、下沿 #991c2b，
    // 合作时每个玩家一种颜色，P3 粉 #e056b6 → #d03ca7；这些颜色写在 D007 模板里）
    palette: { base: '#ffffff', shade: '#ffffff', highlight: '#ffffff', outline: '#ffffff' },
    corner: { kind: 'none', size: 0 },
    nineSlice: null,
    animation: null,
    recipe: 'heartMask',
    params: HEART_PARAMS,
    points: { outer: HEART_OUTER, hole: HEART_HOLE },
    // 液面的明暗（D007 模板按这些画，贴图里不画：液面的高度会变）。P3 粉的吸色，单人红按同样的比例：
    // 液面最上面 5 行是一条亮带（liquidSurface，从上往下）；液面贴着暗缝的 1 像素暗一圈（liquidEdge，第 2、3 像素是过渡）；
    // 液面主体从上到下 liquidTop → liquidBottom
    rows: {
      liquidSurface: ['#f143c1', '#f868d6', '#ff9bf5', '#f280dc', '#e457b9'],
      liquidEdge: ['#ad2f8b', '#db3cae', '#da40ae'],
      liquidTop: ['#e056b6'],
      liquidBottom: ['#d03ca7'],
      liquidRedTop: ['#b92536'],
      liquidRed: ['#af2333'],
      liquidRedBottom: ['#991c2b'],
    },
  },
  {
    path: 'dungeons/hud/low_health_vignette',
    usedBy: 'D007',
    // 参考是一代“游戏结束”画面（steam-10.jpg，1600 × 900，Steam 社区玩家截图）四周的红：游戏里低血量时的暗角没找到截图，
    // 这是能找到的最接近的一张（可能比低血量时浓），所以是 colorOnly。量法：沿水平、竖直中线和对角线每隔 5% 取色，
    // 按“底色 #131925 → 角上的红 #cb2539”算不透明度：对角线上（离中心按半宽半高归一）0.2 → 0.12、0.3 → 0.23、0.5 → 0.51、
    // 0.7 → 0.81、0.9 → 0.98；左右两边的中点约 0.32、往里 80 像素 0.18、200 像素 0.02，上下两边的中点约 0.34。
    // 单一的径向（椭圆、超椭圆）都对不上（对角线上同样远的点更红），所以用“离角的距离”和“离边的距离”两项合起来：
    // 角从 0.03 → 0.62 个画面高度由 1 降到 0，边从 0.34 在 0.26 个画面高度内降到 0。用参数画，不是照截图的像素抠
    status: 'colorOnly',
    ref: { file: 'steam-10.jpg', screen: '一代“游戏结束”画面四周的红色暗角（俄语界面，Steam 社区玩家截图）', generation: 1, kind: 'still', region: [0, 0, 1600, 900] },
    size: [192, 108],
    screenSize: null,
    grid: 1,
    outline: 0,
    border: 0,
    palette: { base: '#cb2539', shade: '#cb2539', highlight: '#cb2539', outline: '#000000' },
    corner: { kind: 'none', size: 0 },
    nineSlice: null,
    animation: null,
    recipe: 'cornerVignette',
    params: { cornerIn: 0.03, cornerOut: 0.62, edgePeak: 0.34, edgeOut: 0.26 },
  },
  // ---------- D008 神器冷却 ----------
  {
    path: 'dungeons/hud/artifact_slot',
    usedBy: 'D008',
    // 颜色照游戏截图逐像素还原（用户 2026-12-01 批准的界面框例外），像素表 frames/artifact_slot.json 由 pnpm dungeons:extract 写；形状照旧是下面的参数
    status: 'copied',
    copy: 'artifact_slot',
    ref: { file: 'MCD_4_Player_HUD.png', screen: '合作模式左上（P3）状态栏的第二格：空的神器格（中间一个加号）', generation: 1, kind: 'still', region: [225, 29, 74, 74] },
    // 屏幕上 74 × 74 像素（1918 × 1004 的截图，HUD 缩放默认），像素画、一格一个屏幕像素；贴图按两倍画（4K 下也清楚）
    size: [148, 148],
    screenSize: [74, 74],
    grid: 2,
    outline: 1,
    border: 5,
    palette: { highlight: '#a6a8a1', base: '#3a3c39', shade: '#262626', outline: '#101018', inner: '#131316', innerShade: '#121216', accent: '#2b2c30', accentShade: '#3d3d3d' },
    corner: { kind: 'none', size: 0 },
    nineSlice: null,
    animation: null,
    recipe: 'pixelSlot',
    // 第二轮逐像素量：左右斜面每一列从第 2 行到第 55 行由亮变暗（左上最亮）；细线框离外沿 8 像素，横线 2 行、竖线 1 列；
    // 角饰占 9 × 10，横笔 2 行、竖笔 1 列；细线在角饰外第 9（横）、10（竖）像素处开始；加号长 25、粗 5
    params: { sideFadeFrom: 2, sideFadeTo: 55, lineInset: 8, lineH: 2, lineV: 1, fretSize: 9, fretSizeV: 10, plus: 25, plusW: 5 },
    rows: {
      // 上斜面 5 行（从外往里，x = 262 那一列）
      top: ['#626062', '#868281', '#565454', '#535653', '#383a3a'],
      // 左右斜面 5 列（从外往里）：第 36 行的颜色、第 96 行的颜色（最里一列反而是上暗下亮）
      sideTop: ['#a6a8a1', '#4e4a4a', '#4e4d4b', '#4e4d4a', '#262626'],
      sideBottom: ['#262626', '#262426', '#262626', '#262626', '#323230'],
      // 下斜面 6 行（从外往里，含最外一行）
      bottom: ['#1c1c1c', '#242324', '#212021', '#212121', '#282828', '#202023'],
      lineHColor: ['#1f2023'],
      lineVColor: ['#2b2c30'],
      plus: ['#353535'],
    },
    // 角饰：按量出的位置、大小（9 × 10）和笔画粗细自绘的回纹，不是照游戏的图案描的。横笔每两个点一段（[x0, y]、[x1, y]），竖笔同理
    points: {
      fretH: [
        [0, 0],
        [8, 0],
        [3, 4],
        [8, 4],
        [0, 8],
        [5, 8],
      ],
      fretV: [
        [0, 0],
        [0, 9],
        [8, 0],
        [8, 5],
        [3, 4],
        [3, 7],
      ],
    },
  },
  {
    path: 'dungeons/hud/key_cap',
    usedBy: 'D008',
    // 颜色照游戏截图逐像素还原（用户 2026-12-01 批准的界面框例外），像素表 frames/key_cap.json 由 pnpm dungeons:extract 写；形状照旧是下面的参数
    status: 'copied',
    copy: 'key_cap',
    ref: { file: 'MCD_4_Player_HUD.png', screen: '合作模式左上（P3）第二格右下角的键位小方块（手柄 X 键；字母由模板写）', generation: 1, kind: 'still', region: [278, 85, 23, 23] },
    // 屏幕上 23 × 23 像素，像素画；贴图按两倍画。第二轮逐像素量：上面 4 行（帽子）和下面 3 行（脚）左右各缩进 3 列，
    // 帽子、脚和身子相接的那一行是一条暗的台阶。两个字的键位（LB）更宽，所以是九宫格：左右 4、上 5、下 4 个美术像素
    size: [46, 46],
    screenSize: [23, 23],
    grid: 2,
    outline: 1,
    border: 2,
    palette: { highlight: '#7b7a7b', base: '#2e2e2e', shade: '#262526', outline: '#000000', inner: '#171817' },
    corner: { kind: 'chamfer', size: 3 },
    nineSlice: { left: 8, top: 10, right: 8, bottom: 8 },
    animation: null,
    recipe: 'pixelKeycap',
    params: { notch: 3, capRows: 4, footRows: 3 },
    rows: {
      // 帽子里从上往下：暗边、两行亮斜面（第一行是描边，不在这里）
      top: ['#181818', '#565656', '#7b7a7b'],
      // 台阶行：[描边, 第二列, 侧面列, 帽面]
      shelf: ['#000000', '#0c0c0c', '#222222', '#545354'],
      shelfBottom: ['#000000', '#0c0c0c', '#222222', '#343434'],
      side: ['#444544', '#444544'],
      // 脚里从上往下（最后一行是描边）
      bottom: ['#393939', '#262526', '#090809'],
    },
  },
  // ---------- D009 灵魂 ----------
  {
    path: 'dungeons/hud/soul_gauge_frame',
    usedBy: 'D009',
    // 灵魂条是状态栏上一条细条（不是占位那样的槽）：没有灵魂时是 4 行的灰槽。颜色照游戏截图逐行还原（界面框例外），
    // 像素表 frames/soul_gauge_frame.json；屏幕上约 215 × 4，贴图只画 8 列，模板横着拉
    status: 'copied',
    copy: 'soul_gauge_frame',
    ref: { file: 'MCD_4_Player_HUD.png', screen: '合作模式右下（P4）状态栏的灵魂条：没填满的那一段是空槽', generation: 1, kind: 'still', region: [1542, 991, 149, 4] },
    size: [16, 8],
    screenSize: [8, 4],
    grid: 2,
    outline: 0,
    border: 0,
    palette: { highlight: '#383738', base: '#302f2f', shade: '#302f2f', outline: '#000000' },
    corner: { kind: 'none', size: 0 },
    nineSlice: null,
    animation: null,
    recipe: 'statusBar',
    params: { bodyTop: 1, bodyBottom: 3 },
    rows: { body: ['#3e3e3e', '#302f2f'] },
    points: { gray: [[0, 0], [8, 0], [8, 4], [0, 4]] },
  },
  {
    path: 'dungeons/hud/soul_gauge_fill',
    usedBy: 'D009',
    // 灵魂条的填充：中间 3 行 #46cbd7，上下各一行暗一些的边（#2e7076），一共 5 行，比空槽多出下面一行。
    // 颜色照游戏截图逐行还原（界面框例外）；模板按灵魂数横着裁
    status: 'copied',
    copy: 'soul_gauge_fill',
    ref: { file: 'MCD_4_Player_HUD.png', screen: '合作模式左下（P1）状态栏的灵魂条，填满', generation: 1, kind: 'still', region: [242, 991, 213, 5] },
    size: [16, 10],
    screenSize: [8, 5],
    grid: 2,
    outline: 0,
    border: 0,
    palette: { highlight: '#2e7076', base: '#46cbd7', shade: '#2e7076', outline: '#000000' },
    corner: { kind: 'none', size: 0 },
    nineSlice: null,
    animation: null,
    recipe: 'statusBar',
    params: { bodyTop: 1, bodyBottom: 4 },
    rows: { body: ['#46cbd7', '#46cbd7'] },
    points: { gray: [[0, 0], [8, 0], [8, 5], [0, 5]] },
  },
  {
    path: 'dungeons/icons/soul',
    usedBy: 'D009',
    // 灵魂图标：灵魂条左头的小鬼脸（没有收集灵魂的装备时是灰色的）。参数化重画（图标不在界面框例外里）：
    // 在 4 人截图（PNG）上量到身子 8 × 11 像素、四角缺一像素、外圈暗边 #56585b、身子 #77787a、两只眼睛在第 1、6 列第 3–4 行（#56565a）、
    // 嘴在中间 2 列从第 8 行开到底（上沿一行 #56565a）。贴图按两倍画；灵魂条有灵魂时的颜色没找到参考，模板按需要着色
    status: 'measured',
    ref: { file: 'MCD_4_Player_HUD.png', screen: '合作模式左上（P3）灵魂条左头的灵魂图标（灰色）', generation: 1, kind: 'still', region: [225, 13, 8, 11] },
    size: [16, 22],
    screenSize: [8, 11],
    grid: 2,
    outline: 1,
    border: 0,
    palette: { base: '#77787a', shade: '#56565a', highlight: '#78787a', outline: '#56585b' },
    corner: { kind: 'chamfer', size: 1 },
    nineSlice: null,
    animation: null,
    recipe: 'soulGlyph',
    params: { eyeX: 1, eyeY: 3, eyeH: 2, mouthW: 2, mouthY: 5 },
  },
  {
    path: 'dungeons/icons/soul_lit',
    usedBy: 'D009',
    // 有灵魂时的灵魂图标：形状同上一张（同样的参数），身子是白的，眼睛和嘴镂空（截图里那几格露出下面状态栏的灰）。
    // 在单人截图（steam-20.jpg，JPEG）上看：658–666 列、1052–1063 行，白 #ffffff–#fafafa；JPEG 把边糊宽了一列，形状按 4 人截图的 8 × 11
    status: 'colorOnly',
    ref: { file: 'steam-20.jpg', screen: '一代单人状态栏灵魂条左头的灵魂图标（白色，有灵魂时）', generation: 1, kind: 'still', region: [658, 1052, 9, 12] },
    size: [16, 22],
    screenSize: [8, 11],
    grid: 2,
    outline: 1,
    border: 0,
    palette: { base: '#ffffff', shade: '#ffffff', highlight: '#ffffff', outline: '#fafafa' },
    corner: { kind: 'chamfer', size: 1 },
    nineSlice: null,
    animation: null,
    recipe: 'soulGlyph',
    params: { eyeX: 1, eyeY: 3, eyeH: 2, mouthW: 2, mouthY: 5, holes: 1 },
  },
  // ---------- D010 绿宝石 ----------
  {
    path: 'dungeons/hud/counter_back',
    usedBy: 'D010',
    // 颜色照游戏截图逐像素还原（用户 2026-12-01 批准的界面框例外），像素表 frames/counter_back.json 由 pnpm dungeons:extract 写；形状照旧是下面的参数
    status: 'copied',
    copy: 'counter_back',
    ref: { file: 'steam-20.jpg', screen: '一代单人关卡状态栏右头的绿宝石方块（图标在方块里，数字在方块右边的画面上）', generation: 1, kind: 'still', region: [1374, 1006, 41, 40] },
    // 屏幕上 41 × 40（1374–1414 列、1006–1045 行），紧挨着状态栏右头的黑缝；数字不在方块里，所以不是九宫格。
    // 最上一行亮线 #50514b；框身几乎是平的 #4b4c4e → #424345；最左一列暗边 #292929。下面一行起是状态栏的黑条（bar_panel）
    size: [82, 80],
    screenSize: [41, 40],
    grid: 2,
    outline: 0,
    border: 0,
    palette: { highlight: '#50514b', base: '#46474a', shade: '#424345', outline: '#292929' },
    corner: { kind: 'none', size: 0 },
    nineSlice: null,
    animation: null,
    recipe: 'statusBar',
    params: { bodyTop: 1, bodyBottom: 39 },
    rows: { body: ['#4b4c4e', '#454649', '#424345'] },
    points: {
      gray: [
        [1, 0],
        [41, 0],
        [41, 40],
        [1, 40],
      ],
      black: [
        [0, 0],
        [1, 0],
        [1, 40],
        [0, 40],
      ],
    },
  },
  // ---------- D011 Boss 血条 ----------
  {
    path: 'dungeons/boss/bar_track',
    usedBy: 'D011',
    status: 'placeholder',
    ref: awaiting('Boss 血条掉了一大段之后露出来的空槽'),
    size: [64, 16],
    screenSize: null,
    grid: 1,
    outline: 0,
    border: 0,
    palette: { highlight: '#2c1717', base: '#2c1717', shade: '#1b0f0f', outline: '#000000' },
    corner: { kind: 'none', size: 0 },
    nineSlice: null,
    animation: null,
    recipe: 'gradientBar',
    params: { noise: 0.6, noiseScale: 6, seed: 31 },
  },
  {
    path: 'dungeons/boss/bar_fill',
    usedBy: 'D011',
    // 参考只有 800 × 450 的 JPEG：一代的 Boss 血条是一条没有框的扁平红条，居中，约占屏宽 38%（1920 下约 727 像素）、
    // 高约 14–17 像素。从左到右是渐变：左端 #f74935、中间 #cd222a、右端 #ad0b31（每隔 10% 取中间 5 行的平均，几乎线性）；
    // 竖直方向几乎一样（上下两行是压缩的模糊）。量不出像素，所以是 colorOnly。掉血时模板裁贴图坐标，渐变跟着整条走
    status: 'colorOnly',
    ref: { file: 'Minecraft-dungeons-boss-corrupted-cauldron-05.jpg', screen: '一代 Boss 战（腐化大锅）屏幕上方的血条，满血', generation: 1, kind: 'still', region: [248, 44, 303, 9] },
    size: [64, 16],
    screenSize: null,
    grid: 1,
    outline: 0,
    border: 0,
    palette: { highlight: '#f74935', base: '#cd222a', shade: '#ad0b31', outline: '#000000' },
    corner: { kind: 'none', size: 0 },
    nineSlice: null,
    animation: null,
    recipe: 'gradientBar',
    params: { horizontal: 1 },
  },
  {
    path: 'dungeons/boss/bar_trail',
    usedBy: 'D011',
    status: 'placeholder',
    ref: awaiting('Boss 掉血后亮色“残血”跟上去的那一段（录屏，量追上的时长）', 'video'),
    size: [64, 16],
    screenSize: null,
    grid: 1,
    outline: 0,
    border: 0,
    palette: { highlight: '#fff0c8', base: '#f0d0a0', shade: '#e3b07a', outline: '#000000' },
    corner: { kind: 'none', size: 0 },
    nineSlice: null,
    animation: null,
    recipe: 'gradientBar',
    params: {},
  },
  {
    path: 'dungeons/boss/bar_tick',
    usedBy: 'D011',
    // 分段标记是条上的白色圆点（不是竖的刻度）：腐化大锅的条上两个，在 1/3、2/3 处，JPEG 里约 4 像素宽、外面一圈暗边（1920 下约 10 像素）。
    // 量不出像素，colorOnly。贴图 24 × 24：白点半径 8、暗环宽 2（两倍；暗环的颜色是估的）
    status: 'colorOnly',
    ref: { file: 'Minecraft-dungeons-boss-corrupted-cauldron-05.jpg', screen: '一代 Boss 战（腐化大锅）屏幕上方的血条，满血', generation: 1, kind: 'still', region: [248, 44, 303, 9] },
    size: [24, 24],
    screenSize: null,
    grid: 1,
    outline: 0,
    border: 0,
    palette: { base: '#f4f4f4', shade: '#f4f4f4', highlight: '#ffffff', outline: '#3a1a1e' },
    corner: { kind: 'none', size: 0 },
    nineSlice: null,
    animation: null,
    recipe: 'disc',
    params: { radius: 8, ring: 2 },
  },
  // ---------- D012 升级 ----------
  {
    path: 'dungeons/fx/level_ring',
    usedBy: 'D012',
    status: 'placeholder',
    ref: awaiting('升级时的光环（录屏，量扩散的时长和大小）', 'video'),
    size: [128, 128],
    screenSize: null,
    grid: 1,
    outline: 0,
    border: 0,
    // 白色，模板乘颜色用
    palette: { base: '#ffffff', shade: '#ffffff', highlight: '#ffffff', outline: '#ffffff' },
    corner: { kind: 'none', size: 0 },
    nineSlice: null,
    animation: null,
    recipe: 'halo',
    params: { radius: 46, width: 7, coreRadius: 30, coreGain: 0.35 },
  },
  {
    path: 'dungeons/icons/enchant_point',
    usedBy: 'D012',
    // 附魔点图标：状态栏左头的紫色螺旋（wiki 抬头显示页的 2 号：附魔点）。参数化重画（图标不在界面框例外里）：
    // 在单人截图（steam-20.jpg，JPEG）上量到 16 × 17 像素左右、切角正方形上绕三圈的螺旋，每 4 像素一段：
    // 暗缝 #4b1e5f、亮笔画 #cf98d9、过渡 #8f63a0、暗缝；最外一圈暗边。周期、切角、相位按 ΔE 在参考上拟合（周期 3.5、切角 4）。
    // JPEG 有噪声，只能参考形状和颜色；一个公式的螺旋画不出参考里手画的转折，残差大（见批次记录）
    status: 'colorOnly',
    ref: { file: 'steam-20.jpg', screen: '一代单人状态栏左头的附魔点图标（紫色螺旋）', generation: 1, kind: 'still', region: [516, 1016, 17, 18] },
    size: [34, 36],
    screenSize: [17, 18],
    grid: 2,
    outline: 1,
    border: 0,
    palette: { base: '#cf98d9', shade: '#8f63a0', highlight: '#cf98d9', outline: '#4b1e5f', inner: '#cf98d9' },
    corner: { kind: 'chamfer', size: 3 },
    nineSlice: null,
    animation: null,
    recipe: 'spiralIcon',
    params: { inset: 0, chamfer: 4, period: 3.5, phase: 0.125, core: 99 },
    rows: { bands: ['#4b1e5f', '#cf98d9', '#8f63a0', '#4b1e5f'] },
  },
];

/** .png.mcmeta：九宫格（中间拉伸）和动画（帧时长换成刻）；都没有时 null */
export function textureMeta(spec: TextureSpec): string | null {
  const out: Record<string, unknown> = {};
  if (spec.nineSlice) {
    const b = spec.nineSlice;
    const uniform = b.left === b.top && b.top === b.right && b.right === b.bottom;
    out.gui = { scaling: { type: 'nine_slice', width: spec.size[0], height: spec.size[1], border: uniform ? b.left : b, stretch_inner: true } };
  }
  if (spec.animation) out.animation = { frametime: Math.max(1, Math.round(spec.animation.frameTime * 20)) };
  return Object.keys(out).length > 0 ? `${JSON.stringify(out, null, 2)}\n` : null;
}

/** 逐像素还原的像素表（extract-frames.ts 写的）：每行一串，每格 6 个十六进制（rrggbb），“------”表示这格不换 */
export interface FrameTable {
  texture: string;
  width: number;
  height: number;
  sources: { file: string; sha256: string; role: string }[];
  method: string;
  rows: string[];
}

export function loadFrameTable(name: string): FrameTable {
  return JSON.parse(readFileSync(new URL(`./frames/${name}.json`, import.meta.url), 'utf8')) as FrameTable;
}

/** 画一件的一帧，美术像素大小（没放大、没套像素表） */
export function renderArt(spec: TextureSpec, frame = 0): Canvas {
  const g = Math.max(1, Math.round(spec.grid));
  const c = new Canvas(Math.round(spec.size[0] / g), Math.round(spec.size[1] / g));
  RECIPES[spec.recipe](c, spec, frame);
  return c;
}

/** 把像素表套到美术像素的画布上：有颜色的格子换颜色，透明度保留参数画法的 */
function applyCopy(c: Canvas, table: FrameTable): void {
  if (table.width !== c.width || table.height !== c.height) throw new Error(`frame table ${table.texture} is ${table.width}x${table.height}, canvas is ${c.width}x${c.height}`);
  for (let y = 0; y < c.height; y++) {
    const row = table.rows[y]!;
    for (let x = 0; x < c.width; x++) {
      const h = row.slice(x * 6, x * 6 + 6);
      const i = (y * c.width + x) * 4;
      const a = c.data[i + 3]!;
      if (h === '------' || a <= 0) continue;
      const v = Number.parseInt(h, 16);
      c.data[i] = (((v >> 16) & 255) / 255) * a;
      c.data[i + 1] = (((v >> 8) & 255) / 255) * a;
      c.data[i + 2] = ((v & 255) / 255) * a;
    }
  }
}

/** 画一件：grid 大于 1 时先画在美术像素大小的画布上（有像素表时套上）再按格放大；有动画时各帧从上往下排成一列 */
export function renderTexture(spec: TextureSpec): Canvas {
  const g = Math.max(1, Math.round(spec.grid));
  const [w, h] = spec.size;
  const frames = spec.animation?.frames ?? 1;
  const one = (f: number) => {
    const c = renderArt(spec, f);
    if (spec.copy) applyCopy(c, loadFrameTable(spec.copy));
    return upscale(c, g);
  };
  if (frames === 1) return one(0);
  const strip = new Canvas(w, h * frames);
  for (let f = 0; f < frames; f++) strip.draw(one(f), 0, f * h);
  return strip;
}
