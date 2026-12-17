# 内置模板共用的源码

这里不是模板（没有 `manifest.json`，`pnpm templates:build` 跳过 `_` 开头的目录）。内置模板用相对路径导入这里的文件：

```ts
import { transitionWindows } from '../../_lib/src/timing';
```

esbuild 把用到的函数打进那个模板的单文件产物，产物里仍然没有任何 import（`docs/04-templates.md` 4.9）。

规矩：

- 只放至少两个模板确实用得上的东西，不预先堆。
- 和模板一样，只能从 `@allay/template-sdk` 做类型导入；`THREE` 只从调用方传进来的 `ctx` 里拿（`ctx.THREE`）。
- 不读真实时间、不用 `Math.random`、不留跨帧状态（硬性规则 2）。除了 `gui-kit` 里建场景对象的几个函数（`createGui`、`quads`、`richText`：在 `setup` 里用，`update(t)` 里只按 `t` 改它们给的句柄），都是纯函数。
- 改这里会改变所有用到它的模板的产物。改之前想清楚要不要重新生成那些模板的基准图。
- 每个函数在 `tests/unit/T-TPL-LIB.template-lib.test.ts`（第 2 批的 `ui-*` 在 `T-TPL-LIB.ui-.test.ts`）里有测试。

| 文件 | 内容 |
|---|---|
| `src/timing.ts` | 时间余量：转场和叠加层各阶段的起止时刻、阶段进度（`docs/template-authoring.md` 第 5 节） |
| `src/gui.ts` | 界面像素布局：界面像素和设计单位之间的换算、九个停靠位置 |
| `src/recipe-grid.ts` | `recipePiece(ctx, gui, key, x, y, size, count, digitSize, view)` 创建物品和数量角标。末参数默认 `'gui'`，悬浮物品传 `'model'`。世界中放置的方块另用方块或结构接口。 |
| `src/capitals.ts` | `capital` 绘制罗马大写、数字 1 和 2、句点和空格。`romanLine` 按 1.55 单位字距合成一个网格，可整行调透明度。遇到未覆盖字符返回 `null`，由模板交给宿主字体。调用方用 `dispose()` 释放单字或整行。测试见 `tests/unit/T-TPL-LIB.drawing.test.ts` |
| `src/island.ts` | 按分段海岸、树林和屋顶位置生成 522×335 的 sRGB 海岛图。调用方负责释放贴图。测试同上 |
| `src/flat-paper.ts` | 按四边缺口绘制无外投影的地图纸。`uPan.y` 移动整张纸，`uNorth` 只改变图内纵向取景，默认值为 0。优先使用资源栈的自选图，空槽或缺图时才生成地形。`dispose()` 释放自建地形、边缘贴图和纸面，资源栈保留自选图。测试同上 |
| `src/particles.ts` | 闭式粒子：按出生时刻和寿命算年龄，带重力和阻力的位移 |
| `src/gui-kit.ts` | 界面类模板的小工具：参数读取、按“新路径 → 旧路径”试可选贴图、界面坐标系里摆对象和文字、成批的矩形（纯色或贴图的一块，一次绘制）、带 § 或 & 格式码的一行多色文字（`docs/templates/batch-1.md`） |
| `src/fade.ts` | 整体淡入淡出：进入阶段从 0 升到 1、退出阶段降回 0 的不透明度 |
| `src/bar.ts` | 进度条：进度贴图按像素裁切时露出几个像素（两种取整）、界面宽度放不下一条栏时整体缩小 |
| `src/cues.ts` | 音效：同一种声音最多 12 个 cue，多了按时刻均匀抽样 |
| `src/ui-piece.ts` | 界面元素的贴图来源：按“1.20.2 起的单张精灵 → 旧图集里的一块 → 纯色”取，成批画多份、可裁切（第 2 批，`docs/templates/batch-2.md`） |
| `src/ui-button.ts` | 原版按钮：普通、悬停、不可用三种状态，九宫格精灵 / 旧图集 `gui/widgets` 两半拼接 / 纯色，文字居中带阴影 |
| `src/ui-screen.ts` | 整屏的底：竖直渐变的蒙层（游戏的 ARGB 整数直接换算）、平铺的背景贴图（可滚动）、暗角 |
| `src/ui-container.ts` | 容器界面：176 × 166 的面板（缺贴图画纯色面板和格子）、格子里的物品（可选句柄、物品格子的画法）、数量、悬停高亮 |
| `src/ui-panorama.ts` | 主菜单的全景图：六张面贴图拼成的立方体，透视 85°、俯 10°，按角度转 |
| `src/shader-kit.ts` | 全屏着色器模板（`docs/templates/batch-4.md`）：铺满舞台的着色器四边形；公用的 GLSL（整数散列、值噪声、预乘合成、带动画的贴图按当前帧平铺、手动双线性取样）；参数颜色和输出像素的换算；按帧对齐的步进；按“新路径 → 旧路径”试可选贴图。测试在 `tests/unit/T-TPL-LIB.shader.test.ts` |
| `src/shader-particles.ts` | 在顶点着色器里按闭式算位置的一批粒子（一次绘制）；把每个粒子的出生和寿命收进时间窗（`fitLife`）。测试同上 |
| `src/particle-sprites.ts` | 带贴图的闭式粒子（第 5 批，`docs/templates/batch-5.md`）：原版粒子图（`particle/*`，一张张单独的小图）每张一个批次，顶点着色器里按模板写的闭式运动算位置、大小、帧号；缺图画纯色的形状；加法混合的贴图按亮度当覆盖率；声音位置的换算。测试在 `tests/unit/T-TPL-LIB.particle-.test.ts` |
| `src/shader-hash.ts` | `shader-kit.ts` 里整数散列、值噪声、分形噪声的 JS 版（散列逐位相同）：格子上的噪声、每一步的种子在 setup、update 里算好放进贴图或 uniform，着色器不用每个像素再算（核显上省下几毫秒）。测试同上 |
| `src/item-map.ts` | 地图（第 6 批，`docs/templates/batch-6.md`）：手持地图的纸面（`map_background` 铺 142 × 142、内容区 128、缺贴图画纯色、可垫不透明的底）；标记按“1.20.5 起的单张 `map/decorations/*` → 旧图集 `map/map_icons` 的一格 → 纯色”取；朝向对齐 22.5°。测试在 `tests/unit/T-TPL-LIB.item-.test.ts` |
| `src/item-book.ts` | 书（第 6 批）：`gui/book` 的书页（192 × 192，不透明部分、皮面以内的纸）、阅读界面的正文和页码位置（BookViewScreen）、没有素材时的颜色、按画面宽高比 cover 裁贴图坐标。测试同上 |
| `src/channel-blocks.ts` | 频道包装的方块件（第 8 批，`docs/templates/batch-8.md`）：几种方块各一组实例、缺了画纯色立方体（不记警告）；矩形一圈的格子、四种搭建顺序、错开的落位时刻、回弹的落位缩放。测试在 `tests/unit/T-TPL-LIB.channel-.test.ts` |
| `src/channel-image.ts` | 用户自己的图片（第 8 批）：可选地取图、量宽高比、整张放进框里的大小、铺满框时居中裁切的贴图坐标。测试同上 |
| `src/dungeons/layout.ts` | 地下城模板（`docs/template-catalog-dungeons.md` P-D3）：按 1920 × 1080 参考画面量的一块界面停靠在舞台的九个位置之一，放不下时等比缩小；整屏参考坐标换到舞台。测试在 `tests/unit/T-TPL-LIB.dungeons-.test.ts` |
| `src/dungeons/rarity.ts` | 地下城物品的稀有度表（普通、稀有、独特）和镀金的修饰，颜色凭记忆、待对照（2.3） |
| `src/dungeons/panel.ts` | 地下城界面的面板：内置层的自建九宫格贴图（线性过滤、可选）加可选的柔光，缺贴图时画纯色面板；D1 用到的面板贴图 ID |
| `src/dungeons/glow.ts` | 柔光的近似（P-D4）：径向光晕贴图和精灵、带透明度渐变的光柱（直通 alpha 下盖在亮素材上会发灰） |
| `src/dungeons/mask.ts` | 扇形、环形进度遮罩（P-D5，冷却从 12 点顺时针退去）；裁成圆形、圆角方形的图片（P-D10，cover 铺满） |
| `src/dungeons/camera.ts` | 地下城的俯视角（P-D8）：固定角度的正交相机和“世界里的一点 → 舞台坐标”，两者逐点一致；角度凭记忆 |
| `src/soft-texture.ts` | 程序生成的柔光贴图（圆角矩形外的高斯衰减），只存 alpha、由材质染色（C138 的辉光） |
| `src/ref-track.ts` | 照参考片逐帧量出的轨迹（ccleaf-234 的卡，`docs/ccleaf-234-plan.md`）：参考片帧号和这一次的时刻按三段互换、按帧号的关键帧折线、三段的默认时长。测试在 `tests/unit/T-TPL-C128.polished-facet.test.ts` |
| `src/split-item.ts` | `itemMap` 只借出单层且无染色的二维物品栏贴图，供裂纹、碎片和光效使用，不能释放或用来重建游戏模型。返回 `null` 时保留 `handle.single()` 的完整对象。`splitItem` 在这种情况下不分割。 |
| `src/item-track.ts` | 照轨迹摆一件有厚度的物品：位置、缩放、偏离竖直的角度、绕长轴转成侧面，右下带染黑的投影，可选沿长轴扫过、只亮在物品自己像素上的高光（setup 里建，update 里按 t 改姿态）。C119、C128、C181、C317 用；画面由它们的引擎测试覆盖 |
| `src/iso-structure.ts` | 固定的正交等轴镜头看一座结构（C101 的做法抽出来）：按方位角、俯视角定镜头，按看得见的方块算投影包围盒、以包围盒中心缩放，屏幕偏移换成世界坐标，让平面对象正对镜头；没有结构时退回画一件物品。C207 用；画面由它的引擎测试覆盖 |
