# 020 剑斩 `allay.builtin.sword-slash`

转场。第 6 批（`docs/templates/batch-6.md`）。

## 1. 画面与动画

整个画面按“斩线坐标系”摆：斩线穿过画面中心，方向是 `angle`（剑挥过去的方向）。

- **进入**（`inDuration`）：前 55% 里一把放大的剑（物品高约短边的 0.42）从斩线一端的画外挥到另一端的画外，先快后慢；剑身从向后斜 40° 甩到向前 25°，像一次挥砍。剑身后沿斩线长出一道亮的斩痕（`edgeColor`），剑经过的地方先后冒出 5 个横扫粒子（`particle/sweep_0`–`7` 按年龄播，0.2 秒）。从 30% 起两块色板从斩线两侧合上（`easing`，默认先快后慢），到进入结束时在斩线上对齐。
- **剪辑点**（停留的正中）：两块板拼成一整块盖住画面，中间一道斩痕。下面那块压暗一些（线性 × 0.62），看得出是两块。
- **退出**（`outDuration`）：两块板沿斩线先错开 `offset`（前 28%），再从 22% 起加速朝相反方向滑出画面；斩痕分成上下两半跟着各自的板走。
- 填方块（`fillMode: block`）时两块板用方块的贴图平铺（一块边长 = 短边 / 8），两块的格子在斩线上对齐；方块下面仍垫着不透明的颜色，半透明的方块（玻璃）也不会让剪辑点透明。

## 2. 参数表

| 参数 | 类型 | 默认值 | 范围 / 选项 |
|---|---|---|---|
| `item` | item | `minecraft:diamond_sword` | 任意物品；剑最像 |
| `angle` | angle | 335° | 斩的方向，0° 从左往右 |
| `edgeColor` | color（带 alpha） | `#FFFFFFFF` | 斩痕；alpha 0 时没有 |
| `seed` | seed | 1 | 横扫粒子的明暗和上下错位 |
| `fillMode` | enum | `color` | `color`、`block` |
| `fillColor` | color | `#1B1B22` | |
| `fillBlock` | block | `minecraft:obsidian` | 只在 `fillMode = block` 时显示 |
| `offset` | number | 0.08 | 0–0.3（短边的比例） |
| `easing` | easing | `cubicOut` | 色板合上的缓动 |
| `inDuration` / `hold` / `outDuration` | duration | 0.6 / 0.2 / 0.5 | 0.2–2 / 0–2 / 0.2–2 |
| `sweepSound` | sound | `minecraft:entity.player.attack.sweep` | 可为空 |
| `volume` | number | 0.8 | 0–1 |

预设：黑曜石、下界合金（下界合金剑 + 下界合金块）、金剑劈下（几乎竖直、错开大）、血红一斩、快斩。

## 3. 依据表

| 数值 | 来源 | 可靠程度 |
|---|---|---|
| 横扫粒子 8 帧 `sweep_0`–`7`，32 × 32 | 26.1.2 jar | 对照过游戏文件 |
| 横扫粒子寿命 4 刻（0.2 秒），帧按年龄均匀播 | `SweepAttackParticle` | 凭记忆 |
| 横扫粒子颜色是随机的灰（0.4–1.0） | 同上 | 凭记忆 |
| 原版剑的贴图剑身朝右上 45° | 26.1.2 的 `item/*_sword.png` 的样子 | 对照过游戏文件（看的是贴图的朝向） |
| 横扫音效在挥砍时响一次，音高 1.0 | `Player.sweepAttack` | 凭记忆 |
| 剑的大小、挥砍的角度、色板的时间段、错开的距离 | 自己定的版式 | 不是游戏数值 |

## 4. 素材核对（对照的是 26.1.2）

| ID | 26.1.2 | 1.21.1 / 1.20.1 | 缺了怎样 |
|---|---|---|---|
| `minecraft:particle/sweep_0`–`7` | 在（32 × 32，无 .mcmeta） | 这个路径从 1.9 起就有，凭记忆 | 不画横扫粒子，斩痕、剑、色板照旧 |
| `item` 的物品（默认 `minecraft:diamond_sword`，物品目录里有） | 在 | 在（凭记忆） | 可选句柄；没有时剑是一根浅灰的条 |
| `fillBlock` 的方块（默认 `minecraft:obsidian`，方块目录里有） | 在 | 在 | 可选句柄；没有时退回纯色 |
| 预设用的 `netherite_sword`、`golden_sword`、`iron_sword`、`wooden_sword`、`netherite_block` | 在（物品 / 方块目录里都有） | 在 | 同上 |
| `minecraft:entity.player.attack.sweep` | 在（7 个变体） | 1.9 起就有，凭记忆 | — |

## 5. 没做的

- 游戏里的横扫粒子出现在被打中的生物身上、随视角朝向镜头；这里沿斩线摆一串，朝向跟斩线转，是示意。
- 剑是物品的平面模型（1/16 厚），不是第一人称手持时的那种透视和光照。
- 斩痕不发光（导出是直通 alpha，不能做加法混合，`docs/template-catalog.md` 3.3）。

## 6. 没验证的

- 没在 26.1.2 素材下看过画面以外的版本；横扫粒子贴图在 1.21.1、1.20.1 的路径是凭记忆。
- 没在剪辑软件里看过导出结果。
