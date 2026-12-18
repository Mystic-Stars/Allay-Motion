# 097 蛋糕庆祝（`allay.builtin.cake-celebrate`）

叠加层，第 8 批（频道包装）。源码 `packages/templates/cake-celebrate/`，测试 `tests/unit/T-TPL-C097.cake-celebrate.test.ts`。

## 1. 画面与动画

透视相机（fov 30°），蛋糕略俯视（0.5 弧度）、侧转 0.6 弧度，看得见顶面、南面和西面（吃掉的那一边），按 `spin` 慢慢转。蛋糕和蜡烛照游戏的方块模型用带贴图的长方体拼（`_lib/block-box`）。

**点蜡烛**（默认）：

- **进入**（默认 2.4 秒）：蛋糕从画面上沿外面落下、弹两下（标准的 bounceOut，进入的 0–35%，第一次着地响落地声）；蜡烛一根根从 4 像素高处插上（35%–65%，每根落定响 `block.cake.add_candle`）；再一根根点亮（65%–100%，每根响 `item.flintandsteel.use`，灯芯换成点着的贴图，头上冒出一朵闪动的小火苗）；文字在最后 15% 里淡入。
- **停留**：火苗闪动，蛋糕慢慢转。
- **退出**（默认 0.6 秒）：火苗先灭，蛋糕整体缩没，文字一起淡出。

**一口口吃掉**：进入时只有落下；停留阶段的前 85% 里均匀地吃 7 口（每口西边少 2 像素、露出切面，响 `entity.generic.eat`），第 7 口吃完蛋糕消失，文字留到退出。文字在进入的后 40% 里淡入。

首末帧全透明，没有剪辑点。

## 2. 参数

| 参数 | 类型 | 默认 | 范围 / 选项 |
|---|---|---|---|
| `mode` | 枚举 | 点蜡烛 | 点蜡烛 / 一口口吃掉 |
| `candles` | 整数（点蜡烛时） | 3 | 1–4 |
| `candleColor` | 枚举（点蜡烛时） | 粉红色 | 原色 + 16 种染料 |
| `text` | 文字 | 生日快乐！/ Happy Birthday! | ≤ 48 字 |
| `size` | 数值 | 0.36 | 0.12–0.6（蛋糕宽占短边的比例） |
| `spin` | 数值 | 4 °/s | −30–30 |
| `textColor` | 颜色（`chat`） | `#FFFF55` | — |
| `textFont` | 字体 | `embedded:default`，带阴影 | — |
| `inDuration` / `hold` / `outDuration` | 时长 | 2.4 / 3 / 0.6 秒 | 0.6–8 / 0.5–20 / 0.2–4 |
| `landSound` | 音效 | `minecraft:block.wool.place` | 可置空 |
| `placeSound`、`lightSound`（点蜡烛时） | 音效 | `minecraft:block.cake.add_candle`、`minecraft:item.flintandsteel.use` | 可置空 |
| `eatSound`（吃掉时） | 音效 | `minecraft:entity.generic.eat` | 可置空，最多 7 个 cue |
| `volume` | 数值 | 0.7 | 0–1 |

预设：一口口吃掉（“蛋糕吃完啦”）、四周年（4 根淡蓝蜡烛）、里程碑（1 根黄蜡烛）、强制 Unicode 字体。

## 3. 依据

| 数值 | 来源 | 可靠程度 |
|---|---|---|
| 蛋糕 x、z 1–15，y 0–8；吃了 n 口时 x 从 1 + 2n 起（`cake_slice1`–`cake_slice6`），西面用 `cake_inner` | 26.1.2 的 `models/block/cake.json`、`cake_slice*.json` | 对照过游戏文件（26.1.2） |
| 一共 7 口，第 7 口吃完方块消失 | 方块状态 `bites` 0–6 | 凭记忆（6 个切片模型对照过） |
| 1–4 根蜡烛的位置和高度（6；5、6；3、5、6；3、5、5、6）、贴图坐标（侧面 [0, 8, 2, 8 + 高]、顶 [0, 6, 2, 8]、底 [0, 14, 2, 16]、灯芯两片 1 × 1 交叉 ±45° 用 [0, 5, 1, 6]） | 26.1.2 的 `template_candle`、`template_two_candles`、`template_three_candles`、`template_four_candles` | 对照过游戏文件（26.1.2） |
| 蜡烛插在蛋糕顶上抬高 8 像素 | `template_cake_with_candle` | 对照过游戏文件（26.1.2） |
| 方块面的默认贴图坐标从 from、to 推出 | 方块模型的规则 | 凭记忆 |
| 蜡烛火苗是 `small_flame`（贴图就是 `flame`） | 26.1.2 的 `particles/small_flame.json` | 对照过游戏文件（26.1.2）；大小（约 3 像素）、闪动是自己定的 |
| 蛋糕的声音是羊毛那一类 | 方块的声音类型 | 凭记忆 |

**和游戏不一样的地方**：游戏里一块蛋糕只能插一根蜡烛（蜡烛蛋糕）。这里允许 1–4 根，排法借用一格里放 1–4 根蜡烛的模型——这是为了庆祝画面好看，有意改的。

## 4. 素材核对（对照的是 26.1.2）

| ID | 26.1.2 | 缺了怎么办 |
|---|---|---|
| `minecraft:block/cake_top`、`cake_side`、`cake_bottom`、`cake_inner` | 都有，16 × 16 | 对应的面画纯色（奶油白、浅黄、褐、蛋糕芯色） |
| `minecraft:block/candle`、`candle_lit`、`<16 种颜色>_candle`、`_candle_lit` | 都有，16 × 16，没有 `.mcmeta` | 画染料色的纯色蜡烛；只缺点着的那张时用没点的那张 |
| `minecraft:particle/flame` | 有，8 × 8 | 画橙黄色的方片 |
| `minecraft:block.wool.place` | 有，4 个变体约 21 KB | — |
| `minecraft:block.cake.add_candle` | 有，3 个变体约 21 KB | — |
| `minecraft:item.flintandsteel.use` | 有，1 个约 7 KB | — |
| `minecraft:entity.generic.eat` | 有，3 个变体约 19 KB | — |

蜡烛和蜡烛蛋糕是 1.17 起才有的（凭记忆）；更早的素材上蜡烛画纯色。不记警告。

## 5. 没做的

- 吃的时候没有掉碎屑的粒子；点着的蜡烛没有冒烟。
- 蜡烛蛋糕被吃时游戏里会掉出蜡烛，这里“吃掉”模式不放蜡烛。

## 6. 没验证的

- 画面在 26.1.2 和没有素材两种情况下看过 16:9 的默认参数和封面（`batch-8.md` 第 6 节）；9:16、1:1 和其他游戏版本没有截图；26.1.2 下全部预设也截过。
- 没有在剪辑软件里看过导出结果。
- 性能（估算，未实测）：蛋糕 1 个网格 4 种材质（≤ 4 次绘制）+ 每根蜡烛 3 个网格（柱子、两片灯芯）+ 每根 1 朵火苗 + 文字，最多约 21 次绘制；无自建贴图；`update` 里每根蜡烛算一次位置。
