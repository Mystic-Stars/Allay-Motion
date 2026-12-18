# 062 环境粒子 `allay.builtin.ambient-particles`

叠加层，第 5 批。代码在 `packages/templates/ambient-particles/`，验收测试 `tests/unit/T-TPL-C062.ambient-particles.test.ts`。

## 1. 画面与动画

一种生物群系的环境粒子在整个画面里飘。八种粒子各有自己的动作：

| 粒子 | 贴图 | 动作 |
|---|---|---|
| 樱花花瓣（樱花林） | `cherry_0`…`11`，出生时挑一张 | 转着、左右摆着慢慢飘落，寿命 6–10 秒 |
| 灰烬（灵魂沙峡谷） | `generic_0` | 深灰的小点，慢慢往下、四处游走，寿命 1.5–5 秒 |
| 白灰（玄武岩三角洲） | `generic_0` | 浅灰紫 #BAB1C2，飘得更慢、更多 |
| 绯红孢子（绯红森林） | `generic_0` | 粉红 #E66680，悬浮着几乎不动 |
| 诡异孢子（诡异森林） | `generic_0` | 深蓝 #1A1A4D，往下落 |
| 孢子花（繁茂洞穴） | `drip_fall` | 绿色 #528038 的 2 × 2 点，悬浮着慢慢游走，寿命很长 |
| 萤火虫 | `firefly` | 一个亮点四处慢慢游走，忽明忽暗 |
| 末地烛 | `glitter_7`…`glitter_0` | 星芒按年龄缩成一个点、慢慢往上飘，后半段渐变成 #F2E1C9、淡出 |

- **循环**：每个粒子一轮一轮地循环（寿命、相位在 `setup` 里定好，相位错开），每轮的出生点按粒子号和轮号散列重新取，铺满画面和四周的余量；飘出画面的从对边绕回来（绕回发生在画面外）。所以整段时间里画面上的粒子数差不多，任意长的 `hold` 都成立。
- **远近**（`depth`）：每个粒子一个距离，远的小、慢（大小和位移乘 1 − 0.65 × depth）、淡（乘 1 − 0.55 × depth）；远的先画。
- **风**（`wind`）：整体往一边飘，乘远近的系数（视差）。
- **进入**（“出现”）：每个粒子一个阈值，按阈值一个个淡入；**退出**（“消失”）同样一个个淡出。进入开始和退出结束时全部看不见，首末帧全透明。
- 没有剪辑点。封面取中间一帧：粒子全在。

每个粒子的寿命、相位、速度、大小、颜色、阈值在 `setup` 里用 `ctx.random('ambient')` 定好；每轮的出生点在顶点着色器里按 `seed` 散列；位置按 `t` 的闭式算（_lib/particle-sprites）。

## 2. 参数

| 参数 | 类型 | 默认 | 范围、选项 |
|---|---|---|---|
| `kind` | enum | `cherry` | `cherry` `ash` `whiteAsh` `crimsonSpore` `warpedSpore` `sporeBlossom` `firefly` `endRod` |
| `count` | integer | 120 | 5–2000 |
| `wind` | number | 0.2 | −1–1（1 ≈ 每秒短边的 12%） |
| `depth` | number | 0.6 | 0–1 |
| `size` | number | 1 | 0.25–4（倍数） |
| `speed` | number | 1 | 0.1–3（倍数） |
| `tint` | color | `#FFFFFF` | 乘在粒子本来的颜色上（`dye` 调色板） |
| `seed` | seed | 1 | |
| `inDuration`、`hold`、`outDuration` | duration | 0.8、4、0.8 | 0.05–3、0.1–20、0.05–3 |
| `sound` | sound | 空 | 在开头放一次 |
| `volume` | number | 0.5 | 0–1 |

预设：樱花林、绯红森林、诡异森林、灵魂沙峡谷的灰烬、玄武岩三角洲的白灰（目录 1.9 列的五个），另加繁茂洞穴的孢子花、夜里的萤火虫、末地烛。没有文字，所以没有字体参数和“强制 Unicode 字体”预设。

**声音默认留空**：游戏里环境粒子本身没有声音；生物群系的环境音是另外放的，而且很大（`ambient.crimson_forest.additions` 2040 KB、`ambient.warped_forest.additions` 2233 KB、`ambient.basalt_deltas.additions` 2868 KB、`block.firefly_bush.idle` 996 KB）。用户想要可以自己选。

粒子数上限：2000 个实例。绘制调用 = 张数：樱花 12 次（每张图一个批次，每个批次过一遍全部粒子，只画挑了这张图的），末地烛 8 次，其余 1 次。

## 3. 依据

| 内容 | 数值 | 可靠程度 |
|---|---|---|
| 各粒子用哪张贴图 | `cherry_leaves` → `cherry_0`…`11`；`ash`、`white_ash`、`crimson_spore`、`warped_spore` → `generic_0`；`spore_blossom_air`、`falling_spore_blossom` → `drip_fall`；`firefly` → `firefly`；`end_rod` → `glitter_7`…`glitter_0`（这个顺序） | 对照过游戏文件（26.1.2 的 `particles/*.json`） |
| 贴图的样子 | `cherry_*` 3 × 3、7 个像素，平均色 #DF74AD–#F6B6DA；`generic_0` 8 × 8 正中一个白点；`drip_fall` 中间 2 × 2 白点；`firefly` 8 × 8 左上角一个 #FFFFEB 的点；`glitter_7` 是 7 格宽的菱形星芒，往后逐张缩小，`glitter_0` 一个点 | 对照过游戏文件（26.1.2，解码 PNG） |
| 目录写的 `ash_*`、`white_ash_*`、`spore_blossom_*`、`glow` | 26.1.2 里没有这些贴图；照 `particles/*.json` 的实际用法 | 对照过游戏文件 |
| 樱花：随机挑一张、自转、左右摆着落、寿命约 300 刻 | `FallingLeavesParticle` | 凭记忆；摆动的幅度、频率、自转快慢是按画面取的 |
| 灰烬：灰度 = 随机 × 0.5，寿命 20 / (随机 × 0.8 + 0.2) 刻 | `AshParticle`（`BaseAshSmokeParticle`） | 凭记忆 |
| 白灰：颜色 (0.729, 0.694, 0.761)，重力 0.0125 | `WhiteAshParticle` | 凭记忆 |
| 绯红孢子：颜色 (0.9, 0.4, 0.5)，悬浮 | `SuspendedParticle` 的绯红孢子 | 凭记忆 |
| 诡异孢子：颜色 (0.1, 0.1, 0.3)，往下落 | `SuspendedParticle` 的诡异孢子 | 凭记忆，**没有把握**：任务说明写的是“青色”，我记得的是深蓝 (0.1, 0.1, 0.3)。照记忆做了，用 `tint` 可以改 |
| 孢子花：颜色 (0.32, 0.5, 0.22)，悬浮、寿命很长 | `SuspendedParticle` 的孢子花 | 凭记忆 |
| 萤火虫：游走、亮度起伏 | `FireflyParticle`（1.21.5 起） | 凭记忆；闪烁的频率（0.3–0.6 赫兹）是按画面取的 |
| 末地烛：寿命 60–72 刻，按年龄换图，后半段颜色渐变到 #F2E1C9（15916745）并淡出 | `EndRodParticle`（`SimpleAnimatedParticle`） | 凭记忆 |
| 远近层次、风、循环和绕回 | 游戏里粒子是三维的；这里是平面上的近似 | 非原版 |

速度和距离按画面短边归一化（游戏里是方块），取的数让粒子在几秒的片段里看得出各自的动作。

## 4. 素材核对

对照的是 26.1.2：本机 `26.1.2.jar` 的文件清单、PNG 尺寸和 `.mcmeta`，`assets/minecraft/particles/*.json`，资源索引 30 的 `sounds.json`。这台机器没有 1.21.x、1.20.1 的 jar，那两个版本没有核对。

| ID | 26.1.2 | 说明 |
|---|---|---|
| `particle/cherry_0`…`cherry_11` | 在，3 × 3，没有 `.mcmeta` | 樱花 1.20 起（凭记忆） |
| `particle/generic_0` | 在，8 × 8 | |
| `particle/drip_fall` | 在，8 × 8 | |
| `particle/firefly` | 在，8 × 8 | 萤火虫 1.21.5 起（凭记忆）；更早的版本缺图，画纯色的点 |
| `particle/glitter_0`…`glitter_7` | 在，8 × 8 | |
| 默认音效 | 无 | 见第 2 节 |

全部贴图用可选模式取；缺了画纯色的形状：樱花是圆片（颜色 #EB98C4，樱花贴图的平均色），点状的粒子是四边形中间八分之一的方块（同贴图里那一个像素），末地烛是随帧号缩小的菱形。

## 5. 没做的

- 粒子是平面上的，不受光照，不会被方块挡住；萤火虫没有发光的光晕（游戏里也没有）。
- 游戏里这些粒子只在某些方块附近或某个高度范围里生成（樱花在樱花树叶下面，孢子花在孢子花周围）；这里铺满整个画面。
- 樱花的“落地停住”、孢子花“从花里滴下来”（`falling_spore_blossom`）没做，只做了悬浮的 `spore_blossom_air`。
- 苍白橡木的落叶（`pale_oak_leaves`）、其他树叶没有做。

## 6. 没验证的

- 没有在显卡上跑过：画面、T-TPL-3、4、5、基准图以 GitHub Actions 和主会话的评审截图为准。特别是各种粒子的大小（generic_0 的点只占四边形的八分之一，默认点约 4–6 像素）、诡异孢子的颜色、萤火虫的闪烁节奏都没看过画面。
- 性能是估算：默认 120 个粒子；最坏 2000 个樱花 × 12 个批次 = 96000 个顶点，顶点着色器里每个顶点两次整数散列，按第 4 批粒子模板的量级应在 8 ms 以内（估算，未实测）。
- 没有在剪辑软件里看过导出结果。
