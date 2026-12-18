# 034 入睡 `sleep-fade`

`allay.builtin.sleep-fade`，转场。第 2 批（`docs/templates/batch-2.md`）。

## 1. 画面与动画

- **进入**（`inDuration`，默认 2 秒；游戏里 100 刻 = 5 秒，见“游戏原速”预设）：躺上床，床上的界面打开（底部的“起床”按钮、聊天输入框和闪烁的光标、动作栏里“1/1名玩家已入睡”，0.15 秒淡入），同时整屏蒙上 0x101020 的深蓝黑。前 85% 照游戏线性升到 220/255，**最后 15% 再补到全不透明**：游戏里的蒙层最多到 220/255，转场在剪辑点必须完全盖住画面。
- **停留**（`hold`，默认 0.6 秒）：全黑，界面还在；剪辑点在正中。
- **退出**（`outDuration`，默认 1 秒；游戏里 10 刻）：醒来，界面关上，蒙层从全黑退到没有（天亮渐显）。`wake` 选“点‘起床’”时，退出前 0.4 秒鼠标停到按钮上（亮边），退出开始时点下、放点击音效。
- 剪辑点那一帧是全不透明的深蓝黑，按钮、输入框和提示在它上面。

## 2. 参数

| 参数 | 类型 | 默认 | 范围 / 选项 |
|---|---|---|---|
| `style` | enum | `java` | 只有一种 |
| `showButton` | boolean | true | |
| `buttonText` | text | 起床 / Leave Bed | 最多 40 字 |
| `line` | text | 1/1名玩家已入睡 / 1/1 players sleeping | 可用格式码，留空不显示 |
| `lineStyle` | enum | `actionbar` | `actionbar`、`chat` |
| `showChat` | boolean | true | |
| `wake` | enum | `morning` | `morning`、`leaveBed` |
| `buttonFont`、`chatFont` | font | `embedded:default`，带阴影 | |
| `guiScale` | number | 5 | 1–8，放不下时自动缩小 |
| `inDuration`、`hold`、`outDuration` | duration | 2、0.6、1 | 0.2–8、0.1–5、0.2–8 |
| `easing` | easing | `linear` | 进入、退出的进度都过它 |
| `sleepSound` | sound | 无 | 游戏里躺下没有声音 |
| `clickSound` | sound | `minecraft:ui.button.click` | 只在 `wake = leaveBed` 时有用 |
| `volume` | number | 0.8 | 0–1 |

预设：睡一觉到第二天（“今夜将在睡梦中度过”）、游戏原速（5 秒入睡、0.5 秒醒来）、点“起床”（聊天栏里“0/2名玩家已入睡”）、只有渐暗、强制 Unicode 字体。

## 3. 依据

| 数值 | 来源 | 可靠程度 |
|---|---|---|
| “起床 / Leave Bed”、“%s/%s名玩家已入睡 / %s/%s players sleeping”、“今夜将在睡梦中度过 / Sleeping through this night” | 26.1.2 的语言文件：`multiplayer.stopSleeping`、`sleep.players_sleeping`、`sleep.skipping_night` | 对照过游戏文件 |
| 蒙层颜色 0x101020、最大 220/255、100 刻升满；醒来时 10 刻退去 | 游戏抬头显示的睡觉蒙层 | 凭记忆 |
| 床上的界面是打开的聊天框：输入框底 (2, h − 14)–(w − 2, h − 2)、0x80000000，文字从 (4, h − 12)，光标 300 毫秒亮灭 | 游戏的聊天界面 | 凭记忆 |
| “起床”按钮 200 宽，(w/2 − 100, h − 40) | 床上的界面 | 凭记忆 |
| 多人睡觉的提示显示在动作栏（h − 68 处居中） | 游戏行为 | 凭记忆 |
| 聊天栏一行的位置（左下，高 9） | 游戏的聊天栏 | 凭记忆，只是近似 |

## 4. 素材核对

对照的是本机的 Java 版 26.1.2。这台机器上没有 26.2 的 jar，也没有 1.21.1、1.20.1，那两个版本凭记忆。

| ID | 26.1.2 | 1.21.1 / 1.20.1 | 缺了怎么办 |
|---|---|---|---|
| `minecraft:gui/sprites/widget/button`、`button_highlighted`、`button_disabled` | 有，200 × 20，九宫格 | 1.21.1 有；1.20.1 没有（凭记忆） | 退回 `gui/widgets`，再没有画纯色按钮 |
| `minecraft:gui/widgets` | 没有 | 1.20.1 有（凭记忆） | 同上 |
| 音效 `minecraft:ui.button.click` | 有（7 KB） | 有（凭记忆） | 置空即无声 |

没有任何原版素材时：蒙层、输入框、提示照常（都是纯色和文字），按钮是纯色的，文字落到内嵌的 Unifont。

## 5. 没做的

- 床上界面里聊天的历史消息：只做一行提示。
- 躺下时视角压低、床的模型：模板是叠加层，底下是用户自己的视频。
- 游戏蒙层的上限 220/255 没有照搬：转场要在剪辑点盖满，最后 15% 补到全黑（第 1 节）。
- 基岩版。

## 6. 没验证的

- 没在真实的原版素材上看过画面。
- 没在剪辑软件里看过导出结果。
- 性能是估算（见 `batch-2.md`）：蒙层、输入框和提示的底（一批）、光标、提示文字、按钮，约 6 次绘制调用；`update` 只改不透明度。
