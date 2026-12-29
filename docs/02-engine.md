# 02 渲染引擎

包：`packages/engine`。只依赖 `three` 和 `packages/template-sdk`。不得引用 React、Electron、Node API、DOM，只用 Worker 里可用的 Web API。

## 2.1 三条不可破坏的原则

1. **画面是时间的纯函数。** 对同一组（模板、参数、资源栈、输出设置），`render(t)` 永远产出同一帧，与调用顺序、真实时钟、之前渲染过什么无关。
2. **预览和导出是同一份代码。** 区别只有分辨率、子帧数、像素去向。
3. **模板代码只在引擎 Worker 里运行。** 它接触不到 DOM、IPC、文件系统和网络。

任何让这三条变弱的改动都要先停下来问人。

## 2.2 运行位置

- 引擎跑在 Dedicated Worker（module worker）里。
- **预览 Worker** 常驻：主线程把 `<canvas>` 用 `transferControlToOffscreen()` 交给它。
- **导出 Worker** 每次导出新建，用 `new OffscreenCanvas(w, h)`，导出结束即销毁。取消导出就是 `terminate()`。
- **杂务 Worker** 懒创建：生成缩略图、安装模板时的试运行。空闲 30 秒后销毁。
- 三者是同一份 Worker 代码的不同实例。

## 2.3 宿主协议

宿主（渲染进程主线程）用 Comlink 调用下面的接口。像素缓冲用 `Comlink.transfer` 零拷贝传回。

```ts
interface EngineApi {
  init(opts: { canvas?: OffscreenCanvas; mode: 'preview' | 'export' | 'utility'; compileOnFirstFrame?: boolean }, host: HostCallbacks): Promise<void>;
  load(req: LoadRequest): Promise<LoadResult>;            // 装载模板并完成 setup
  setParams(params: ParamValues): Promise<LoadResult>;    // 销毁旧实例，用新参数重新 setup
  resize(width: number, height: number): void;            // 仅预览，单位是设备像素
  render(t: number, quality?: FrameQuality): Promise<FrameStats>;            // 预览：画到 canvas
  renderFrame(index: number, quality: FrameQuality, opaque?: { key: string }): Promise<ArrayBuffer>; // 导出
  renderTraced(index: number, request: { samples: number; weights: ArrayBuffer }, opaque: { key: string } | undefined, progress: TraceProgress): Promise<TracedFrame>; // 只有桌面应用的引擎有：高质量渲染一帧，见 docs/path-tracing.md
  renderThumbnail(req: ThumbRequest): Promise<ImageBitmap>;
  dispose(): void;
}

interface HostCallbacks {            // 宿主实现，经 Comlink.proxy 传入
  resolveResource(kind: 'texture' | 'sound-meta' | 'font' | 'raw', id: string): Promise<ResourcePayload | null>;
  log(level: 'debug' | 'warn' | 'error', message: string): void;
}

interface LoadRequest {
  manifest: TemplateManifest;
  code: string;                      // 模板的 ESM 源码文本
  params: ParamValues;
  output: { width: number; height: number; fps: number };
  resourceStamp: string;             // 资源栈指纹；变了就清空引擎内的资源缓存
}

interface LoadResult {
  duration: number;                  // 秒
  cutTime: number | null;            // 转场类模板的剪辑点
  audioCues: AudioCue[];
  warnings: string[];                // 比如“贴图 minecraft:block/xxx 缺失，已用占位图”
}

interface FrameQuality { subframes: number; shutterAngle: number }   // subframes = 1 表示没有运动模糊
interface FrameStats { t: number; ms: number }
interface AudioCue { sound: string; at: number; gain: number; rate: number; pan: number }
```

约定：

- `renderFrame` 返回**直通 alpha** 的 RGBA8，第一行是画面顶部，长度 `width * height * 4`。传了 `opaque.key` 时返回盖在该底色上的不透明画面（alpha 全 255）。
- 模板库的杂务引擎可设置 `compileOnFirstFrame`。装好场景后先让宿主重新核对可见范围，只有仍需绘制的模板才在取首帧前编译并检查着色器。编译警告随 `warnings()` 交回，切换模板时清除尚未执行的编译任务。预览、导出及其余引擎沿用装载时的预编译和警告。T-GAL-11 与 M6b 分别核验这两种时机及像素一致性。
- 预览请求只保留最新的：宿主同一时刻最多一个在途 `render`，新的 `t` 覆盖排队中的旧请求。
- 宿主设看门狗：`load` 10 秒，预览单帧 5 秒，导出单帧 30 秒，等宿主取素材的时间不算（2.14）；高质量渲染按上次报进度的时刻算，180 秒没有进展才算卡死。超时就 `terminate()` 并重建 Worker，界面提示“模板无响应”。

## 2.4 模板装载与隔离

- 模板是**不含任何 import 的单文件 ESM**。装载方式：`URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))`，再 `await import(url)`，默认导出必须满足 `TemplateModule`（见 `04-templates.md`）。
- 模板需要的 `THREE` 和所有辅助函数都从 `ctx` 拿，不自带。
- Worker 启动后、装载第一个模板前，删除这些全局：`fetch`、`XMLHttpRequest`、`WebSocket`、`EventSource`、`indexedDB`、`caches`、`importScripts`、`BroadcastChannel`、`navigator.sendBeacon`。这是纵深防御；真正的边界是会话级网络拦截和 Worker 拿不到 IPC（见 `01-product-architecture.md` 的安全基线）。
- **开发构建**里，引擎在调用模板 `update(t)` 期间把 `Math.random`、`Date.now`、`performance.now` 换成会抛错的版本，用来尽早抓出不确定性。生产构建不拦截。
- 安装模板时做一次**确定性自检**：同一帧渲染两次，中间穿插渲染别的帧，两次像素不一致就在模板卡片上标注“预览与导出可能不一致”。

## 2.5 舞台坐标

- 设计单位：**画面短边恒为 1080**。16:9 的舞台是 1920×1080，9:16 是 1080×1920，1:1 是 1080×1080。
- 原点在画面中心，+x 向右，+y 向上，相机看向 −z。
- `ctx.stage = { width, height, aspect, fps, pixelScale }`，其中 `pixelScale = 输出短边像素 / 1080`。
- 默认相机是正交相机，刚好覆盖整个舞台。模板可以用 `ctx.setCamera(camera)` 换掉；`ctx.createStageCamera({ fov })` 返回一个透视相机，位置已经算好，使 z = 0 平面恰好填满舞台。
- 模板的布局必须由 `ctx.stage` 推出，不得写死 1920。竖屏和方屏是一等公民。

## 2.6 帧管线

**帧的定义**：时长为 `duration` 的模板共有 `lastIndex + 1` 帧，其中 `lastIndex = ceil(duration × fps − 10⁻⁶)`。第 `i` 帧的时间是 `t_i = min(i / fps, duration)`。也就是说首帧在 `t = 0`，末帧恰好在 `t = duration`，两端都渲染。这样“首末帧全透明”的规则（`04-templates.md` 4.6）才成立。引擎导出一个 `frameCount(duration, fps)` 函数，播放条和导出都用它，不各算各的。

对输出帧 `i`，画质为 `N` 个子帧、快门角 `A` 度时：

1. 子帧时间 `t_k = t_i + ((k + 0.5) / N − 0.5) × (A / 360) / fps`，并钳制到 `[0, duration]`。
2. 每个子帧调用 `instance.update(t_k)`，把场景渲染进 `sceneRT`。`sceneRT` 是 RGBA16F、线性色彩、2×2 超采样，每次清成 `(0, 0, 0, 0)`。此时缓冲里是**预乘 alpha**。
3. 对这个子帧的最终结果做空间平均，乘 `1 / N` 加法累积进 `accumRT`（RGBA16F）。`N = 1` 也经过空间平均。
4. 全屏 resolve 着色器输出到 8 位目标，三种模式：
   - **预览**：反预乘，线性转 sRGB，再预乘，画到 canvas。canvas 的上下文用 `alpha: true, premultipliedAlpha: true` 创建，由浏览器合成到棋盘格或示例素材上。
   - **导出（透明）**：反预乘 `rgb / max(a, 1e-5)`，线性转 sRGB，输出直通 alpha。
   - **导出（不透明）**：在线性空间盖到底色上，转 sRGB，alpha 写 1。

   8 位的量化由着色器自己做，不交给驱动：直通的 sRGB 和 alpha 先四舍五入成整数 `s`、`a`，预览的预乘值用同一组整数算 `round(s × a / 255)`，写出时用 `(q + 0.25) / 255`（浮点转 8 位时无论驱动就近取整还是截断，存下来的都是 `q`）。这样预览和导出的 8 位值在任何显卡上都只差预乘本身的取整（见 `docs/decisions.md`“8 位量化由引擎自己做”）。
5. 导出时从 8 位目标 `readPixels`。上下翻转放在 resolve 着色器里做（采样时翻 v），CPU 不再翻。

Three.js 设置：`ColorManagement.enabled = true`；颜色贴图 `colorSpace = SRGBColorSpace`；`toneMapping = NoToneMapping`；渲染到 RT 时不做输出转换，由 resolve 着色器统一编码。材质保持 Three 默认的 `NormalBlending`，不要改混合函数，否则缓冲里的 alpha 会错。

resolve 着色器里可以加 ±0.5 LSB 的有序抖动，减轻辉光的色带。

### 帧管线的验收测试

| 编号 | 内容 | 判定 |
|---|---|---|
| T-ENG-1 | 确定性：同一模板的全部帧，顺序渲染一遍、乱序渲染一遍 | 逐字节相同 |
| T-ENG-2 | alpha：透明底上画一个 50% 不透明的纯白矩形、一个不透明的纯红矩形 | 导出像素分别为 `(255,255,255,128±1)` 和 `(255,0,0,255)`，矩形外为 `(·,·,·,0)` |
| T-ENG-3 | 运动模糊守恒：不透明白色矩形每帧平移 200 设计单位，`N = 16`、`A = 180` | 该行 alpha 之和等于矩形宽度 × 255，误差 ≤ 1%；两端 alpha 单调过渡 |
| T-ENG-4 | 预览与导出一致：同一 `t`、同一分辨率、`N = 1` | 预览 canvas 读回后换算成直通 alpha，与 `renderFrame` 每通道相差 ≤ 1 |
| T-ENG-5 | 分辨率无关：同一帧分别按 1080p 和 2160p 渲染，把后者缩小一半 | 与前者的平均绝对误差 ≤ 2/255 |

## 2.7 画质档位

| 场景 | 分辨率 | 子帧 N | 快门角 A |
|---|---|---|---|
| 预览播放 | 视口的设备像素，不超过输出分辨率 | 1 | — |
| 预览暂停且开了“高质量预览” | 同上 | 8 | 导出设置里的值 |
| 导出：草稿 | 输出分辨率 | 1 | — |
| 导出：标准（默认） | 输出分辨率 | 8 | 180 |
| 导出：高 | 输出分辨率 | 16 | 180 |
| 导出：极致 | 输出分辨率 | 32 | 180 |

快门角可在导出设置里调，范围 0–360，默认 180。

## 2.8 引擎提供给模板的内建能力

这些能力通过 `ctx` 暴露，接口定义在 `04-templates.md`。实现要点：

**方块**

- 方块形状来自应用自带的方块目录（见 `03-assets.md`），贴图经资源栈解析。
- 每种（几何，材质）组合一个 `InstancedMesh`。单个方块最多 6 个材质组，不做图集。
- 贴图过滤：放大用 `NearestFilter`，缩小用 `LinearMipmapLinearFilter` 并生成 mipmap。
- 面的明暗用固定系数烘进顶点色，不用动态光：顶面 1.0，底面 0.5，南北面 0.8，东西面 0.6。模板可以用 `shading: false` 关掉。
- 逐实例的不透明度和染色由引擎用 `InstancedBufferAttribute` 加 `onBeforeCompile` 实现一次，模板只调接口。
- 渲染类型：`opaque`、`cutout`（`alphaTest = 0.5`）、`translucent`（尽力排序）。
- 草、树叶、水的着色用固定常量（见 `03-assets.md`）。

**物品**

- 物品是把 16×16 贴图按不透明像素挤出 1 像素厚度的网格。正反面各一层，四周补侧壁。相邻同色面要合并。

**文字**

- 位图字渲染：每个字形一个四边形，像素对齐，不做平滑。
- 支持 Minecraft 式阴影：偏移 1 个字体像素，颜色是正文颜色各通道 × 0.25。
- 字体来源见 `03-assets.md`。
- 可编辑标题（2026-12-26）在 `title-raster.ts` 使用字形的覆盖率。内外距离场生成描边和倒角，沿列挤出侧面并合成投影，再剪切平面并按限宽缩放。位图与矢量共享这一步。分辨率预算包括边框和厚度。只有指定 `titleStyle` 且未设置三维文字 `depth` 时启用。详见 [封面文字](cover-maker.md#42-标题字效)。

**精灵**

- 贴图四边形，支持九宫格拉伸，用于 GUI 面板。九宫格的四边也可以照游戏的界面九宫格精灵平铺（`nineSliceFill: 'tile'`，中间按 `.mcmeta` 的 `stretch_inner`）。

**动画贴图**

- `.mcmeta` 动画贴图的当前帧是 `t` 的函数：`frame = sequence[floor(t × 20 / frametime) mod length]`。引擎在每个子帧更新 UV 偏移。`interpolate: true` 的贴图照游戏每个游戏刻把当前帧和下一帧按“帧内已走过的刻数 ÷ 帧长”混合：引擎自己的材质（精灵、方块、物品）显示一张一帧大小、在 CPU 上混好的贴图（RGB 在 8 位值上按游戏的算法取整，alpha 取当前帧）；模板拿到的贴图仍是整张图、各帧原样。模板在自己的着色器里取帧用 `ctx.resources.animation(texture)`（04 4.5）。

## 2.9 随机、噪声、缓动

- `ctx.random(key)` 返回一个独立的确定性随机流。实现：对 `"${seed}:${key}"` 做 cyrb128 哈希，用结果初始化 sfc32。`seed` 取 `params.seed`，模板没有这个参数时取 0。
- `ctx.noise2D(x, y, key?)`：带种子的 simplex 噪声，返回 `[−1, 1]`。
- `ctx.ease`：`linear`，`quad`/`cubic`/`quart`/`quint`/`expo`/`circ` 各有 `In`/`Out`/`InOut`，再加 `backIn`/`backOut`/`backInOut`、`elasticOut`、`bounceOut`；`ctx.ease.bezier(x1, y1, x2, y2)`；`ctx.ease.from(value)` 把缓动参数的值变成函数。
- `ctx.math`：`clamp`、`lerp`、`invLerp`、`remap`、`smoothstep`。
- `ctx.time.segment(t, start, duration)`：返回钳制到 `[0, 1]` 的进度。

需要模拟的效果（碰撞、堆叠）一律在 `setup` 里用固定步长预计算成查找表，`update` 只做查表和插值。

## 2.10 音频提示

- 模板在 `setup` 里调用 `ctx.audio.cue(soundId, at, opts)` 声明“某时刻播放某音效”。`update` 里不能声明。
- 引擎把全部 cue 放进 `LoadResult.audioCues` 交给宿主。预览时宿主用 Web Audio 实时调度，导出时用 `OfflineAudioContext` 走同一段调度代码离线混音（见 `05-export.md`）。
- 一个音效事件有多个变体时，引擎用 `ctx.random('sound:' + id + ':' + 序号)` 选定，并把结果写进 cue，保证预览和导出选到同一个。

## 2.11 性能预算

| 指标 | 预算 |
|---|---|
| 内置模板在 1080p、`N = 1` 时的 `update + render` | 核显级别（Iris Xe）≤ 8 ms |
| `setParams` 到新画面出现 | 内置模板 ≤ 50 ms |
| 单个模板的实例数 | ≤ 5000 |
| `update` 内的内存分配 | 零（不 new 对象、不建几何体或材质） |
| 1080p60、2 秒、标准画质的导出 | ≤ 20 秒 |

宿主把连续的参数变更节流到每个动画帧最多一次 `setParams`。

## 2.12 离屏合成

`ctx.compositions`（接口在 `packages/template-sdk/src/runtime.ts`）让模板把一组对象先画进离屏缓冲，再作为一个整体显示。它用来做预合成和 alpha 轨道遮罩。实现在 `packages/engine/src/compositor.ts`。模板拿到的只有合成的场景、相机和一个显示用的平面（`object`），拿不到渲染器、渲染目标和贴图。

**接口**

- `create({ width?, height?, camera? })` 只能在 `setup` 里调用。尺寸用设计单位，默认是舞台大小。相机默认是和舞台相机同样的正交相机（原点在中心，y 朝上）；传 `{ fov }` 时用透视相机，按 `createStageCamera` 的方式放置。
- `object` 是一块 `width × height` 的平面，模板像普通对象一样把它加进 `ctx.scene` 或别的合成的场景，自己设置变换和 `visible`。它的材质归引擎，模板不要替换或改写这个材质。
- `setOpacity`、`setBlend('normal' | 'add' | 'multiply' | 'screen' | 'overlay' | 'softLight' | 'difference')` 设置整体不透明度和混合方式。前四种沿用主场景的预乘混合因子。后三种在平面绘制前复制父缓冲，按 W3C 的可分离公式对直通线性色进行混合，按背景 alpha 插值后用预乘 source-over 叠回。每种父缓冲尺寸共享一张 RGBA16F 快照，计入 `maxPixels`。每次绘制前覆写，子帧结束后清除材质引用。
- `setEffects({ blur?, glow?, glowRadius? })` 在合成自己的缓冲上做效果，遮罩之后、显示之前。`blur` 是高斯模糊半径（设计单位，0–512，σ = 半径 / 2，采样到 3σ）；`glow` 是发光强度（0–8），把按 `glowRadius`（缺省 24）模糊的画面乘强度、按预乘 alpha 相加叠回去；缓冲外当作透明。半径按设计单位换算成缓冲像素，所以输出分辨率和超采样不改变模糊程度；采样点上限 64 个，超出时加大间距。开着效果时多一个同尺寸缓冲，计入显存上限；全为 0 时不多画。超出范围的值钳住，非有限值当 0。关掉效果时额外缓冲立即释放。效果在每个子帧的合成里做（N = 8 时每个子帧各做一次），全在线性、预乘 alpha 的半浮点缓冲里处理，所以半透明边缘反预乘后仍是原色。
- 同一个 `setEffects` 还有调色和投影：`brightness`、`contrast`（−1–1）、`hue`（−180–180 度）、`saturation`（−1–1）、`tint`（0–1）与 `tintColor`（0xRRGGBB，缺省白），以及 `shadow`（0–1）、`shadowColor`（缺省黑）、`shadowX` / `shadowY`（设计单位，±1000，+y 向上）、`shadowRadius`（0–512，缺省 12）。调色在显示材质里做：反预乘后换到 sRGB 编码，依次加亮度、按 0.5 拉对比、绕灰轴转色相、按 Rec. 709 亮度插值饱和度、按亮度乘着色，钳到 0–1 后换回线性再预乘，不另占缓冲。投影在模糊、发光之后取最终 alpha：半径大于 0 时按同一套高斯两遍写进第二个同尺寸缓冲（计入显存上限，关掉立即释放），半径为 0 时直接取合成自己的缓冲；显示时按偏移（换算成 uv）取 alpha，乘颜色和不透明度后按预乘垫在画面下面，取到缓冲外当作透明。投影的贴图和合成自己的缓冲一样只经冻结的 uniforms getter 交给渲染器，`unbind` 时清掉。调色和投影全关时显示着色器不进这两个分支。
- 效果的代码全部在 `packages/engine/src/compositor.ts`（`Compositor.blurPasses`、`applyEffects`、`extra`、`freeScratch`）。`engine.ts` 没有为效果加任何代码，它对合成的接线只有：创建 `Compositor`、把 `api()` 放进 `ctx.compositions`、每个子帧 `update` 之后调用 `render`、主场景画完后 `unbind`、销毁时 `dispose`。模板拿不到渲染器和缓冲，效果只经 `setEffects` 设参数。
- `setMatte(source | null, 'alpha' | 'alphaInverted')` 以另一个合成为遮罩。遮罩系数是 `source` 缓冲的 alpha × `source` 的不透明度（反相时取 1 减去它）。所以遮罩源作为遮罩时的透明度，和它自己显示时一样。
- 被用作遮罩的合成在这一轮里不显示。它的 `object` 在不在场景里、`visible` 是什么，都不影响它作为遮罩。
- `dispose()` 释放以下内容：缓冲、显示材质和几何体、合成场景里的几何体和材质。它还会把 `object` 从父节点上摘下，并去掉所有以它为遮罩的链接。实例销毁、`setup` 抛错和引擎销毁时，全部合成都会自动释放。

**每个子帧怎么画**

1. `update(t)` 之后、主管线画主场景之前，引擎从 `ctx.scene` 出发遍历。要画的合成必须同时满足三个条件：从根到它的整条链都可见；不透明度大于 0；不是遮罩源。画的时候先画里层：先画子合成，再画遮罩源，然后清空自己的缓冲、画自己的场景，最后用一次全屏通道把遮罩乘进去（混合 `ZERO, SRC_ALPHA`）。
2. 每个合成一轮最多画一次。共用的遮罩源只画一次；链式遮罩（遮罩源自己也有遮罩）已经烘在遮罩源的缓冲里。
3. 显示材质只有在这一轮画过之后才显示。没画到的合成不会采样到上一帧留下的缓冲。所以切换遮罩源、反相、隐藏、倒播、乱序渲染时都不会有残影。每一帧都只取决于 `t`。
4. 缓冲格式和主管线的 sceneRT 相同：RGBA16F、线性、预乘 alpha，带深度。像素密度也和主画面相同：`缓冲宽 = round(合成宽 × 主画面宽 × 超采样 / 舞台宽)`，高同理。所以一个舞台大小、原位显示的正交合成，和直接画逐字节相同（T-ENG-COMP-2）。预览改尺寸后，下一次用到时按新的密度重新分配缓冲。
5. 运动模糊的每个子帧都完整地画一遍合成。
6. 共用的遮罩源一轮只画一次，但每次引用都按它这一轮用到的层数检查深度。所以从浅层先引用还是从深层先引用，报不报 `composition-depth` 都一样。
7. 显示材质的贴图引用只在画完合成到这个子帧的主场景画完之间存在。主管线对每个子帧的 `update` 和主场景渲染套了 `try/finally`，结束后调用可选的 `afterScene`；引擎在这里清掉引用，正常结束、主场景渲染抛错、最后一个子帧都一样。实例 `dispose` 之前、合成出错时也会清掉。
   - 显示材质的 `uniforms` 是冻结的，值只经 getter 读，所以模板换不掉条目，也截不到贴图。
   - 模板换掉 `object.material` 时，引擎仍只写自己的材质。
   - 限制：渲染期间 three.js 会调用对象的 `onBeforeRender` / `onAfterRender` 等回调，并把渲染器作为参数传进去。这是所有模板对象都有的既有出口，不是离屏合成新增的，这里没有处理。

**上限与诊断**

| 上限 | 值 | 超出时 |
|---|---|---|
| `maxCount` 合成总数 | 1024 | `create` 抛 RangeError（装载失败，`setup-threw`） |
| `maxSide` 单边 | 舞台对应边的 4 倍 | 同上 |
| `maxArea` 总面积 | 1024 个舞台面积 | 同上 |
| `maxDepth` 嵌套层数（遮罩源与使用者算同一层） | 8 | 这一帧报 `composition-depth` |
| 环：自遮罩、A↔B 互为遮罩、遮罩源的场景里有以它为遮罩的合成、互相包含 | — | 这一帧报 `composition-cycle` |
| `maxPixels` 一轮同时占用的缓冲像素 | 1.2 亿 | 这一帧报 `composition-memory` |
| 单个缓冲超过显卡的 `MAX_TEXTURE_SIZE` / `MAX_RENDERBUFFER_SIZE` | — | 这一帧报 `composition-size` |

- 显存按每个缓冲像素 12 字节算（RGBA16F 8 字节加深度 4 字节），1.2 亿像素约 1.3 GiB。4K 输出时，主管线另占约 0.5 GiB。
- 4K（超采样后 7680 × 4320）时，一个舞台大小的合成是 3318 万像素，同时能画 3 个；1080p 时同时能画 14 个。
- `maxCount` 和 `maxArea` 只防失控的循环。没画到的合成不占缓冲，长片可以有几百个轮流出现；同一刻画多少由 `maxPixels` 管。
- 缓冲按需分配，连续 240 轮（子帧）没画到就放掉。不够时，先释放这一轮没画到的合成的缓冲；还不够就报错。所以一帧报不报错只取决于这一帧画到了哪些合成，和之前渲染过什么无关。
- 引擎不会降低分辨率或超采样来凑预算。
- 环在每个子帧 `update(t)` 结束之后检查一次，看的是那时全部合成的遮罩关系和包含关系，和可见性、不透明度、画不画得到都无关。所以隐藏的遮罩源也会明确报错，不会默默画出空白；`update` 里切换来源时的中间态不会误报。
- 装载时，如果总面积不超过 8 个舞台、全部合成在当前输出下同时画会超过 `maxPixels`，`LoadResult.warnings` 里会加一条 “compositions need N buffer pixels at W × H …”。
- 帧级的诊断都是 `kind: 'update'`、带 `t` 的 TemplateError。抛出后主场景不画，这一帧失败；下一帧照常。

**验收**

| 编号 | 内容 | 测试 |
|---|---|---|
| T-ENG-COMP-1 | 重叠的不透明子层先压平再整体 50%：重叠区是上层颜色、alpha 128；对照直接画时 alpha 191、颜色混合 | `tests/engine/compositor.spec.ts` |
| T-ENG-COMP-2 | 舞台大小的合成原位显示，与直接画逐字节相同（N = 1、N = 8） | 同上 |
| T-ENG-COMP-3 | 嵌套：50% 里套 50%，alpha 64 | 同上 |
| T-ENG-COMP-4 | alpha 遮罩：半透明遮罩像素给 alpha 128，反相互补，遮罩源不显示，遮罩源的不透明度与它自己显示时一致 | 同上 |
| T-ENG-COMP-5 | 链式与共用遮罩，遮罩源都不显示 | 同上 |
| T-ENG-COMP-6 | 切换遮罩源、反相、隐藏，A→B→A 与倒播没有残影 | 同上 |
| T-ENG-COMP-7 | 顺序、倒播、乱序渲染（N = 8）逐字节相同 | 同上 |
| T-ENG-COMP-8 | 预览与导出在同一 t、同一分辨率下一致，含混合方式 | 同上 |
| T-ENG-COMP-9 | 环（含自遮罩、A↔B、隐藏的遮罩源，切换来源的中间态不误报）、深度、显存、只能在 setup 里创建、数量与尺寸都有明确诊断；出错后同一个引擎照常可用 | 同上 |
| T-ENG-COMP-10 | 创建的默认值与上限 | `tests/unit/T-ENG-COMP.compositor.test.ts` |
| T-ENG-COMP-11 | 先画里层、共用遮罩每轮一次、遮罩源与没画到的合成不显示、环（与可见性无关、只看 update 结束时）与深度（共用遮罩按缓存的层数检查，与引用顺序无关） | 同上 |
| T-ENG-COMP-12 | 显存按这一轮算、腾挪、`composition-memory`、`composition-size`、改尺寸后重新分配 | 同上 |
| T-ENG-COMP-13 | 释放与参数校验；贴图引用在主场景画完或抛错后立即清掉（经主管线的 afterScene），合成出错时也清掉，uniforms 冻结 | 同上 |
| T-ENG-COMP-15 | 效果：模糊按半径摊开边缘、缓冲外透明，发光叠在原画面外侧，乱序渲染逐像素一致；单元测试里校验、钳住、额外缓冲与遍数 | `tests/engine/compositor.spec.ts`、`tests/unit/T-ENG-COMP.compositor.test.ts` |
| T-ENG-COMP-16 | 效果的边缘与分辨率：彩色方块模糊、发光后半透明边缘反预乘仍是原色（无黑边白边）；同一半径在 1080p 与 4K 下 alpha 相差不超过 4。T-ENG-COMP-7（N = 8 顺序、倒序、乱序逐字节相同）与 T-ENG-COMP-8（预览与导出一致）也包含模糊、发光场景；超出显存上限报 `composition-memory` 见单元测试 | `tests/engine/compositor.spec.ts`、`tests/unit/T-ENG-COMP.compositor.test.ts` |
| T-ENG-COMP-14 | 模板代码读不到合成缓冲：每个子帧（含上一帧最后一个子帧之后、上一帧主场景渲染抛错之后）的 update 里贴图引用为空，换 uniforms 条目截不到 | `tests/engine/compositor.spec.ts` |

### 2.12.1 合成里的动态灯光

`ctx.compositions.create({ lighting: true })` 的合成可以调 `setLighting`（环境光、平行光、点光源、聚光灯、面光）和 `setSurface(object, { opacity, emission })`。实现在 `packages/engine/src/lighting.ts`，接口见 `docs/template-authoring.md`。

- **谁受光**：引擎做的方块、结构、物品、玩家和生物的材质用 `registerLit` 登记，第一次放进带灯光的合成时才改着色器。没放进去的材质和着色器程序与原来完全一样；同一份材质在别处画时开关是 0，走原来的算式。模板自己做的材质不受光。
- **怎么算**：在线性空间里把各盏灯相加，乘在贴图颜色上。环境光带游戏的面明暗（顶 1、底 0.5、南北 0.8、东西 0.6）；平行光按夹角；点光源按夹角乘 `(1 − (d / range)²)²`；聚光灯和点光源在同一个数组里，多乘一个锥边的 smoothstep；面光用矩形照度的解析解（贴着发光面是 1），不用采样，也就没有噪点。几何体没有法线，由片元的世界坐标求导得到面法线。没给灯（`null`）时保留烘好的明暗。给灯时方块、结构、物品用 `shading: false` 取，否则明暗会乘两遍。
- **透明**：整体不透明度不混合，按阈值取舍片元，再把几种阈值的画面平均起来，所以遮挡和添加的顺序无关，雾、景深也各按自己的深度算（见下）。贴图自带的半透明（玻璃、水）仍然混合。
- **影子**：一个合成最多一盏平行光投影子。画合成之前从光的方向画一遍深度到 4096 × 4096 的阴影贴图，全部合成共用这一张。阴影相机罩住镜头到 `shadowDistance` 的那一段视野（外接球，大小不随镜头转动变），中心对齐到贴图的格子，只由当前时刻的镜头和光决定。点光源也可以投影子（`castShadow`）：同一刻最多 4 盏，勾选的更多时取离镜头最近的 4 盏，快被换下去的那盏影子先淡到没有，只看这一刻的灯和镜头：每盏向六个面各画一遍深度，六张 640 × 640 排成一行，另用一张贴图，用到时才分配。
- **面光的软影**：从面的中心画一份六面深度（最多 2 盏，贴图和点光源的分开，因为要读到深度本身）。着色时在发光面上取 14 个点找挡光的东西大概多远，再取 24 个点看各条连线被挡住多少；取的点按像素位置错开，不看时间。只有中心看得见的东西会挡光，挡光物贴着发光面、又很大时不准，要准用高质量渲染。
- **附魔光效**：在带灯光的合成里，光效加在底下那层受光之后的颜色上（在 sRGB 里相加，同游戏的规则），所以暗处和亮处加的量一样，暗处不会过曝。
- **半透明怎么平均**（`fadePasses`）：不透明度小于阈值的片元不画，阈值取遍 0–1 再平均就是准确的半透明。
  - 子帧少于 4 时，同一个子帧画几遍：场景里半透明的取值有 n 种，就分成 n + 1 段各画一遍，按段长加权，结果准确。遍数最多 4（单子帧）或 2（两三个子帧）。
  - 取值再多，或者子帧不少于 4 时，2 × 2 个超采样像素各占四分之一段，降采样时正好平均掉；几遍、几个子帧再把每段分细。剩下的误差用 4 × 4 点阵匀开，8 个子帧时不超过 1/32。子帧不少于 4 时不多画。
  - 影子：阴影贴图里仍是 4 × 4 点阵，取影子时平均 4 × 4 格，正好是均匀的一片。
  - 多画的几遍连同画面处理一起重做，另要一个累加用的缓冲。没有半透明的东西时一遍画完。
  - 两个半透明的东西叠在一起时，后面那个只露出比前面不透明的部分，不会再叠深。
- **预算**：阴影贴图每像素 5 字节（32 位深度加 8 位占位颜色），约 84 MB，用到时才分配，计入 `maxPixels`。

![同一个场景的四种灯光：太阳光带影子、夜里的点光源和自发光、太阳光不投影子、没有灯](images/anim-scene3d.jpg)

| 编号 | 内容 | 测试 |
|---|---|---|
| T-ENG-LIT-1 | 按深度遮挡，与添加的顺序无关；没有灯时保留面明暗 | `tests/engine/scene3d.spec.ts` |
| T-ENG-LIT-2、3、4 | 影子的方向与变淡、点光源衰减、自发光只加在会发光的方块上 | 同上 |
| T-ENG-LIT-5、6 | 乱序、倒播、多个子帧逐字节一致；预览与导出一致 | 同上 |
| T-ENG-LIT-7 | 带灯光的合成在场时，外面的方块、物品、玩家、结构和普通合成逐字节不变 | 同上 |
| T-ENG-LIT-15 | 半透明的物体和影子没有颗粒，1 到 8 个子帧 | 同上 |
| T-ENG-LIT-8 至 14 | 阴影相机、`setLighting` 的校验、只改登记过的材质、发光等级、投影子的点光源怎么选、半透明的阈值 | `tests/unit/T-ENG-LIT.lighting.test.ts` |

### 2.12.2 合成的画面处理

`setLook(look | null)` 给一个合成加天空、雾、景深、泛光、微粒、曝光、色温和暗角。实现在 `packages/engine/src/look.ts`，参数见 `packages/template-sdk/src/runtime.ts` 的 `CompositionLook`。没调过的合成一条通道都不多，画面逐字节不变。

合成自己的场景画完之后，在线性半浮点缓冲里按这个顺序做，结果写回合成的缓冲：

1. **雾**：按到镜头的距离，过了 `near` 开始、到 `far` 时约剩 4%。`height` 大于 0 时密度随高度按指数变薄，沿视线积分。不写颜色时跟着天空的地平线和太阳的方向走。
2. **天空**：只填没有东西的地方。天顶、地平线、地面三色渐变，加太阳盘、光晕和云（薄云或方块云）。太阳的方向和颜色取投影子的平行光。
3. **曝光**：线性乘 2 的 `exposure` 次方。
4. **景深**：半分辨率，螺旋取 48 个点；清楚的地方用原分辨率的画面。`distance` 是对焦的深度，`aperture` 是无穷远处糊开的半径（设计单位）。
5. **微粒**：在镜头周围的一个立方体里循环飘动，被东西挡住就看不见，跟着景深变大变淡。位置由种子、`time` 和镜头算出。可以是圆点或方块，可以沿 `drift` 拖长，离镜头近的可以淡掉；最多 20000 颗。这三项都不用时走原来的着色器，画面逐字节不变。测试是 T-ENG-LOOK-16。
6. **泛光**：从四分之一分辨率开始的五级缩放。
7. **色温、暗角、高光压缩**（`tone: 'soft'` 把 0.8 以上压弯，`'clip'` 直接截断）。有天空时加一点固定的噪声，免得渐变出现色带。

全部是时间和镜头的纯函数。额外的缓冲在同尺寸的合成之间共用，计入 `maxPixels`：4K 时一个合成连同天空、景深、泛光约 8200 万像素，再加阴影贴图和半透明的累加缓冲约 1.15 亿，仍在 1.2 亿以内，但同时只能有一个。

| 编号 | 内容 | 测试 |
|---|---|---|
| T-ENG-LOOK-1 | 没调过、传 `null`、什么都不开，画面逐字节相同 | `tests/engine/scene3d-look.spec.ts` |
| T-ENG-LOOK-2 至 6 | 天空、雾、曝光、景深、泛光 | 同上 |
| T-ENG-LIT-16 | 聚光灯、面光的状态和影子要画哪几个面 | `tests/unit/T-ENG-LIT.lighting.test.ts` |
| T-ENG-LOOK-17 | 聚光灯的圈和影子，面光软影的边随面的大小变 | `tests/engine/scene3d-look.spec.ts` |
| T-ENG-LOOK-7、8 | 点光源的影子；附魔光效在暗处和亮处加的量一样 | 同上 |
| T-ENG-LOOK-9 | 全部打开时乱序、多个子帧逐字节一致；预览与导出一致 | 同上 |

### 2.12.3 角色的关节和手持物微调

`player()`、`entity()` 的选项 `bend: true` 给四肢加上肘和膝盖，每帧用 `pose.bends` 摆。只有人形的实体能用，别的记一条警告。实现在 `packages/engine/src/limb-bend.ts`：创建时把挂在手臂和腿上的长方体在正中间切开，摆姿势时在 CPU 上改顶点；切口上的点放在两截夹角的平分面上，离中线最远放大到 √2 倍，弯过 90° 时外角不再变尖。不写 `bend` 时几何不变。

`pose.reach` 让手脚够到 `handle.object` 坐标系里的点，肘和膝自己弯；同样要 `bend: true`。两段直接用余弦定理解（`packages/engine/src/two-bone.ts`），在部件都摆好以后算，按 `weight` 和原来的姿势混合。`settle` 让够不着地的角色往下沉，最多 8 个模型像素。模型的 `ModelPlayback.reach` 对骨骼做同样的事：这块骨骼和上一层的骨骼一起转。

`pose.grip` 在游戏的放法之后再挪、转、放大手里的东西，绕手臂末端。叼在嘴里、抱在爪子里的不认。

**部位在哪里**（`anchor.ts`，2026-12-25）：`PlayerHandle`、`EntityHandle`、`ModelHandle` 的 `anchor(part, at?, out?)` 返回部件（模型是骨骼）在 `object` 父坐标里的矩阵，按最近一次 `setPose` 算，弯肘弯膝和 `reach` 都在里面。`at` 是量哪一点：`pivot` 关节，`center` 正中，`end` 离关节最远那一面的中心（手掌、脚底；弯起来的四肢取下半截的）。朝向从静止姿势算起。只读，不改姿势。

**甩开和披风**（`swing.ts`、`player-cape.ts`，2026-12-25）：三种句柄的 `pose.swing` 让部件或骨骼绕自己的关节再转一点，方向和 `anchor` 同一套坐标，在姿势摆好以后、`reach` 之前。`player()` 的选项 `cape` 在后背挂一块 10 × 16 像素、分 12 段的披风，每帧用 `pose.cape` 的上下两头角度弯。怎么晃由调用方算。

**受伤和倒下**（`fall.ts`，2026-12-25）：玩家也有 `pose.hurt`，和实体一样混进 0.3 的纯红。`pose.fall` 让玩家和实体在自己的坐标里绕脚底倒下，在身体朝向之内；`half` 是倒下时抬起多少。`anchor`、`reach` 都算上它。

**会动的五官**（`player-face.ts`，2026-12-25）：`player()` 的选项 `face` 给头加几块小方块，每帧用 `pose.face` 摆。方块之间不重叠，都在脸前面 0.1 个像素（`over` 时在外套层前面），不靠画的先后；颜色从皮肤贴图取，写了颜色的从一条小调色板取。什么表情都没有时只画眉毛。

### 2.12.4 遮蔽、边缘亮边和高光

`setLook` 的 `occlusion`、`edge`、`shine`，都缺省关。前两样在 `packages/engine/src/look-surface.ts`，只看深度，排在雾之前；高光在 `lighting.ts` 的 `litGloss`，画物体时就算。

- **遮蔽**：半分辨率，每个像素取 20 个点：12 个在 `radius` 以内（墙角、脚下），8 个在五分之一半径以内（盔甲边缘、贴身的缝），两份相乘。再按深度平均 4 × 4 格，放大时只用一样远的像素。已经很亮的地方压得轻，因为遮住的是环境光。
- **边缘亮边**：把棱角当成磨圆了一点。看四周两圈 16 个点，往后退的那几边让法线朝外倒，离棱越近倒得越多，再算太阳照到多少；太阳正对镜头时整圈轮廓都亮。会查太阳的阴影贴图，被别的东西挡住太阳的棱不亮。只跟着投影子的平行光（没有时第一盏平行光）。
- **高光**：盔甲、金属和宝石做的物品、附魔的物品（`setGloss`）。平行光的高光加上天空的倒影：按反射方向在天顶、地平线、地面三色之间取，掠射时更亮。各种材质反光多少是自己定的，游戏里没有。
- 取样都偏移偶数个像素：半透明的东西按 2 × 2 个像素分段取舍，这样看到的总是同一段。
- 太阳那一侧的天空可以换一种颜色（`sky.glowColor`、`glowSize`），雾不写颜色时跟着变。

| 编号 | 内容 | 测试 |
|---|---|---|
| T-ENG-LOOK-10 | 方块脚下变暗，远处和墙面高处不变 | `tests/engine/scene3d-look.spec.ts` |
| T-ENG-LOOK-11 | 太阳在背后时上缘亮、中间不变，太阳被挡住时没有 | 同上 |
| T-ENG-LOOK-12 | 高光只在盔甲、金属和宝石物品上，方块逐字节不变 | 同上 |
| T-ENG-LOOK-13 | 朝太阳的一侧换色，背着太阳的一侧几乎不变 | 同上 |

### 2.12.5 反光地面和水面

`setLook` 的 `reflection`，缺省关，实现在 `packages/engine/src/reflect.ts`。一个合成一个水平的反光面，镜头要在它上面，在下面时不起作用。

- **怎么画**：把镜头按那个平面镜像，先画一遍场景（边长是缓冲的一半，近平面斜切在反光面上，底下的东西不进倒影），画完场景再按每个像素合上去。倒影里空的地方按反射方向取天空，没开天空时是环境光。
- **`ground`**：只管顶面正好在 `height`（±1）上的东西，倒影占 `amount` 的一半。粗糙时按 GGX 取 20 个方向，离得越远糊得越开，贴着地面的地方清楚。
- **`water`**：在 `height` 铺满，不用模型。按菲涅耳混合倒影和水底，水底随深度化进水的颜色，到 `clarity` 的 3 倍就看不见。水面的深度也写进去，雾、景深、遮蔽都认得它。水不折射，水面上也看不到影子。
- **波纹**：8 列正弦波，周期是 `rippleSize` 的 6 倍，相位只看 `look.time`。远处一个像素盖住好几列波时把斜率收小，不闪。
- **认出倒影那一遍**：倒影镜头的 `userData.mirrorOf` 是原来的镜头。`onBeforeRender` 里按镜头决定画不画的（特效不投影子）靠它放行倒影。
- **代价**：开着时场景多画一遍，另要约 1.25 倍缓冲大小的显存，计入 `maxPixels`。不开时画面和着色器都没有变化。
- 光影包画的合成不加，包自己有水面。

| 编号 | 内容 | 测试 |
|---|---|---|
| T-ENG-LOOK-18 | 镜面地面照出方块原来的颜色和天空；强度 0 和没开逐字节相同 | `tests/engine/scene3d-look.spec.ts` |
| T-ENG-LOOK-19 | 水面照出方块，波纹只看时间，同一刻画两次相同 | 同上 |
| T-ANIM-3D-R1、R2 | 缺省值两边一致、关键帧；波纹的周期 | `tests/unit/T-ANIM-3D.look.test.ts` |

### 2.12.6 描边线稿

`setLook` 的 `lines`，缺省关，实现在 `packages/engine/src/look-lines.ts`。给世界里的东西（登记过灯光的方块、结构、模型、角色、物品）画线，像 Blender 的 Line Art / Freestyle。

- **怎么找边**：场景多画一遍，每个像素记下面法线和材质编号（`uLitMode` 5），再和深度一起看周围一圈。背景、一前一后的东西之间是轮廓；两个面夹角大过 `angle` 是折边；同一个面上贴图换了是材质交界。
- **画在哪里**：轮廓只画在前面那个东西的里侧，不往外长，雾和景深才按它自己的深度算。折边、材质交界两侧各一半。线画在文字、图片、嵌套合成的下面，之后照常经过雾、景深、泛光。
- **线宽**：设计单位，不随远近变；离镜头比 `fade`（缺省 4000）远的按距离变细，免得远处糊成一片黑；镂空贴图从四分之一的距离就开始。正交相机不变细。
- **材质编号**：结构的图集里一个材质有很多种贴图，编号是逐顶点的 `lineId`，由贴图名算出；别的按贴图分，每次画之前按场景里的顺序现编，不看以前画过什么。生物、物品叠着的几层算同一种，草方块侧面的叠加层不算。悦灵、史莱姆外壳这种不写深度的半透明层，在编号那一遍里照样写深度，身后的线透不过来。镂空的贴图（树叶、草）和自己同一种贴图之间不画轮廓。
- **高质量渲染**：同一步，画在追踪好的颜色上（深度本来就是实时画的那一份）。景深已经在颜色里了，失焦的地方线淡出，不跟着糊开；水面下的线按 `clarity` 淡出。
- **代价**：开着时场景多画一遍，另要约一倍缓冲大小的显存，计入 `maxPixels`。
- 开着时世界先画完，再画文字、图片、加法混合的层（同高质量渲染）：它们在半透明方块后面时会被挡掉。
- 倒影里没有线；光影包画的合成不加。

| 编号 | 内容 | 测试 |
|---|---|---|
| T-ENG-LOOK-20 | 三种线各画各的，不盖文字和图片；浓淡 0 和没开逐字节相同 | `tests/engine/scene3d-look.spec.ts` |
| T-ENG-LOOK-21 | 悦灵有轮廓、挡得住身后的线；树叶实例化画和单块画一样 | 同上 |
| T-ENG-LIT-17 | 材质编号只看这个场景 | `tests/unit/T-ENG-LIT.lighting.test.ts` |
| T-ENG-PT-13 | 高质量渲染的线和实时在同样的地方 | `tests/engine/path-trace.spec.ts` |
| T-ANIM-3D-L1 | 缺省值两边一致、关键帧 | `tests/unit/T-ANIM-3D.look.test.ts` |

## 2.13 本机 Java 光影包（2026-12-15）

`LoadRequest.shader` 可携带经过校验的工程设定与光影数据。`setup` 接口不包含文件、路径或宿主回调。引擎在 Worker 内解析和编译主世界的顶点、片元程序。未选包或停用时仍能在区间内给受光材质加 Three 点光源。区间外画模板原画面。预览、热重载、导出和剪辑点检查共用此入口。

每个子帧在 `update(t)` 之后、2×2 超采样降采样和运动模糊累积之前执行以下步骤。

1. 先按原模板材质画世界物体，保存线性 RGBA16F 的覆盖率。`ctx.resources.block`、结构、实体、玩家和模型物品自动分类，未指定类别且没有继承类别的 `THREE.BoxGeometry` 网格按 `terrain` 处理。物品栏、文字和其他未分类对象在最后叠加。自制天空和自建几何用 `ctx.setShaderLayer` 指明所属通道。
2. 以 `floor(start + t × speed)` 得到游戏刻数，按 24000 正模得到 `worldTime`，整天部分给 `worldDay`。太阳随游戏时间和 `sunPathRotation` 转动，夜间阴影相机转向月亮。给光影传递当前相机矩阵、逆矩阵、位置、天空色、雾色、光照、尺寸和采样时间。相机按游戏的约定给：1 单位是 1 格，`gbufferModelView` 只含旋转，近平面 0.05；模板的正交相机换成等效的透视相机，画出来的位置不变。`frameCounter`、`frameTimeCounter` 从第 60 秒算起（跳过包开头的提示文字和淡入），`frameTime` 是 1/fps，雨量为零。
3. 执行 `shadow`、`shadowcomp*`、`prepare*`、不透明 `gbuffers_*`、`deferred*`、`water`、`composite*` 和 `final`。主世界优先 `world0/`。按 DRAWBUFFERS 或 RENDERTARGETS 绑定附件，编号可达 15，单次输出数受显卡上限约束。后处理对读写同槽的颜色缓冲用两张纹理交换。每个输出帧（换场景也算）先清空历史，把同一时刻多画固定的几遍（预热）再取最后一遍，历史矩阵等于当前矩阵，所以画面只由时刻决定，详见 `decisions.md`。几何程序由引擎补上加载器的默认透明裁剪（0.1）；玩家和生物的贴图、染色、受伤叠加从它们自己的材质里取。方块光来自画面里的发光方块和光源，按“等级减距离”近似，不算遮挡。
4. 常规透明混合先移除场景底色，在后处理前还原直通 RGB。按原画面覆盖率将显示用 sRGB 转回线性并预乘，保留世界深度再画叠层。仍由原有累积和 resolve 完成预览预乘、导出直通 alpha 和绿幕合成。装载失败时释放包资源并报告原因。预览绘制失败则释放光影 GPU 资源，按原场景重画该子帧，下次取样时可重新建立。剪辑点检查与正式导出分别重新读包，已启用却缺包或装载失败时阻止导出，任一子帧失败时取消编码作业。方块和物品缩略图始终使用原材质。

带灯光的合成（2.12.1，三维场景）由光影画进自己的离屏目标：合成里的点光源、聚光灯换成方块光（没有锥形），面光不起作用，平行光和环境光不起作用，太阳由光影的游戏时间决定。合成外面的东西照常画。

光影接管的合成只画一遍：不画阴影贴图，也不分遍取舍半透明。取覆盖率和深度的那一遍按光影的做法处理不透明度：`setSurface` 的用同一个 4 × 4 点阵丢片元，材质和逐实例的照常混合。`setLook`（2.12.2、2.12.4）的分工：

| 项目 | 光影接管时 |
|---|---|
| 雾、遮蔽、边缘亮边、高光 | 跳过，光影包自己有 |
| 天空 | “光影天空”打开时跳过。关着时照样垫在后面，但不画太阳盘、光晕和太阳一侧的颜色，因为太阳的方向由光影决定 |
| 景深、泛光、曝光、色温、暗角、微粒 | 照做 |
| 高光压缩 | 按 `'clip'`，包已经做过色调映射 |

景深和微粒用的深度是世界物体按原相机的深度：光影在自己的缓冲里画，最后只覆盖颜色。包在顶点阶段晃动的树叶、水面，深度是没晃动时的。没有世界物体、不在区间里、光影出错时，照普通画法画，`setLook` 全部照旧。测试是 T-ENG-LOOK-14，光影由独立进程画时是 T-ENG-LOOK-14N（`tests/engine/scene3d-look.spec.ts`）。

设定里的 `sky` 打开时，没有物体的地方画光影自己的天空：几何之前先按游戏的顺序画地平线、天空圆盘、星星、太阳和月亮（代码生成的几何和贴图，走 `gbuffers_skybasic`、`gbuffers_skytextured`），颜色缓冲用雾的颜色打底，输出不按覆盖率裁剪，整幅不透明。缺省关闭，导出保留透明通道。模板有自己的 `scene.background` 或天空层时不画；方块还没出现的时刻照样有天空。

开着光影时，看门狗的时限先放宽到 90 秒，等引擎报告光影真正画过世界物体（`HostCallbacks.onShaderDrawn`，带着是第几次设定）再缩短到 20 秒。只画了天空、时刻在 `interval` 之外、换光影之前发出的调用都不算：驱动第一次画到某种几何时会再编译一次程序，大包要十几秒。

桌面预览用 `setShader` 更新时间、区间、镜头灯和开关，首次从关闭转为开启时才需要补发数据。改模板参数或更换模板时释放旧场景，复用相同包、选项、游戏版本和尺寸下的链接程序。关闭时回收目标纹理，保留程序及解码图片。

**装载时先试画**（`rehearse.ts`）。在一次性的小 WebGL2 上下文里（256×144）给每种物体各画一个，有天空、没天空都画：

- 有的包能编译，画的时候才失败，甚至让显卡重置。试画失败就换下面的 OpenGL 进程；主画面的上下文被一起带掉时，等浏览器恢复后再接着装载。
- 有历史缓冲的包顺便量出预热遍数：2、4、8、16 里和 16 遍的平均差小于 0.0002（线性值）的最少一档。结果按包、选项和游戏版本记住，预览和导出用同一个数。没有历史缓冲的包不预热。

顶点按 1.17 以后的游戏给：`gl_Vertex`、`vaPosition` 是以镜头为原点的世界坐标，`gl_ModelViewMatrix` 只有旋转。阴影视图矩阵也只有旋转，远近平面缺省 -100.05 和 156，包可以用 `shadowNearPlane`、`shadowFarPlane` 改。缓冲翻转、`flip.*`、同组贴图失效和分层程序（`gbuffers_terrain_solid`、`shadow_cutout` 等）照 Iris 的规则。

**WebGL2 画不了的包**（计算、几何、细分着色器，着色器存储缓冲，可读写图像，三维贴图，或者转译、编译、试画失败）改由独立的 OpenGL 4.6 进程画，只有 64 位 Windows 上有：

- 两边是同一份渲染代码（`packages/engine/src/shaders`），只换 GL 和着色器文本：WebGL2 走 GLSL ES 转译，原生只展开 `#include`、选项，替换内建变量。`setup`、`begin`、各通道的 `.csh`、`image.*`、`bufferObject.*` 只在原生这边执行。
- 引擎把场景做成快照发过去：几何和贴图只在新建或变化时发，相机、材质参数、矩阵、实例每帧发。对方发回每通道 10 位的直通颜色，引擎用自己画的覆盖率合成，后面的累积、resolve、导出和原来一样。
- 渲染因此是异步的。一个子帧画到要等结果的地方就停下，收到后从 `update(t)` 开始重画同一个子帧，这次直接用收到的结果；`update` 是纯函数，多跑一遍没有影响。等待期间装载、改参数、改尺寸、画别的帧都要排队。没有用到这个进程时仍是同步的。
- 预热固定 16 遍，因为体积云、体素光照要分多帧累积。
- 光影包由主进程直接交给这个进程，引擎只发解码后的贴图和场景，提供不了源码和选项。换包、改选项就是另开一条端口。
- 进程不信任引擎发来的消息：每条先整条核对，过了才碰 OpenGL。理由和剩余风险见 `01-product-architecture.md` 1.6，测试是 T-ENG-SHADER-HOST、T-ENG-SHADER-PORT、T-ENG-SHADER-11。

没有天空时，物体轮廓之外只留光影多出来的光（`05-export.md` 5.4 第 7 条），预览和导出一样。`FrameQuality.render` 为 `high` 时每帧多画样本（`05-export.md` 5.2.1）。

验收见 `T-ENG-SHADER-*`，包括真实 WebGL2 的原创多通道夹具、区间端点、叠层、透明度、预览与导出、子帧乱序、编译失败和关闭后恢复。

## 2.14 大动画：用到才装，素材没好不出画面

动画里的角色、结构和模型图层在 `setup` 里只登记，不取素材。画到某一刻，看得见的那些才去取：

- `update(t)` 摆好这一刻，把还没装的记下来。引擎接着问实例的 `pending()`：有东西没装好就等，装好后把同一时刻的 `update` 重来一遍，直到没有要等的才画。预览、静帧、导出、高质量渲染走同一条路。
- 装的先后不影响画面。三维场景里远近相同的物体按图层顺序画（`draw-order.ts`），不按谁先装好。
- 预览画完一帧，空下来就提前装后面 4 秒要用的，每半秒看一次。跳到别处就停下。
- 方块、物品、图片、文字照旧在 `setup` 里装：贴图由资源栈一起取，很快。

**看门狗**：时限到了，如果这一段里宿主替 Worker 取过素材，或者正在取，就再等一段；没有取过，就是模板自己不返回，照样终止。一次调用最多等 30 段，不停要新素材也躲不开。

**素材的三种情况**：

| 情况 | 怎么办 |
|---|---|
| 库里没有（图层引用的模型、结构不在这台机器上） | 不画这一层，给警告。预览弹提示并写出图层名；MCP 的 `render_frames` 写进 `notes`；导出完成页写有几个 |
| 有，但读的时候出错 | 宿主再试两次。还不行，这一帧报 `asset-failed`，不出画面。失败不缓存，下一次重新取 |
| 显存不够、显卡中断 | 静帧和导出每帧读回像素后查 `gl.getError()`，报 `out-of-memory` 或 `device-lost`，不把缺了东西的像素交出去。预览只在上下文丢失时报，因为每帧查一次会拖慢播放 |

渲染失败的诊断种类是 `render`。界面、日志和 MCP 都写明原因，文字里的本机路径换成“…”。

| 编号 | 做什么 | 通过条件 |
|---|---|---|
| T-ENG-LAZY-1 | 720 层、180 个模型的动画，按不同先后看几段 | 装载时一个模型也不取；看到哪一段只取哪一段的；同一帧逐字节相同 |
| T-ENG-LAZY-2 | 取素材的总时间超过时限 | 不算卡死，画面和平常一样 |
| T-ENG-LAZY-3 | 有一个模型读的时候出错，后来恢复 | 那一帧报 `asset-failed`；别的帧照画；恢复后和平常逐字节相同 |
| T-ENG-LAZY-4 | 库里没有的模型 | 画到时才给警告 |
| T-ENG-LAZY-5 | 取着素材、取完后死循环、一直要新素材 | 只有第一种继续等 |
| T-ENG-LAZY-6、7 | 失败原因、读的重试 | 原因分得对，不带路径；再试两次还不行才算失败 |
| T-ENG-LAZY-8 | 替换模型的那一刻来读 | 读到旧的或新的，不会当成没有 |
