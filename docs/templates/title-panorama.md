# 036 主菜单 `title-panorama`

`allay.builtin.title-panorama`，标题。第 2 批（`docs/templates/batch-2.md`）。

## 1. 画面与动画

- **进入**（`inDuration`，默认 2 秒）：照游戏第一次打开主菜单时的样子，前一半时间全景图从黑里淡入，后一半标题、标语、按钮和角落文字淡入（游戏里各 1 秒）。
- **停留**（`hold`，默认 4 秒）：全景图一直绕竖直轴慢慢转（`panSpeed` 度每秒，从第一帧起就在转）；标语一秒胀缩两次。`hoverIndex` 不为 0 时，进入完成后 0.6 秒鼠标停到那个按钮上，`click` 打开时在退出前 0.12 秒点下、放点击音效。
- **退出**（`outDuration`，默认 1 秒）：全部一起淡出。
- 没有剪辑点。封面取中间一帧：转到一半的全景图、标题、标语和按钮。

标题区：游戏标志的位置（256 × 44 界面像素，水平居中，上边 y = 30）。按优先级放自己的图片（按比例放进标题区，`imageScale` 再缩放）、游戏标志加“Java 版”字样（`showLogo`，默认关，目录 5.1 用户决定）、自己的文字（`titleSize` 倍字体像素，太宽时缩到标题区的 256 宽）。标语中心在 (w/2 + 90, 70)，斜 20°（右边高），黄色带阴影，大小 = (1.8 − |sin(2π × 秒的小数)| × 0.1) × 100 / (字宽 + 32)。按钮第一排在 h/4 + 48，行距 24，空行多空 12，整行 200 宽、半行两个 98 宽中间空 4。左下角 (2, h − 10) 是版本号，右下角同高度是版权行（默认空）。

全景图：六张面贴图拼成立方体，透视 85°、俯 10°（和 loading-screen 的全景背景同一种投影，`_lib/src/ui-panorama.ts`），上面盖一层 `panorama_overlay`（拉伸铺满）。

在“内容”选择[背景视频](../creator/video.md)后，录像按比例居中裁满舞台，沿用原来的背景淡入淡出时间。标题、标语、按钮和角落文字仍在上层。全景图转速只作用于全景图，清空视频或素材缺失后恢复原来的全景或纯色背景。

## 2. 参数

| 参数 | 类型 | 默认 | 范围 / 选项 |
|---|---|---|---|
| `style` | enum | `java` | 只有一种 |
| `video` | video | 空 | 背景视频，仅取画面 |
| `title` | text | 我的生存日记 / My Survival Series | 最多 40 字 |
| `image` | texture（可选文件） | 空 | 用图片代替标题 |
| `imageScale` | number | 1 | 0.25–2，选了图片才显示 |
| `showLogo` | boolean | false | 用素材里的游戏标志 |
| `splash` | text | 全新一集！ / New episode! | 最多 60 字，留空不显示 |
| `buttons` | text（多行） | 单人游戏、多人游戏、Minecraft Realms、空行、选项… \| 退出游戏 | 最多 8 排 |
| `version` | text | Minecraft 1.21 | 留空不显示 |
| `copyright` | text | 空 | |
| `hoverIndex` | integer | 0 | 0–16 |
| `click` | boolean | true | `hoverIndex` 不为 0 时显示 |
| `titleFont`、`splashFont`、`buttonFont`、`cornerFont` | font | `embedded:default`，带阴影 | |
| `titleSize` | number | 3 | 1–6 |
| `panSpeed` | number | 2 | 0–30 °/s |
| `guiScale` | number | 5 | 1–8，放不下时自动缩小 |
| `inDuration`、`hold`、`outDuration` | duration | 2、4、1 | 0.1–4、0.3–22、0.05–4（三段的上限加起来 30 秒） |
| `clickSound` | sound | `minecraft:ui.button.click` | 可置空 |
| `volume` | number | 0.8 | 0–1 |

预设：系列片头、点“单人游戏”开始、频道主页（订阅按钮）、原版味（游戏标志、版权行）、静止的背景只有标题、强制 Unicode 字体。

## 3. 依据

| 数值 | 来源 | 可靠程度 |
|---|---|---|
| 按钮文字“单人游戏 / Singleplayer”“多人游戏 / Multiplayer”“Minecraft Realms”“选项… / Options...”“退出游戏 / Quit Game”；版权行“Copyright Mojang AB. Do not distribute!” | 26.1.2 的语言文件：`menu.singleplayer`、`menu.multiplayer`、`menu.online`、`menu.options`、`menu.quit`、`title.credits` | 对照过游戏文件 |
| 标志 256 × 44 在 (w/2 − 128, 30)，取 256 × 64 图上的左上 256 × 44；“Java 版”字样 98 × 14 在标志左边 + 88、上边 + 37，取 128 × 16 图上的左上 | 游戏的标志绘制 | 贴图尺寸对照过（`gui/title/minecraft` 1024 × 256、`edition` 512 × 64，正好是 4 倍）；坐标凭记忆 |
| 标语 (w/2 + 90, 70)、−20°、黄色 0xFFFF00、缩放公式 | 游戏的主菜单 | 凭记忆（目录也写了 −20° 和正弦缩放） |
| 按钮第一排 h/4 + 48、行距 24、最后一排前多空 12、半宽 98 | 1.20 起的主菜单 | 凭记忆。游戏里最后一排左右还有语言、辅助功能两个小图标按钮，没有做 |
| 版本号在 (2, h − 10)、版权行右对齐 | 同上 | 凭记忆 |
| 全景图：透视 85°、俯 10°、每刻转 0.1°（约 2°/s） | 1.20.5 起的全景图绘制；loading-screen 用的是同一套 | 凭记忆 |
| 第一次打开时全景图、界面各 1 秒依次淡入 | 游戏行为 | 凭记忆 |

## 4. 素材核对

对照的是本机的 Java 版 26.1.2（客户端 jar 和资源索引 30）。这台机器上没有 26.2 的 jar，也没有 1.21.1、1.20.1，那两个版本凭记忆。

| ID | 26.1.2 | 1.21.1 / 1.20.1 | 缺了怎么办 |
|---|---|---|---|
| `minecraft:gui/title/background/panorama_0`–`5` | jar 里是 1 × 1 的占位图，真图在资源索引里（v0.3.0 起应用读索引里的） | 同样（上一位会话核对过，见 `batch-2.md`） | 六张缺一张就当没有，背景画纯色 #202020 |
| `minecraft:gui/title/background/panorama_overlay` | 同上（jar 里 1 × 1，索引里有真图） | 同上 | 不画 |
| `minecraft:gui/title/minecraft`、`edition` | 有，1024 × 256、512 × 64 | 有（凭记忆） | `showLogo` 时缺了就退回标题文字 |
| `minecraft:gui/sprites/widget/button` 等三张 | 有，九宫格 | 1.21.1 有；1.20.1 没有 | 退回 `gui/widgets`，再没有画纯色按钮 |
| 音效 `minecraft:ui.button.click` | 有（7 KB） | 有（凭记忆） | 置空即无声 |

没有任何原版素材时：纯色背景、文字标题、黄色标语、纯色按钮，文字落到内嵌的 Unifont。

## 5. 没做的

- 游戏的随机标语（`texts/splashes.txt`）：标语是用户写的文字。
- 语言、辅助功能两个图标按钮、Realms 的通知图标、左下角的“Minecraft 演示版”等字样。
- 1.20.4 及更早全景图的上下摆动（俯角随时间正弦变化）：只做 1.20.5 起固定俯 10°。
- 基岩版。

## 6. 没验证的

- 没在真实的原版素材上看过画面：全景图的面朝向、投影只和 loading-screen 的写法一致，没有和游戏截图逐帧对照。
- 没在剪辑软件里看过导出结果。
- 性能是估算（见 `batch-2.md`）：全景图是一个全屏四边形的着色器（每个像素一次立方体查找），加压暗图、标题、标语、5 个按钮、两行角落文字，约 15 次绘制调用；`update` 只改转角、不透明度、标语缩放。
