# 085 对决 `versus-screen`

标题。目录第 8 批（频道包装）。无原版出处，是对战视频常见的对决画面。皮肤只用游戏文件里的默认皮肤或用户自己导入的图片，不按玩家名联网取（硬性规则 10，`docs/template-catalog.md` 5.1）。

## 1. 画面与动画

- **进入**（默认 0.9 秒）：前 45% 里背景的两块从两边推进来，中间是一条斜的分界；从 25% 起两张头像（皮肤的脸 + 帽子层，帽子层大半个像素一圈）带着名字从画面外冲过来，越冲越快，在进入结束时撞上。
- **撞上**：白闪（0.25 秒里从 0.7 降到 0）、整个画面抖一下（0.4 秒衰减的正弦）、两张头像被弹回去一点再回原位、分界线亮起来；0.08 秒后中间的“VS”从 3 倍大砸下来，0.25 秒落到原大再轻轻回弹。
- **停留**（默认 2.2 秒）：两张头像错开半个周期轻轻上下浮。
- **退出**（默认 0.5 秒）：背景退回两边、头像和字淡出。首末帧什么都没有。
- 横屏（宽 ≥ 高）左右对撞；竖屏上下对撞（A 在上），分界线横着斜。封面（中间一帧）是撞上之后的完整画面。

## 2. 参数

| 参数 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `nameA`、`nameB` | text | 史蒂夫、爱丽克斯（en：Steve、Alex） | |
| `skinA`、`skinB` | texture，可选用户图片 | `entity/player/wide/steve`、`entity/player/wide/alex` | 取脸和帽子层 |
| `vsText` | text | VS | |
| `colorA`、`colorB`、`lineColor` | color（chat） | #0000AA、#AA0000、白 | |
| `bgOpacity` | number | 1 | 调小透出下面的画面 |
| `headScale`、`shake`、`flash` | number | 1、1、1 | |
| `vsColor`、`vsFont`、`nameFont` | | #FFFF55、粗体带阴影；带阴影 | `embedded:default` |
| `inDuration`、`hold`、`outDuration` | duration | 0.9、2.2、0.5 | `timeline.segments` |
| `impactSound`、`volume` | | `minecraft:block.anvil.land`、0.8 | 界面上的冲击，不带位置 |
| `vsSound`、`vsVolume` | | `minecraft:entity.player.attack.crit`、0.6 | VS 落定时 |

预设：爆炸声、抖得更狠（绿对紫）；半透明背景；队伍对决（蓝队、红队）；强制 Unicode 字体。

## 3. 依据

| 数值 | 来源 | 可靠程度 |
|---|---|---|
| 脸 (8, 8, 8, 8)、帽子层 (40, 8, 8, 8)，64 × 32 的旧皮肤按高度换算 | 皮肤的布局 | 凭记忆（和 nameplate 同一套数） |
| 帽子层比脸大 0.5 像素一圈（8 → 9） | 玩家模型外层的膨胀 | 凭记忆 |
| 默认皮肤路径 `entity/player/wide/steve`、`wide/alex`；1.19.3 之前是 `entity/steve`、`entity/alex` | 26.1.2 的 jar 里有前两个 | 对照过游戏文件（26.1.2）；旧路径凭记忆 |
| 版式、动作、颜色 | 模板自己的设计 | — |

## 4. 素材核对（对照 26.1.2）

| ID | 26.1.2 | 没有时 |
|---|---|---|
| `entity/player/wide/steve`、`entity/player/wide/alex` | 在 | 依次试旧路径 `entity/steve`、`entity/alex`（可选贴图）；都没有画纯色的方块头像（两种肤色），不记警告 |
| `minecraft:block.anvil.land` | 在，1 个变体约 11 KB | 置空就不响 |
| `minecraft:entity.generic.explode`（预设） | 在，4 个变体约 105 KB | |
| `minecraft:entity.player.attack.crit` | 在，3 个变体约 27 KB | |

## 5. 没做的

- 只有两方；三方、四方的混战版式没做。
- 头像是平的脸，不是转动的玩家头颅模型（要 P4 的长方体模型）。

## 6. 没验证的

- 画面在 26.1.2 和没有素材两种情况下看过 16:9 的默认参数和封面（`batch-8.md` 第 6 节）；9:16、1:1 和其他游戏版本没有截图；预设没有截图，只按代码核对。
- 没在剪辑软件里看过导出结果。
