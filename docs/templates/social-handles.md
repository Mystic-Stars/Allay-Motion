# 084 账号条 `social-handles`

叠加层。目录第 8 批（频道包装）。合规：不内置任何平台的图标，图标由用户自己选图片；默认图标是几个原版物品的贴图（只在运行时取自用户的游戏文件），模板名和参数标签里没有平台的名字（`docs/template-catalog.md` 5.1）。

## 1. 画面与动画

- **进入**（默认 0.9 秒）：1–4 行从上到下依次出场，下一行晚 `stagger` 秒。每一行整体从左边 24 个界面像素外滑进来，格子回弹放大，图标稍晚弹进格子，账号名淡入。
- **停留**（默认 3 秒）：不动。
- **退出**（默认 0.6 秒）：同样一行行往左滑走、淡出。首末帧什么都没有。
- 三种样式：物品栏格子（`gui/sprites/container/slot`）；整块放在容器面板上（面板是纯色的立体边，游戏里容器面板没有单独的贴图）；名称标签那种 25% 黑底。

## 2. 参数

| 参数 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `rows` | integer | 3（1–4） | |
| `row1Icon` … `row4Icon` | texture，可选用户图片 | `item/writable_book`、`item/name_tag`、`item/filled_map`、`item/goat_horn` | 整张放进 16 × 16 |
| `row1Text` … `row4Text` | text | @你的频道、@你的账号、服务器：play.example.com、每周五更新 | |
| `slotStyle` | enum | 物品栏格子 | 格子 / 容器面板 / 名称标签底 |
| `anchor`、`margin`、`guiScale` | | 左、10、9 | |
| `textColor`、`font` | | 白、`embedded:default` 带阴影 | |
| `inDuration`、`hold`、`outDuration` | duration | 0.9、3、0.6 | `timeline.segments` |
| `stagger` | number | 0.12 秒 | 放不下时按比例压缩 |
| `sound`、`volume` | | `minecraft:entity.item.pickup`、0.5 | 每行进来响一次、音调逐行略升；界面音不带位置 |

预设：容器面板（深灰字、不带阴影、右下、4 行）、一行名称标签底（左下）、两行居中大号、强制 Unicode 字体。

`row3`、`row4` 的参数在 `rows` 小于 3、4 时也显示（`visibleWhen` 只能写“等于 / 不等于”一个值）。

## 3. 依据

| 数值 | 来源 | 可靠程度 |
|---|---|---|
| 格子 18 × 18 | 26.1.2 的 `gui/sprites/container/slot.png` | 对照过游戏文件（读了 PNG 的宽高） |
| 物品 16 × 16 在格子里 (1, 1)，格子之间不留空 | 容器界面（`_lib/ui-container`） | 凭记忆。这里行距 20、空 2，让每行文字分得开 |
| 没有贴图时的格子颜色 #373737 / #FFFFFF / #8B8B8B、面板 #C6C6C6 | 容器贴图里的颜色 | 凭记忆 |
| 容器里的字 #404040、不带阴影 | 容器标题 | 凭记忆 |
| 名称标签底 25% 黑（0x40000000） | 同 nameplate（第 7 批） | 凭记忆 |

## 4. 素材核对（对照 26.1.2）

| ID | 26.1.2 | 没有时 |
|---|---|---|
| `minecraft:gui/sprites/container/slot` | 在 | 画纯色的格子（深、浅两道边和灰底）。1.20.2 之前没有这张单独的精灵，同样画纯色 |
| `item/writable_book`、`item/name_tag`、`item/filled_map`、`item/goat_horn` | 都在 | 用户图片和这些默认图标都是可选贴图：取不到就是空格子，不记警告 |
| `minecraft:entity.item.pickup` | 在，1 个变体约 4 KB | 置空就不响 |
| `minecraft:ui.toast.in`（预设） | 在，约 21 KB | |

## 5. 没做的

- 一行只有一个图标和一段文字；图标后面不画数量、不画物品的附魔光效。
- 面板样式的立体边是简化的直角，游戏的容器面板四个角是圆的（缺一个像素）。

## 6. 没验证的

- 画面在 26.1.2 和没有素材两种情况下看过 16:9 的默认参数和封面（`batch-8.md` 第 6 节）；9:16、1:1 和其他游戏版本没有截图；26.1.2 下全部预设也截过。
- 没在剪辑软件里看过导出结果。
