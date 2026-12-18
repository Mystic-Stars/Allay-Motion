# 042 快捷栏 `hotbar-switch`

`allay.builtin.hotbar-switch`，叠加层。第 2 批（`docs/templates/batch-2.md`）。

## 1. 画面与动画

- **进入**（`inDuration`，默认 0.35 秒）：快捷栏和选中框从下面滑上来 10 个界面像素、淡入；九格物品从左到右依次弹出（每格晚 5% 的进度，`backOut` 缓动略微过冲）。停在画面上半（`anchor` 是 `top*`）时从上面滑下来。游戏里快捷栏一直都在，这一段是这里加的；物品是引擎给的模型，不能改不透明度，所以用缩放代替淡入。
- **停留**（`hold`，默认 3 秒）：进入完成 `switchDelay`（默认 0.5 秒）后选中框开始换格：从 `from` 依次停过 `steps` 里的格子，最后停在 `to`，每格停 `stepInterval`（默认 0.15 秒，像滚轮一格一格滚）。游戏里选中框是直接跳格的，没有过渡。停留放不下这么多格时自动压缩间隔，最后一次换格不晚于退出前 0.6 秒（停留很短时取停留的 30%）。
- **物品名**：换到别的物品（物品或名字不同）时，快捷栏上方显示它的名字，40 刻（2 秒）后消失；最后 10 刻按“剩余刻数 × 256 / 10，封顶 255”的不透明度一刻一刻淡出（按整刻跳，不插值，同游戏）。换到空格子时名字立刻消失；换到同样的物品时不重新计时。开头选中的那格当作已经选了很久，不显示名字。
- **退出**（`outDuration`，默认 0.3 秒）：物品从右到左依次收起，快捷栏淡出、滑回去。
- 没有剪辑点。封面取中间一帧：九格物品、选中框停在目标格、上方是物品名。

版式（局部原点是游戏里的 (界面宽/2 − 91, 界面高 − 23)）：栏 (0, 1, 182, 22)；第 i 格选中框 (−1 + 20i, 0, 24, 23)；第 i 格物品 (3 + 20i, 4)，16 × 16；副手栏左 (−29, 0, 29, 24)、右 (182, 0, 29, 24)，物品左 (−26, 4)、右 (192, 4)；物品名上边在 −36（生存，游戏里的 h − 59）或 −22（创造，h − 45），水平居中在栏的中线。

整组按 `anchor` + `margin`（界面像素）摆放，不死贴画面底边：外框是快捷栏，加副手栏时两边各让出 29（这样快捷栏仍在正中，同游戏里副手栏挂在一边的样子），显示物品名时往上加名字那一行（名字比栏宽时加宽）。放不下时整体缩小（竖屏 1080 宽、界面缩放 6 时界面只有 180 宽，会缩小）。

## 2. 参数

| 参数 | 类型 | 默认 | 范围 / 选项 |
|---|---|---|---|
| `from`、`to` | integer | 5、1 | 1–9 |
| `steps` | text | `4 3 2` | 中间停过的格子，空格隔开；留空直接跳 |
| `names` | text（多行） | 默认九格物品的游戏原文 | 每行一格；空行不显示；可用 § 格式码 |
| `showName` | boolean | true | |
| `nameRow` | enum | `survival` | `survival`（h − 59）、`creative`（h − 45） |
| `counts` | text | `3:64 4:6 5:32 7:48 8:16` | “格:数量”，1–99 |
| `emptySlots` | text | `9` | 空格子的编号 |
| `slot1`…`slot9` | item | 钻石剑、弓、圆石、金苹果、牛排、水桶、火把、末影珍珠、橡木原木 | |
| `offhand` | boolean | false | |
| `offhandItem` | item | `minecraft:totem_of_undying` | 只在 `offhand` 打开时显示 |
| `offhandSide` | enum | `left` | `left`、`right` |
| `nameFont`、`countFont` | font | `embedded:default`，带阴影 | |
| `anchor` | enum | `bottom` | 九个位置 |
| `margin` | number | 6 | 0–64 界面像素 |
| `guiScale` | number | 6 | 1–8，放不下时自动缩小 |
| `inDuration`、`hold`、`outDuration` | duration | 0.35、3、0.3 | 0.05–3、0.5–20、0.05–3 |
| `switchDelay`、`stepInterval` | duration | 0.5、0.15 | 0–10、0–3 |
| `sound` | sound | 空 | 每次换格一个 cue，最多 12 个 |
| `volume` | number | 0.6 | 0–1 |

**物品名为什么要自己写**：模板拿不到游戏的翻译（也读不到 `packages/assets/data/names.json`），所以名字是一个多行文字参数，默认值和每个预设里写好了对应物品的游戏原文（中英两种）。用户换了物品要自己改这一行；空行就不显示名字。附魔物品的青色、稀有度的颜色用 § 格式码写（默认的钻石剑写成 `§b`，当作附了魔）。

预设：PVP 滚到剑（带副手不死图腾）、建筑一格格挑方块（创造模式的名字高度）、从空手跳到满格（数字键直接跳）、重锤连招（风弹 → 重锤）、强制 Unicode 字体。

## 3. 依据

| 数值 | 来源 | 可靠程度 |
|---|---|---|
| 栏 182 × 22 在 (w/2 − 91, h − 22)；选中框 24 × 23 在 (w/2 − 92 + 20·slot, h − 23)；物品在 (w/2 − 88 + 20i, h − 19)；副手栏 29 × 24 在 (w/2 − 120, h − 23) 或 (w/2 + 91, h − 23)，物品在 (w/2 − 117, h − 19) 或 (w/2 + 101, h − 19) | `Gui.renderItemHotbar` | 精灵尺寸对照过游戏文件（26.1.2）；坐标凭记忆 |
| 主手是右手时副手栏在左边 | 同上（副手 = 主手的另一边） | 凭记忆 |
| 物品名在 h − 59，创造 / 旁观（不扣血）低 14；居中；显示 40 刻，alpha = 剩余刻 × 256 / 10 封顶 255；换到空格清零、同样的物品不重新计时 | `Gui.renderSelectedItemName`、`Gui.tick` | 凭记忆 |
| 物品名的颜色按稀有度（附魔的常见物品显示为稀有的青色） | 物品的 `Rarity` | 凭记忆 |
| 默认九格物品的名字 | 26.1.2 的 `en_us.json`（jar）和 `zh_cn.json`（资源索引 30）：`item.minecraft.diamond_sword` 等 | 对照过游戏文件 |
| 数量白字带阴影、右对齐到 x + 17、上边 y + 9 | `_lib/ui-container` 的 `itemCount` | 凭记忆（`_lib` 里写的） |
| 1.20.1 的 `gui/widgets` 区域：栏 [0,0,182,22]，选中框 [0,22,24,22]，副手左 [24,22,29,24]、右 [53,22,29,24] | 旧版 `Gui` | 凭记忆 |
| 游戏里换格没有声音 | 游戏行为 | 凭记忆 |

## 4. 素材核对

对照的是本机的 Java 版 26.1.2（客户端 jar 和资源索引 30）。1.21.1、1.20.1 本机没有，写的是记忆。

| ID | 26.1.2 | 1.21.1 / 1.20.1 | 缺了怎么办 |
|---|---|---|---|
| `minecraft:gui/sprites/hud/hotbar` | 有，182 × 22，没有 `.mcmeta` | 1.21.1 有；1.20.1 没有（1.20.2 起的精灵，凭记忆） | 退回 `gui/widgets` [0,0,182,22]，再没有画半透明深灰块 |
| `minecraft:gui/sprites/hud/hotbar_selection` | 有，24 × 23 | 同上 | 退回 `gui/widgets` [0,22,24,22]（旧版高 22，按 22 画）；再没有画 2 像素的白框 |
| `minecraft:gui/sprites/hud/hotbar_offhand_left`、`_right` | 有，29 × 24 | 同上 | 退回 `gui/widgets` [24,22] / [53,22]；再没有画深灰块 |
| `minecraft:gui/widgets` | 没有 | 1.20.1 有（凭记忆） | 见上 |
| 物品 `diamond_sword`、`bow`、`golden_apple`、`cooked_beef`、`water_bucket`、`torch`、`ender_pearl`、`totem_of_undying`、`netherite_sword`、`crossbow`、`arrow`、`firework_rocket`、`lava_bucket`、`diamond_pickaxe`、`bread`、`golden_carrot`、`flint_and_steel`、`iron_pickaxe`、`iron_sword`、`mace`、`wind_charge`、`elytra` | 在 `packages/assets/data/items.json` | — | 可选句柄：没有素材时不画这一格的物品（数量文字还在） |
| 方块 `cobblestone`、`oak_log`、`oak_planks`、`stone_bricks`、`glass`、`white_wool`、`bricks`、`tnt`、`dirt`、`stone` | 在 `packages/assets/data/blocks.json` | — | 同上 |
| 字体 `embedded:default`、`embedded:uniform` | 随应用内嵌 | — | — |

没有任何原版素材时：深灰的栏、白框的选中框、没有物品（可选句柄返回空），数量和物品名照常。

## 5. 没做的

- 物品名的背景条（辅助功能里“文字背景不透明度”只用于聊天时不画，默认如此）。
- 攻击冷却指示器、经验条、状态栏：状态栏是 043 `hud-status`。
- 物品名的稀有度颜色不能按物品自动取（模板拿不到物品的稀有度和附魔），用 § 格式码写。
- 物品拾取时的“弹一下”动画（`popTime`）：不是换格的一部分。
- 基岩版的快捷栏。

## 6. 没验证的

- 没在真实的原版素材上看过画面，也没生成基准图、评审截图（要显卡，由 tpl-b2 统一申请）。
- 方块物品在格子里的斜视角画法由引擎的 `single({ view: 'gui' })` 负责，这里没有单独看过。
- 没在剪辑软件里看过导出结果。
- 性能是估算（未实测）：栏、选中框、副手各一次绘制，九个物品各一到几次（方块三面），数量和名字每段一个文字对象，约 25 次绘制调用；`update` 只改位置、缩放、不透明度和选中框的一个矩形。
