# 第 6 批：物品与平面道具（11 个）

2026-11-26。目录第 6 批：020 sword-slash、023 map-unfold、024 book-flip、025 painting-zoom、027 beacon-beam、028 clock-wipe、029 totem-pop、031 item-showcase、032 target-hit、057 map-route、072 written-book-card。每个模板的细节见各自的文档；这里记共同的做法、和目录的偏差、检查和没验证的。

## 1. 这台机器上的做法（和 `tpl-batch-common` 不同的地方）

所有者要求不在这台电脑上跑繁重的测试，所以：

- **没跑**：`pnpm test` 全量、`pnpm test:engine:templates`（T-TPL-3、4、5）、核显上的性能实测、四种情况的全量评审截图。完整的引擎测试以 GitHub Actions 为准。
- **游戏文件**：本机只有 Java 版 26.1.2 有完整的客户端 jar，素材核对都对照 26.1.2；1.21.1、1.20.1 的情况查不到的都标“凭记忆”。
- **性能**：按绘制调用、实例数、自建贴图大小和 `update` 的计算量估算，见第 5 节，全部是“估算，未实测”。

## 2. `_lib` 新增

| 文件 | 内容 | 用到的模板 |
|---|---|---|
| `item-map.ts` | 手持地图的纸面（`map_background` 铺 142 × 142、内容区 128）；标记按“`map/decorations/*`（1.20.5 起）→ 旧图集 `map/map_icons` 的一格 → 纯色”取；朝向对齐 22.5° | 023、057 |
| `item-book.ts` | `gui/book` 的书页（192 × 192、不透明部分、皮面以内的纸）、阅读界面的正文和页码位置、按画面宽高比 cover 裁贴图坐标 | 024、072 |

测试在 `tests/unit/T-TPL-LIB.item-.test.ts`。类型面（`three-surface.d.ts`）没有改。

## 3. 共同的做法

- 物品一律用可选句柄（`ctx.resources.item(id, { optional: true })`），方块用 `block(id, { optional: true })`；贴图一律可选贴图，缺了画纯色（剑是一根浅灰的条、时钟是一个圆盘加指针、标靶是纯色立方体），不记警告。
- 转场的剪辑点都垫了不透明的底：剑斩的两块板、地图的纸、翻页的纸、信标的内层光柱、时钟扇形、入画的画。
- 打包后的 JS 要过 `template-dev.test.ts` 的 checkJs（第 1 批“隐含要求”第 2 条）：`for (const [a, b] of [[…], […]] as const)` 这种元组数组、`ANCHORS.includes(x as Anchor)` 这种靠断言的写法打包后都报错，改成普通循环和 `find`。

## 4. 和目录不一样的地方

- **020 sword-slash**：`fill` 拆成 `fillMode`（颜色 / 方块）、`fillColor`、`fillBlock`；多了 `edgeColor`（斩痕）、`seed`。色板是“从斩线两侧合上、退出时沿斩线错开滑走”，下面一块压暗，错开时看得出是两块。
- **023 map-unfold**：多了 `titleFont`、`titleColor`、`titleScale`；没有手臂（要玩家模型）。
- **024 book-flip**：方向多了从下往上、从上往下；纸上没有字。
- **025 painting-zoom**：多了 `imageShape`（模板读不到用户图片的真实尺寸，按选的画框比例拉伸）、`startSize`、`perspective`；画的选项用资源名，不是游戏里的标题。
- **027 beacon-beam**：多了 `glow`（外层的不透明度，默认按游戏 32/255）、`showBeacon`；镜头顺着光柱往上走的感觉靠光柱变宽、方块落出画面做。
- **028 clock-wipe**：多了追溯指针、`scale`、方块填充的 `tiles`、`blockTint`；扫过的边是硬边。
- **029 totem-pop**：粒子用 `particle/glitter_*`（游戏 `particles/totem_of_undying.json` 列的是它，不是目录写的 `generic_*`，后者只作退回）；动作照游戏的公式从画面中间由小变大，不是“从下方弹上来”；`particleColors` 拆成主色、辅色两个颜色参数（没有颜色列表类型）。
- **031 item-showcase**：放射光不是游戏里的东西（文档写明）；名字弹出并在升起那一段里。
- **032 target-hit**：时间线四段（进入、射箭、停留、退出）；靶子闪一下、往后一顿、音高随红石信号强度变的音符盒声都是自己加的（游戏里没有 `block.target.hit`）。
- **057 map-route**：多了 `arriveSound`（走到红叉时）、`routeColor`；中间停留这一段的标签叫“走路线”。
- **072 written-book-card**：页码、署名格式用游戏翻译原文（`book.pageIndicator`、`book.byAuthor`，对照过 26.1.2 的 `en_us` 和 `zh_cn`）；署名放在页面最后一行是自己定的；多了 `page`、`pageCount`（大于当前页时有“下一页”按钮）和三段文字的字体、颜色。

## 5. 性能（估算，未实测）

| 模板 | 绘制调用 | 实例 | 自建贴图 | `update` |
|---|---|---|---|---|
| 020 sword-slash | ≤ 14（两块板各 1–2、斩痕 2、横扫粒子 8 批、剑 1） | — | 无 | 改 ≤ 8 × 5 个矩形；方块是动画贴图时改 ≤ 2 × 200 个 uv |
| 023 map-unfold | ≤ 4 | — | 无 | 一个变换 |
| 024 book-flip | 页数（≤ 5） | — | 无 | 每页 41 个截面的顶点（≤ 5 × 82 个） |
| 025 painting-zoom | ≤ 4 | — | 无 | 相机位姿、几个 uniform；墙是一个全屏着色器 |
| 027 beacon-beam | ≤ 4 | — | 无 | 约 30 次三角函数；一个全屏着色器，每像素 2 次取样 |
| 028 clock-wipe | 2–3 | — | 无（预载 64 张引擎贴图） | 每像素一次 `atan`；换一张贴图 |
| 029 totem-pop | 1–2 + 1（粒子） | 粒子 480（最多 960，顶点着色器里算位置） | 无 | 一个 uniform、一个变换；镜头前的粒子大，1080p 下估计 3–5 倍重绘 |
| 031 item-showcase | 约 5 | — | 无 | 光效每像素 1 次遮罩、4 次取样 |
| 032 target-hit | ≤ 13 | — | 无 | ≤ 5 支箭的变换 |
| 057 map-route | ≤ 7 | — | 无 | 一个变换、改 draw range |
| 072 written-book-card | 1–2 + 可见文字（≤ 16） | — | 无 | 切换预建文字对象的可见性（最多 400 段前缀） |

最重的估计是 029（粒子重绘）、028 和 027、025（全屏着色器）；都远低于 2.11 的预算（实例 5000、绘制 64、贴图 16 MB）。核显上的毫秒数没有量。

## 6. 看画面（主控批准的范围）

经 gpu 锁跑了五次（每次持锁不超过 15 分钟，跑完没有残留的 electron 进程）：

- 基准图：`pnpm templates:baselines` 11 个，T-TPL-5 通过；改过的 3 个（024、031、072）重新生成。
- 评审截图，16:9：26.1.2 和 `--no-assets` 两种情况都截默认参数加封面；26.1.2 另外给 book-flip（方向、页数）、map-route（停靠位置）、target-hit（射来的方向、箭数）、written-book-card（按钮、靠右）截了全部预设。结果：26.1.2 默认 11 组、预设 18 组，警告 0、缺贴图 0；`--no-assets` 11 组，警告 0，缺的 110 个贴图 ID 都是可选贴图（按设计退回纯色，结构完整：纯色的板、纸、光柱、圆盘表盘、灰色方块代替物品、纯色立方体的标靶）。
- **其余 7 个模板的预设没有截图，只按代码核对**：sword-slash、map-unfold、painting-zoom、beacon-beam、clock-wipe、totem-pop、item-showcase。9:16 和 1:1 都没有截图。

看出来并改掉的问题（改过的重截确认）：

| 模板 | 问题 | 改法 |
|---|---|---|
| 024 book-flip | 20% 那一帧是空的：书脊在画面边上，角度大于 90° 时整页都在画外，翻 180° 有一半时间白等 | 只翻看得见的 90°（立在书脊上 → 平铺）（`4ffcd04`） |
| 024 book-flip | “从下往上”“从上往下”两个方向反了 | 镜像条件对调（`b952b00`） |
| 031 item-showcase | 封面那一刻物品刚好侧着，只剩一条线 | 转的相位对齐到封面时刻（前 4 秒的中间），那一刻正面朝镜头（`ec74201`） |
| 072 written-book-card | 封面里书页的字太小 | `guiScale` 默认 3 → 4（`cb7687c`） |

看过没问题的：剑挥过、横扫粒子、两块板合上和错开滑走；地图举起铺满、标题和玩家标记；画框推进、换一幅画退出；信标升起、光柱变宽铺满、收窄熄灭；时钟扇形扫满、表盘帧跟着转；图腾放大摆动、粒子；获得物品的放射光和稀有度颜色；标靶、箭飞来钉上颤动、几个预设的方向；地图路线的虚线逐划画出、红叉、几个停靠位置；书页逐字写出、署名、“下一页”按钮。

**要人看一眼的**：032 的箭——26.1.2 的箭贴图（32 × 32）两头形状差不多，哪一头是箭头是按像素粗看的，截图里插在靶上露出来的那一截中间有一簇白色像素，像不像游戏里的箭没把握。

## 7. 检查

每个模板交付时跑过（不加锁）：`tsc -p packages/templates/<名字>/tsconfig.json --noEmit`、`eslint <模板目录和测试文件> --max-warnings 0`、`vitest run tests/unit/T-TPL-C<编号>.<名字>.test.ts`、`pnpm templates:build`、`tests/unit/T-DEV-3.template-api.test.ts`。

交回前：merge `integrate/next`（`63cdd4f`，含第 7 批 checklist、counter、key-hint、kinetic-title 的 checkJs 修正，这几个是本批发现、报给主控的）之后，`pnpm templates:build`，再跑 `template-dev.test.ts`（打包后 checkJs，72 个内置模板全过）、`T-DEV-3`、`T-TPL-LIB.item-` 和这一批 11 个模板的单元测试：14 个文件 96 条全过；这一批改动路径的 `eslint --max-warnings 0` 通过；整仓 `pnpm typecheck`（heavy 锁）在 merge 之前通过；`pnpm build`（heavy 锁，评审工具要用）通过。没跑 `pnpm test` 全量和 `pnpm lint` 整仓。

## 8. 没验证的

- 画面只看过 26.1.2 和没有素材两种情况的 16:9；9:16、1:1 和其他游戏版本（1.21.1、1.20.1）没截图，旧版本的贴图路径（地图标记的旧图集格序号、信标光柱的旧路径等）凭记忆。
- 引擎测试 T-TPL-3、4 没在本机跑（T-TPL-5 只在生成基准图时跑过），以 GitHub Actions 为准。
- 没有在剪辑软件里看过导出结果。
