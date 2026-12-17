# 047 熔炼 `furnace-smelt`

`allay.builtin.furnace-smelt`，叠加层。第 2 批（`docs/templates/batch-2.md`）。

## 1. 画面与动画

- **进入**（`inDuration`，默认 0.2 秒）：熔炉界面从下面 12 个界面像素升上来并淡入（和 046 的放大淡入区分开）。游戏里界面是直接打开的。
- **停留**（`hold`，默认 4.5 秒）：
  - 进入完成后 0.25 秒（停留短时取 10%）点火：燃料格数量 −1（燃料小弹一下），火焰满格，放一次 `sound`。
  - 每个物品熔 `cookTime` 秒（默认 1.2）：箭头从左往右填满（宽 = ceil(进度 × 24)），熔好的那一刻产物 +1（小弹一下）、输入 −1，箭头归零接着熔下一个。熔 `loops` 个（不超过输入数量）。
  - 火焰按剩余燃烧时间从上往下缩：露出下面 ceil(剩余比例 × 13) + 1 行。燃烧时间按游戏里这种燃料能熔几个物品算（煤 8 个、木板 1.5 个、岩浆桶 100 个……），所以默认参数下熔 3 个后火焰还剩 5/8；用木板时火焰烧完会续上下一块（燃料格再 −1）。最后一个燃料烧完火才灭（熔完了火也不马上灭，同游戏）。岩浆桶烧完留下空桶。
  - 停留放不下时加快熔炼，让最后一个在退出前 0.5 秒（停留短时取 15%）熔好；燃料不够时少熔几个。
  - `takeOutput` 打开时，退出前 0.35 秒（停留短时取 10%）拿走产物：0.12 秒里缩没，放 `takeSound`（游戏里拿熔炉产物会得到经验，借用经验球的声音）。
- **退出**（`outDuration`，默认 0.2 秒）：沉下去并淡出。
- 物品跟着整体的不透明度缩放（引擎的物品材质不改不透明度，同 045）。
- 没有剪辑点。封面取中间一帧：火在烧、箭头走到一半、产物格里已经有铁锭。

版式（界面像素，面板 176 × 166）：输入 (56, 17)、燃料 (56, 53)、产物 (116, 35)（26 × 26 的大格在 (112, 31)）；火焰 14 × 14 在 (56, 36)；箭头 24 × 16 在 (79, 34)；标题水平居中（x = (176 − 宽) / 2 向下取整）、y = 6，“物品栏”在 (8, 72)，都是 #404040、不带阴影；配方书按钮在 (20, 34)。`kind` 换面板贴图、火焰和箭头的精灵目录、标题（三个标题参数各管一种炉子）。

## 2. 参数

| 参数 | 类型 | 默认 | 范围 / 选项 |
|---|---|---|---|
| `kind` | enum | `furnace` | `furnace`、`blastFurnace`、`smoker` |
| `input`、`inputCount` | item、integer | 粗铁、8 | 1–64 |
| `fuel`、`fuelCount` | item、integer | 煤、4 | 1–64 |
| `output` | item | 铁锭 | |
| `loops` | integer | 3 | 1–16（每个可能出现的数量先建好文字，所以设了上限） |
| `takeOutput` | boolean | true | |
| `furnaceTitle`、`blastFurnaceTitle`、`smokerTitle` | text | 熔炉 / Furnace、高炉 / Blast Furnace、烟熏炉 / Smoker | 按 `kind` 只显示一个；留空不显示 |
| `inventoryLabel` | text | 物品栏 / Inventory | |
| `labelFont`、`countFont` | font | `embedded:default`，标签不带阴影、数量带阴影 | |
| `recipeBook` | boolean | true | |
| `anchor`、`margin`、`guiScale` | | center、10、5 | 同 046 |
| `inDuration`、`hold`、`outDuration` | duration | 0.2、4.5、0.2 | 0.05–3、0.5–20、0.05–3 |
| `cookTime` | duration | 1.2 | 0.2–10 |
| `sound`、`volume` | sound、number | `minecraft:block.furnace.fire_crackle`、0.6 | 可置空 |
| `takeSound`、`takeVolume` | sound、number | `minecraft:entity.experience_orb.pickup`、0.6 | 可置空 |

预设：铁矿石 → 铁锭（煤）、烟熏炉烤牛排、沙子烧玻璃（木板，火会续上）、高炉炼金（岩浆桶，留下空桶）、游戏原速（熔炉 10 秒一个）、强制 Unicode 字体。

**和目录不一样的地方**：标题按 `kind` 拆成三个文字参数（默认值要是游戏原文，而模板代码拿不到界面语言，没法按 `kind` 换默认文字）；`cookTime` 默认 1.2 秒而不是游戏的 10 / 5 秒（视频节奏），游戏原速做成预设；加了 `inputCount`、`fuelCount`、`takeOutput`、拿走音效、字体和停靠参数。高炉、烟熏炉的预设仍用熔炉的 `fire_crackle`：它们自己的 `block.blastfurnace.fire_crackle`（250 KB）、`block.smoker.smoke`（240 KB）太大，用户可以自己换。

## 3. 依据

| 数值 | 来源 | 可靠程度 |
|---|---|---|
| 标题“熔炉 / Furnace”“高炉 / Blast Furnace”“烟熏炉 / Smoker”、“物品栏 / Inventory” | 26.1.2 的 `en_us.json`（jar）和 `zh_cn.json`（资源索引 30）：`container.furnace`、`container.blast_furnace`、`container.smoker`、`container.inventory` | 对照过游戏文件 |
| 火焰 14 × 14、箭头 24 × 16（三种炉子各一套） | 26.1.2 的 `gui/sprites/container/<炉子>/lit_progress`、`burn_progress` | 对照过游戏文件 |
| 物品格和火焰、箭头的位置；标题居中；“物品栏”在 (8, 72)；配方书按钮 (20, 34) | 游戏的熔炉界面 | 凭记忆 |
| 火焰露出 ceil(比例 × 13) + 1 行、箭头宽 ceil(进度 × 24) | 1.20.2 起熔炉界面的画法 | 凭记忆 |
| 1.20.1 旧图集：火焰 (176, 0, 14, 14)、箭头 (176, 14, 24, 16) | 旧版 | 凭记忆（派活说明给的箭头高 17，这里按画出来的 16 取） |
| 熔炉 200 刻一个、高炉 / 烟熏炉 100 刻；高炉 / 烟熏炉烧燃料快一倍 | 游戏行为 | 凭记忆 |
| 燃料刻数：煤、木炭 1600，煤炭块 16000，岩浆桶 20000，烈焰棒 2400，干海带块 4001，木板、原木 300，木棍 100，竹子 50 | 游戏的燃料表 | 凭记忆 |
| 只在有东西要熔时放进新燃料；熔完火继续烧到燃料用完；输入在熔好时 −1；岩浆桶留下空桶 | 游戏行为 | 凭记忆 |
| 着火的炉子随机响 `fire_crackle`；拿产物得经验 | 游戏行为 | 凭记忆（音效 ID 对照过） |

## 4. 素材核对

对照的是本机的 Java 版 26.1.2（客户端 jar 和资源索引 30）。1.21.1、1.20.1 本机没有，按记忆写。

| ID | 26.1.2 | 1.21.1 / 1.20.1 | 缺了怎么办 |
|---|---|---|---|
| `minecraft:gui/container/furnace`、`blast_furnace`、`smoker` | 有，256 × 256 | 有（凭记忆） | 浅灰面板、深灰格子 |
| `minecraft:gui/sprites/container/{furnace,blast_furnace,smoker}/lit_progress` | 有，14 × 14 | 1.21.1 有、1.20.1 没有（凭记忆） | 退回面板图集 (176, 0)；再没有画橙色块 |
| `minecraft:gui/sprites/container/{…}/burn_progress` | 有，24 × 16 | 同上 | 退回面板图集 (176, 14)；再没有画白色块 |
| `minecraft:gui/sprites/recipe_book/button`、`gui/recipe_button` | 精灵有（20 × 18）、旧图没有 | 同 046 | 同 046 |
| 物品 `raw_iron`、`iron_ingot`、`coal`、`charcoal`、`beef`、`cooked_beef`、`raw_gold`、`gold_ingot`、`lava_bucket`、`bucket`；方块 `iron_ore`、`sand`、`glass`、`oak_planks` | 都在 `packages/assets/data/` 的目录里 | — | 可选句柄：没有素材时不画 |
| 音效 `minecraft:block.furnace.fire_crackle` | 有（5 个变体，113 KB） | 有（凭记忆） | 置空即无声 |
| 音效 `minecraft:entity.experience_orb.pickup` | 有（8 KB） | 有（凭记忆） | 置空即无声 |

没有任何原版素材时：浅灰面板、深灰格子和大格，火焰是按同样规则缩的橙色块，箭头是按同样规则伸长的白色块，物品不画。

## 5. 没做的

- 熔完 `loops` 个后输入还有剩时，游戏会接着熔下一个；这里停下、箭头归零（视频里只展示要的个数）。
- 燃料用完而输入没熔完时，游戏里箭头会倒退；这里少熔几个，箭头直接归零。
- 着火时炉子前面的火焰、烟的粒子（那是方块上的，不在界面里）。
- 经验数值、配方书面板。

## 6. 没验证的

- 没在真实的原版素材上看过画面；没有生成基准图、没有截评审图（要显卡，由 tpl-b2 统一申请）。
- 没在剪辑软件里看过导出结果。
- 性能是估算，未实测：面板、配方书、火焰、箭头各 1 次，两段标签，3–4 个物品，任一时刻每格最多一个可见的数量文字，默认参数约 12 次绘制调用；`update` 只算一次闭式的熔炼状态、改两条矩形和可见性。数量文字最多建 3 × 17 份（多数不可见）。
