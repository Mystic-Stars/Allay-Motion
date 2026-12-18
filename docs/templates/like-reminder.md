# 081 点赞提醒 `like-reminder`

叠加层。目录第 8 批（频道包装）。合规：用游戏里的生命值心代替拇指，不带任何视频平台的图形，名字和标签里没有平台的名字（`docs/template-catalog.md` 5.1）。默认文字“点赞 / Like”（用户 2026-11-30 决定接受这个通用词）。

## 1. 画面与动画

- **进入**（默认 0.5 秒）：一颗空心（容器）回弹着放大出来，随后文字从左边滑进来、淡入。
- **停留**（默认 2.4 秒）：在前 60% 里分 `fillSteps` 步填满（`rise`：满心的贴图从下往上露出整行；`halves`：游戏里回血那样先半颗再一颗）。每一步容器白闪 0.15 秒（游戏里回血时心的容器闪白）、心弹一下，响一声经验球，音调一步比一步高。满了之后心往上跳 4 个界面像素、放大到 1.35 再落回，迸出 `burst` 颗小爱心（`particle/heart`），往上半圈飞出、越飞越慢、往上飘、最后缩没；同时响一声升级。
- **退出**（默认 0.4 秒）：文字先淡出，心缩没。首末帧什么都没有。
- 封面（中间一帧）是已经填满、刚跳起来的心和文字。

## 2. 参数

| 参数 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `label` | text | 点赞（en：Like） | 心右边的一行字，留空只有心 |
| `heartStyle` | enum | 普通 | 普通、极限模式、伤害吸收（金心）、冰冻、中毒、凋零 |
| `fillMode` | enum | 从下往上 | 或者“半颗、一颗” |
| `fillSteps` | integer | 3（1–9） | 只在“从下往上”时 |
| `burst` | integer | 7（0–12） | 迸出的小爱心 |
| `anchor`、`margin`、`guiScale` | | 左下、10、16 | |
| `labelColor`、`labelFont` | | 白、`embedded:default` 带阴影 | |
| `inDuration`、`hold`、`outDuration` | duration | 0.5、2.4、0.4 | `timeline.segments` |
| `fillSound`、`volume` | | `minecraft:entity.experience_orb.pickup`、0.6 | 界面音，不带位置 |
| `burstSound`、`burstVolume` | | `minecraft:entity.player.levelup`、0.5 | |
| `seed` | seed | 81 | 小爱心的方向和快慢 |

预设：金心居中大号（9 步）、极限模式回血（半颗、一颗）、只有心（右上角）、强制 Unicode 字体。

## 3. 依据

| 数值 | 来源 | 可靠程度 |
|---|---|---|
| 心 9 × 9 | 26.1.2 的 `gui/sprites/hud/heart/full.png`、`container.png` | 对照过游戏文件（读了 PNG 的宽高） |
| 小爱心 8 × 8 | 26.1.2 的 `particle/heart.png` | 对照过游戏文件 |
| 旧图集 `gui/icons`：容器 x = 16、闪白的容器 x = 25，满心 52 起每种 36 一档、半心 + 9，极限模式 y = 45，吸收 160、冰冻 178 | 和 hud-status（第 1 批）同一套数 | 凭记忆 |
| 回血时容器闪白 | 游戏的生命值显示 | 凭记忆（闪多久没有核对，这里取 0.15 秒） |
| 一行行填、跳一下、迸发、音调递升 | 模板自己的设计（游戏里一颗心只有空、半、满三种） | — |
| 小爱心往上飘 | 村民、繁殖时爱心粒子的样子 | 凭记忆 |

## 4. 素材核对（对照 26.1.2）

| ID | 26.1.2 | 没有时 |
|---|---|---|
| `gui/sprites/hud/heart/` 下：`full`、`half`、`container`、`container_blinking`，以及 `hardcore_*`、`container_hardcore*`、`absorbing_*`、`frozen_*`、`poisoned_*`、`withered_*` | 都在 | 满心或容器缺一张就整体退回旧图集 `gui/icons`；再没有画纯色（红色填充、深色底，各样式各自的颜色） |
| `minecraft:gui/icons` | 26.1.2 没有（1.20.2 起拆成了单张精灵） | 只在 1.20.1 及更早的素材里用；没有核对 |
| `particle/heart` | 在 | 纯红的小方块 |
| `minecraft:entity.experience_orb.pickup` | 在，1 个变体约 8 KB | 置空就不响 |
| `minecraft:entity.player.levelup` | 在，1 个变体约 16 KB | 同上 |

吸收的心在游戏里没有极限模式以外的“半颗”闪白等变体差异，这里都按同一套名字取；26.1.2 里各样式的 `*_half` 都在。

## 5. 没做的

- 一整排心（像 HUD 上那样十颗）没做：这个模板讲的是“一颗心被填满”，一排心的画法在 hud-status 里。
- 游戏里低血量时心会抖、回血时整排闪，这里只闪当前这一颗。

## 6. 没验证的

- 画面在 26.1.2 和没有素材两种情况下看过 16:9 的默认参数和封面（`batch-8.md` 第 6 节）；9:16、1:1 和其他游戏版本没有截图；预设没有截图，只按代码核对。
- 旧图集的坐标、闪白时长凭记忆，没在 1.20.1 素材上看过；列进了 `docs/review/templates/batch-8-human-check.md`。
- 没在剪辑软件里看过导出结果。
