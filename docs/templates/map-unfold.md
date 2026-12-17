# 023 展开地图 `allay.builtin.map-unfold`

转场。第 6 批（`docs/templates/batch-6.md`）。地图的纸面和标记用 `_lib/src/item-map.ts`（和 057 `map-route` 共用）。

## 1. 画面与动画

- **进入**（`inDuration`，`easing` 默认先快后慢）：一张地图从画面下方举起来。起点是缩到 0.42、平拿着（纸面上边往远处倒约 60°）、整块在画面下边之外；前 60% 举到画面中间、立起来，后 65% 凑近镜头放大到铺满（两段有重叠）。透视相机（垂直视角 40°），立起时上边远、下边近，看得出纸是平的。
- **剪辑点**：纸正对镜头、在正中、内容区（128 / 142）盖住画面的长边再大 2%，四周的纸边在画外。纸面下垫一层不透明的纸色，剪辑点不透明。纸上可以有一行标题（墨色、不带阴影、画面中线偏上 0.17 H，太长时换行）和玩家标记（画面中心偏下）。
- **退出**（`outDuration`，加速）：地图先离开面前缩回手里，再往下放出画面，往另一边歪一点。

## 2. 参数表

| 参数 | 类型 | 默认值 | 范围 / 选项 |
|---|---|---|---|
| `title` | text | “新的旅程” / “A New Journey” | 最多 40 字；空 = 只有纸 |
| `titleFont` | font | `embedded:default`，不带阴影 | |
| `marker` | boolean | true | 玩家标记 |
| `paperTint` | color | `#FFFFFF` | 乘在纸面上 |
| `titleColor` | color（chat 色板） | `#3F2F1E` | |
| `titleScale` | number | 1.3 | 0.6–3，一个字体像素占几个地图像素 |
| `easing` | easing | `cubicOut` | 举起的缓动 |
| `inDuration` / `hold` / `outDuration` | duration | 0.8 / 0.3 / 0.6 | 0.2–3 / 0–3 / 0.2–3 |
| `sound` | sound | `minecraft:ui.cartography_table.take_result` | 可为空；开始举起时 |
| `volume` | number | 0.8 | 0–1 |

预设：藏宝图（暖色纸、红字）、章节标题（不带标记）、空白地图、慢慢展开、强制 Unicode 字体。

## 3. 依据表

| 数值 | 来源 | 可靠程度 |
|---|---|---|
| `map_background` 64 × 64；`map/decorations/player` 8 × 8 | 26.1.2 jar | 对照过游戏文件 |
| 手持地图时纸面画在地图像素 −7 到 135（内容 128，四周各 7） | `ItemInHandRenderer.renderMap` | 凭记忆 |
| 标记 8 × 8 个地图像素 | `MapRenderer`（−1 到 1 的方片放大 4 倍） | 凭记忆 |
| 1.20.5 之前标记在 `map/map_icons` 图集里（128 × 128，16 个一行，玩家 0 号） | `MapDecoration.Type` 的顺序 | 凭记忆 |
| 举起、凑近、放下的姿态和时间段 | 自己定的动作，参照游戏里双手拿地图低头 / 抬头时地图的样子 | 凭记忆（不是游戏数值） |

## 4. 素材核对（对照的是 26.1.2）

| ID | 26.1.2 | 更早的版本 | 缺了怎样 |
|---|---|---|---|
| `minecraft:map/map_background` | 在，64 × 64 | 1.20.1、1.21.1 也在（凭记忆） | 纯纸色的底（`#D6C7A1` 乘 `paperTint`） |
| `minecraft:map/decorations/player` | 在，8 × 8 | 1.20.5 起才有；之前试 `map/map_icons` 的 0 号格（可选贴图，按“新 → 旧”） | 墨色小方块 |
| `minecraft:ui.cartography_table.take_result` | 在（3 个变体） | 1.14 起有（凭记忆） | — |

## 5. 没做的

- 游戏里双手拿地图时看得见两只手臂；手要玩家模型（P4），没做。
- 地图内容区是空白的纸（没有探索过的地形颜色）；要画地形就是自己画像素图，不做。057 `map-route` 可以用自己的图当地图内容。

## 6. 没验证的

- 只在代码上核对过三种画幅的覆盖（T-TPL-C023-3）；画面没截图看过之前，不保证纸的倾角好看。
- `map/map_icons` 旧图集的格序号凭记忆，1.20.1 下标记可能取错一格。
- 没在剪辑软件里看过导出结果。
