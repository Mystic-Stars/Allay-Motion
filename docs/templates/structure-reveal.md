# S01 结构登场 `structure-reveal`

叠加层。结构功能的示例模板（`docs/structures.md` 13.2 的 S4），也是参考影片 C101 pocket-find“口袋里掏出一整间房”的做法。只用公开接口（`structure` 参数、`ctx.resources.structure()`）。

## 1. 画面与动画

- **进入**（默认 1.2 秒）：整体弹出（`backOut` 从 0 放大到 1）；或者一块块搭起来，排法有从下往上、由内向外、按文件顺序、随机四种，每块“落下”（从 4 格高处掉下来）或“长出来”（从 0 放大），单块的动画占进入阶段的 22%。
- **停留**（默认 1.5 秒）：镜头一直绕结构转（默认整段转 60°，起始方向 35°，俯视 35°），透视相机、竖直视角 30°，距离按结构的包围球和画幅自动算，`zoom` 再调。
- **退出**（默认 0.6 秒）：整体缩回（`backIn`），或者一块块拆（后搭的先走）。首末帧全透明。
- **剖开**（默认开）：去掉最上面 `cutDepth` 层（默认 2）、去掉朝镜头那一侧（或两侧）的 `cutDepth` 层墙，镜头转过去时跟着换剖开的一侧；`cutHeight` 只显示下面一部分。剖开时结构网格用 `cutaway: true` 建（不剔除互相挡住的面），藏起来的方块后面露出来的是里面方块的面，不是空洞。
- **没有结构**（没有原版素材，或导入的结构不在这台电脑上）：画一座手写的 7 × 5 × 7 小屋（圆石地板、原木角柱、木板墙、门洞、玻璃窗、屋里一张工作台，自己设计的布局，不是原版结构）；方块按方块目录画，连方块目录要的贴图都没有时画成带面明暗的纯色方块，不出现品红黑的占位图。

## 2. 参数

| 参数 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `structure` | structure | `minecraft:trial_chambers/chamber/chamber_1` | 原版结构或导入的结构 |
| `cutRoof`、`cutNearWalls` | boolean | 开、开 | 去顶、去掉朝镜头的墙 |
| `cutDepth` | integer | 2（1–8） | 剖掉几层 |
| `cutHeight` | number | 1（0.1–1） | 只显示下面这一部分 |
| `entrance` | enum | 整体弹出 | 整体弹出 / 一块块搭 |
| `buildOrder`、`buildStyle` | enum | 从下往上、落下 | 只在“一块块搭”时显示 |
| `exit` | enum | 整体缩回 | 整体缩回 / 一块块拆 |
| `easing` | easing | `backOut` | 弹出和单块入场的缓动 |
| `angle`、`spin`、`elevation`、`zoom` | | 35°、60°、35°、1 | 镜头 |
| `inDuration`、`hold`、`outDuration` | duration | 1.2、1.5、0.6 | `timeline.segments` |
| `seed` | seed | 1 | 随机排法用 |
| `popSound`、`buildSound`、`volume` | | `allay:whoosh`、`minecraft:block.stone.place`、0.6 | 搭建声按块的出现时刻最多 12 下（`_lib/cues`） |

预设：村庄小屋一块块搭起来（不剖开、转 120°）、试炼密室走廊剖面（`corridor/entrance_3`：箱子、楼梯、铜灯）、蜘蛛刷怪笼（`spawner/melee/spider`：试炼刷怪笼和蜘蛛网）。

## 3. 依据与偏差

- 原版的试炼密室是拼装出来的（`docs/structures.md` 1.1）：`chamber_1` 是房间外壳，刷怪笼、蜘蛛网、箱子在别的零件里。整间带家具的房间要用户在游戏里存下来导入。
- 结构的画法和游戏的差别见 `docs/decisions.md`“结构与方块模型”（没有平滑光照、方块实体近似等）。

## 4. 测试

- 单元：`tests/unit/T-STR-TPL.structure-reveal.test.ts`（manifest 与预设、四种搭建顺序、单块入场、剖开、镜头、退路小屋）。
- 引擎：`test:engine` 对每个内置模板的通用检查（首末帧透明、三画幅、确定性）；假资源栈里没有这个结构，走的是退路小屋。
- 端到端：T-STR-E2E-1（属性面板里导入、选中、删除结构）。
