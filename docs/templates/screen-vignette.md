# 068 视野叠层 `allay.builtin.screen-vignette`

叠加层，第 5 批。代码在 `packages/templates/screen-vignette/`，验收测试 `tests/unit/T-TPL-C068.screen-vignette.test.ts`。

## 1. 画面与动画

一张铺满画面的原版视野贴图出现、停留、退出，一个全屏着色器（`_lib/shader-kit` 的 `shaderQuad`）。五种，各自照游戏里怎么铺满，进入、退出照那件事本身的样子：

| 叠层 | 怎么铺 | 进入 / 退出 |
|---|---|---|
| 南瓜头 `pumpkin` | `misc/pumpkinblur` 拉伸到全屏，按贴图的 alpha 画成黑色（`shade`）；线性过滤 | 整张图从画面上方滑下来（戴上）/ 滑回上方（摘下） |
| 细雪结霜 `powderSnow` | `misc/powder_snow_outline` 拉伸到全屏；最近邻 | 从画面外往里结（贴图 1.35 倍缩回 1 倍、同时淡入）/ 放大出去、淡出 |
| 暗角 `vignette` | `misc/vignette` 拉伸到全屏，按贴图亮度压暗；线性过滤 | 淡入 / 淡出 |
| 望远镜 `spyglass` | `misc/spyglass_scope` 是正方形，边长 = 画面短边 × 1.125，放在中间，外面补黑；最近邻 | 视野框照游戏从 0.5 倍弹到 1.125 倍、同时快速淡入 / 缩回、淡出 |
| 水下 `underwater` | `misc/underwater` 横竖各铺 4 遍（随画面宽高拉伸），慢慢漂 | 水面带着起伏从底边升上来 / 浮出水面，水面落下去 |

- **呼吸**（`pulse`，只对暗角、结霜）：强度在 [1 − pulse, 1] 之间按余弦起伏，周期 `pulsePeriod`。
- **暗角的画法**：游戏用“目标 × (1 − 贴图颜色)”的混合压暗；引擎只有普通混合，这里画成 `shade` 色、不透明度 = 贴图的亮度（sRGB 值）× 强度，压在视频上效果相同（同 `_lib/ui-screen.ts` 的暗角）。`shade` 换成红色就是世界边界警告的红暗角。
- **线性过滤**：`pumpkinblur`、`vignette` 的 `.mcmeta` 写了 `blur`，游戏里线性过滤；引擎缓存的贴图是最近邻、不能改，着色器里用四次 `texelFetch` 自己插值（边上夹住）。
- 首末帧全透明：南瓜头在进入前、退出后完全在画面外（并且不透明度为 0），水面在底边以下，别的按 `fadeInOut` 为 0。
- 没有剪辑点。封面取中间一帧：默认望远镜，黑底中间一个方框，320 × 180 下认得出。

## 2. 参数

| 参数 | 类型 | 默认 | 范围、选项 |
|---|---|---|---|
| `kind` | enum | `spyglass` | `pumpkin` `powderSnow` `vignette` `spyglass` `underwater` |
| `strength` | number | 1 | 0–1.5（暗角可以超过 1，压得更暗；别的到 1 封顶） |
| `pulse` | number | 0 | 0–1（只在暗角、结霜时显示） |
| `pulsePeriod` | number | 2 秒 | 0.3–6 |
| `scopeSize` | number | 1.125 | 0.6–1.6（只在望远镜时显示） |
| `tint` | color | `#FFFFFF` | 乘在贴图上（结霜、望远镜、水下） |
| `shade` | color | `#000000` | 压暗用的颜色（南瓜头、暗角） |
| `inDuration`、`hold`、`outDuration` | duration | 0.3、2.5、0.4 | 0.05–3、0.1–20、0.05–3 |
| `easing` | easing | `cubicOut` | 进入、退出动作（望远镜的视野框照游戏弹开，不受它影响） |
| `sound` | sound | `minecraft:item.spyglass.use` | 进入开始时 |
| `outSound` | sound | `minecraft:item.spyglass.stop_using` | 退出开始时 |
| `volume` | number | 0.7 | 0–1 |

预设（目录 1.9 的五个，各 kind 一个，外加一个）：

| 预设 | 叠层 | 声音 |
|---|---|---|
| 南瓜头 | `pumpkin` | `item.armor.equip_generic`（35 KB）/ 无 |
| 结霜 | `powderSnow`，呼吸 0.15 | `block.powder_snow.step`（96 KB）/ 无 |
| 暗角 | `vignette`，强度 1.2、呼吸 0.25 | 无（游戏里暗角没有声音） |
| 望远镜 | `spyglass` | `item.spyglass.use`（34 KB）/ `item.spyglass.stop_using`（18 KB） |
| 水下 | `underwater`，强度 0.45 | `ambient.underwater.enter`（73 KB）/ `ambient.underwater.exit`（80 KB） |
| 世界边界警告 | `vignette`，`shade` #B02E26、呼吸 0.4 | 无 |

没有文字，所以没有字体参数和“强制 Unicode 字体”预设。不是粒子，没有实例；绘制调用 1 次。

## 3. 依据

| 内容 | 数值 | 可靠程度 |
|---|---|---|
| 五张贴图 | 都是 `misc/` 下；`pumpkinblur`、`powder_snow_outline`、`vignette`、`spyglass_scope` 256 × 256，`underwater` 16 × 16 | 对照过游戏文件（26.1.2） |
| `.mcmeta` | `pumpkinblur`、`vignette` 是 `{"texture":{"blur":true}}`；其余没有 | 对照过游戏文件（26.1.2） |
| 贴图内容 | `pumpkinblur` 黑色、alpha 1–255（两只眼睛和嘴是透明的）；`powder_snow_outline` 四边的霜 #80DCEE、alpha 113–255；`vignette` 不透明灰度，中间黑四周亮（平均 #3D3D3D）；`spyglass_scope` 方框、中间 alpha 13 的镜片；`underwater` 蓝色 #2A5EFF、alpha 135–146 | 对照过游戏文件（26.1.2，解码 PNG 统计） |
| 南瓜头、结霜拉伸到全屏 | `Gui.renderTextureOverlay(贴图, alpha)`：从 (0, 0) 到 (屏宽, 屏高) 画整张图；南瓜头 alpha 1，结霜 alpha = 冻结的进度（`getPercentFrozen`） | 凭记忆 |
| 结霜在游戏里是慢慢变浓的 | 冻结进度 140 刻（7 秒）到满 | 凭记忆；这里加上“从外往里结”的缩放，游戏里只是变浓 |
| 暗角 | `Gui.renderVignette`：混合 (ZERO, ONE_MINUS_SRC_COLOR)，颜色是平滑过的亮度，拉伸到全屏；靠近世界边界时颜色是 (0, f, f)，只剩红色通道，画面偏红 | 凭记忆 |
| 望远镜 | `Gui.renderSpyglassOverlay(scale)`：正方形边长 = min(屏宽, 屏高) × scale，放在中间，四周用黑色矩形补满；scale 开始用时是 0.5，每帧 lerp(0.5 × 刻数差, scale, 1.125) | 凭记忆（式子）；“方框”对照过贴图，Minecraft Wiki 也写的是方形的遮罩（见 `mask-iris.md`） |
| 水下 | `ScreenEffectRenderer.renderWater`：UV 横竖 0–4（铺 4 遍、随宽高拉伸），按视角的偏航 / 俯仰 ÷ 64 滚动，颜色乘亮度，alpha 0.1 | 凭记忆。游戏里 0.1 × 贴图的 0.55 只有 0.055，水下的样子主要靠雾，叠层做不出雾；这里强度 1 是 0.55（约 10 倍）；预设起初是 0.8，评审截图里几乎是一面不透明的蓝、盖住了底下的画面，改成 0.45 |
| 南瓜头的滑动、水面的升降、望远镜的退出动作 | 游戏里是一下子出现、一下子消失 | 非原版，为了进入、退出有动作 |
| 声音 | 戴南瓜：`item.armor.equip_generic`；望远镜：`item.spyglass.use` / `stop_using`；头没进水：`ambient.underwater.enter` / `exit`；在细雪里走：`block.powder_snow.step` | 事件 ID 对照过游戏文件；“戴南瓜放 equip_generic”凭记忆 |

## 4. 素材核对

对照的是 26.1.2：本机 `26.1.2.jar` 的文件清单、PNG 尺寸和 `.mcmeta`，资源索引 30 的 `sounds.json`。这台机器没有 1.21.x、1.20.1 的 jar，那两个版本没有核对（`mask-iris.md` 在另一台机器上核对过 `spyglass_scope` 在 26.2、1.21.1、1.20.1 逐像素相同）。

| ID | 26.1.2 | 说明 |
|---|---|---|
| `misc/pumpkinblur` | 在，256 × 256，`blur` | |
| `misc/powder_snow_outline` | 在，256 × 256 | 细雪 1.17 起（凭记忆） |
| `misc/vignette` | 在，256 × 256，`blur` | |
| `misc/spyglass_scope` | 在，256 × 256 | 望远镜 1.17 起（凭记忆） |
| `misc/underwater` | 在，16 × 16 | |
| `minecraft:item.spyglass.use` | 4 个文件 34 KB | 默认 |
| `minecraft:item.spyglass.stop_using` | 3 个文件 18 KB | 默认 |
| `minecraft:item.armor.equip_generic` | 6 个文件 35 KB | 南瓜头预设 |
| `minecraft:block.powder_snow.step` | 10 个文件 96 KB | 结霜预设 |
| `minecraft:ambient.underwater.enter` | 3 个文件 73 KB | 水下预设 |
| `minecraft:ambient.underwater.exit` | 3 个文件 80 KB | 水下预设 |

全部贴图用可选模式取；缺了画纯色的替代：南瓜头是软边的黑框，结霜是四边按噪声起伏的一圈 #80DCEE，暗角是径向渐变（中心 0、角上约 0.82，同贴图），望远镜是十六分之一宽的深色方框加框外的黑，水下是 #2A5EFF、alpha 0.5–0.6 带一点噪声。

## 5. 没做的

- 游戏里的其他视野效果没有做：反胃 / 传送门的扭曲（要原画面，见目录 3.3）、着火（`fire_1` 在画面下方两侧）、窒息在方块里（方块贴图铺满）、失明 / 黑暗（雾）、凋零和中毒的心（不是视野叠层）。
- 水下的雾、水下的颜色变暗没有做：叠层拿不到原画面。
- 望远镜的视野里画面不会放大（拿不到原画面）。

## 6. 没验证的

- 没有在显卡上跑过：画面、T-TPL-3、4、5、基准图以 GitHub Actions 和主会话的评审截图为准。特别是南瓜头滑下来时上方露出画面是否自然、水下强度、结霜放大时边缘的样子都没看过。
- 性能是估算：全屏一次绘制，每像素最多四次 `texelFetch`，1080p 下远在 8 ms 以内（估算，未实测）。
- 没有在剪辑软件里看过导出结果（特别是暗角的压暗程度和游戏里是否一致）。
