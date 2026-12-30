# 057 地图路线 `allay.builtin.map-route`

叠加层。第 6 批（`docs/templates/batch-6.md`）。地图的纸面和标记用 `_lib/src/item-map.ts`（和 023 `map-unfold` 共用）。

## 1. 画面与动画

- **进入**（`inDuration`，`easing` 默认 `backOut`）：地图从停靠的那一边滑进来（左右停靠的横着进，上、中、下的竖着进），带一点回弹，同时从斜 14°（竖着进的 10°）摆正。起点整张纸在画外。
- **停留**（`hold`，“走路线”）：先停 8%，玩家标记（`map/decorations/player`）在 8%–82% 里沿路线匀速走，朝向随每一段转（对齐到 22.5° 一格，同游戏地图标记只有 16 个方向）；身后一划一划画出虚线（每划 4 个地图像素、空 3、粗 1.6，跨拐点截断、不重新起头）。起点是一个目标点标记（`target_point`），终点是红叉（`red_x`），走到时红叉放大一下（0.25 秒，最大 1.6 倍），响到达音效。
- **退出**（`outDuration`）：地图朝来的方向滑回画外，往另一边斜。

纸面 142 × 142 个地图像素（内容区 128 × 128），默认一个地图像素 3.2 个设计单位（整张约 454，1080p 下约占高度的 42%），放不下时整体缩小。`image` 可以把自己的图铺在内容区上当地形。

在“外观”选择[地图视频](../creator/video.md)后，录像居中裁成正方形显示在地图内容区内，路线、玩家标记与红叉保留在上方。清空视频或素材缺失后，画面沿用原来的图片或空白地图纸。

## 2. 参数表

| 参数 | 类型 | 默认值 | 范围 / 选项 |
|---|---|---|---|
| `points` | text（多行） | 6 个点（见 manifest） | 一行“x, y”，0–128，2–32 个点；解析不出两个点时用默认路线 |
| `showTarget` | boolean | true | 终点红叉 |
| `video` | video | 空 | 地图视频，仅取画面 |
| `image` | texture（可选用户文件） | 空 | 地图内容 |
| `mapTint` | color | `#FFFFFF` | |
| `routeColor` | color | `#6B2B14` | |
| `anchor` | enum | `topRight` | 九个停靠位置 |
| `scale` | number | 3.2 | 1–7 |
| `margin` | number | 40 | 0–200 |
| `easing` | easing | `backOut` | 滑入 |
| `inDuration` / `hold` / `outDuration` | duration | 0.5 / 3 / 0.4 | 0.1–3 / 0.5–20 / 0.1–3 |
| `sound` | sound | `minecraft:ui.cartography_table.take_result` | 出现时 |
| `arriveSound` | sound | `minecraft:block.note_block.pling` | 到达红叉时 |
| `volume` | number | 0.8 | 0–1 |

预设：寻宝（暖色纸、红色路线、7 个点）、画面中间的大地图、短途（左下角、不带红叉）。

## 3. 依据表

| 数值 | 来源 | 可靠程度 |
|---|---|---|
| 标记 8 × 8（`map/decorations/*`） | 26.1.2 jar | 对照过游戏文件 |
| 标记 16 个方向 | `MapDecoration` 的 rotation 是 0–15 | 凭记忆 |
| 纸面 142、内容区 128 | 见 `map-unfold.md` | 凭记忆 |
| 1.20.5 之前的图集序号（玩家 0、目标点 5、红叉 26） | `MapDecoration.Type` 的顺序 | 凭记忆 |
| 虚线、走路的节奏、红叉的弹跳 | 自己定的（游戏的地图上没有路线） | 不是游戏数值 |

## 4. 素材核对（对照的是 26.1.2）

| ID | 26.1.2 | 更早的版本 | 缺了怎样 |
|---|---|---|---|
| `minecraft:map/map_background` | 在，64 × 64 | 在（凭记忆） | 纸色的底 |
| `minecraft:map/decorations/player`、`target_point`、`red_x` | 在，各 8 × 8 | 1.20.5 起；之前试 `map/map_icons` 的格子 | 玩家白色、起点墨色、红叉红色的小方块 |
| `minecraft:ui.cartography_table.take_result` | 在（3 个变体） | — | — |
| `minecraft:block.note_block.pling` | 在 | — | — |

## 5. 没做的

- 地图上没有探索过的地形颜色；要地形就用 `image`。
- 玩家标记走出地图边缘时游戏会换成 `player_off_map`；路线钳在内容区里，不会走出去，没做。

## 6. 没验证的

- 画面没截图看过之前，不保证虚线的粗细在 1080p 下好看。
- 旧图集的格序号凭记忆。
- 没在剪辑软件里看过导出结果。
