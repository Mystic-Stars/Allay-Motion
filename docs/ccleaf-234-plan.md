# ccleaf-234 分批计划（2026-12-08）

任务包 `D:\GitHub\ccleaf-234-tasks\`（仓库外）里的 234 张卡 C101–C334，按**共用的 `_lib` 和技术**重新分成 22 批（P01–P22），每批 8–12 张。原包的 B01–B12 是按题材分的，这里按“做起来共用什么”分，原批号在每张卡的表里保留。

已完成：C138、C156 两张样板（单列在最后的“已完成”里）；C101 本次用结构功能重做，在 P01 里算作已交付。

## 1. 每批怎么做、怎么验收

- **只对着参考片一比一还原**（用户 2026-11-30 起的要求）。任务卡的分镜、参数表只作参考，冲突时以参考片为准；参考片里对方的品牌标志（ccLeaf 字样、叶子水印、自家图标）不搬。
- **对方自制的贴图换成原版物品**（主控 2026-12-08 定）：参考片里的物品、方块是 ccLeaf 自己画的（红白剑、紫色弓、配色图腾……）时，换成最接近的原版物品，动作、节奏、构图照参考片；颜色差别大的可以用“贴图亮度 × 取样颜色”的方式染（C183）。在卡的说明“没做的”里写一句，不用再逐张问。
- **按帧号量，不按秒数截**：参考 MP4 用 `ffmpeg -ss` 取帧会偏 0.1–0.2 s。量法统一用 `select='eq(n,N)'`，以及和第 0 帧做差求包围盒（`scratchpad` 里的 `bbox.py` 那种做法，脚本放仓库外）。量出的曲线直接写成关键帧折线，三段（进入、停留、退出）各自按比例换算，停留拉长时一起伸缩（C101、C138、C156 的 `layout.ts` 是样板）。
- **验收 = 和参考片逐帧对照**：评审截图工具 `pnpm review:templates --game … --version 26.1.2 --lang en --at <参考片的关键帧时刻>`，和参考片同帧号的帧并排（`cmp.ps1` 那种做法，合成到深色底上，因为评审图是直通 alpha），时刻、位置、大小、颜色逐项对上。另外照旧过 `T-TPL-3/4/5`（三画幅、确定性、基准图）和各卡的 `T-TPL-Cnnn-*` 单元测试。导出没在剪辑软件里看过的，不说“已验证”。
- **机器负载**（主控的长期许可）：每批 `pnpm build` 一次（`hub-run.mjs heavy`），一个 ≤ 15 分钟的 `gpu` 窗口（评审截图 + `templates:baselines` + `test:engine:templates` 限本批），开窗口前确认构建是新的；超出先问主控。
- **字体**：游戏字体 Mojangles 运行时从资源栈取。参考片里 ccLeaf 界面常用的 Minecraft Five 不能入库（`docs/decisions.md`“参考片的字体”），对拍时用 `--font` 导入仓库外的文件；模板默认用游戏字体，字体参数可选用户导入的字体。
- **提交**：一张卡一个提交（模板、文档、专测、基线在一起），简体中文 Conventional Commits。

## 2. 顺序与依赖

| 阶段 | 批次 | 依赖 | 说明 |
|---|---|---|---|
| 一（现在就能开） | P01、P02、P03、P04、P05、P06、P07 | 只用现有公开接口和 `_lib` | 物品弹出、多物运动、碎片、计数、普通排字、原版控件、物品格。可以同时开 3–4 个会话（每批 build 一次、gpu 窗口错开） |
| 二 | P08、P09、P10、P11、P12、P13、P14、P15、P16 | P07 的格子件、P02 的多物轨迹抽进 `_lib` 后更省事，但不是硬依赖 | 工作台和加工界面、物品展示与属性卡、通知与目标、纸面和图片、转场 |
| 二（续） | P18 | `ctx.text.rasterize` 已公开（逐格的字形位图），立体字按像素挤出就能做 | 只有想要矢量字体的轮廓挤出时才要 F2 |
| 三（要先补接口） | P17 → 前端 F1；P19、P20 → F3（structures 会话做）+ 后端 K1；P21、P22；用到视频的卡 → K3；要生物的卡（C117 潜影盒、C175、C222 等）→ F5；和风卡 → 程序纹样 | 见第 3 节 | 局部裁切的字效、人物与皮肤、队伍与地图、视频框、生物、和风 |

批内建议先做每批的第一张（表里第一行）当样板，再铺开同类。

## 3. 需要先补的能力

### 3.1 前端（引擎 / 模板接口 / 渲染进程，我们这边做）

| 编号 | 能力 | 谁要 | 说明 |
|---|---|---|---|
| F1 | 局部裁切：文字、精灵、方块按矩形或任意形状遮罩（模板接口，模板 Worker 里用模板缓冲或着色器裁切） | P17 全部、P04 的 C286、P05 部分 | 包里标“先验局部裁切”的 10 张。不能偷读内部字体位图 |
| F2 | 矢量字形轮廓（可选）：用户导入的矢量字体按轮廓挤出 | P18 想用矢量字体时 | 包里标“先验公开字形能力”的 9 张。`ctx.text.rasterize`（逐格的字形位图）已经公开，游戏字体这种像素字直接按格挤出就行，大部分卡不需要 F2 |
| F3 | **由 structures 会话做**（生存背包也要用，做好后并入 `integrate/next`，本计划不做）。玩家模型：`ctx.resources.player(skin, { slim, pose })` 返回按皮肤贴图布局（64 × 64 / 64 × 32，外层）拼的分部件模型，可摆姿势、可手持物品（手持方块已在 `integrate/next` 的 D2 里有） | P19、P20、P21 部分 | 包里标“先验角色部件/皮肤”的 18 张。几何是公开的皮肤布局，自己写，不抄游戏代码；默认皮肤运行时从 jar 取 |
| F4 | 物品模型网格器：物品也走运行时的模型 JSON（`items/*.json`、`models/item/*.json`），覆盖方块目录、物品目录里没有的物品（各种武器、附魔书、陶片……） | P06、P08–P12 大量卡 | 结构功能的方块模型网格器已经有，物品是同一套延伸。不做的话这些卡只能用目录里的 40 来个物品 |
| F5 | 实体（生物）模型：所有生物的几何自己手写（参考公开的贴图布局），贴图运行时从用户的游戏取；潜影盒、箱子这类实体渲染的方块也算 | C117、C175、C222 等 | 用户 2026-12-08 决定做。大工作量，以后单独开会话 |

### 3.2 后端（主进程、IPC、解析器、导出——交 Codex，我们不写）

顺序：K1、K2（已交，工作树 `codex/ccleaf-backend`）→ K3 → K4 的拼装算法。

| 编号 | 能力 | 谁要 | 说明 |
|---|---|---|---|
| K1 | 皮肤库：导入皮肤 PNG（校验 64 × 64 / 64 × 32、像素格式），按哈希存在 `userData/skins/`，IPC 列表、读取、删除；新参数类型 `skin` 的值格式和工程文件里的处理（同导入字体） | P19、P20 | 不联网：不按玩家名下载皮肤（硬性规则 10） |
| K2 | 物品模型的资源读取：主进程从资源栈批量读 `items/*.json`、`models/item/**`（结构功能的 `resources.readMany` 已有，可能只要放宽可读的路径白名单） | F4 | 和结构的方块模型同一条路 |
| K3 | **做（用户 2026-12-08）**：视频作为图片来源。主进程用 FFmpeg 解码出帧序列（排在 K1、K2 之后）；模板一侧的接入以后由前端做 | P14、P15 的 C243、C264 等 | 接入之前这些卡先只接图片 |
| K4 | **两样都做（用户 2026-12-08）**：默认仍用空房间（C101 现在是 `chamber_4`），用户可以导入整间房；另做原版结构按模板池拼装，按种子确定、可复现，拼装算法属于后端 | C101 和其他要整间原版建筑的卡 | `docs/structures.md` 1.1：原版能直接拿到的是零件 |

### 3.3 需要新素材或范围决定的事（要用户或主控定）

1. **K3 视频来源、K4 jigsaw 拼装**：都做（用户 2026-12-08，见上）。
2. **实体（生物）模型：自己手写几何，所有生物都要有（用户 2026-12-08）**。参考公开的贴图布局自己写几何数据，贴图运行时从用户的游戏取。编号 **F5**（前端，大工作量，以后单独开会话）。用到的卡：C117（潜影盒）、C175、C222 等，排在 F5 之后。
3. **Minecraft Five 等官网字体**：不能入库，已定为用户自己导入。很多卡的界面字都是它，默认画面会和参考片差在字形上，要用户知道。
4. **和风 / 武士主题（C127、C269、C292、C298–C305）**：纹样程序生成（青海波、麻叶这类几何纹），书法字由用户导入（用户 2026-12-08）。
5. **对方品牌、Valorant / Roblox 字样（C297、C319、C329）**：参考片里的第三方游戏名和标志不搬，只做动作和版式。
6. **参考片只有缩略片的 C209**：节奏只能按缩略片量，精度低，要人看。

## 4. 各批说明

| 批 | 主题 | 主要复用 | 前置 | 注意 |
|---|---|---|---|---|
| P01 | 单个物品 / 方块的弹出、旋转、闪光 | `item()` 的 `view:'gui'`、C101 的关键帧折线做法 | 无 | C101 已完成；C181、C128 的“闪光”用 `shader-kit` |
| P02 | 多件物品的排队、环绕、掉落、汇流 | `particles`、`cues` | 无 | 抽一个“多物轨迹”到 `_lib`（闭式轨迹 + 错开的出场时刻） |
| P03 | 物品碎裂、拆半、凿出、换物 | `block-debris`、`shader-kit`、`particle-sprites` | 无 | 碎片的分片做成 `_lib` 的公共件（P15 的 C297、C314 碎图也用） |
| P04 | 计数器、进度条、日历 | C138 的读数做法、`bar`、`gui-kit` | C286 需 F1（可放最后） | 先抽“按帧取整的读数 + 字形槽位”到 `_lib` |
| P05 | 普通排字的字幕和标签 | `gui-kit` 的富文本、`ui-*` | 无 | 字体按 3.3 第 3 条 |
| P06 | 原版控件：按钮、滑块、开关、邀请、聊天 | `ui-button`、`ui-screen`、`ui-container` | 无 | C235 账号切换要玩家头像：先用物品图标代替，F3 好了再换 |
| P07 | 物品格、快捷栏、进度、状态图标 | `ui-container`、`ui-piece` | 无 | 抽“格子阵列 + 依次填入”的公共件，P08–P12 复用 |
| P08 | 合成表、配方 | P07 的格子件 | F4 更好（武器类物品） | |
| P09 | 工作台类界面：附魔台、铁砧、锻造台、熔炉、交易 | `ui-container`、P07 | F4 更好 | |
| P10–P12 | 物品展示与属性卡 | `item-book`、`shader-kit`、P07 | F4；C175 要生物模型（3.3 第 2 条）；C190 用结构功能 | 36 张，按卡的版式再细分三批 |
| P13 | 发现、目标、通知、任务 | `gui-kit`、`item-book` | C177、C282 的人物头像先用图片代替 | |
| P14、P15 | 纸面、卷轴、相片、图片展框 | `channel-image`、`item-map` | C243、C264 看 K3 | “缺图回退”按 02-contract：没选图时画纯色占位 |
| P16 | 全遮盖转场 | C156 的着色器底幕、`shader-kit` | C157、C263 接图片 | 先拿三画幅的全帧 alpha |
| P17 | 渐变、错位、断讯字效 | F1 | F1 | |
| P18 | 立体字、裂字、弹字 | `ctx.text.rasterize`、`block-box` | 无（矢量字体轮廓要 F2） | |
| P19、P20 | 玩家、队伍展示、手持物品、装备 | F3（structures 会话做）、K1 | F3、K1 | 缺皮肤时用默认皮肤 |
| P21 | 加入队伍、题屏、开场 | `ui-*`、`shader-kit` | 部分要 F3 | |
| P22 | 地图与行程 | `item-map` | 无 | 地图坐标和标签避让 |

## 5. 各批卡号
missing []
total 234

### P01（11）

| 卡 | 原批 | 类别 | 参考片 | 名称 | 前置 |
|---|---|---|---|---|---|
| C101 | B01 | overlay | 141 1 Minecraft Item Pop Up | 掌心拾获 Pocket Find |  |
| C117 | B01 | overlay | 124 3d Minecraft Block | 棱角试块 Cornerstone Turn |  |
| C119 | B01 | overlay | 8 3D Minecraft Item Pop Up | 薄刃翻面 Edge On Token |  |
| C128 | B01 | overlay | 183 3D Shiny Minecraft Item | 抛光棱面 Polished Facet |  |
| C181 | B01 | overlay | 189 Floating Shiny Minecraft Item Pop Up | 悬点拾光 Hover Spark Token |  |
| C183 | B01 | overlay | 131 Full Item Pop Up | 整物放大窗 Specimen Loupe |  |
| C197 | B01 | overlay | 29 Item & Background Pop Up | 物品背光片 Halo Backplate |  |
| C199 | B01 | overlay | 159 Item Amount Pop Up | 数量角签 Quantity Tab |  |
| C206 | B01 | overlay | 113 Item Indicating Pop Up | 物件定位签 Locator Tab |  |
| C207 | B01 | overlay | 154 Item Name Pop Up | 物件挂牌 Inventory Nameplate |  |
| C317 | B01 | overlay | 156 Simple Minecraft Pop Up | 角落探签 Corner Peek |  |

### P02（12）

| 卡 | 原批 | 类别 | 参考片 | 名称 | 前置 |
|---|---|---|---|---|---|
| C102 | B01 | overlay | 142 2 Minecraft Item Pop Up | 并排出示 Paired Offer |  |
| C106 | B01 | overlay | 151 2x2 Minecraft Item Pop Up | 四角样品 Sample Quartet |  |
| C107 | B01 | overlay | 111 3 Item Pop Up | 三拍拾取 Three Beat Finds |  |
| C108 | B01 | overlay | 160 3 Moving Minecraft Items Pop Up | 三件环行 Orbital Trio |  |
| C132 | B01 | overlay | 161 5 Floating Minecraft Items Pop Up | 五点悬浮列 Five Lantern Drift |  |
| C208 | B01 | overlay | 36 Item Pile Pop Up | 拾物垒堆 Stacked Loot |  |
| C216 | B01 | overlay | 38 Items Falling | 掉落物阵雨 Loot Shower |  |
| C217 | B01 | overlay | 35 Items Line Pop Up | 一字陈列 Inspection Line |  |
| C218 | B01 | overlay | 34 Items Slide Up-Down | 对向升降 Opposed Elevators |  |
| C233 | B01 | overlay | 152 Merging Items Pop Up | 物品汇流 Confluence Token |  |
| C325 | B01 | overlay | 109 Surrounded Item Pop Up | 环围珍物 Satellite Offering |  |
| C334 | B01 | overlay | 158 Wavy Item Pop Up | 波列拾物 Ripple Parade |  |

### P03（8）

| 卡 | 原批 | 类别 | 参考片 | 名称 | 前置 |
|---|---|---|---|---|---|
| C103 | B01 | overlay | 221 2D Floating Shiny Minecraft Item Display | 纸片浮光 Foil Drift |  |
| C147 | B04 | overlay | 227 Breaking Minecraft Item Slot | 格框崩落 Fractured Socket |  |
| C200 | B01 | overlay | 40 Item Breaking in Half | 两半断件 Hinge Split |  |
| C203 | B01 | overlay | 153 Item Change Pop Up | 换物套筒 Swap Sleeve |  |
| C205 | B01 | overlay | 157 Item Equals Pop Up | 等价对照 Equivalence Pair |  |
| C250 | B01 | overlay | 39 Minecraft Item Breaking Like Glass | 棱片碎物 Prism Fragments |  |
| C253 | B01 | overlay | 637 Minecraft Item Pile & Text Pop-Up | 带签物堆 Labelled Cache |  |
| C279 | B01 | overlay | 507 Mining Minecraft Item | 凿块出物 Ore Chip Find |  |

### P04（12）

| 卡 | 原批 | 类别 | 参考片 | 名称 | 前置 |
|---|---|---|---|---|---|
| C137 | B03 | overlay | 341 Advanced Minecraft Counter | 进位滚轮 Carry Drum |  |
| C140 | B03 | overlay | 196 Bold Minecraft Calendar | 撕页大日历 Tear Off Date |  |
| C152 | B03 | overlay | 112 Counting Item Pop Up | 拾物累加 Stacking Tally |  |
| C198 | B03 | overlay | 308 Item & Fancy Counter Pop-up | 刻痕计数签 Notched Tally |  |
| C234 | B03 | overlay | 149 Minecraft 10 Day Calendar (Simple) | 十日打卡 Ten Day Strip |  |
| C237 | B03 | overlay | 27 Minecraft Banner With Counter | 旗边记数 Pennant Odometer |  |
| C239 | B03 | overlay | 148 Minecraft Calendar & Player Counter | 日历点名 Attendance Calendar |  |
| C261 | B03 | overlay | 197 Minecraft Kingdom Banner With Counter | 领地旗计分 Hall Standard Count |  |
| C266 | B03 | overlay | 663 Minecraft Money Crash Graph Counter | 库存跌幅图 Market Dip |  |
| C268 | B03 | overlay | 30 Minecraft Progress XP Bar | 经验越级条 Experience Threshold |  |
| C286 | B03 | overlay | 130 Pixelated Advanced Countdown | 点阵倒计时 Mosaic Countdown | 先验局部裁切 |
| C313 | B03 | overlay | 55 Simple Minecraft Counter | 素面计数 Plain Tick |  |

### P05（11）

| 卡 | 原批 | 类别 | 参考片 | 名称 | 前置 |
|---|---|---|---|---|---|
| C104 | B02 | overlay | 44 2D Wiggling Minecraft Text | 基线轻浪 Baseline Ripple |  |
| C136 | B02 | overlay | 146 Advanced Minecraft Book & Text | 翻页旁注 Margin Notebook |  |
| C143 | B02 | overlay | 177 Boxed Minecraft Text & Description | 框内短笺 Inset Note |  |
| C144 | B08 | overlay | 178 Boxed Minecraft Title Text & Arrow | 指向路牌 Callout Direction |  |
| C193 | B02 | overlay | 144 Hanging Minecraft Text On Backdrop | 双绳字板 Suspended Letterboard |  |
| C278 | B08 | overlay | 669 Minimal Minecraft Objective Overlay | 页边任务线 Margin Objective |  |
| C281 | B02 | overlay | 43 Nametag & Arrow | 指针名签 Tracking Tab |  |
| C315 | B02 | overlay | 164 Simple Minecraft Icon & Text | 图标短句 Glyph Companion |  |
| C316 | B08 | overlay | 137 Simple Minecraft Objective Text | 目标前缀 Objective Prefix |  |
| C322 | B02 | overlay | 204 Simple Text With Background | 实底字幕垫 Solid Subtitle Mat |  |
| C332 | B02 | overlay | 41 Vanilla Minecraft Text Overlay | 朴素游戏字幕 Plain Game Caption |  |

### P06（11）

| 卡 | 原批 | 类别 | 参考片 | 名称 | 前置 |
|---|---|---|---|---|---|
| C133 | B04 | overlay | 136 Advanced Difficulty Button | 难度二段确认 Difficulty Confirm |  |
| C158 | B04 | overlay | 135 Difficulty Button Highlighted | 难度焦点 Difficulty Focus |  |
| C189 | B04 | overlay | 346 Glitched Item Enchantment Pop-Up | 杂讯附能格 Signal Enchant |  |
| C235 | B04 | overlay | 306 Minecraft Account Switch Overlay | 身份交接窗 Profile Handoff | 先验本地图像缺失回退 |
| C238 | B04 | overlay | 425 Minecraft Button Slider | 档位滑钮 Detent Slider |  |
| C249 | B04 | overlay | 385 Minecraft Invite Notification | 邀请通知笺 Summons Slip |  |
| C275 | B04 | overlay | 139 Minecraft Toggle Button UI | 双态拨扣 Binary Latch |  |
| C290 | B04 | overlay | 105 Players Joining Chat | 入场聊天记录 Arrival Log |  |
| C293 | B04 | overlay | 125 Power Selector | 能力换档盘 Power Dial |  |
| C295 | B04 | overlay | 325 Quick Slot & Text Showcase | 快捷格释义 Quick Slot Tooltip |  |
| C323 | B04 | overlay | 344 Single Item & Enchantment Pop-Up | 单物附词 One Rune Pair |  |

### P07（11）

| 卡 | 原批 | 类别 | 参考片 | 名称 | 前置 |
|---|---|---|---|---|---|
| C148 | B03 | overlay | 127 Changing Images & Counter | 换图记次 Picture Tally | 先验本地图像缺失回退 |
| C163 | B03 | overlay | 115 Effect & Timer | 状态到期牌 Effect Expiry | 先验本地图像缺失回退 |
| C165 | B03 | overlay | 138 Elemental Progress | 元素里程槽 Element Milestones |  |
| C212 | B04 | overlay | 114 Item Slots | 留空物格 Vacant Sockets |  |
| C213 | B04 | overlay | 202 Item Slots (Enchanted GUI) | 附能格列 Charmed Sockets |  |
| C214 | B04 | overlay | 200 Item Slots (Filled GUI) | 满仓落格 Stockroom Fill |  |
| C215 | B04 | overlay | 198 Item Slots (Hotbar) | 随身九位栏 Belt Loadout |  |
| C236 | B04 | overlay | 203 Minecraft Advancement Slots | 里程碑陈列格 Milestone Shelves |  |
| C242 | B03 | overlay | 133 Minecraft Custom Progression Icon | 等级徽记 Evolving Crest |  |
| C251 | B06 | overlay | 54 Minecraft Item List (10 Slots) | 十格点货单 Ten Bin Inventory |  |
| C252 | B06 | overlay | 470 Minecraft Item List & Nametags (15 Slots) | 十五席分配簿 Quartermaster Register |  |

### P08（12）

| 卡 | 原批 | 类别 | 参考片 | 名称 | 前置 |
|---|---|---|---|---|---|
| C105 | B05 | overlay | 303 2x2 Full Screen Crafting | 随身四格工作台 Pocket Workbench |  |
| C130 | B05 | overlay | 199 3x3 Crafting Overlay | 九格描方 Nine Cell Tracing |  |
| C131 | B05 | overlay | 201 3x3 Legendary Weapon Recipe Overlay | 名器蓝图 Masterwork Blueprint |  |
| C153 | B05 | overlay | 21 Crafting GUI Pop Up | 侧抽合成台 Bench Drawer |  |
| C154 | B05 | overlay | 58 Crafting Recipe | 工艺连线图 Recipe Chalkline |  |
| C155 | B05 | overlay | 53 Crafting Recipe & Description | 带注工艺单 Annotated Formula |  |
| C173 | B05 | overlay | 292 Fancy Scrolling Overlay Crafting | 滚动配方册 Rolling Recipe Index |  |
| C224 | B05 | overlay | 104 Legendary Item & Recipe | 珍藏制法单 Relic Assembly Sheet |  |
| C227 | B05 | overlay | 171 Legendary Weapon Recipe | 工具分件配方 Blade Component Plan |  |
| C241 | B05 | overlay | 670 Minecraft Custom Crafting Table | 自定义工作台工单 Custom Bench Plan | 先验本地图像缺失回退 |
| C305 | B05 | overlay | 234 Samurai Weapon Stats & Recipe | 器物验造单 Makers Seal Plan |  |
| C328 | B05 | overlay | 420 Treasure Crafting Recipe Pop-up | 宝匣藏方 Cache Recipe |  |

### P09（11）

| 卡 | 原批 | 类别 | 参考片 | 名称 | 前置 |
|---|---|---|---|---|---|
| C115 | B05 | overlay | 207 3D Item Crafting | 环台装配 Assembly Orbit |  |
| C134 | B05 | overlay | 101 Advanced Enchanting | 书台三选 Enchanter Offers |  |
| C139 | B05 | overlay | 56 Anvil | 铁砧落印 Anvil Stamp |  |
| C184 | B05 | overlay | 347 Full Screen Anvil Repair | 全幅修复工位 Repair Bay |  |
| C185 | B05 | overlay | 116 Full Screen Enchanting GUI | 附能书房 Lectern Workroom |  |
| C186 | B05 | overlay | 348 Full Screen Smithing Table GUI | 升级装配工位 Forge Fitout |  |
| C187 | B05 | overlay | 57 Furnace Smelting | 炉火一周 Furnace Cycle |  |
| C210 | B05 | overlay | 60 Item Recipe & Stats | 工艺与测值对照 Bench Test Report |  |
| C310 | B05 | overlay | 320 Simple Enchanting GUI Overlay | 附能小票 Enchant Receipt |  |
| C331 | B05 | overlay | 37 Uncooked to Cooked Item | 由生到熟 Two State Skillet |  |
| C333 | B05 | overlay | 20 Villager GUI Trade Pop Up | 村庄交易票 Trade Ticket |  |

### P10（11）

| 卡 | 原批 | 类别 | 参考片 | 名称 | 前置 |
|---|---|---|---|---|---|
| C114 | B06 | overlay | 47 3D Item & Stats | 转台读数 Turntable Readout |  |
| C121 | B06 | overlay | 59 3D Minecraft Rotation Item Stats | 分面读盘 Indexed Turntable |  |
| C141 | B06 | overlay | 107 Book & Stats | 对页属性簿 Ledger Spread |  |
| C146 | B06 | overlay | 248 Breaking Crystal Stats | 裂晶读数 Geode Reading |  |
| C166 | B06 | overlay | 26 Elemental Stats Wheel | 元素罗盘 Affinity Compass |  |
| C169 | B06 | overlay | 181 Enchanted Item & Ability | 附能牵线 Ability Tether |  |
| C170 | B06 | overlay | 42 Enchanted Item Selector | 环选附物 Rune Selection Ring |  |
| C191 | B06 | overlay | 360 Gridded Item Stats | 方格属性表 Graph Paper Audit |  |
| C201 | B06 | overlay | 195 Item Card Selection Info | 选卡展开档案 Choice Dossier |  |
| C202 | B06 | overlay | 106 Item Cards Carousel | 检物转盘 Inspection Carousel |  |
| C204 | B06 | overlay | 225 Item Description Upgrade | 说明升级批注 Revision Ledger |  |

### P11（11）

| 卡 | 原批 | 类别 | 参考片 | 名称 | 前置 |
|---|---|---|---|---|---|
| C223 | B06 | overlay | 309 Legendary Item & Info Showcase | 珍藏展签 Relic Label |  |
| C226 | B06 | overlay | 238 Legendary Weapon Info & Abilities | 技法折页 Technique Folio |  |
| C228 | B06 | overlay | 172 Legendary Weapon Stats | 装备刻柱 Rating Pillars |  |
| C230 | B06 | overlay | 365 Magical Floating Item Stats | 浮星读数 Satellite Readings |  |
| C231 | B06 | overlay | 147 Magical Item & Stats | 符阵鉴定 Charm Seal |  |
| C254 | B06 | overlay | 143 Minecraft Item Reveal | 揭布见物 Veil Reveal |  |
| C255 | B06 | overlay | 52 Minecraft Item Selector & Stats | 切换读数台 Selector Meter Bank |  |
| C256 | B06 | overlay | 499 Minecraft Item Showcase & Floating Card Details | 浮签拆解 Orbiting Facts |  |
| C257 | B06 | overlay | 506 Minecraft Item Spotlight (Simple) | 单池照物 Single Pool Light |  |
| C258 | B06 | overlay | 103 Minecraft Item Spotlight Showcase | 双灯巡检台 Twin Light Inspection |  |
| C262 | B06 | overlay | 526 Minecraft Legendary Weapon Overlay | 名器轮廓签 Edge Legend |  |

### P12（12）

| 卡 | 原批 | 类别 | 参考片 | 名称 | 前置 |
|---|---|---|---|---|---|
| C112 | B06 | overlay | 184 3D Floating Minecraft Item & Text | 悬物题签 Suspended Caption |  |
| C150 | B06 | overlay | 323 Cinematic 4 Floating Item Showcase | 四台巡展 Four Station Pass |  |
| C175 | B06 | overlay | 379 Fantasy Boss Display | 守关者档案 Guardian Dossier | 先验本地图像缺失回退 |
| C190 | B06 | overlay | 246 Glitchy Structure Explainer | 建筑剖面注解 Survey Slices |  |
| C209 | B06 | overlay | 18 Item Pop Up & Description | 带说明的标本 Captioned Specimen |  |
| C273 | B06 | overlay | 122 Minecraft Simple Weapon Info | 装备口袋签 Pocket Tool Label |  |
| C274 | B06 | overlay | 48 Minecraft Tipple Item Showcase Overlay | 三样展弧 Three Sample Arc |  |
| C277 | B06 | overlay | 22 Minimal Minecraft Item Stats | 双行简测 Two Line Measure |  |
| C280 | B06 | overlay | 550 Mythical Minecraft Weapon Card Display | 遗物印记牌 Artifact Sigil Card |  |
| C287 | B06 | overlay | 459 Pixelated Minecraft Items Stats Showcase | 点阵属性带 Dotmatrix Stats |  |
| C294 | B06 | overlay | 307 Quad Item Aura Showcase | 四象光域 Four Aura Cross |  |
| C329 | B06 | overlay | 279 Triple Valorant Weapon Showcase | 三工具并展 Tool Triptych |  |

### P13（12）

| 卡 | 原批 | 类别 | 参考片 | 名称 | 前置 |
|---|---|---|---|---|---|
| C159 | B08 | overlay | 145 Discovery Overlay | 首次发现签 First Sighting |  |
| C167 | B08 | overlay | 110 Elimination Overlay | 赛程出局签 Round Exit Slip |  |
| C168 | B08 | overlay | 166 Enchanted Discovery Overlay | 符印发现 Rune Discovery |  |
| C177 | B08 | overlay | 404 Fantasy NPC Quest Overlay | 信使委托 Messenger Contract | 先验本地图像缺失回退 |
| C180 | B08 | overlay | 403 Floating Fantasy Banner Display | 委托进度旗 Quest Standard |  |
| C192 | B08 | overlay | 31 GUI Objective Pop up | 任务收件格 Quest Inbox |  |
| C194 | B08 | overlay | 168 Hanging Rules | 路规挂牌 Trail Code |  |
| C222 | B08 | overlay | 337 Killing Mob Pop-Up | 遭遇记分牌 Encounter Mark |  |
| C225 | B08 | overlay | 240 Legendary Objective Overlay | 主线委任 Keystone Commission |  |
| C282 | B08 | overlay | 175 NPC Quest Details | 委托人案页 Keeper Briefing | 先验本地图像缺失回退 |
| C283 | B08 | overlay | 49 Objective Complete | 完成回执 Completion Stamp |  |
| C300 | B03 | overlay | 219 Samurai Event Calendar | 庆典日程签 Festival Agenda |  |

### P14（10）

| 卡 | 原批 | 类别 | 参考片 | 名称 | 前置 |
|---|---|---|---|---|---|
| C179 | B07 | overlay | 222 Floating Banner With Image | 悬挂图旗 Picture Pennant | 先验本地图像缺失回退 |
| C196 | B07 | overlay | 165 Image Cards Info | 图注索引 Captioned Contact Sheet | 先验本地图像缺失回退 |
| C243 | B07 | overlay | 633 Minecraft Documentary Media Frame | 纪实资料框 Archive Evidence | 先验本地图像缺失回退 |
| C264 | B07 | overlay | 636 Minecraft Midnight Media Showcase | 夜航影窗 Night Slide | 先验本地图像缺失回退 |
| C270 | B07 | overlay | 634 Minecraft Scattered Photo Card Showcase | 桌面照片归叠 Desk Photo Sort | 先验本地图像缺失回退 |
| C271 | B08 | overlay | 50 Minecraft Scroll Objective | 卷轴委任书 Commission Scroll |  |
| C284 | B07 | overlay | 108 Paper Rollout | 展纸留白 Blank Survey Sheet |  |
| C285 | B08 | overlay | 126 Paper Rollout Objective | 下展目标纸 Rolling Checklist |  |
| C306 | B07 | overlay | 118 Scroll & Items | 装箱卷单 Packing Scroll |  |
| C307 | B07 | overlay | 349 Scroll Image Showcase | 图鉴卷页 Illustrated Scroll | 先验本地图像缺失回退 |

### P15（10）

| 卡 | 原批 | 类别 | 参考片 | 名称 | 前置 |
|---|---|---|---|---|---|
| C120 | B07 | overlay | 481 3D Minecraft POV Image & Text | 观察窗手记 Visor Fieldnote | 先验本地图像缺失回退 |
| C188 | B07 | overlay | 280 Gaming Character Card Overlay | 旅人证件 Traveller Passport | 先验本地图像缺失回退 |
| C260 | B07 | overlay | 649 Minecraft Japanese Membership Tier Card | 席级凭牌 Patron Tier | 先验本地图像缺失回退 |
| C265 | B11 | title | 593 Minecraft Minimalistic Image Display | 留白画页 Margin Slide | 先验本地图像缺失回退 |
| C297 | B07 | overlay | 367 Roblox Breaking Image | 方片拆图 Tile Picture Break | 先验本地图像缺失回退 |
| C311 | B07 | overlay | 339 Simple Image Slide-Down | 下落挂画 Descending Blind | 先验本地图像缺失回退 |
| C312 | B07 | overlay | 326 Simple Image Slide-Up | 升台亮相 Rising Easel | 先验本地图像缺失回退 |
| C314 | B07 | overlay | 298 Simple Minecraft Exploding Image | 散点照片 Picture Burst | 先验本地图像缺失回退 |
| C318 | B07 | overlay | 155 Simple Minecraft POV Image & Text | 取景速记 Viewfinder Note | 先验本地图像缺失回退 |
| C319 | B07 | overlay | 313 Simple Rotated Roblox Pop-Up | 斜插地图牌 Tilted Map Tile | 先验本地图像缺失回退 |

### P16（11）

| 卡 | 原批 | 类别 | 参考片 | 名称 | 前置 |
|---|---|---|---|---|---|
| C151 | B12 | transition | 301 Clicking Minecraft Buttons | 按键合幕 Button Shutter |  |
| C157 | B12 | transition | 121 Custom Backdrop | 布景换幕 Swatch Backcloth | 先验本地图像缺失回退 |
| C172 | B12 | transition | 129 Falling Minecraft Item | 坠物压幕 Dropweight Curtain |  |
| C178 | B12 | transition | 244 Firework Explosion | 烟花绽幕 Skyburst Veil |  |
| C211 | B12 | transition | 283 Item Sideways Transition | 物件领幕 Sidecar Wipe |  |
| C219 | B12 | transition | 51 Joining Minecraft Multiplayer Server | 大厅状态幕 Lobby Status Curtain |  |
| C229 | B12 | transition | 28 Line Item Transition | 列阵传送幕 Conveyor Sweep |  |
| C263 | B12 | transition | 343 Minecraft Map Image Display | 图页换镜 Atlas Leaf Wipe | 先验本地图像缺失回退 |
| C296 | B12 | transition | 243 Quick TNT Explosion | 方爆跳切 Voxel Pop Cut |  |
| C320 | B12 | transition | 282 Simple Sideways Block Transition | 方砖侧推 Single Block Slider |  |
| C327 | B12 | transition | 188 Tinted Background | 染色满幕 Tint Wash Cut |  |

### P17（10）

| 卡 | 原批 | 类别 | 参考片 | 名称 | 前置 |
|---|---|---|---|---|---|
| C160 | B02 | overlay | 45 Distorted Minecraft Text | 错带字幕 Shear Band Type | 先验局部裁切 |
| C161 | B02 | overlay | 284 Double Colored Pixelated Text | 双色嵌字 Two Tone Inlay | 先验局部裁切 |
| C162 | B02 | overlay | 46 Easy Minecraft Gradient Text With Background | 渐染底签 Painted Caption Strip | 先验局部裁切 |
| C195 | B02 | overlay | 179 Horror Text Overlay | 暗处低语 Low Light Whisper | 先验局部裁切 |
| C244 | B11 | title | 327 Minecraft Glitch Intro Caption | 失真开场题 Signal Opening | 先验局部裁切 |
| C245 | B02 | overlay | 333 Minecraft Glitch Subtitle Caption | 断讯脚注 Signal Footnote | 先验局部裁切 |
| C246 | B02 | overlay | 517 Minecraft Gradient Subtitle Caption Transition | 渐色换句 Chromatic Handoff | 先验局部裁切 |
| C247 | B02 | overlay | 23 Minecraft Gradient Text Pop Up | 渐墨跳字 Ink Rise | 先验局部裁切 |
| C248 | B08 | overlay | 190 Minecraft Highlighted Text & Outlined Box | 框选关键词 Bracket Emphasis | 先验局部裁切 |
| C326 | B08 | overlay | 241 Tilted Discovery Text | 斜角发现签 Angled Sighting |  |

### P18（9）

| 卡 | 原批 | 类别 | 参考片 | 名称 | 前置 |
|---|---|---|---|---|---|
| C109 | B02 | title | 277 3D Advanced Minecraft Title Text | 阶面题牌 Stepped Marquee | 先验公开字形能力 |
| C110 | B02 | title | 169 3D Cracked Minecraft Title Text | 裂隙铸字 Faultline Letters | 先验公开字形能力 |
| C118 | B02 | title | 388 3D Minecraft Bouncing Bold Text | 字块弹簧 Type On Springs | 先验公开字形能力 |
| C122 | B02 | title | 226 3D Minecraft Text | 侧铸浮字 Cast Word Shadow | 先验公开字形能力 |
| C127 | B02 | title | 224 3D Samurai Title & Description | 漆木双行铭文 Lacquer Inscription | 先验公开字形能力 |
| C129 | B11 | title | 239 3D SMP Title Text | 聚落门楣 Settlement Sign | 先验公开字形能力 |
| C142 | B11 | title | 575 Bouncy 3D Minecraft Title Display | 翻板字台 Hinged Letterstage | 先验公开字形能力 |
| C145 | B11 | title | 573 Branded Minecraft 3D SMP Title Display | 公会铸牌 Guild Foundry | 先验公开字形能力 |
| C309 | B02 | title | 291 Simple Bold 3D Minecraft Text | 厚体字坯 Blockletter Slab | 先验公开字形能力 |

### P19（10）

| 卡 | 原批 | 类别 | 参考片 | 名称 | 前置 |
|---|---|---|---|---|---|
| C111 | B09 | title | 245 3D Display SMP Winners | 领奖台点名 Podium Rollcall | 先验角色部件/皮肤 |
| C113 | B09 | title | 304 3D Huge Team Showcase | 看台群像 Grandstand Roster | 先验角色部件/皮肤 |
| C116 | B09 | overlay | 100 3D Joining Team | 空席迎新 Empty Seat Arrival | 先验角色部件/皮肤 |
| C123 | B09 | overlay | 19 3D Player & Item | 手持检视 Handheld Inspection | 先验角色部件/皮肤 |
| C124 | B09 | overlay | 174 3D Player & Item Showcase | 人像与展品双台 Inventory Portrait | 先验角色部件/皮肤 |
| C125 | B09 | overlay | 173 3D Player Abilities | 角色技能插槽 Skill Sockets | 先验角色部件/皮肤 |
| C126 | B09 | overlay | 247 3D Player Elimination | 退场留席 Empty Podium | 先验角色部件/皮肤 |
| C149 | B09 | title | 400 Cinematic 3D Minecraft Player Attack | 竞技挥击定格 Arena Swing | 先验角色部件/皮肤 |
| C176 | B09 | title | 414 Fantasy Minecraft Team Showcase | 持旗小队 Standard Bearing Party | 先验角色部件/皮肤 |
| C259 | B09 | title | 646 Minecraft Japanese Character Showcase Screen | 屏风人物志 Folding Screen Portrait | 先验角色部件/皮肤 |

### P20（10）

| 卡 | 原批 | 类别 | 参考片 | 名称 | 前置 |
|---|---|---|---|---|---|
| C164 | B09 | overlay | 119 Elemental Player & Stats | 亲和属性像 Affinity Portrait | 先验本地图像缺失回退 |
| C267 | B09 | overlay | 635 Minecraft Player Armor Overlay Display | 护具试穿台 Armor Fit Check | 先验角色部件/皮肤 |
| C269 | B11 | title | 220 Minecraft Samurai Chapter Screen | 行旅章节屏 Courier Chapter | 先验角色部件/皮肤 |
| C288 | B09 | overlay | 324 Pixelated Player Introduction Overlay | 拼片人物登场 Tile Built Portrait | 先验本地图像缺失回退 |
| C289 | B09 | title | 150 Player Introduction | 人物报到 Rollcall Portrait | 先验角色部件/皮肤 |
| C298 | B09 | overlay | 235 Samurai 3D Player & Item | 行者检物 Wayfarer Inspection | 先验角色部件/皮肤 |
| C299 | B09 | title | 216 Samurai 3D Team Showcase | 列阵行列 Procession Roster | 先验角色部件/皮肤 |
| C302 | B09 | overlay | 217 Samurai Minecraft Player Inventory | 旅人装备铺 Traveller Kit | 先验角色部件/皮肤 |
| C303 | B09 | title | 236 Samurai Player Introduction & Stats | 路亭人物牌 Roadside Profile | 先验角色部件/皮肤 |
| C304 | B09 | overlay | 223 Samurai Player Talking | 旅人发言镜 Speaker Take | 先验角色部件/皮肤 |

### P21（9）

| 卡 | 原批 | 类别 | 参考片 | 名称 | 前置 |
|---|---|---|---|---|---|
| C135 | B09 | overlay | 140 Advanced Joining Team | 换队登记 Roster Transfer |  |
| C171 | B09 | overlay | 170 Exclusive Joining Team | 预留席入队 Reserved Invitation | 先验本地图像缺失回退 |
| C174 | B11 | title | 598 Fantasy Angel Wings Title Screen | 羽门题屏 Feather Gate |  |
| C220 | B09 | overlay | 206 Joining Team Enchanted Overlay | 誓环入队 Oath Ring |  |
| C221 | B09 | overlay | 205 Joining Team GUI Overlay | 入队登记窗 Roster Application |  |
| C308 | B09 | overlay | 117 Scrolling Joining Team | 滚动招募榜 Rolling Muster |  |
| C321 | B09 | overlay | 102 Simple Sideways Joining Team | 侧栏添名 Side Entry Roster |  |
| C324 | B09 | overlay | 134 Space Themed Joining Team | 星图入队 Constellation Recruit |  |
| C330 | B11 | title | 664 Twitch Charity Stream Intro | 公益活动开场 Community Drive |  |

### 已完成（2）

| 卡 | 原批 | 类别 | 参考片 | 名称 | 前置 |
|---|---|---|---|---|---|
| C138 | B03 | overlay | 424 Advanced Seven Digit Minecraft Counter | 七位锁存屏 Seven Place Lock |  |
| C156 | B12 | transition | 287 Crystalized Joining Minecraft Server | 晶门接入 Crystal Lobby |  |

### P22（8）

| 卡 | 原批 | 类别 | 参考片 | 名称 | 前置 |
|---|---|---|---|---|---|
| C182 | B10 | overlay | 123 Folding Minecraft Map | 手风琴折图 Accordion Atlas | 先验本地图像缺失回退 |
| C232 | B10 | overlay | 33 Map Travel Pop Up | 航点跳标 Waypoint Hop |  |
| C240 | B10 | overlay | 120 Minecraft Cornucopia Map Overlay | 物资汇集图 Supply Basin Map |  |
| C272 | B10 | overlay | 128 Minecraft Simple Map Locations | 地点图钉板 Pinboard Places |  |
| C276 | B05 | overlay | 132 Minecraft Trade Path Display | 连续换物路 Barter Itinerary |  |
| C291 | B10 | overlay | 163 Players Map Travel Overlay | 多人行迹图 Party Trails |  |
| C292 | B10 | overlay | 300 Players Map Travel Samurai Scroll | 商队行程卷 Caravan Itinerary |  |
| C301 | B10 | overlay | 218 Samurai Map Scroll | 测绘长卷 Surveyor Scroll | 先验本地图像缺失回退 |
