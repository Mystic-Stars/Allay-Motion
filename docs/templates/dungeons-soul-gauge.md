# D009 灵魂条 `allay.builtin.dungeons-soul-gauge`

《我的世界：地下城》风格的叠加层（`docs/template-catalog-dungeons.md` 2.2）。

## 1. 画面与动画

- **淡入**（`inDuration`，默认 0.3 秒）：状态栏上的细灵魂条（4 行的灰空槽、5 行的青色填充）和左头的灵魂图标淡入。
- **停留**（`hold`，默认 3 秒）：`orbs` 个青色光点（柔光加白芯，P-D4 的近似）从 `origin` 每隔 `interval` 秒飞出一个，沿各自弯的二次贝塞尔先慢后快飞到条头将到的位置。每到一个，条平滑涨一段（0.16 秒），条头闪一下。涨满（≥ `max`）时整条白闪、四周青光一下（0.08 秒亮起、0.7 秒落下）。`consume` 打开时，在停留开始后 `consumeAt` 秒一下掉空（0.3 秒）。图标在有灵魂时是白的，空了是灰的。
- **淡出**（`outDuration`）：整体淡出。首末帧全透明（`overlayWindows`）。
- 光点的弯法由 `seed` 决定（`ctx.random`，在 `setup` 里算好）。

## 2. 参数表

| 参数 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `soulsFrom`、`soulsTo`、`max` | 数 | 20、100、100 | 起始、最后灵魂数、条满时的数 |
| `consume`、`consumeAt` | 开关、数 | 关、2.2 | 最后用掉（掉空）和时刻 |
| `orbs`、`interval`、`origin`、`seed` | | 8、0.14、画面中间、1 | 飞来的光点 |
| `position` | 选项 | 照游戏 | 照游戏（状态栏左边几格下面；窄画幅往里挪）、四个角 |
| `scale` | 数 | 3 | 1 是 1080p、界面缩放 100% 时的游戏大小（条只有 5 像素高），默认三倍，封面里才看得清 |
| `inDuration`、`hold`、`outDuration` | 时长 | 0.3、3、0.4 | |
| `pickupSound`、`fullSound`、`volume` | 音效、数 | 灵魂逸散、`allay:dungeons.souls_full`、0.6 | 拾取每个光点到达一次（最多 12 个 cue） |

预设：攒满、攒满再用掉、捡几个（没满）。模板里没有文字，所以没有字体参数和“强制 Unicode 字体”预设。

## 3. 依据

| 数值 | 来源 | 可靠程度 |
|---|---|---|
| 一代的灵魂是状态栏上的细条，不是一格格的槽；空槽 4 行、填充 5 行、各行颜色 | 4 人合作截图 `refs/dungeons/MCD_4_Player_HUD.png`（PNG，`soul_gauge_frame`、`soul_gauge_fill`，界面框例外） | 经截图逐行取色 |
| 单人时条在 675–897 列、上沿 1055 行，图标在 658–666 列、1052–1063 行 | 单人截图 `refs/dungeons/steam-20.jpg`（1920 × 1080 JPEG） | 经截图量（±1 像素） |
| 有灵魂时图标白色、眼睛和嘴镂空 | 同上（`icons/soul_lit`，colorOnly） | 经截图看（JPEG） |
| 没有灵魂时图标灰色 | 4 人截图（`icons/soul`，measured） | 经截图量 |
| 光点飞入、到达时条跳一下、满了发光、用掉一下掉空 | 规划 2.2 | 凭记忆 |
| 光点的样子（青色柔光）、飞行时长 0.62 秒、满时白闪 | 没有参考 | 凭记忆 |

## 4. 素材核对

- 内置层：`allay:dungeons/hud/soul_gauge_frame`、`soul_gauge_fill`（copied）、`icons/soul`（measured）、`icons/soul_lit`（colorOnly）；都是最近邻（像素画）。缺了画纯色。
- 光点不用原版贴图（`particle/soul_*` 是 Java 的灵魂火焰粒子，画风不同），是 `_lib/src/dungeons/glow.ts` 的柔光近似。
- 音效：`minecraft:particle.soul_escape`（26.1.2 的 `sounds.json` 里有；1.16 起才有，更旧的版本没有这个事件时宿主按缺音效处理）；`allay:dungeons.souls_full`（内置层，自建）。

## 5. 没做的

- 规划里的“灵魂槽一格格涨满”：照截图改成了细条平滑涨（一代的样子）。
- 二代（规划 2.5：未核实）。

## 6. 没验证的

- 画面、三种画幅、T-TPL-3/4/5 见批次记录（显卡窗口）。
- 没在游戏里对照：光点的样子和轨迹、满了时的发光、掉空的速度、图标什么时候变白（截图里白色时有灵魂，但可能和装备有关）。
