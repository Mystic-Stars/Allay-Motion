# 080 订阅按钮 `subscribe-button`

叠加层。目录第 8 批（频道包装）。合规：不带任何视频平台的标志和图形（`docs/template-catalog.md` 5.1）。按钮和钟都是游戏里的东西，指针是自己画的箭头；模板名和参数标签里没有平台的名字。默认文字用“订阅 / 已订阅”（用户 2026-11-30 决定接受这两个通用词）。

## 1. 画面与动画

- **进入**（`inDuration`，默认 0.5 秒）：按钮（和右边的钟）从下面 12 个界面像素处滑上来、淡入；钟跟着放大出来（物品图标不能改不透明度，所以用缩放）。
- **停留**（`hold`，默认 2.6 秒）：指针从按钮右下方沿一条略弯的路走 0.6 秒到按钮上，尖端一进按钮，按钮换成悬停的样子；停 0.2 秒后在 `pressAt` 处按下：“咔哒”一声、整体在 0.12 秒里缩到 0.94 再回来，文字换成 `labelAfter`，按钮变成不可用的灰色（`afterStyle = normal` 时不变）；0.1 秒后钟被敲响，照游戏里钟的公式摇 50 刻。按下之后指针往右下退开一点。
- **退出**（`outDuration`，默认 0.4 秒）：往下滑走、淡出，钟缩没。首末帧全透明（`_lib/timing` 的时间窗）。
- 封面（中间一帧，1.75 秒）是刚按下的“已订阅”和正在摇的钟。

## 2. 参数

| 参数 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `label` / `labelAfter` | text | 订阅 / 已订阅（en：Subscribe / Subscribed） | 按下前后的文字，最长 32 |
| `afterStyle` | enum | `disabled` | 按下后变灰 / 不变 |
| `showBell` | boolean | 开 | 按钮右边的钟 |
| `cursor` | boolean | 开 | 画指针；关掉时按钮自己按下 |
| `anchor`、`margin` | enum、number | 下、16 | 九个停靠位置；边距是界面像素 |
| `guiScale` | number | 9（1–16） | 放不下时自动缩小 |
| `labelFont` | font | `embedded:default`，带阴影 | |
| `inDuration`、`hold`、`outDuration` | duration | 0.5、2.6、0.4 | `timeline.segments` |
| `pressAt` | number | 0.45（0–1） | 按下在停留阶段里的位置；画指针时至少等指针走到（0.8 秒） |
| `clickSound`、`volume` | sound、number | `minecraft:ui.button.click`、0.7 | 界面音，不带位置 |
| `bellSound`、`bellVolume` | sound、number | `minecraft:block.bell.use`、0.5 | 只在显示钟时出现 |

预设：关注（不变灰）、右下角没有指针、加入（没有钟、居中放大）、强制 Unicode 字体。

## 3. 依据

| 数值 | 来源 | 可靠程度 |
|---|---|---|
| 按钮 20 高，三种状态的精灵和旧图集 `gui/widgets` | `_lib/ui-button`（第 2 批） | 对照过游戏文件（26.1.2 的三张精灵在）；旧图集坐标见第 2 批文档 |
| 按钮文字白色带阴影、不可用时 #A0A0A0 | `_lib/ui-button` | 凭记忆（第 2 批） |
| 按钮宽 = 文字 + 两边各 12、最窄 64 | 自己定的（游戏按钮多是 150 或 200 宽，这里跟着文字走） | — |
| 钟被敲响后摇 50 刻，角度 = sin(f/π) / (4 + f/3) 弧度 | 游戏钟的方块实体渲染 | 凭记忆 |
| 游戏里按下按钮没有画面上的变化，只有声音 | — | 凭记忆。整体缩一下是模板加的，让剪辑里看得出“按下了” |
| 指针 | 游戏用的是系统指针，没有贴图；箭头是自己画的 16 × 10 | — |

## 4. 素材核对（对照 26.1.2）

| ID | 26.1.2 | 没有时 |
|---|---|---|
| `minecraft:gui/sprites/widget/button`、`button_highlighted`、`button_disabled` | 在 | 退回旧图集 `gui/widgets`，再没有画纯色按钮（`_lib/ui-button`） |
| 物品 `minecraft:bell`（贴图 `item/bell`） | 在，物品目录里有 | 可选句柄；缺了画一块金色方块 |
| `minecraft:ui.button.click` | 在，1 个变体约 7 KB | 置空就不响 |
| `minecraft:block.bell.use` | 在，6 个变体约 128 KB | 同上 |

1.21.1、1.20.1 没有在本机核对：按钮精灵 1.20.2 起才有，更早的版本走旧图集（第 2 批的做法）。

## 5. 没做的

- 游戏里按钮上的文字太长时是滚动显示，这里整体缩小（`_lib/ui-button`）。
- 钟只画物品图标在平面里摇，不是方块形态的钟（钟的方块模型要拼长方体，图标更像“提醒”）。

## 6. 没验证的

- 画面在 26.1.2 和没有素材两种情况下看过 16:9 的默认参数和封面（`batch-8.md` 第 6 节）；9:16、1:1 和其他游戏版本没有截图；26.1.2 下全部预设也截过。
- 钟摇的公式、按钮的颜色是凭记忆的，列进了 `docs/review/templates/batch-8-human-check.md`。
- 没在剪辑软件里看过导出结果。
