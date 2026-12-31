# 模板编写指南

<!-- 由 pnpm templates:api 从 scripts/template-api/authoring.md 生成，不要直接改这份文件。 -->

这份指南写给用自己的编辑器写模板的人。规格的原文在 `docs/04-templates.md`（4.3–4.6）和 `docs/02-engine.md`（2.4–2.9）；这里讲怎么写，以及容易出错的地方。

## 1. 模板是什么

一个脚本模板是一个文件夹：

```
manifest.json        模板的身份和参数声明
template.js          模板代码：不含任何 import 的单文件 ES 模块
assets/              可选：模板自带的图片，代码里用 asset:文件名 引用
template-api.d.ts    可选：外部编辑器用的类型定义（应用会写进来）
jsconfig.json        可选：让编辑器用上面的类型检查 template.js（应用会写进来）
```

- 代码只能用 `ctx` 给的东西。`THREE` 也从 `ctx.THREE` 拿，不能 `import`，也不能自带依赖。
- 代码在一个与界面隔离的 Worker 里运行：没有 DOM、没有网络、不能读写文件。
- 代码不经过转译：你写的是什么，运行的就是什么，所以错误信息里的行号列号就是你文件里的行号列号。

## 2. 契约

`template.js` 默认导出一个带 `setup(ctx)` 的对象。`setup` 可以是 `async` 的，返回一个实例：

| 成员 | 说明 |
|---|---|
| `duration` | 时长，秒，0.1–300 |
| `cutTime` | 剪辑点，秒；转场类必填，其他类型可以是 `null` |
| `update(t)` | 把画面摆到时刻 `t`（秒）。引擎可能按任意顺序、在同一帧里多次调用它（运动模糊的子帧） |
| `dispose()` | 可选：释放 `setup` 里自己创建的几何体、材质、贴图 |

参数一变，引擎就销毁旧实例、用新参数重新 `setup`。不需要写增量更新。

在编辑器里给默认导出加上类型注解，就能对 `ctx` 补全：

```js
/** @type {import('./template-api').TemplateModule} */
export default {
  async setup(ctx) {
    // ctx. 后面会有补全
  },
};
```

## 3. ctx 的能力

| 成员 | 签名 | 说明 |
|---|---|---|
| `ctx.setShaderScene` | `setShaderScene(scene: ShaderScene \| ((t: number) => ShaderScene)): void` | setup 时声明场景光照，传纯函数可逐帧计算关键帧。没有本机光影包时仍可使用镜头灯。 |
| `ctx.getShaderScene` | `getShaderScene(): ShaderScene` | 返回工程指定的时间、区间和灯光副本。可在 update(t) 读取，不包含包标识、选项或文件。 |
| `ctx.setShaderLayer` | `setShaderLayer(object: THREE.Object3D, layer: ShaderLayer, id?: string): void` | 指定物体所在的光影通道，可附游戏资源 ID。普通界面和文字默认不参与。 |
| `ctx.THREE` | `THREE: typeof THREE` | three.js（r187）。只声明了常用的类和成员，见本文件末尾的 THREE 命名空间；没列出的成员运行时照样可用 |
| `ctx.script` | `readonly script: ((api: unknown) => unknown) \| null` | 动画编辑器里写的脚本（动画自己的代码，另成一个模块）。普通模板恒为 null |
| `ctx.params` | `params: Readonly<ParamValues>` | 参数值（manifest 的 params 声明）。已经清洗过：类型不对的回到默认值，越界的钳制，缺的补默认值 |
| `ctx.stage` | `stage: Readonly<StageInfo>` | 舞台：设计单位下的宽高（短边恒为 1080，原点在中心，+y 向上）、宽高比、帧率、像素比例 |
| `ctx.scene` | `scene: THREE.Scene` | 往里加东西的场景。setup 结束后引擎回收场景里剩下的几何体和材质 |
| `ctx.camera` | `camera: THREE.Camera` | 当前相机。默认是正交相机，刚好覆盖整个舞台 |
| `ctx.setCamera` | `setCamera(camera: THREE.Camera): void` | 换相机（比如换成 createStageCamera 建的透视相机） |
| `ctx.createStageCamera` | `createStageCamera(opts: { fov: number }): THREE.PerspectiveCamera` | 建一台透视相机（fov 是垂直视角，度），位置已算好，z = 0 平面恰好填满舞台 |
| `ctx.resources` | 对象 | 贴图、方块、物品。都在 setup 里 await 完，update 里不要再取 |
| `ctx.resources.video` | `video(value: ParamValue \| undefined, opts?: { referenceOnly?: boolean }): Promise<VideoHandle \| null>` | setup 时传入 video 参数；未选或本机缺失时返回 null。参考底片仅供交互预览。 |
| `ctx.resources.texture` | `texture(id: string, opts?: { filter?: TextureFilter }): Promise<THREE.Texture>` | 已设好过滤和色彩空间的贴图；缺失时返回占位图并记一条警告。.mcmeta 动画由引擎按 t 自动播放。 filter：放大时的过滤，'nearest'（默认，像素画放大后是清楚的方块）或 'linear'（非像素画的贴图，例如手绘风格的界面框、图标， 放大后平滑）。缩小时两种都用多级纹理。同一张贴图两种过滤会得到两个不同的贴图对象 |
| `ctx.resources.texture` | `texture(id: string, opts: { optional: true; filter?: TextureFilter }): Promise<THREE.Texture \| null>` | 可选贴图：资源栈里没有时返回 null，不记警告。用来按游戏版本依次试几个路径 （例如先试 1.20.2 起的 gui/sprites/…，没有再退回旧的图集），或者在缺素材时换一种画法 |
| `ctx.resources.block` | `block(id: string, opts: { shading?: boolean; optional: true; textures?: TextureSwaps; clean?: number; color?: string }): Promise<BlockHandle \| null>` | 可选方块：方块目录里没有这个 ID，或者它用到的贴图（按方块目录：六个面和侧面叠加层）在资源栈里不全时返回 null， 不记警告。没有原版素材时换一种画法（例如纯色的立方体），而不是一片品红黑的占位图 |
| `ctx.resources.block` | `block(id: string, opts?: { shading?: boolean; textures?: TextureSwaps; clean?: number; color?: string }): Promise<BlockHandle>` | 方块目录里的方块；不认识的 ID 用占位贴图的立方体并记一条警告。textures 换掉其中几张贴图；clean 同 StructureOptions.clean；color（#RRGGBB）是染色，草方块、树叶这些只染按群系着色的面，别的整块染 |
| `ctx.resources.blockParticle` | `blockParticle(state: string, opts?: { textures?: TextureSwaps }): Promise<BlockParticle>` | 这个方块掉碎屑时用的贴图（模型里的 particle，没有时用方块底面的），color 是要乘上的颜色。 state 可以带方块状态。没有素材时是占位贴图 |
| `ctx.resources.item` | `item(id: string, opts: { optional: true; textures?: TextureSwaps }): Promise<ItemHandle \| null>` | 可选物品：物品目录和方块目录里都没有这个 ID，或者它用到的贴图（物品按物品目录的那一张，方块 ID 按方块的全部贴图） 在资源栈里不全时返回 null，不记警告 |
| `ctx.resources.item` | `item(id: string, opts?: { textures?: TextureSwaps }): Promise<ItemHandle>` | 物品目录里的物品（方块 ID 按方块渲染）；不认识的 ID 用占位贴图并记一条警告。textures 换掉其中几张贴图 |
| `ctx.resources.animation` | `animation(texture: THREE.Texture): TextureAnimation \| null` | 贴图的 .mcmeta 动画（同步，setup 和 update 里都能调）：在自己的着色器里采样动画贴图时，按它算 t 时刻取哪一帧。 不是动画贴图（没有 .mcmeta 动画、占位图、不是 texture() 给的贴图）时为 null |
| `ctx.resources.structure` | `structure(id: string, opts: StructureOptions & { optional: true; onBudgetExceeded?: (kind: 'triangles' \| 'drawCalls', limit: number) => void }): Promise<StructureHandle \| null>` | 可选结构（docs/structures.md 6.2）：结构不存在（这台电脑上没有这个导入的结构、没有原版素材）、读不了或超出网格预算时 返回 null，不记警告。模板据此换一种画法。只有超出预算时才调用 onBudgetExceeded，便于提示图层和修正办法 |
| `ctx.resources.structure` | `structure(id: string, opts?: StructureOptions): Promise<StructureHandle>` | 结构：id 可以直接是 structure 参数的值。不存在或超出预算时装载失败并给出原因 |
| `ctx.resources.model` | `model(id: string, opts: { optional: true }): Promise<ModelHandle \| null>` | 用户的模型（.bbmodel，docs/model-editor.md）：id 是模型库里的 ID。这台电脑上没有、读不了时返回 null，不记警告 |
| `ctx.resources.model` | `model(id: string, opts?: { optional?: false }): Promise<ModelHandle>` | 同上，没有时装载失败 |
| `ctx.resources.buildStructure` | `buildStructure(input: StructureInput, opts?: StructureOptions): Promise<StructureHandle>` | 仅在 setup 中 await。用资源栈的放置模型搭建结构，缺模型的格子显示黑紫占位并记入 warnings。 |
| `ctx.resources.player` | `player(skin: PlayerSkin, opts: PlayerOptions & { optional: true }): Promise<PlayerHandle \| null>` | 玩家模型（皮肤的头、身体、手臂、腿和外套层，游戏实体的明暗）。skin 可以直接是 skin 参数的值（皮肤库里的用户皮肤或默认皮肤）， 也可以是贴图 ID；null 是粗手臂的默认皮肤。默认皮肤运行时从资源栈取（粗手臂 entity/player/wide/steve，细手臂 entity/player/slim/alex）。 旧版 64 × 32 皮肤照游戏补成 64 × 64。细手臂默认跟着皮肤的 model，opts.slim 可以改。 用户皮肤不在了（被删了）时用同一种手臂的默认皮肤并记一条警告（工程里的引用不动）； 默认皮肤或贴图取不到时，可选的返回 null、不记警告。opts.hideBody 为 true 时跳过皮肤读取，只显示装备。 |
| `ctx.resources.player` | `player(skin: PlayerSkin, opts?: PlayerOptions): Promise<PlayerHandle>` | 玩家模型；皮肤取不到时用占位贴图并记一条警告 |
| `ctx.resources.entity` | `entity(id: string, opts: EntityOptions & { optional: true }): Promise<EntityHandle \| null>` | 生物和实体渲染的方块（箱子、潜影盒、头颅、床、旗帜、盾牌、潮涌核心、饰纹陶罐、钟、铜傀儡雕像）的模型（F5）：id 如 'minecraft:zombie'、'minecraft:chest'、'minecraft:dragon_head'、'minecraft:bed'、'minecraft:banner'、'minecraft:shield'、'minecraft:copper_golem_statue'（变种是姿势，氧化了的写 'exposed/sitting'），变种见 EntityOptions.variant，玩家头的皮肤见 EntityOptions.skin，旗帜、盾牌的图案见 EntityOptions.patterns，人形怪的盔甲见 EntityOptions.armor，手里拿的东西见 EntityOptions.items。 贴图运行时从资源栈取（用户游戏的原版素材）。不认识的 id 或变种：可选的返回 null，否则装载失败； 贴图取不到时：可选的返回 null、不记警告，否则用占位贴图并记一条警告 |
| `ctx.resources.entity` | `entity(id: string, opts?: EntityOptions): Promise<EntityHandle>` | 实体模型；贴图取不到时用占位贴图并记一条警告 |
| `ctx.text` | 对象 | 用资源栈里的字体排一段文字 |
| `ctx.text.create` | `create(opts: TextOptions): TextObject` | 建一个文字对象；字体已在 setup 之前载好，所以是同步的 |
| `ctx.text.rasterize` | `rasterize(opts: TextRasterOptions): TextBitmap` | 取字形的像素（同步）：和 create 同一套排版、字体和退回，返回内容框里每一格有没有墨（TextBitmap）。 只算正文：粗体、删除线算墨（下划线画在内容框下面，不在结果里）；阴影、描边不算；斜体不错切；乱码字按原字形。 用来拿文字拼方块、粒子这类效果 |
| `ctx.sprite` | 对象 | 贴图四边形，可带九宫格 |
| `ctx.sprite.create` | `create(texture: THREE.Texture, opts?: SpriteOptions): SpriteObject` | 用一张贴图建精灵；中心在原点 |
| `ctx.compositions` | `compositions: CompositionApi` | 离屏合成（预合成、轨道遮罩；docs/02-engine.md 2.12）：一组子对象先画进引擎管的离屏缓冲，再作为一个平面显示， 整体不透明度、混合方式、遮罩作用在压平之后的结果上。只能在 setup 里创建 |
| `ctx.templates` | 对象 | 将 manifest.templateLayers 里声明的确切版本放进独立合成。只能在 setup 时创建一层，不能递归。 预览遇到缺失的依赖返回 null 并报告，导出会拒绝该工程。实例随父模板释放。 |
| `ctx.templates.create` | `create(ref: { id: string; version: string }, params: ParamValues): Promise<LayerTemplateInstance \| null>` | 按已声明的模板 ID 和版本创建独立实例。参数取自该图层，素材限定在对应版本的资源中。 |
| `ctx.random` | `random(key?: string): Rng` | 带种子的随机数（种子取模板的 seed 参数）。同一个 key 总是给出同一串数，不同 key 互不影响。在 setup 里预先算好，update 里只查表 |
| `ctx.noise2D` | `noise2D(x: number, y: number, key?: string): number` | 带种子的连续二维噪声（simplex），值约在 [-1, 1]；同样的输入总是同样的输出 |
| `ctx.ease` | `ease: EaseLibrary` | 缓动函数：预设名（如 ease.cubicInOut）、bezier(x1, y1, x2, y2)、from(easing 参数的值) |
| `ctx.math` | `math: MathHelpers` | 常用的数学小工具 |
| `ctx.time` | 对象 | 时间工具 |
| `ctx.time.segment` | `segment(t: number, start: number, duration: number): number` | t 在 [start, start + duration] 里的进度，钳制到 [0, 1] |
| `ctx.audio` | 对象 | 音频提示 |
| `ctx.audio.cue` | `cue(sound: string \| null, at: number, opts?: AudioCueOptions): void` | 在时刻 at（秒）播放音效事件；只能在 setup 里调用。sound 为 null 时什么也不做 |
| `ctx.warn` | `warn(message: string): void` | 记一条警告，显示在应用里（一次装载最多 50 条） |

ctx 交出来的对象：

**Rng**

| 成员 | 签名 | 说明 |
|---|---|---|
| `next` | `next(): number` | [0, 1) |
| `range` | `range(a: number, b: number): number` | [a, b) |
| `int` | `int(a: number, b: number): number` | [a, b] 内的整数 |
| `pick` | `pick<T>(items: readonly T[]): T` | 从数组里等概率取一个 |
| `shuffle` | `shuffle<T>(items: T[]): T[]` | 原地打乱并返回同一个数组 |

**BlockHandle**

| 成员 | 签名 | 说明 |
|---|---|---|
| `single` | `single(): THREE.Object3D` | 边长为 1 的方块，中心在原点，模板自己缩放 |
| `instanced` | `instanced(count: number): BlockInstances` | 建 count 个实例（一次绘制）；用 setMatrix 等摆放，每帧改完调用一次 commit() |
| `faceTexture` | `faceTexture(face: BlockFace): THREE.Texture` | 方块某个面用的贴图（按方块目录；不含草方块侧面的叠加层，不带面明暗和着色），供着色器平铺等用途。 返回引擎缓存里的贴图：模板不要释放它，也不要改它的属性（例如 wrapS）。 |

**BlockInstances**

| 成员 | 签名 | 说明 |
|---|---|---|
| `object` | `object: THREE.Object3D` | 加到场景里 |
| `count` | `count: number` | 实例个数 |
| `setMatrix` | `setMatrix(index: number, matrix: THREE.Matrix4): void` | 第 index 个实例的变换 |
| `setOpacity` | `setOpacity(index: number, opacity: number): void` | 0–1 |
| `setTint` | `setTint(index: number, color: THREE.ColorRepresentation): void` | 第 index 个实例的染色（与贴图相乘） |
| `commit` | `commit(): void` | 一帧里改完所有实例后调用一次 |

**ItemHandle**：物品。kind 是 'block' 时这个 ID 不在物品目录里、按方块渲染（方块目录里的方块）；其余是 'item'（物品目录里的物品， 以及两份目录里都没有、用占位图的 ID）。

| 成员 | 签名 | 说明 |
|---|---|---|
| `kind` | `readonly kind: 'block' \| 'item'` |  |
| `single` | `single(opts?: { view?: 'model' \| 'gui'; glint?: boolean; shading?: boolean }): THREE.Object3D` | view 省略或为 'model'：物品是高度为 1、厚度为 1/16、中心在原点的平面物品；方块是边长为 1 的立方体（同 BlockHandle.single()）。 view 为 'gui'：游戏物品栏、快捷栏、合成格里的画法，物品格子（16 像素）的边长为 1，中心在原点，正对默认相机（−z 方向看）。 平面物品和 'model' 相同；方块是斜视角的小方块：按游戏的 display.gui 绕 X 轴 30°、绕 Y 轴 225°（看得见顶、东、北三面）， 缩到 0.625，三面明暗按游戏界面里的光照（顶 1、左 0.65、右 0.4，sRGB 系数）。返回的是一个 Group， 模板设它的位置、缩放、朝向不会盖掉里面的视角。游戏的界面是正交投影（同默认相机）；换成透视相机时方块会略有透视。 glint：附魔光效（游戏的样子：光效贴图斜着滚动、叠加上去，随模板时间 t 走）。不写时按物品自带的：附魔金苹果、附魔书、 成书、附魔之瓶、下界之星、末影水晶、调试棒默认就有。没有原版素材时不画光效。 shading：面明暗（同 BlockHandle 的 shading），默认 true；放进带灯光的合成、由灯光决定明暗时传 false。 |

**TextureAnimation**：动画贴图（.mcmeta）：整张图按行优先排着若干帧。引擎给的贴图是整张图、各帧原样，引擎自己的材质（精灵、方块、物品） 按 t 自动播放。自己写着色器时：uv = offset(帧) + 帧内坐标（0–1）× repeat；interpolate 的贴图再按 mix 混合下一帧： mix(texture(tex, offset(index) + f × repeat), texture(tex, offset(next) + f × repeat), mix)。 引擎自己播放时在 8 位 sRGB 值上混（同游戏），着色器里采样出来是线性值，混出来的中间调和引擎的会差一两个 8 位值。

| 成员 | 签名 | 说明 |
|---|---|---|
| `frameWidth` | `readonly frameWidth: number` | 一帧的宽高（像素） |
| `frameHeight` | `readonly frameHeight: number` |  |
| `frameCount` | `readonly frameCount: number` | 图里的帧数 |
| `interpolate` | `readonly interpolate: boolean` | .mcmeta 的 interpolate：两帧之间按游戏刻混合 |
| `repeat` | `readonly repeat: readonly [number, number]` | 一帧占整张贴图的比例（UV） |
| `offset` | `offset(index: number): [number, number]` | 第 index 帧左下角的 UV（three 的 UV，v 向上）；index 是图里的帧序号，越界抛 RangeError |
| `frameAt` | `frameAt(t: number): TextureFrame` | t 时刻（秒）的帧：t 的纯函数，和引擎自己播放时一致 |

**TextureFrame**

| 成员 | 签名 | 说明 |
|---|---|---|
| `index` | `index: number` | 显示的帧（图里的序号） |
| `next` | `next: number` | interpolate 时是播放序列里的下一帧，否则同 index |
| `mix` | `mix: number` | next 的权重（0 ≤ mix < 1）：interpolate 时每个游戏刻（1/20 秒）跳一次，帧内第 0 刻是 0；否则恒为 0 |

**TextObject**：文字对象。原点：水平方向按 align（左边、中点、右边），垂直方向在整段文字的中线

| 成员 | 签名 | 说明 |
|---|---|---|
| `object` | `object: THREE.Object3D` | 加到场景里 |
| `width` | `width: number` | 设计单位 |
| `height` | `height: number` |  |
| `setOpacity` | `setOpacity(opacity: number): void` | 0–1 |

**TextBitmap**：文字的墨迹：内容框（和 TextObject 的 width、height 同一个框）切成的格子。一格是 size ÷ cells 设计单位

| 成员 | 签名 | 说明 |
|---|---|---|
| `width` | `width: number` | 格数 |
| `height` | `height: number` |  |
| `data` | `data: Uint8Array` | width × height 个，行优先、第一行是顶部；1 有墨，0 没有 |

**SpriteObject**：精灵：中心在原点的贴图四边形

| 成员 | 签名 | 说明 |
|---|---|---|
| `object` | `object: THREE.Object3D` | 加到场景里 |
| `setSize` | `setSize(width: number, height: number): void` | 设计单位 |
| `setOpacity` | `setOpacity(opacity: number): void` | 0–1 |

**MathHelpers**

| 成员 | 签名 | 说明 |
|---|---|---|
| `clamp` | `clamp(x: number, min: number, max: number): number` | 把 x 钳制到 [min, max] |
| `lerp` | `lerp(a: number, b: number, t: number): number` | a + (b − a) × t |
| `invLerp` | `invLerp(a: number, b: number, x: number): number` | lerp 的反函数：(x − a) / (b − a) |
| `remap` | `remap(x: number, inMin: number, inMax: number, outMin: number, outMax: number): number` | 把 x 从 [inMin, inMax] 线性映射到 [outMin, outMax] |
| `smoothstep` | `smoothstep(edge0: number, edge1: number, x: number): number` | x 在 [edge0, edge1] 之间的平滑过渡（三次 Hermite），两端钳制到 0 和 1 |

缓动的预设名（`ctx.ease` 的成员，也是 `easing` 参数的取值）：

`linear`、`quadIn`、`quadOut`、`quadInOut`、`cubicIn`、`cubicOut`、`cubicInOut`、`quartIn`、`quartOut`、`quartInOut`、`quintIn`、`quintOut`、`quintInOut`、`expoIn`、`expoOut`、`expoInOut`、`circIn`、`circOut`、`circInOut`、`backIn`、`backOut`、`backInOut`、`elasticOut`、`bounceOut`

### 在播放中改变音量

`ctx.audio.cue(sound, at, options)` 在 `setup` 里声明声音。下面让声音在时间轴第 2 秒开始播放，从文件第 0.5 秒开始取样。到时间轴第 3 秒时，声音渐弱到原来的四分之一，半秒后再逐渐恢复。

```js
ctx.audio.cue('demo:narration', 2, {
  gain: 0.8, offset: 0.5, duration: 3, fadeIn: 0.1, fadeOut: 0.2,
  gainKeys: [{ t: 0, v: 1 }, { t: 1, v: 0.25 }, { t: 1.5, v: 0.25 }, { t: 2, v: 1 }]
});
```

请把事件名换成资源栈中可用的声音。`gainKeys` 省略时倍率恒为 1。设置时写 1–256 个关键帧，`t` 是相对声音开始时刻的秒数，必须严格递增，`v` 是 0–2 倍的音量。两键之间按直线变化，首键之前和末键之后保持端点值。倍率与 `gain`、淡入淡出相乘。播放速度 `rate` 只改变取样速度，`offset` 是源文件的秒数，`duration`、淡化和音量曲线都按播放秒数计算。

模板图层从中间开始时，宿主用 `trimStart` 记录裁掉的播放秒数。实际音源入点为 `offset + trimStart × 实际播放速率`，其中速率含变体音高。淡入从已播放到的位置继续，音量关键帧的时间由父模板同步换算到可见片头。普通音效不需要填写这个字段。

## 4. 确定性：画面只能是时间的函数

预览、导出、缩略图都用同一份代码，按任意顺序取帧。只要 `update(t)` 的结果只取决于 `t`，它们就一致。具体的规则：

1. `update(t)` 只能依赖 `t` 和 `setup` 时建立的状态。不读真实时间（`Date.now()`、`new Date()`、`performance.now()`），不用 `Math.random()`，不改跨帧保留的状态（比如每调用一次加一的计数器）。
2. 要随机就用 `ctx.random(key)`：同一个种子和 key 总是给出同一串数。在 `setup` 里把随机数预先算好存起来，`update` 里只查表。
3. 所有资源在 `setup` 里 `await` 完；`update` 里没有异步操作，不创建几何体、材质、贴图。
4. `ctx.audio.cue` 只在 `setup` 里调用。
5. 布局由 `ctx.stage` 推出（短边恒为 1080 个设计单位），16:9、9:16、1:1 三种画幅都要成立。

应用分三层抓不确定性：

| 时机 | 做什么 | 结果 |
|---|---|---|
| 写代码时 | 静态检查：代码里出现 `Math.random`、`Date.now`、`new Date()`、`performance.now`、`import` | 提示（rule），带位置；字符串和注释里的不算 |
| 开发构建预览时 | `update(t)` 期间调用上面几个函数会直接抛错 | 错误（determinism），指向调用的那一行 |
| 安装时 | 同一帧渲染两次，中间穿插渲染别的帧，比较像素 | 不一致时模板卡片标注“预览与导出可能不一致” |

## 5. 时间余量：首末帧全透明，剪辑点完全不透明

- **首帧和末帧必须全透明**（`t = 0` 和 `t = duration`），片段盖到素材上时才不会突然出现或消失。
- **转场类模板在 `cutTime` 必须完全不透明**，剪辑软件里在这一帧切换素材。

开了运动模糊时，一帧由几个子帧平均而成，子帧最多偏离帧时刻半帧（快门角 360° 时）；剪辑点那一帧离 `cutTime` 也最多半帧。所以动画要留出一帧的余量，记 `pad = 1 / ctx.stage.fps`：

- 进入阶段从 `pad` 开始，最晚在 `cutTime − pad` 结束；
- 退出阶段最早从 `cutTime + pad` 开始，在 `duration − pad` 结束。

这样 `[0, pad]` 和 `[duration − pad, duration]` 里画面全空，`[cutTime − pad, cutTime + pad]` 里画面全满，任何画质、任何快门角下首末帧和剪辑点都满足要求。帧率极低、一帧比半个阶段还长时余量做不到，安装时会给出警告。下面的示例就是这样做的。

## 6. 参数声明

参数在 `manifest.json` 的 `params` 里声明，代码从 `ctx.params` 读。应用按声明生成属性面板，并在交给代码之前清洗参数值：类型不对的回到默认值，越界的钳制，多余的键丢弃，缺的补默认值。所以 `ctx.params` 总是完整的一组，但代码里仍应按类型取值（`typeof v === 'number' ? v : 默认值`），类型检查器才知道它是什么。

| `type` | 值 | 专有字段 |
|---|---|---|
| `number` | 数字 | `default` `min` `max` `step?` `unit?` `ui?` |
| `integer` | 整数 | `default` `min` `max` `ui?` |
| `boolean` | 布尔 | `default` |
| `enum` | 字符串 | `default` `options: { value, label }[]` |
| `color` | `#RRGGBB` 或 `#RRGGBBAA` | `default` `alpha?` `palette?` |
| `text` | 字符串 | `default`（可以是多语言） `maxLength?` `multiline?` |
| `block` / `item` | 方块、物品 ID | `default` |
| `blockList` | `{ id, weight }[]` | `default` `max?` |
| `texture` | 资源 ID、`asset:路径` 或用户选的图片 | `default` `allowFile?` |
| `video` | `null` 或用户选择的 `{ id, loop, offset, speed }` | `default` 通常为 `null` |
| `sound` | 音效事件 ID 或 `null` | `default` |
| `easing` | 预设名或 `[x1, y1, x2, y2]` | `default` |
| `duration` | 秒 | `default` `min` `max` |
| `angle` | 度 | `default` `snap?` |
| `seed` | 整数 | `default` |
| `font` | `{ family, bold, italic, underline, strikethrough, shadow, outline }` | `default`（至少写 `family`，其余缺省为关、`outline` 为 `null`） |

- 每个参数都有 `key`（`^[a-z][a-zA-Z0-9]*$`，模板内唯一）和 `label`；可选 `hint`、`group`、`visibleWhen`。
- 模板有 `seed` 参数时，`ctx.random` 以它为种子。
- `texture` 参数的值可以原样交给 `ctx.resources.texture()`；`easing` 参数的值交给 `ctx.ease.from()`。
- 视频在 `setup` 里用 `const video = await ctx.resources.video(ctx.params.video)` 取得。空值或素材缺失时返回 `null`，可以回退到图片。将 `video.texture` 交给精灵或材质，按 `video.aspect` 布局。在画面可见的每个 `update(t)` 里同步调用 `video.sample(t)`。引擎在绘制前按 `offset + t × speed` 取画面，负速倒放，零速定格，不带音轨。视频属于本机库，模板包不包含源文件。
- `font` 参数的值可以原样交给 `ctx.text.create({ ..., font: ctx.params.titleFont })`：用户在属性面板里选的字体和样式优先于你在同一次调用里写的 `shadow` 等字段。
- 一段文字里要多种颜色、样式（游戏的 §a、§l、§k 这类格式码）时，`text` 给分段数组：`ctx.text.create({ text: [{ text: '稀有', color: '#55FFFF', bold: true }, { text: ' 物品' }], size: 2, font: ctx.params.font })`。各段接着排版、换行，没写的字段取整段的；`obfuscated: true` 是乱码字，每个游戏刻换一次字形，引擎自己按 t 更新。
  `family` 可以是资源栈里的字体（`minecraft:default` 游戏默认字体、`minecraft:uniform` Unifont、`minecraft:alt` 标准银河字母、`minecraft:illageralt` 灾厄村民文字，或者资源包自己加的字体 ID）、
  `system:sans`（这台机器的系统字体）、`user:<哈希>`（用户导入的字体文件），或者随应用内嵌的 GNU Unifont 的两种模式：
  `embedded:default`（普通模式：英文和符号用 Mojangles，它没有的字形如中文用内嵌 Unifont）、`embedded:uniform`（强制 Unicode 模式：全部用内嵌 Unifont）。
  想让中文在任何机器上、有没有原版素材都一样，用 `embedded:default`，例如 manifest 里写 `{ "key": "titleFont", "type": "font", "default": { "family": "embedded:default", "shadow": true } }`，
  代码里 `ctx.text.create({ text: ctx.params.title, size: 4, font: ctx.params.titleFont })`。字体文件由应用提供，模板包里不用带。
  资源栈里没有的字体退回 `minecraft:default`，缺的字形再用系统字体补；
  没有原版素材时整段用系统字体。系统字体取决于机器上装了什么，换一台机器可能不同。
  只有 font 参数里出现的字体会在 `setup` 之前载入；在代码里临时写别的字体 ID 会退回默认字体并记一条警告。
- 样式照游戏的文字效果：粗体向右重描一次（前进宽度加 1），斜体把每一行错切（顶边右移、底边左移），阴影在右下 1 个字体像素、颜色取正文的 1/4，
  描边默认是八个方向的一圈（发光墨囊告示牌的样子，有描边时不画阴影）；`ctx.text.create` 写 `outlineDirections: 4` 时只描上下左右、字形外角缺一个像素（游戏画经验等级数字的样子）。Unifont 的字形按游戏画成一半大小，阴影和粗体也只偏半个字体像素；奇数界面缩放下这些边落在半个输出像素上，默认抗锯齿成半透明，写 `crisp: true` 时按输出像素取样、是游戏那样的硬边。
- 用户导入的 TTF、OTF、WOFF 字体按输出分辨率抗锯齿栅格化（一个 em 等于 10 个字体像素）；同一台机器上预览和导出一致，分辨率不同时边缘的抗锯齿会略有不同。
- 用 `timeline.segments` 把几个 `duration` 参数声明成首尾相接的时间段，播放条上可以拖分界线。
- 用 `presets` 自带几组参数（`[{ key, name, params }]`，最多 32 个），界面的预设菜单里排在用户预设前面。`text` 参数的值可以写成和默认值同样的多语言对象，
  套用时按界面语言取，例如 `{ "key": "day-100", "name": { "zh-CN": "第 100 天", "en": "Day 100" }, "params": { "title": { "zh-CN": "第 100 天", "en": "Day 100" } } }`。

## 7. 出错时看到什么

装载、渲染出错时，应用给出结构化的诊断，能定位的带行号列号：

| 种类 | 什么时候 |
|---|---|
| `compile` | 装载前的预检：语法错误、出现 `import`、源码超过 1 MB。带位置 |
| `load` | 模块求值时抛错（带位置），或默认导出不是带 `setup` 的对象 |
| `setup` | `setup` 抛错（带位置），或返回值不合契约（`duration` 越界等） |
| `update` | `update(t)` 抛错，带出错的时刻 `t` 和位置 |
| `render` | 这一帧没能画完整：素材取不到、显存不足、显卡中断。带时刻 `t` |
| `watchdog` | 在时限内没有返回（比如死循环），Worker 已被终止。没有位置 |
| `determinism` | 开发构建在 `update(t)` 里拦到 `Math.random` 等（带位置）；或同一帧穿插渲染后结果不同（没有位置） |
| `rule` | 静态检查的提示：代码里出现了会破坏确定性的调用。带位置 |

## 8. 外部编辑器

应用往模板文件夹写两个文件：`template-api.d.ts`（`ctx` 的完整类型）和下面这份 `jsconfig.json`。用 VS Code 打开这个文件夹，`template.js` 里就有补全和类型检查。

```json
{
  "compilerOptions": {
    "checkJs": true,
    "target": "ES2023",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "lib": [
      "ES2023"
    ],
    "types": [],
    "strict": false,
    "noEmit": true
  },
  "include": [
    "template.js",
    "template-api.d.ts"
  ]
}
```

`template-api.d.ts` 不依赖任何包。`ctx.THREE` 只声明了模板常用的类和成员（与真实的 three.js 兼容）；没列出的成员运行时照样可用，只是没有补全。

## 9. 最小示例

`manifest.json`：

```json
{
  "formatVersion": 1,
  "id": "user.example.solid-push",
  "version": "1.0.0",
  "name": { "zh-CN": "纯色推入推出", "en": "Solid push" },
  "category": "transition",
  "params": [
    { "key": "color", "type": "color", "label": { "zh-CN": "颜色", "en": "Color" }, "default": "#2072D5" },
    { "key": "inDuration", "type": "duration", "label": { "zh-CN": "进入", "en": "In" }, "default": 0.4, "min": 0.1, "max": 3 },
    { "key": "hold", "type": "duration", "label": { "zh-CN": "停留", "en": "Hold" }, "default": 0.2, "min": 0, "max": 3 },
    { "key": "outDuration", "type": "duration", "label": { "zh-CN": "退出", "en": "Out" }, "default": 0.4, "min": 0.1, "max": 3 },
    { "key": "easing", "type": "easing", "label": { "zh-CN": "缓动", "en": "Easing" }, "default": "cubicInOut" }
  ],
  "timeline": { "segments": [{ "param": "inDuration" }, { "param": "hold" }, { "param": "outDuration" }] }
}
```

`template.js`：

```js
// 最小示例：纯色从左推入、停留、向右推出的转场。docs/template-authoring.md 原样引用这份文件，
// T-DEV-3 用生成的 template-api.d.ts 对它做 checkJs 类型检查。

/** @type {import('./template-api').TemplateModule} */
export default {
  async setup(ctx) {
    const { THREE, params, stage, scene } = ctx;
    /** @param {string} key @param {number} fallback */
    const num = (key, fallback) => {
      const v = params[key];
      return typeof v === 'number' ? v : fallback;
    };
    const inDuration = num('inDuration', 0.4);
    const hold = num('hold', 0.2);
    const outDuration = num('outDuration', 0.4);
    const duration = inDuration + hold + outDuration;
    const cutTime = inDuration + hold / 2;

    // 时间余量：首末帧全透明、剪辑点完全不透明，在开了运动模糊时也要成立（规则 7、8）
    const pad = 1 / stage.fps;
    const inStart = pad;
    const inEnd = Math.max(inStart + 1e-6, Math.min(inDuration, cutTime - pad));
    const outStart = Math.max(inDuration + hold, cutTime + pad);
    const outEnd = Math.max(outStart + 1e-6, duration - pad);

    const material = new THREE.MeshBasicMaterial({ color: new THREE.Color(String(params.color ?? '#2072D5')) });
    const geometry = new THREE.PlaneGeometry(stage.width, stage.height);
    const quad = new THREE.Mesh(geometry, material);
    scene.add(quad);
    const ease = ctx.ease.from(params.easing);

    return {
      duration,
      cutTime,
      update(t) {
        // 只依赖 t：不读真实时间、不用 Math.random、不改跨帧的状态
        const a = ease(ctx.math.clamp((t - inStart) / (inEnd - inStart), 0, 1));
        const b = ease(ctx.math.clamp((t - outStart) / (outEnd - outStart), 0, 1));
        quad.position.x = -stage.width * (1 - a) + stage.width * b;
      },
      dispose() {
        geometry.dispose();
        material.dispose();
      },
    };
  },
};
```
