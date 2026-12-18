# 046 合成 `crafting-recipe`

`allay.builtin.crafting-recipe`，叠加层。第 2 批（`docs/templates/batch-2.md`）。

## 1. 画面与动画

- **进入**（`inDuration`，默认 0.2 秒）：工作台界面从 0.92 倍放大到 1 倍并淡入（以面板中心为准）。游戏里界面是直接打开的，放大淡入是这里加的。
- **停留**（`hold`，默认 3.5 秒）：
  - 进入完成后 0.3 秒（停留短时取 15%）开始放材料，每隔 `placeInterval`（默认 0.15 秒）落下一个。每个材料落进格子时从 1.25 倍缩回 1 倍（0.1 秒），配一下 `placeSound`；正在放的格子有悬停高亮（1.21.2 起是两张精灵，之前是 50% 的白块）。
  - 顺序 `placeOrder`：默认“同种一起放”（像游戏里按住鼠标把一组材料拖着分到几个格子里），也可以按格子从左到右、从上到下。
  - 最后一个材料落下的那一刻，结果格出现成品（同样的落位动作）和数量（大于 1 时）。游戏里配方一凑齐成品就出现。
  - `takeResult` 打开时，退出前 0.45 秒（停留短时取 20%）拿走成品：光标提前 0.25 秒移到结果格（高亮跟过去），成品 0.12 秒里缩没，九宫格的材料同时用掉（每格数量是 1，减一就空了），配 `takeSound`。牛奶桶等桶装材料留下空桶（游戏里合成的剩余物）。
  - 放不下时（停留短、材料多）缩短放材料的间隔，保证成品在拿走之前至少留 0.8 秒（停留短时取 30%）。
- **退出**（`outDuration`，默认 0.2 秒）：缩回 0.92 倍并淡出。
- 物品的材质是引擎的，模板不改它的不透明度：淡入淡出时物品跟着整体的不透明度缩放（同 045）。
- 没有剪辑点。封面取中间一帧：默认参数下九宫格已放满、结果格是钻石镐。

版式（界面像素，面板 176 × 166）：九宫格第一格的物品在 (30, 17)，格距 18；结果格物品在 (124, 35)，26 × 26 的大格在 (120, 31)；标题“合成”在 (29, 6)，“物品栏”在 (8, 72)，都是 #404040、不带阴影；配方书按钮 20 × 18 在 (5, 34)；物品数量白字带阴影，右边在物品左边 + 17、上边在物品上边 + 9。界面缩放默认 5；三种画幅放不下时整体缩小（四周至少留 `margin`，居中时留 4）。玩家物品栏的 36 格空着。

## 2. 参数

| 参数 | 类型 | 默认 | 范围 / 选项 |
|---|---|---|---|
| `pattern` | text（多行） | `AAA` / `.B.` / `.B.` | 最多 3 行 × 3 字；A–D 是材料，“.”、空格和别的字是空格子 |
| `keyA`–`keyD` | item | 钻石、木棍、鸡蛋、小麦 | 配方里没用到的字母不画 |
| `result` | item | `minecraft:diamond_pickaxe` | |
| `count` | integer | 1 | 1–64 |
| `placeOrder` | enum（图案） | `byMaterial` | `byMaterial`、`bySlot` |
| `takeResult` | boolean | true | |
| `title`、`inventoryLabel` | text | 合成 / Crafting、物品栏 / Inventory | 最多 40 字，留空不显示 |
| `labelFont` | font | `embedded:default`，不带阴影 | 标题和“物品栏”共用（两处是同一种容器标签） |
| `countFont` | font | `embedded:default`，带阴影 | |
| `recipeBook` | boolean | true | |
| `anchor`、`margin`、`guiScale` | enum、number、number | center、10、5 | 9 个停靠位置；0–64；1–8 |
| `inDuration`、`hold`、`outDuration` | duration | 0.2、3.5、0.2 | 0.05–3、0.5–20、0.05–3 |
| `placeInterval` | duration | 0.15 | 0.03–1 |
| `placeSound`、`placeVolume` | sound、number | `minecraft:ui.button.click`、0.4 | 可置空 |
| `takeSound`、`volume` | sound、number | `minecraft:entity.item.pickup`、0.8 | 可置空；只在 `takeResult` 时显示 |

预设：钻石镐、蛋糕（四种材料，拿走后留下三个空桶）、TNT（按格子放）、火把 ×4、只展示配方（不拿走）、强制 Unicode 字体。

**和目录不一样的地方**：目录写的 `grid`（九个可空的 `item`）做不到——`item` 参数不能为空——改成游戏配方文件的写法：`pattern` 加 `keyA`–`keyD` 四种材料。`title` 之外加了 `inventoryLabel`、两个字体参数、`placeOrder`、`recipeBook` 和停靠参数；音效拆成放材料、拿走两个参数。

## 3. 依据

| 数值 | 来源 | 可靠程度 |
|---|---|---|
| 标题“合成 / Crafting”、“物品栏 / Inventory” | 26.1.2 的 `en_us.json`（jar）和 `zh_cn.json`（资源索引 30）：`container.crafting`、`container.inventory` | 对照过游戏文件 |
| 九宫格 (30 + 18c, 17 + 18r)、结果格 (124, 35)、大格 26 × 26 | 游戏的工作台界面 | 凭记忆 |
| 标题 x = 29（工作台界面把标题右移让开配方书按钮）；“物品栏”在 (8, 72)（= 166 − 94）；容器标签 #404040、不带阴影 | 同上 | 凭记忆。派活说明写的是 x = 28，这里按记忆取 29，两者都没核对 |
| 配方书按钮在面板 (5, 34)，20 × 18 | 游戏的工作台界面（按钮在 leftPos + 5、屏幕中线 − 49） | 位置凭记忆；精灵尺寸对照过游戏文件 |
| 1.20.1 的配方书按钮：`gui/recipe_button` 的 (0, 0, 20, 18) | 旧版 | 凭记忆 |
| 物品数量白字带阴影、右边在 x + 17、上边在 y + 9 | 游戏画物品数量的写法 | 凭记忆（`_lib/ui-container`） |
| 悬停高亮：1.21.2 起两张 24 × 24 九宫格精灵（边 4），之前 16 × 16 的 0x80FFFFFF | 游戏的容器界面 | 精灵和 `.mcmeta` 对照过游戏文件；旧样式凭记忆 |
| 配方凑齐成品立即出现；拿走成品时每格材料减一；桶装材料留下空桶 | 游戏行为 | 凭记忆 |
| 放物品、拿成品没有声音 | 游戏行为 | 凭记忆 |

## 4. 素材核对

对照的是本机的 Java 版 26.1.2（客户端 jar 和资源索引 30）。1.21.1、1.20.1 本机没有，按记忆写。

| ID | 26.1.2 | 1.21.1 / 1.20.1 | 缺了怎么办 |
|---|---|---|---|
| `minecraft:gui/container/crafting_table` | 有，256 × 256 | 有（凭记忆） | 浅灰面板加深灰格子 |
| `minecraft:gui/sprites/recipe_book/button` | 有，20 × 18 | 1.21.1 有、1.20.1 没有（1.20.2 起的精灵，凭记忆） | 退回 `gui/recipe_button`；再没有画灰块 |
| `minecraft:gui/recipe_button` | 没有 | 1.20.1 有（凭记忆） | 同上 |
| `minecraft:gui/sprites/container/slot_highlight_back`、`_front` | 有，24 × 24，`.mcmeta` 九宫格边 4 | 1.21.1、1.20.1 没有（1.21.2 加的，凭记忆） | 50% 白块 |
| 物品 `diamond`、`stick`、`egg`、`wheat`、`diamond_pickaxe`、`milk_bucket`、`sugar`、`cake`、`gunpowder`、`coal`、`torch`、`bucket`；方块 `sand`、`tnt` | 都在 `packages/assets/data/items.json` / `blocks.json` 里 | — | 可选句柄：没有素材时不画这个物品 |
| 音效 `minecraft:ui.button.click` | 有（7 KB） | 有（凭记忆） | 置空即无声 |
| 音效 `minecraft:entity.item.pickup` | 有（4.5 KB） | 有（凭记忆） | 置空即无声 |
| 字体 `embedded:default`、`embedded:uniform` | 随应用内嵌 | — | — |

没有任何原版素材时：浅灰面板、深灰的九宫格和结果大格、灰色的配方书按钮块、白块高亮，物品都不画，文字落到内嵌的 Unifont。

## 5. 没做的

- 鼠标指针和拿在指针上的物品：游戏里指针是系统指针；拿起的物品跟着指针走，这里改成在格子里缩没。
- 玩家物品栏里的物品（材料从哪来）：空着，保持简单。
- 无序配方（游戏里无序配方的材料可以放在任何格子里）：照写的格子放，效果一样。
- 每格多于一个的材料、合成多次。
- 配方书面板、合成器（`crafter`）界面、2 × 2 的物品栏合成。
- 基岩版的工作台界面。

## 6. 没验证的

- 没在真实的原版素材上看过画面；没有生成基准图、没有截评审图（要显卡，由 tpl-b2 统一申请）。
- 没在剪辑软件里看过导出结果。
- 性能是估算，未实测：面板 1 次、配方书按钮 1 次、两段标签、高亮 2 次、最多 9 + 3（空桶）+ 1 个物品（方块物品每个几次绘制）、数量文字 1 次，默认参数约 20 次绘制调用；`update` 只改缩放、可见性和一处高亮位置。
