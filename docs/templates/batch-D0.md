# 地下城第 D0 批：素材管线和接口缺口（2026-11-30）

按 `docs/template-catalog-dungeons.md` 6.1 的 D0 行和 6.4 的素材清单做。不做模板。分支 `claude/dungeons-d0`，起点 `integrate/next`（`023dd44`）。

## 状态：代码完成，素材大部分是占位

**`resources/builtin-pack/` 下的 18 张贴图里，4 张已经照参考重画（`health_frame`、`health_mask`、`artifact_slot`、`key_cap`，见下面“照参考重画”）；其余 14 张和 3 个音效仍是占位，等参考重画，不算完成。**
用户 2026-11-30 的要求（经主控转达）：“缺失的素材資源，需要自己繪製的，你要看著地下城游戲内容一比一完全繪製出來啊，而不是亂畫”。
现在这些是 D0 时凭印象做的，没有对照地下城的画面。管线、接口和 `_lib` 不受影响，可以先用；D1 的模板拿到的是占位素材。

- 每件素材的全部数值都在参数表里（`scripts/dungeons-pack/spec.ts` 的格式，表在 `textures.ts`、`sounds.ts`），每件写了状态（`placeholder` / `measured`）和要哪张参考（画面、状态、一代还是二代、截图还是录屏）。画法（`recipes.ts`）只读表，不写死颜色和尺寸。
- 参考由用户放在 `D:\GitHub\allay-hub\refs\dungeons\`（不进仓库），逐件要什么列在主控工作区的 `notes/dungeons-refs-needed.md`。
- 拿到参考后照主控的 `reference/dungeons-art-rule.md` 重画：从参考里量尺寸和比例、像素网格、描边宽和颜色、主色暗部高光的取色、圆角和九宫格的切法、动画帧数和时长，填进表里，`status` 改成 `measured`、`ref.file` 和 `ref.region` 填上，`pnpm dungeons:gen`，每件交一张参考和成品同样缩放的并排对照图（只放主控工作区的 `notes/`，不提交）。
- 只量、照着画；不把截图的像素裁下或描摹成贴图，不从游戏文件提取（硬性规则 1）。小尺寸、带游戏标志或角色形象的图标用 Java 原版素材替代；Java 里没有的交主控，由用户逐件决定（见下面“要用户决定的图标”）。
- 占位的标记：参数表的 `status`、`ASSETS_PROVENANCE.json` 两条记录的说明开头写“占位”、联络图每格四周红白斜纹且文件名是 `d0-contact-sheet-placeholder.png`；测试 T-DGN-P0-5 要求“照参考量过”的件必须写参考文件、量的位置和屏幕尺寸。

## 照参考重画（2026-12-01）

本机没有地下城，用户 2026-12-01 让我们自己上网找。只用公开页面（Minecraft Wiki 的截图、Steam 商店页），不下载视频；
用户在对话里同意下载 8 张 wiki 截图到 `D:\GitHub\allay-hub\refs\dungeons\`（不进仓库），来源和每项的覆盖情况写在那里的 `SOURCES.md`。
参考图只用来量：沿水平线、竖直线逐像素读颜色，找出各层的边界、宽度和颜色，写进参数表，再用画法（`recipes.ts`）按参数画出来。
没有把截图的像素裁下来当贴图，也没有描摹。

先重画参考最完整的三件（D007 的心形容器连同液面遮罩算一件，共四张贴图），都量自 `MCD_4_Player_HUD.png`（一代四人合作，1918 × 1004，HUD 缩放默认）：

| 贴图 | 量出来的（屏幕像素，1080p） | 贴图 | 和参考的差别 |
|---|---|---|---|
| `hud/health_frame`、`hud/health_mask` | （第一轮，第二轮见下表）外形 126 × 108：左右竖边、斜肩、两个鼓包的平顶、中间凹口、下面的尖，14 个顶点；框身宽 8（含 1.5 的亮外沿），暗缝 3，液面从外沿往里 11 开始；框身上部 #585658 → 中部 #393839 → 下部 #262526，外沿亮边 #a0a098 → #3e3839，暗缝 #1e1c1e，空心处 #050405；外沿下半 1 像素暗影。液面颜色（模板用）：单人红 #af2333（上沿 #b92536、下沿 #991c2b），P3 粉 #e056b6 → #d03ca7 | 252 × 216（两倍），平滑的矢量画（游戏里这处是抗锯齿的，不是像素画） | 形状、宽度、颜色接近。参考的液面上沿有一条两像素的亮线，那是液面的画法，留给 D007 模板；框身的明暗是三段渐变，参考里还有一些细的光影没有做 |
| `hud/artifact_slot` | 74 × 74；外描边 1（#101018）；斜面上 5 行（#626062、#868281、#565454、#535653、#383a3a）、左右 5 列（#444446、#3a3c39 ×3、#323230）、下 6 行（#1c1c1c、#242324、#212021、#212121、#282828、#202023）；斜面里一圈 #121216；暗底 #131316；离外沿 8 像素一圈 #2b2c30 的细线；四角各一个 9 × 9 的角饰；空格时中间加号长 25、粗 5（#3d3d3d，外圈 #353535） | 148 × 148（两倍），像素画，一格一个屏幕像素 | 尺寸、斜面、颜色、加号接近。**角饰的形状是自己画的简化回纹**（只量了大小和颜色，游戏里的图案没有照描） |
| `hud/key_cap` | 23 × 23；外描边 1（#000000，四角各缺一个像素）；暗边 1（#171817）；上斜面 3 行（#565656、#7b7a7b、#545354）；左右 2 列 #444544；下边 3 行（#343434、#393939、#262526）；帽面 #2e2e2e。字母不在贴图里，由模板写（手柄 X 是蓝色 #378dfa，键盘是白色） | 46 × 46（两倍），像素画；两个字的键位更宽，所以是九宫格（左右 8、上 10、下 8 个贴图像素） | 接近 |

**第二轮（2026-12-01，主控看了对照图后提的几处）**：把参考放大到和我们的同样大小，逐像素读（亮边像素逐行列出位置、每一格的十六进制颜色），改参数表，没有凭感觉调。

| 贴图 | 第一轮的问题 | 第二轮量到的、改了什么 |
|---|---|---|
| `health_frame`、`health_mask` | 外沿太平滑；鼓包是平顶；液面的高光带、贴边暗圈没有；内衬偏薄 | 外沿是一像素一格的硬台阶：改成按屏幕像素画（grid 2）、硬边（`hard`）。逐行找亮边像素重定外形：鼓包是尖的（亮边单像素在 (56, 16)、(113, 16)），斜肩每行约 1.1 像素，凹口到 35 行，8 个顶点，原点改到 (21, 14)、128 × 110。暗缝 3 → 3.5，亮边亮到 30 行、60 行变暗。液面的亮带（最上 5 行 `#f143c1`、`#f868d6`、`#ff9bf5`、`#f280dc`、`#e457b9`）、贴边暗圈（`#ad2f8b`、`#db3cae`、`#da40ae`）、上下渐变量出来写进 `health_mask` 的 `rows`：液面高度会变，所以这些由 D007 模板画，对照图里按这些颜色模拟了模板的画法 |
| `artifact_slot` | 斜面颜色上下一样；角饰离边远、偏细 | 左右斜面每一列从第 2 行到第 55 行由亮变暗（最外一列 `#a6a8a1` → `#262626`，左上最亮；最里一列反过来 `#262626` → `#323230`）；细线框横线 2 行（`#1f2023`）、竖线 1 列（`#2b2c30`），离外沿 8；角饰按 9 × 10、横笔 2 行竖笔 1 列重画（图形仍是自绘的） |
| `key_cap` | 角只缺一个像素 | 上面 4 行（帽子）、下面 3 行（脚）左右各缩进 3 列，相接处是一行暗台阶（`#0c0c0c`、`#222222`），帽子里 `#181818`、`#565656`、`#7b7a7b`，脚里 `#393939`、`#262526`、`#090809` |

**心形第三轮（2026-12-01）**：主控看出外框整体偏细、液面偏窄。把参考和我们的贴图都按屏幕像素逐格分成“亮边、框身、暗缝、液面、外面”，逐行对照（第 4、8、12……106 行）：
参考的**开口不是外形均匀往里收**的——竖边处框身 8 像素，下面斜边处横着量 14–15 像素，鼓包里只剩一小块空心，中间的脊到 32–34 行。
所以开口单独量成一个多边形 `points.hole`（鼓包空心尖在 (35.4, 19.1)，左边每行 1.2、右边每行 1.6 像素往下开，脊在 33.6–34.4 行收住，竖边 x = 10 到 59.6 行，下面每行 1.4 像素斜到 (64, 98.3)）；
外形的下斜边也改成从 63.4 行开始、每行 1.4 像素（原来从 68 行、偏缓）；对称轴是 x = 64。暗缝横着量处处约 3 像素（斜边上也是），液面改成开口左右各收 3、上面收 3。
改完逐行对照，框身、暗缝、液面的边界和参考相差 0–1 像素。还有一处：液面正好停在脊的高度时，我们的液面中间有一个小凹（脊伸进液面），参考里液面是平的；这只在这个高度出现，由 D007 模板处理（液面高于脊时不受影响）。

**灵魂条（2026-12-02）**：一代的灵魂不是占位那样的“槽”，是状态栏上一条细条（单人在左边几格下面，合作在心形旁边）。4 人截图（PNG）里量到：空槽 4 行（`#383738`、`#3e3e3e`、`#302f2f` × 2），填充 5 行（`#2e7076`、`#46cbd7` × 3、`#2e7076`），屏幕上约 213–215 像素长。`soul_gauge_frame`、`soul_gauge_fill` 按界面框例外改成 copied（每行取中值），贴图只画 8 列、模板横着拉；D009 的画面要按这个改。
**两个图标（2026-12-02，主控定：不照抄，按参数重画）**：先更正一处——状态栏左头的紫色螺旋是**附魔点**图标（wiki 抬头显示页的 2 号），灵魂图标是灵魂条左头的灰色小鬼脸。
- `icons/soul`（measured）：4 人截图（PNG）上量到 8 × 11 像素，上下两行暗边、四角缺、两只眼睛、中间开口的嘴，按这些参数画（`soulGlyph`）。ΔE < 2 的像素 93.6%（平均 1.10）。有灵魂时的颜色没找到参考。
- `icons/enchant_point`（colorOnly）：单人截图（JPEG）上量到 17 × 18 像素左右、切角正方形上的螺旋，四段颜色（暗、亮 `#cf98d9`、过渡 `#8f63a0`、暗），周期、切角、相位在参考上按 ΔE 拟合（`spiralIcon`）。ΔE < 2 只有 11.3%（平均 16.1）：一个公式的螺旋画不出参考里手画的转折，参考又是 JPEG。

**界面框逐像素还原（2026-12-02，用户 2026-12-01 批准的例外，`docs/decisions.md`）**：`health_frame`、`artifact_slot`、`key_cap`、`bar_panel`、`counter_back` 五张的状态改成 `copied`——形状照旧是参数画法，颜色来自 `pnpm dungeons:extract` 从截图取的像素表（`scripts/dungeons-pack/frames/`）。
同时删掉了游戏里没有的 `boss/bar_frame`、`hud/artifact_slot_ready`。还原后的差异（热图在主控工作区 `notes/dungeons-compare/*-diff.png`）：

| 贴图 | ΔE < 2 | 平均 / P95 / 最大 | 几何 | 说明 |
|---|---|---|---|---|
| `health_frame` | 100% | 0.00 / 0.00 / 2.6 | 逐行边界 0–1 像素 | PNG 参考；液面挡住的空心保留参数画法 |
| `artifact_slot` | 100% | 0.00 / 0.00 / 0.0 | 0 | PNG 参考；右下被键位挡住的部分用左下镜像补（这块没法和参考比） |
| `key_cap` | 100% | 0.00 / 0.00 / 0.0 | 0 | PNG 参考；字母处用同一行帽面的中值补 |
| `bar_panel` 右头 | 97.8% | 0.62 / 1.50 / 9.6 | 12 像素 | 黑缝和黑条 |
| `bar_panel` 左头 | 72.4% | 1.74 / 5.52 / 12.2 | 48 像素 | **残差来自参考质量**：JPEG，我们的颜色是参考每一行的中值，剩下的是 JPEG 的噪点和边上和地面混在一起的抗锯齿 |
| `counter_back` | 26.0% | 4.14 / 10.49 / 25.3 | 0 | **残差来自参考质量**：同上，方块是平的颜色，差异是 JPEG 的噪点 |

**逐像素差异（2026-12-01，用户要求“每个细节都一样”）**：参考和我们的贴图按屏幕像素对齐，逐像素算 ΔE2000，出热图（绿 < 2、黄 2–5、红 ≥ 5、品红是几何不一致），
脚本和热图在主控工作区 `notes/dungeons-compare/`（`*-diff.png`、`tools/`）。被别的东西挡住的、属于别的素材的（字母、物品图标、液面）不比。现在的数：

| 贴图 | ΔE < 2 | 平均 / P95 / 最大 | 几何 | 参考 |
|---|---|---|---|---|
| `key_cap` | 93.8% | 0.28 / 2.13 / 4.6 | 0 | PNG，清楚 |
| `artifact_slot` | 77.3% | 1.05 / 4.82 / 10.3 | 0 | PNG，清楚；差在角饰（自绘）和斜面里的细微杂色 |
| `health_frame` | 42.0% | 5.53 / 18.5 / 74.8 | 逐行边界 0–1 像素 | PNG，清楚；框是带光照的斜面，第四轮改成按法线取色后从 37% 升到 42% |
| `bar_panel`（左头） | 57.8% | 3.31 / 13.3 / 27.1 | 574 像素 | JPEG 有压缩噪声，几何的判断也受背景干扰 |
| `counter_back` | 20.9% | 4.48 / 13.2 / 24.6 | 0 | JPEG 有压缩噪声 |

**心形第四轮**：框不是一个竖直渐变，而是有斜面、光从上面来：外面、内壁、亮边、暗缝各按法线（朝上、朝两边、朝下）取色，量到的颜色写在 `HEART_ROWS`。

**第四批（2026-12-01）**：在 Steam 社区的公开玩家截图里找到一张完整、没有标注的单人状态栏（`steam-20.jpg`，1920 × 1080）和一张“游戏结束”画面（`steam-10.jpg`）：

| 贴图 | 结果 |
|---|---|
| `hud/bar_panel` | **照参考重画（measured）**。状态栏的底在屏幕上是 505–1373 列、1006 行到屏幕底：最上一行亮线 `#525250`，框身从 `#4b4c50` 渐变到 `#353535`（61 行），1067 行以下是黑条；左头两级台阶（41 行起往里 34 列、49 行起往里 43 列），黑条左头 45° 切角；右头在 1369 列收住，后面是 4 列黑缝。贴图画两头和中间一小段（82 × 74 个美术像素），九宫格左 44、右 22。格子、心形、计数是画在上面的别的贴图 |
| `hud/counter_back` | **照参考重画（measured）**。绿宝石的方块在状态栏右头的黑缝后面：41 × 40，最上一行亮线 `#50514b`、框身 `#4b4c4e` → `#424345`、最左一列暗边 `#292929`；数字在方块外面右边。不再是九宫格 |
| `hud/low_health_vignette` | **colorOnly**。游戏里低血量时的暗角没找到截图，用“游戏结束”画面四周的红（可能比低血量时浓）：角上 `#cb2539` 不透明，边的中点约 0.33；单一的径向距离对不上，改成“离角的距离”和“离边的距离”两项合起来画 |

对照图：`bar_panel.png`（左头、右头）、`counter_back.png`、`low_health_vignette.png`。

**第三批（2026-12-01）**：剩下的贴图里有参考的逐件看过：

| 贴图 | 参考 | 结果 |
|---|---|---|
| `boss/bar_fill` | 腐化大锅 Boss 战的 800 × 450 JPEG | **改成 colorOnly**（新加的状态：布局、比例、颜色照参考，像素尺寸是估的）。一代的 Boss 血条是没有框的扁平红条，居中、约占屏宽 38%、高约 14–17 像素；从左到右渐变：左 `#f74935`、中 `#cd222a`、右 `#ad0b31` |
| `boss/bar_tick` | 同上 | **改成 colorOnly**：分段标记是条上的白色小圆点（在 1/3、2/3 处，外面一圈暗边），不是竖的刻度 |
| `boss/bar_frame` | 同上 | 一代**没有框**，**已删掉**（主控 2026-12-01 同意） |
| `hud/artifact_slot_ready` | `Artifact_Cooldown_(MCD).gif`（61 帧、每帧 80 毫秒） | 游戏里**没有这样一张图**：冷却结束是整格里面一片白，约 0.8 秒退回去（`#ffffff`、`#f9f9f9`、`#e5e5e5`、`#cecece`、`#bcbcbc`、`#9a9a9a`、`#818080`、`#3f3e41`，每 80 毫秒一档），由 D008 模板用纯色画。**已删掉**（主控 2026-12-01 同意） |
| `hud/bar_panel` | 两张整屏抬头显示 | 量不了：单人图的状态栏下沿被截图裁掉、上面有 wiki 的标注线；四人图里状态栏分两段高度，结构看不全。保持占位，要一张完整的单人状态栏截图 |

**冷却的样子和规划不一样**（D008，P-D5）：一代的神器冷却**不是扇形**。按下神器时整格里面先变灰（`#353535`），然后一条白色横线从上往下扫，线上面变成近黑（`#040404`），扫到底约 36 帧（GIF 里约 2.9 秒，wiki 说这张图把冷却缩短了）；扫完整格闪白再退回去（见上表）。所以 D008 用不上 `_lib` 的扇形遮罩，要按“横线下扫”画；扇形遮罩留给别的模板。

并排对照图（左参考、右我们的，同样的放大倍数）在主控工作区 `notes/dungeons-compare/`（`health_frame.png`、`artifact_slot.png`、`key_cap.png`、`boss_bar.png`），不提交。
测试 T-DGN-P0-5 要求这几张写了参考文件、量的位置和屏幕尺寸。

找参考时看出来、和规划不一样的地方（要在 D1 之前定）：

- **状态栏不是一块带金角的面板**：一代的状态栏是一条暗色长条，两头有台阶状的角，格子是带细线框和角饰的方格，心形在中间（单人）或角上（合作）。`hud/bar_panel` 重画时要按这个改，规划 6.4 的“底板（九宫格）”说法要更新。
- **灵魂不是一条会涨满的槽**：单人图里灵魂在状态栏左端是“图标 + 数字”（23），四人图里心形旁边有一条细条。`soul_gauge_frame`、`soul_gauge_fill` 两张可能不需要，或者要改成细条；D009 的画面设计要按参考重新看。
- **绿宝石数没有单独的底板**：在状态栏右端，图标加数字。`counter_back` 可能不需要。
- Boss 血条只找到一张 800 × 450 的图，只能参考布局和颜色；残血条、分段刻度、升级的光环和三个音效都没找到参考。

### 要用户决定的图标

| 素材 | 为什么要问 | Java 里有没有替代 |
|---|---|---|
| `dungeons/icons/soul`（灵魂图标） | 游戏里的小图标，“一比一”和“复制”难分 | 有近似的：`particle/soul_0`–`soul_10`（11 帧的灵魂粒子），画风不同 |
| `dungeons/icons/enchant_point`（附魔点图标） | 同上 | 没有 |
| D008 神器格里的神器图标 | 地下城特有的物品图标，不在 D0 的自建清单里，默认已经用 Java 物品替代 | `item/firework_rocket`、`item/totem_of_undying`、`item/golden_apple` 等 |

## 做了什么

| 规划编号 | 做了什么 | 在哪 | 测试 |
|---|---|---|---|
| 3.5 | 用户的素材决定（自建 + Java 原版替代，M2a 破例）合进 `docs/decisions.md` | `docs/decisions.md` 末尾 | — |
| P-D0 | 内置层 `resources/builtin-pack/`（命名空间 `allay`）；生成脚本 `scripts/gen-dungeons-pack.ts`（`pnpm dungeons:gen`，实现在 `scripts/dungeons-pack/`）；`ASSETS_PROVENANCE.json` 两条 `generated` 记录（内置层、联络图），`pnpm check:provenance` 会重新生成逐字节比对；`electron-builder.yml` 把内置层打进安装包；`.gitattributes` 不转换换行 | 见左 | T-DGN-P0-1–4 |
| P-D1 | `ctx.resources.texture(id, { filter: 'linear' })`：放大时线性过滤；同一张贴图两种过滤各缓存一份；`interpolate` 动画的显示贴图跟着走 | `packages/engine/src/resources.ts`、`engine.ts`、`template-sdk/src/runtime.ts`、`docs/04-templates.md` 4.5、`pnpm templates:api` 产物 | T-DGN-P1-1–4 |
| P-D2 | 字体族 `embedded:sans`：拉丁字母和数字用 IBM Plex Sans，汉字用 Noto Sans SC，500 当常规体、600 当粗体；字体文件是界面样式表用的那一份；属性面板的“内嵌字体”组加一项 | `template-sdk/src/protocol.ts`（`VectorFontSetPayloadSchema`）、`manifest.ts`、`engine/src/resources.ts`、`fonts.ts`、`packages/ui/src/lib/embedded-sans.ts`、`renderer/engine-host/resource-client.ts`、`editorServices.tsx`、两种语言的文案、引擎测试的假宿主 | T-DGN-P2-1–5 |
| P-D3 | 参考画面（1920 × 1080）布局：一块界面停靠在九个位置之一，放不下时等比缩小 | `_lib/src/dungeons/layout.ts` | T-TPL-LIB-DGN-1 |
| P-D4 | 柔光：径向光晕贴图和精灵、带透明度渐变的光柱 | `_lib/src/dungeons/glow.ts` | T-TPL-LIB-DGN-3 |
| P-D5 | 扇形、环形进度遮罩（冷却从 12 点顺时针退去） | `_lib/src/dungeons/mask.ts` | T-TPL-LIB-DGN-4 |
| P-D6 | 自建音效事件 `allay:dungeons.*`（内置层的 `sounds.json` + 合成的 WAV）；音效选择器加“地下城”一类 | `scripts/dungeons-pack/sounds.ts`、`packages/assets/src/sound-names.ts`、`SoundPicker.tsx`、`shared/resources.ts`、两种语言的文案 | T-DGN-P0-4、T-DGN-P6-2 |
| P-D8 | 俯视角：固定角度的正交相机和“世界里的一点 → 舞台坐标”，两者逐点一致 | `_lib/src/dungeons/camera.ts` | T-TPL-LIB-DGN-6 |
| P-D10 | 裁成圆形、圆角方形的图片（cover 铺满，没有图时画纯色） | `_lib/src/dungeons/mask.ts` | T-TPL-LIB-DGN-5 |
| 2.7 | 稀有度表（普通、稀有、独特，镀金修饰）；面板拼法（自建九宫格贴图 + 可选柔光，缺贴图时纯色） | `_lib/src/dungeons/rarity.ts`、`panel.ts` | T-TPL-LIB-DGN-2、7 |
| 骨架 | 27 个目录 `packages/templates/dungeons-<名字>/`（`package.json`、`tsconfig.json`、只有 `export {}` 的 `src/index.ts`），锁文件只多了这 27 个工作区包 | 同 `template-catalog.md` 4.3 | T-DGN-P0-3 数目录 |

## 生成的素材（6.4）

贴图 16 张（原来 18 张，删了游戏里没有的 `artifact_slot_ready`、`bar_frame`）、音效 3 个，全部由脚本算出来（距离场、渐变、整数散列噪声；正弦、扫频、噪声包络、梳状混响），不读任何游戏文件。除了照参考重画的 4 张，其余是**占位**：尺寸、颜色、音高凭印象定，拿到参考后照上面“状态”一节重画。下表的尺寸是现在的尺寸（重画过的 4 张已经换了）。

联络图 `docs/review/dungeons/d0-contact-sheet-placeholder.png`（H-DART，给人看画质；现在全是占位），按下表顺序从左到右、从上到下，每格左半暗底、右半浅底，占位的格子四周红白斜纹：

| # | 资源 ID（`allay:` 之后） | 尺寸 | 九宫格边 | 给谁 |
|---|---|---|---|---|
| 1 | `dungeons/hud/bar_panel` | 164 × 148 | 左 88、右 44 | D007 状态栏的底（**照参考重画**） |
| 2 | `dungeons/hud/health_frame` | 256 × 220 | — | D007 心形生命值容器的框（**照参考重画**） |
| 3 | `dungeons/hud/health_mask` | 256 × 220 | — | D007 液面遮罩（白色心形，颜色和液面高度在着色器里填；**照参考重画**） |
| 4 | `dungeons/hud/low_health_vignette` | 192 × 108 | — | D007 低血量的红色暗角（拉伸铺满；colorOnly） |
| 5 | `dungeons/hud/artifact_slot` | 148 × 148 | — | D008 神器格（空格，**照参考重画**） |
| — | ~~`dungeons/hud/artifact_slot_ready`~~ | — | — | 已删掉：游戏里没有这张图，就绪的闪白由 D008 用纯色画 |
| 7 | `dungeons/hud/key_cap` | 46 × 46 | 左右 8、上 10、下 8 | D008 键位小方块（**照参考重画**） |
| 8 | `dungeons/hud/soul_gauge_frame` | 128 × 32 | 14 | D009 灵魂槽的框 |
| 9 | `dungeons/hud/soul_gauge_fill` | 128 × 32 | 14 | D009 灵魂槽填充 |
| 10 | `dungeons/icons/soul` | 128 × 128 | — | D009 灵魂图标 |
| 11 | `dungeons/hud/counter_back` | 82 × 80 | — | D010 绿宝石的方块（**照参考重画**） |
| — | ~~`dungeons/boss/bar_frame`~~ | — | — | 已删掉：一代的 Boss 血条没有框 |
| 13 | `dungeons/boss/bar_track` | 64 × 16 | — | D011 底槽 |
| 14 | `dungeons/boss/bar_fill` | 64 × 16 | — | D011 填充 |
| 15 | `dungeons/boss/bar_trail` | 64 × 16 | — | D011 残血条 |
| 16 | `dungeons/boss/bar_tick` | 8 × 24 | — | D011 分段刻度 |
| 17 | `dungeons/fx/level_ring` | 128 × 128 | — | D012 光环（白色，乘颜色用） |
| 18 | `dungeons/icons/enchant_point` | 128 × 128 | — | D012 附魔点图标 |

音效：`allay:dungeons.artifact_ready`（D008，两个短正弦音，0.42 s）、`allay:dungeons.souls_full`（D009，上扫频加混响尾，0.9 s）、`allay:dungeons.enchant_point`（D012，三音琶音，0.5 s）。16 位单声道 44.1 kHz WAV。

体积：内置层 29 个文件约 0.75 MB（PNG 用不压缩的 deflate 块，见下），联络图 0.78 MB（不进安装包）。

## Java 原版替代的核对（6.4）

对照本机 26.1.2 的 jar 和资源索引里的 `sounds.json`（只读文件清单；这台机器的 26.2 只有版本 JSON、没有 jar 和资源索引，1.21.x、1.20.1 不在本机）：

| 用途 | ID | 26.1.2 |
|---|---|---|
| D007 药水、箭 | `item/potion`、`item/potion_overlay`、`item/arrow` | 都在 |
| D008 神器的默认图标 | `item/firework_rocket`、`item/totem_of_undying`、`item/golden_apple` | 都在 |
| D009 飞来的灵魂 | `particle/soul_0`–`soul_10`、`particle/soul_fire_flame` | 都在（`soul` 是 11 帧的单张图） |
| D010 绿宝石 | `item/emerald` | 在 |
| 音效 | `entity.player.hurt`（3 个变体）、`entity.firework_rocket.launch`、`particle.soul_escape`（13）、`entity.experience_orb.pickup`、`event.raid.horn`（4）、`entity.wither.spawn`、`entity.player.levelup`、`entity.item.pickup` | 都在 |

这些在运行时从用户的游戏文件取，不进仓库、不进安装包。别的版本有没有、路径变没变过，D1 做模板时照 `tpl-batch-common.md` 第 1 条再核对。

## 自己定的事、和规划不一样的地方

- **`_lib` 的子目录放在 `_lib/src/dungeons/`**，不是规划写的 `_lib/dungeons/`：`_lib` 的 `tsconfig` 只包含 `src`，放在外面类型检查和 README 的约定都要改。模板导入写 `../../_lib/src/dungeons/<文件>`。
- **P-D1 只加了 `filter`，没有 `mipmaps` 选项**：引擎给的贴图本来就是三线性多级纹理（缩小不闪），缺的只是放大时的线性过滤。线性的那份在缓存里另起一份，键是 ID 加一个 `\u0000linear` 后缀。
- **P-D2 的字体文件怎么来**：渲染进程用 Vite 的 `?inline` 导入 `@fontsource` 的样式表，里面的地址就是界面样式表用的同一批产物（同名同内容，Vite 只出一份），按 `@font-face` 读出每个 woff2 和它的 `unicode-range`；小于 4 KB 被内联成 `data:` 的直接解码，其余用同源的 `fetch`（CSP 的 `connect-src 'self'` 本来就允许，没有改安全设置）。Worker 里每个文件一个 `FontFace`，按组注册成 `allay-embedded-sans-latin`、`allay-embedded-sans-cjk` 两个族（拉丁在前），500 档声明成 400、600 档声明成 700，这样矢量文字的常规体、粗体各取一档。载荷约 7.6 MB（Noto Sans SC 两档各约 3.7 MB、Plex 约 0.2 MB），整个窗口只读一次、每个 Worker 只注册一次，只有用到 `embedded:sans` 的模板才触发。官网走同一个读法（官网的包里也有这些字体）；引擎测试的假宿主也提供它，地下城模板的 T-TPL-3 不会多出“字体不可用”的警告。
- **矢量字体的 `css` 现在带引号**：`FontAsset` 的 `vector.css` 从“注册时的名字”改成“CSS 的 font-family 值”（用户导入的字体加上引号），`embedded:sans` 是两个族名连在一起。行为不变。
- **内置层不算进 `hasAssets`**：以前的写法是“内置层非空就算有素材”，内置层现在只有地下城的自建素材、代替不了原版素材，照旧算的话没有原版素材的用户就看不到引导了。资源栈面板和右上角按钮会显示“内置”这一层（界面本来就支持）。
- **PNG 用不压缩的 deflate 块**：`check:provenance` 要在 CI 上重新生成后逐字节比对，用 Node 的 zlib 压缩时输出取决于 zlib 的版本，所以自己写不压缩的块（贴图都小，代价是体积大一些；安装包本身会再压缩）。WAV 和贴图的数值只用 JS 的浮点运算和整数散列，同一个 Node 版本逐字节相同；`Math.sin`、`Math.exp` 在不同 V8 版本上理论上可能差最后一位，真出现时比对会失败，改成查表或整数运算。
- **生成脚本每次先清掉 `resources/builtin-pack/` 再写**，内置层里只能放生成脚本的产物（`check-provenance` 本来就要求内置层是 `generated`）。以后别的批次加素材，往 `TEXTURES`、`SOUNDS` 里加项。
- **音效不写字幕键**：主进程只读 `minecraft` 命名空间的语言文件，写了也推不出显示名；选择器里显示事件 ID，归“地下城”一类。
- **九宫格 `.mcmeta` 一律 `stretch_inner: true`**（中间拉伸）：自建面板的中间是低频噪声纹理，平铺会看出接缝。
- **联络图**由同一个生成脚本拼出来，登记成 `generated`，记录排在 `docs/review/**/*.png` 那条前面（来源检查按第一条匹配的记录判定）。

## 没做的

- P-D7（线性九宫格的遮罩）、P-D9（粗描边、柔和投影的文字）、P-D11（manifest 声明“需要原版素材”）：规划 4.3 排在用到它们的批次之前，不在 D0。D1 的 Boss 名字先用现有的 1 像素描边（6.4）。
- P-D12（方块场景）跟结构接口 S3 走，不在 D0。
- 2.7 里的“计数器的跳涨和图标弹跳”：规划的 D0 行只要稀有度表和面板拼法，留给 D1（D009、D010 第一次用到时）。
- 字体没有引入任何 9.7 之外的东西（H-DFONT 没有触发）。

## 跑过的检查

- `npx vitest run`：`T-DGN-P0`（5 条）、`T-DGN-P1`（4）、`T-DGN-P2`（5）、`T-TPL-LIB.dungeons-`（7）全过；改动碰到的 `T-FNT.embedded-unifont`、`T-FNT.fonts`、`T-ANIM-TEX`、`resource-service`、`check-scripts`、`template-dev`、`T-DEV-3` 也跑过，见汇报。
- `npx tsx scripts/check-provenance.ts`：全部有来源登记，重新生成后逐字节相同。
- 单包 `tsc`（engine、template-sdk、ui、assets、templates/_lib、desktop 的 web 和 node）和改动路径的 `eslint --max-warnings 0`；`_lib/src/dungeons/` 另外按模板的类型面（生成的 `template-api.d.ts`）做了一次类型检查。
- 整仓 `pnpm typecheck` 一次（`heavy` 锁），结果见汇报。

## 没验证的

- **没上显卡**：`embedded:sans` 在 Worker 里真的注册、栅格化（Node 里 `FontFace` 是桩），`_lib` 的三个着色器（光柱、扇形遮罩、图片裁剪）画出来的样子，线性过滤的贴图在画面上的效果，都没有在 Electron 里跑过。要跑就是 `tests/engine/m2.spec.ts` 加一条 `embedded:sans` 的尺寸测试、给 `_lib` 的着色器各截一张图，需要主控批准显卡。
- **自建素材的画质（H-DART）**：现在是占位，照参考重画之前不用看；重画后每件交并排对照图。
- **所有尺寸、颜色、俯视角、稀有度颜色都凭记忆**，没有对照地下城的截图（这一批不读游戏、也没有游戏）。
- 打包后的安装包里有没有 `builtin-pack/`（T-FNT-11 那类打包测试只在 CI 上跑）。
- 合成音效只看了波形参数，没有试听。
