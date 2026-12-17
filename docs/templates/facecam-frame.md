# 090 摄像头边框 `facecam-frame`

`allay.builtin.facecam-frame`，叠加层，第 8 批（频道包装）。代码在 `packages/templates/facecam-frame/`，版式和分段时间在 `src/layout.ts`，验收测试 `tests/unit/T-TPL-C090.facecam-frame.test.ts`。

## 1. 画面与动画

- **进入**（`inDuration`，默认 1.4 秒）：框上的方块按 `buildOrder` 一块块从上面两块高的地方落下、带一点转角、回弹到位（前 75%），落定时响放置声；框搭好后名牌从框下沿的中点往下展开（70%–100%），名字随后显出来。
- **停留**（`hold`，默认 4 秒）：名牌挂好后像挂着的牌子那样晃几下（衰减的正弦，约 0.8 秒一个来回，约 2 秒后停住）。框中间是透明的，摄像头画面放在下面一层。
- **退出**（`outDuration`，默认 0.8 秒）：名牌收回框下沿（前 35%），框按搭建的相反顺序缩没（25%–100%）。
- 首末帧全透明（`_lib/timing` 的 `overlayWindows`）；没有剪辑点。封面（中间一帧）是搭好、挂着名牌的框。

框的开口是 `width` × `height` 块（默认 16 × 9，正好 16:9），外面一圈一块宽。框连同名牌按 `position` 停靠在画面的九个位置之一，离边 `margin`；放不下时整体缩小方块。

## 2. 参数

| 参数 | 类型 | 默认 | 范围 / 选项 |
|---|---|---|---|
| `name` | 文本 | 史蒂夫 / Steve | ≤ 40 字；留空不挂名牌 |
| `frameBlock` | 方块 | `minecraft:oak_planks` | |
| `buildOrder` | 枚举（图案） | `clockwise` | 顺时针、从下往上合拢、四角先落、随机 |
| `width`、`height` | 整数 | 16、9 | 3–40 |
| `blockSize` | 数 | 30 | 8–120，放不下时缩小 |
| `position` | 枚举（图案） | `bottomRight` | 九个停靠位置 |
| `margin` | 数 | 40 | 0–300 |
| `nameColor`、`nameSize`、`bgOpacity` | 颜色、数、数 | `#FFFFFF`、6、1 | 名牌底色 1 = 名称标签的 25% 黑 |
| `nameFont` | 字体 | `embedded:default`，不带阴影 | |
| `swing` | 数 | 8° | 0–30 |
| `inDuration`、`hold`、`outDuration` | 时长 | 1.4、4、0.8 秒 | 0.4–4、0.1–25、0.2–1 |
| `sound`、`volume` | 音效、数 | `minecraft:block.wood.place`、0.5 | 最多 12 个 cue，带位置 |
| `seed` | 种子 | 1 | 随机顺序、落下的转角 |

预设：石砖 · 左上角（四角先落）、竖屏 · 金块（9 × 12 的竖开口，靠上）、樱花木 · 宽框（20 × 9，左下，随机）、强制 Unicode 字体。

## 3. 依据

| 数值 | 来源 | 可靠程度 |
|---|---|---|
| 名牌底色 25% 黑（0x40000000）、名字不带阴影 | 实体名称标签的画法（同 071 nameplate） | 凭记忆（见 `docs/templates/nameplate.md`） |
| 框、名牌的晃动 | 无原版出处，直播和实况视频的摄像头边框 | 自己设计 |
| 方块面的明暗 | 引擎的方块句柄（朝南的面 0.8） | 引擎 |

## 4. 素材核对

对照的是本机 Java 版 **26.1.2** 的客户端 jar 和资源索引 30 的 `sounds.json`。没有 1.21.x、1.20.1 的文件。

| ID | 用途 | 26.1.2 |
|---|---|---|
| `minecraft:oak_planks` | 默认框 | 在 |
| `minecraft:stone_bricks`、`gold_block`、`cherry_planks` | 预设 | 都在（樱花木 1.20 起才有，更早的素材里是纯色立方体） |
| `minecraft:block.wood.place` | 默认音效（4 个变体，约 29 KB） | 在 |
| `minecraft:block.stone.place`、`block.metal.place`、`block.cherry_wood.place` | 预设音效（约 29、29、31 KB） | 在（`block.cherry_wood.place` 1.20 起才有，凭记忆） |

缺素材时：方块用可选句柄（`_lib/channel-blocks`），缺了画纯色立方体，不记警告。名牌只有纯色和文字，不用贴图。

## 5. 没做的

- 框只有一种方块；没有拐角用另一种方块（比如原木）的选项。
- 框中间不画任何东西（摄像头画面由创作者在剪辑软件里放在下面一层）。
- 名牌只在框的下沿正中。

## 6. 没验证的

- 画面在 26.1.2 和没有素材两种情况下看过 16:9 的默认参数和封面（`batch-8.md` 第 6 节）；9:16、1:1 和其他游戏版本没有截图；预设没有截图，只按代码核对。
- 引擎测试 T-TPL-3、4、5 以 GitHub Actions 为准；没在剪辑软件里看过导出结果。
- 性能（估算，未实测）：默认 2 × (18 + 11) − 4 = 54 块，最大 40 × 40 时 164 块；绘制调用 1（框）+ 1（名牌底）+ 1（名字）= 3；`update` 每块一次矩阵 compose。
