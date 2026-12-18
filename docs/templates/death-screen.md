# 033 死亡画面 `death-screen`

`allay.builtin.death-screen`，叠加层。第 2 批（`docs/templates/batch-2.md`）。

## 1. 画面与动画

- **进入**（`inDuration`，默认 0.3 秒）：整屏的红色竖直渐变、两倍大的标题“你死了！”、死因、分数行和两个按钮一起淡入；进入开始时放死亡音效。游戏里死亡画面是直接出现的，淡入是这里加的（首帧要全透明）。
- **停留**（`hold`，默认 3.5 秒）：按钮一开始是不可用的样子（暗的按钮、灰字），画面出现 1 秒后（游戏里是 20 刻）变成可用。再过 0.5 秒，鼠标停到 `hoverButton` 选的按钮上（亮边）；`click` 打开时在退出开始前 0.15 秒点下，放点击音效，画面随即关上。
- **退出**（`outDuration`，默认 0.3 秒）：整体淡出。
- 没有剪辑点。封面取中间一帧：红色的底、标题、死因、分数和两个按钮。

停留太短、放不下“1 秒后可用”时，可用的时刻压到停留阶段的一半，悬停、点击按剩下的时间排（`layout.ts` 的 `beats`）。

## 2. 参数

| 参数 | 类型 | 默认 | 范围 / 选项 |
|---|---|---|---|
| `style` | enum | `java` | 只有一种（Java 版 1.20 起）；旧的按钮贴图按素材自动退回 |
| `title` | text | 你死了！ / You Died! | 最多 40 字，两倍大，留空不显示 |
| `cause` | text | Steve从高处摔了下来 / Steve fell from a high place | 可用格式码，留空不显示 |
| `score` | text | 分数：§e0 / Score: §e0 | 可用格式码，留空不显示 |
| `buttons` | text（多行） | 重生、标题屏幕 / Respawn、Title Screen | 最多两行 |
| `hoverButton` | enum | `first` | `none`、`first`、`second` |
| `click` | boolean | true | `hoverButton` 不是 `none` 时显示 |
| `titleFont`、`textFont`、`buttonFont` | font | `embedded:default`，带阴影 | |
| `guiScale` | number | 5 | 1–8，放不下时自动缩小 |
| `inDuration`、`hold`、`outDuration` | duration | 0.3、3.5、0.3 | 0.05–3、0.5–20、0.05–3 |
| `deathSound` | sound | `minecraft:entity.player.death` | 可置空 |
| `clickSound` | sound | `minecraft:ui.button.click` | 可置空 |
| `volume` | number | 0.8 | 0–1 |

预设：你死了，点重生；极限模式（“游戏结束！”、“旁观世界”，悬停第二个按钮）；掉进岩浆；片尾：订阅数代替分数；强制 Unicode 字体。

## 3. 依据

| 数值 | 来源 | 可靠程度 |
|---|---|---|
| 标题“你死了！ / You Died!”、极限模式“游戏结束！ / Game Over!”、按钮“重生 / Respawn”“旁观世界 / Spectate World”“标题屏幕 / Title Screen”、“分数：%s / Score: %s”、死因“%1$s从高处摔了下来”“%1$s试图在熔岩里游泳”“%1$s被%2$s杀死了” | 26.1.2 的 `en_us.json`（jar）和 `zh_cn.json`（资源索引 30）：`deathScreen.title`、`deathScreen.title.hardcore`、`deathScreen.respawn`、`deathScreen.spectate`、`deathScreen.titleScreen`、`deathScreen.score.value`、`death.fell.accident.generic`、`death.attack.lava`、`death.attack.mob` | 对照过游戏文件 |
| 渐变 0x60500000（上）→ 0xA0803030（下） | 游戏的死亡画面 | 凭记忆（目录也是这个数） |
| 标题放大 2 倍、上边 y = 60（放大前 30）；死因 y = 85、分数 y = 100，都居中、白字带阴影；分数的数字黄色 | 同上 | 凭记忆 |
| 按钮宽 200、左边 w/2 − 100、上边 h/4 + 72 和 h/4 + 96 | 同上 | 凭记忆 |
| 按钮 20 刻后才可用 | 同上 | 凭记忆（目录也是这个数） |
| 死亡音效 `entity.player.death`、点击音效 `ui.button.click` | 26.1.2 的 `sounds.json`（资源索引 30） | 事件 ID 对照过游戏文件；“画面出现时放死亡音效”是这里的编排 |

## 4. 素材核对

对照的是本机的 Java 版 26.1.2（客户端 jar 和资源索引 30）。这台机器上没有 26.2 的 jar，也没有 1.21.1、1.20.1，那两个版本凭记忆。

| ID | 26.1.2 | 1.21.1 / 1.20.1 | 缺了怎么办 |
|---|---|---|---|
| `minecraft:gui/sprites/widget/button`、`button_highlighted`、`button_disabled` | 有，200 × 20，九宫格 | 1.21.1 有；1.20.1 没有（1.20.2 加的，凭记忆） | 退回 `gui/widgets`（y = 66 / 86 / 46，两半拼接），再没有画纯色按钮 |
| `minecraft:gui/widgets` | 没有 | 1.20.1 有（凭记忆） | 同上 |
| 音效 `minecraft:entity.player.death` | 有（`damage/hit1–3`，共 23 KB） | 有（凭记忆） | 置空即无声 |
| 音效 `minecraft:ui.button.click` | 有（7 KB） | 有（凭记忆） | 置空即无声 |
| 字体 `embedded:default`、`embedded:uniform` | 随应用内嵌 | — | — |

没有任何原版素材时：渐变和文字照常，按钮是纯色的（黑边灰底，悬停时白边，不可用时更暗），文字落到内嵌的 Unifont。

## 5. 没做的

- 死因文字悬停时的提示（游戏里死因里的名字可以悬停）、聊天栏里同时出现的死亡消息。
- 背后的世界（玩家倒下、变红）：模板是叠加层，底下是用户自己的视频。
- 基岩版的死亡画面。
- 极限模式不单列成 `style`：和普通模式只差文字，做成了预设。

## 6. 没验证的

- 没在真实的原版素材上看过画面；九宫格按钮、旧图集两半拼接、纯色回退只有代码和单元测试。
- 没在剪辑软件里看过导出结果。
- 性能是估算（见 `batch-2.md`）：底、标题、两行文字（分数行两段）、两个按钮（各一个可见精灵和一份文字），约 9 次绘制调用；`update` 只改不透明度和按钮状态。
