# 063 粒子迸发 `allay.builtin.particle-burst`

叠加层，第 5 批。代码在 `packages/templates/particle-burst/`，验收测试 `tests/unit/T-TPL-C063.particle-burst.test.ts`。

## 1. 画面与动画

在画面的一个点（`originX`、`originY`）上迸出一团原版粒子，可以在“迸发”一段里均匀地迸几次（`repeat`）。八种粒子各有自己的动作：

| 粒子 | 动作 |
|---|---|
| 暴击、魔法暴击 | 向四面八方飞出去、很快停下、略往下沉；暴击是 0.6–0.9 的灰，魔法暴击再乘 (0.3, 0.8, 1) 成青色 |
| 爱心、村民生气 | 在原点周围一小团冒出来，慢慢往上飘 0.8 秒 |
| 村民高兴 | 一团绿色的星点浮着，几乎不动 |
| 音符 | 往上一窜就停，0.3 秒；每颗随机一个音高，按游戏的式子染色 |
| 伤害爱心 | 往上、往外蹦出来再落下 |
| 旋风 | 原地放开的 12 帧旋风（风弹爆开的样子） |

- **进入**（“开始前”）：空着，第一次迸发在这一段的末尾。
- **停留**（“迸发”）：`repeat` 次迸发均匀排在这一段里。
- **退出**（“余下”）：留给最后一批粒子飞完；粒子活过最后一帧之前 0.12 秒时淡掉，首末帧全透明。
- 没有剪辑点。封面取中间一帧：默认三次迸发，中间那一帧正好是第三次刚迸出来。

每个粒子的出生时刻、出生点、初速度、颜色在 `setup` 里用 `ctx.random('burst')` 定好，位置在顶点着色器里按 `t` 的闭式算（阻力和重力下的位移，见 `layout.ts` 的 `burstOffset`）。

## 2. 参数

| 参数 | 类型 | 默认 | 范围、选项 |
|---|---|---|---|
| `kind` | enum | `crit` | `crit` `magicCrit` `heart` `angry` `happy` `note` `damage` `gust` |
| `count` | integer | 20 | 1–200（每次几颗） |
| `repeat` | integer | 3 | 1–8 |
| `originX`、`originY` | number | 0.5、0.5 | 0–1（左 → 右、下 → 上） |
| `spread` | number | 1 | 0.2–3；1 ≈ 短边的 18% |
| `size` | number | 0.045 | 0.01–0.15（占短边） |
| `gravity` | number | 1 | 0–3（相对游戏） |
| `seed` | seed | 1 | |
| `inDuration`、`hold`、`outDuration` | duration | 0.1、0.9、0.6 | 0.05–3、0.1–20、0.1–5 |
| `sound` | sound | `minecraft:entity.player.attack.crit` | 可为空；每次迸发一个，带位置；音符盒的声音配“音符”时按音高变调 |
| `volume` | number | 0.8 | 0–1 |

预设：暴击、爱心（不带声音：游戏里繁殖时的爱心没有专门的声音）、音符（竖琴，按音高变调）、旋风（风弹爆开）、村民高兴。目录 1.9 列的四个都有。这个模板没有文字，所以没有字体参数和“强制 Unicode 字体”预设。

粒子数上限：每次 200 颗 × 8 次 = 1600 个实例。

## 3. 依据

| 内容 | 数值 | 可靠程度 |
|---|---|---|
| 各粒子用哪张贴图 | `crit` → `critical_hit`、`enchanted_hit` → `enchanted_hit`、`heart`、`angry_villager` → `angry`、`happy_villager` → `glint`、`note`、`damage_indicator` → `damage`、`gust` → `gust_0`…`gust_11` | 对照过游戏文件（26.1.2 的 `assets/minecraft/particles/*.json`） |
| 贴图的平均色（没有贴图时的纯色） | `critical_hit` #E7E7E7、`enchanted_hit` #BCBCBC、`heart` #AE2424、`angry` #9A8763、`glint` #00AE2D、`damage` #513434（模板里调亮成 #7A2A2A，太暗在深色画面上看不见）、`gust_0` #F0F0F0 | 对照过游戏文件（26.1.2，解码 PNG 统计不透明像素） |
| 旋风是加法混合 | `gust_2`、`6`、`7`、`8`、`9` 是 32 × 32 整块不透明的深色（平均 #141414–#282828），普通混合会是黑方块；所以按亮度当覆盖率 | 贴图对照过游戏文件；“游戏里是加法混合”是由此推断的，凭记忆 |
| 暴击的寿命、friction | 6 / (随机 × 0.8 + 0.6) 刻；每刻速度 × 0.7 | 凭记忆 |
| 魔法暴击的颜色 | 暴击的灰乘 (0.3, 0.8, 1) | 凭记忆 |
| 爱心、村民生气 | 寿命 16 刻，friction 0.86，往上飘 | 凭记忆 |
| 音符 | 寿命 6 刻、friction 0.66、往上一窜；颜色 `max(0, sin((n/24 + φ)·2π)·0.65 + 0.35)`，φ = 0、1/3、2/3 | 凭记忆 |
| 音符盒音高 | 速率 2^((n − 12) / 12)，n = 0–24 | 凭记忆（Minecraft Wiki 的音符盒条目是这个式子，这台机器没有联网核对） |
| 伤害爱心 | 寿命 20 刻，往上蹦再落下 | 凭记忆 |
| 旋风 | 12 帧、寿命 12 刻、按年龄换帧、不动 | 帧数对照过游戏文件；寿命凭记忆 |
| 连续时间的阻力 | 每刻 × f 换成每秒 −20 ln f（`_lib/particles.ts` 的 `dragFromTickFriction`） | 推导 |

速度和距离按“散开范围”R 归一化：游戏里粒子的速度是方块 / 刻，画面里没有方块的尺度，取的数让暴击飞出去约 0.5–1 个 R。

## 4. 素材核对

对照的是本机 `C:\Users\User\AppData\Roaming\.minecraft\versions\26.1.2\26.1.2.jar` 的文件清单、PNG 尺寸和 `.mcmeta`，以及资源索引 30 的 `sounds.json`。这台机器没有 1.21.x、1.20.1 的 jar，那两个版本没有核对。

| ID | 26.1.2 | 说明 |
|---|---|---|
| `particle/critical_hit`、`enchanted_hit`、`heart`、`angry`、`glint`、`note`、`damage` | 在，8 × 8，没有 `.mcmeta` | 1.20.1 起都在（凭记忆） |
| `particle/gust_0`…`gust_11` | 在，32 × 32，没有 `.mcmeta` | 1.20.5 才加的风弹；更早的版本缺图，按纯色的环画（可选贴图，不记警告） |
| `minecraft:entity.player.attack.crit` | 在，3 个文件，27 KB | |
| `minecraft:block.note_block.harp` | 在，1 个文件，7 KB | |
| `minecraft:entity.wind_charge.wind_burst` | 在，3 个文件，38 KB | 1.20.5 起；更早的版本没有这个事件，预设没声音 |
| `minecraft:entity.villager.yes` | 在，3 个文件，28 KB | |

全部贴图用可选模式（`ctx.resources.texture(id, { optional: true })`）取；缺了的那一张改画纯色的形状：暴击、村民高兴是菱形，爱心、音符、伤害爱心是圆，旋风是一圈随帧变大、变淡的环。颜色是贴图的平均色。

## 5. 没做的

- 游戏里粒子是三维的、正对镜头的四边形，会被方块挡住、受光照；这里是平面上的，不受光照（亮度恒为 1）。
- 旋风只做了大的 `gust`，没有做 `small_gust`（7 帧的小旋风）。
- 音符的音高是随机的，没有给参数挑音阶。
- 暴击在游戏里是从被打的生物身上各处冒出来的，这里是从一个点。

## 6. 没验证的

- 没有在显卡上跑过（所有者要求不在这台机器上跑繁重的测试）：画面、T-TPL-3、4、5 以 GitHub Actions 和之后的基准图为准。
- 性能是估算（见 `batch-5.md`）。
- 没有在剪辑软件里看过导出结果。
