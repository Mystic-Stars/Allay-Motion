# 064 喷溅药水 `allay.builtin.splash-potion`

叠加层，第 5 批。代码在 `packages/templates/splash-potion/`，验收测试 `tests/unit/T-TPL-C064.splash-potion.test.ts`。

## 1. 画面与动画

- **进入**（“抛出”）：药水瓶沿一道弧飞到落点（`targetX`、`targetY`）。瓶子照游戏的物品模型画两层：按 `color` 染色的液体（`item/potion_overlay`）在下，瓶子（`item/splash_potion`，滞留药水用 `item/lingering_potion`）在上。从镜头前抛出（默认）时从画面下方外面出发、一开始是落地时的 2.4 倍大，按透视一路变小；从左、右抛出时从侧边外面出发、大小不变。游戏里飞着的药水是正对镜头的平面贴图，不转，这里也不转。
- **停留**（“碎裂”）：进入阶段结束时瓶子砸碎：
  - 8 片玻璃碎片（游戏里是 8 个物品碎片粒子），每片取瓶子贴图里 4 × 4 像素的一块，往上、往外蹦再落下；
  - 药水粒子（默认 100 个，同游戏）从落点往外散开，停在一个扁椭圆里（地面上的圆），慢慢升起，寿命里按 `effect_7 → effect_0` 换图（`instant` 时是瞬间效果的 `spell_7 → spell_0`），颜色是药水色 × 0.75–1；
  - 24 滴水花（`splash_0…3` 各 6 滴）溅起来落下，按贴图的亮度染成药水色；
  - 画面四边染上药水的颜色，0.12 秒升到最浓（`tintStrength`），这一段里降到一半；
  - 滞留药水（`lingering`）在落点留一片效果云：`effect_*` 粒子在一个慢慢缩小的扁圆里不断冒出来、往上飘，一直到退出阶段的 60%。
- **退出**（“褪去”）：边缘的颜色褪掉，粒子飞完；所有粒子在最后一帧之前 0.12 秒淡掉、在最后一帧之前死掉，最后一帧全透明。
- 没有剪辑点。封面取中间一帧：默认时是砸碎后 0.6 秒，粒子散成一圈、边缘染色正浓。

## 2. 参数

| 参数 | 类型 | 默认 | 范围、选项 |
|---|---|---|---|
| `color` | color（dye） | `#F82423`（治疗） | |
| `instant` | boolean | true | 瞬间效果的粒子（`spell_*`），否则 `effect_*` |
| `lingering` | boolean | false | 滞留药水 |
| `cloudParticles` | integer | 160 | 20–400；只在 `lingering` 时显示 |
| `from` | enum | `viewer` | `viewer` `left` `right` |
| `targetX`、`targetY` | number | 0.5、0.4 | 0.1–0.9、0.15–0.85 |
| `size` | number | 0.12 | 0.04–0.3（落地时占短边） |
| `spread` | number | 1 | 0.3–2；1 ≈ 短边的 30% |
| `particles` | integer | 100 | 20–300 |
| `tintStrength` | number | 0.5 | 0–1 |
| `seed` | seed | 1 | |
| `inDuration`、`hold`、`outDuration` | duration | 0.6、0.8、1 | 0.2–3、0.2–5、0.3–4 |
| `throwSound` | sound | `minecraft:entity.splash_potion.throw` | 可为空；抛出时，不带位置（是“自己”扔的） |
| `breakSound` | sound | `minecraft:entity.splash_potion.break` | 可为空；砸碎时，带落点位置 |
| `volume` | number | 0.8 | 0–1 |

预设：伤害药水、迅捷药水、剧毒药水（从左边扔来）、滞留型缓慢药水（抛出音换成 `entity.lingering_potion.throw`）。目录 1.9 没有给这个模板列预设。没有文字，所以没有字体参数和“强制 Unicode 字体”预设。

粒子数上限：药水粒子 300 + 云 400 + 碎片 8 + 水花 24 = 732 个实例。绘制调用：瓶子 1、边缘染色 1、碎片 1、水花 4、药水粒子 8（每张图一个批次）、云 8，共 23 次。没有自建贴图。

## 3. 依据

| 内容 | 数值 | 可靠程度 |
|---|---|---|
| 药水物品两层 | `potion_overlay`（染色）在下、瓶子在上 | 凭记忆（物品模型的 layer0、layer1）；贴图对照过游戏文件 |
| 碎瓶的粒子 | 8 个物品碎片 + 100 个药水粒子；粒子 d = 随机 × 4、方向随机，颜色 × (0.75–1) | 凭记忆（碎瓶的关卡事件 2002 / 2007） |
| 碎片用哪张图 | 这里取瓶子贴图 | 凭记忆不确定游戏里取的是哪一层；取瓶子是因为玻璃碎片看起来对 |
| 药水粒子换图的顺序 | `effect_7 → effect_0`、`spell_7 → spell_0`（8 张） | 对照过游戏文件（26.1.2 的 `particles/effect.json`、`instant_effect.json`） |
| 药水粒子的寿命 | 8 / (随机 × 0.8 + 0.2) 刻 | 凭记忆 |
| 原版药水颜色 | 治疗 #F82423、伤害 #A9656A、迅捷 #33EBFF、缓慢 #8BAFE0、剧毒 #87A363 等（`layout.ts` 的 `POTION_COLORS`） | 凭记忆（1.19.4 换的新配色） |
| 贴图的平均色（缺图时碎片的颜色） | `splash_potion` #9998AA、`lingering_potion` #91A4C1 | 对照过游戏文件（26.1.2，解码 PNG 统计不透明像素） |
| 水花 | `splash_0…3` 是蓝色的 8 × 8；这里按最亮的通道染成药水色 | 贴图对照过游戏文件；游戏里砸碎药水**有没有**水花粒子凭记忆不确定（印象里没有），是按目录加的 |
| 抛出、碎瓶的音高 | 抛出 0.4 / (随机 × 0.4 + 0.8)，碎瓶 0.9–1.0 | 凭记忆 |
| 边缘染色、效果云缩小的速度、粒子散开的阻力 | `layout.ts` | 设计（游戏里砸中玩家才有效果，画面上没有染色） |

## 4. 素材核对

对照的是本机 26.1.2 的客户端 jar 文件清单、PNG 尺寸和 `.mcmeta`，以及资源索引里的 `sounds.json`。这台机器没有 1.21.x、1.20.1，那两个版本没有核对。

| ID | 26.1.2 | 说明 |
|---|---|---|
| `item/splash_potion`、`item/lingering_potion`、`item/potion_overlay` | 在，16 × 16，没有 `.mcmeta` | |
| `particle/splash_0`…`splash_3` | 在，8 × 8，没有 `.mcmeta` | |
| `particle/effect_0`…`effect_7`、`particle/spell_0`…`spell_7` | 在，8 × 8，没有 `.mcmeta` | |
| `minecraft:entity.splash_potion.throw` | 在，1 个文件，7 KB | |
| `minecraft:entity.splash_potion.break` | 在，3 个文件，28 KB | |
| `minecraft:entity.lingering_potion.throw` | 在，1 个文件，7 KB | 滞留药水的预设 |

药水不在物品目录（`packages/assets/data/`）里，所以不走 `ctx.resources.item()`，而是用可选贴图（`ctx.resources.texture(id, { optional: true })`）自己画两层。全部贴图都是可选的；缺了的：瓶子画成药水色的圆加一截浅色的瓶颈，碎片是贴图平均色的方块，水花是药水色的圆，药水粒子是随帧变小的圆。不画占位图，不记警告。

## 5. 没做的

- 碎片在游戏里会落到地上、被方块挡住；这里落出画面就算。
- 效果云在游戏里是平铺在地上的一片，半径每刻缩一点、有人站进去还会缩；这里只按时间缩到 0.65。
- 药水粒子在游戏里会受药水“幅度”影响飞得更远，这里只有一个“散开范围”。
- 水瓶（不带效果的喷溅水瓶）的蓝色没有单独做预设，用 `color` 设成蓝色就是。

## 6. 没验证的

- 没有在显卡上跑过（所有者要求不在这台机器上跑繁重的测试）：画面、T-TPL-3、4、5 以 GitHub Actions 和之后的基准图为准。
- 性能是估算：一块全屏染色四边形加 23 次小批次绘制（顶点数最多约 732 × 4 × 8），核显 1080p 上估计远低于 8 ms，未实测。
- 没有在剪辑软件里看过导出结果。
