# D018 开宝箱 · Chest Burst

`allay.builtin.dungeons-chest-burst`，转场。对应 `docs/template-catalog-dungeons.md` 2.3、2.5、2.8、2.10、6.3。交接资料中未找到这张卡的实机截图、录屏或原声。以下尺寸、颜色、节奏按目录描述和共享相机设计，均待实机对照。

## 画面与节奏

- 俯视镜头里箱子从阴影上弹起，左右抖动四次。分别用铜金包角、交叉搭扣与浅色束带、紫晶镶件区分普通箱、补给箱和黑曜石箱。箱盖绕后铰链打开，锁扣随盖抬起，腔内发光，五束光向外展开。物品按中间先、两侧后的顺序出箱，转一周后在扇形顶端短暂停留。
- 以 `transitionWindows` 扣除首尾与剪辑余量后的进入段为基准，0–19% 落位、14–36% 抖动、34–55% 开盖、42–89% 抛物、56–100% 从箱口向最远画角铺光。满屏光位于主体后方，剪辑时能看见物品和箱体。退出前 48% 收走物品、前 66% 收走箱子，余光一直收至箱口。首尾各空一帧。
- 默认 60 fps 下，开盖约 0.521 秒，喷光约 0.640 秒，1.5 秒铺满，1.64 秒剪辑，1.78 秒开始收光，2.56 秒结束。剪辑点为 `inDuration + hold / 2`，前后各留一帧满覆盖，包括零停留。以上时间由模板公式计算。
- 参考画幅 1920 × 1080。箱底左右各 420、上方 490、下方 264 参考像素。`refBlock` 对整体缩放和九点停靠限幅。横屏、竖屏、方屏共用同一组投影，满屏光单独按最远角定半径。

## 参数与预设

| 参数 | 默认 | 用途 |
|---|---|---|
| `generation`、`chest` | 一代、普通箱 | 二代试排收窄束光扇面、抬高两侧物品。换箱子联动开盖音高与金、薄荷绿、紫三种光色 |
| `items` | 绿宝石、钻石剑、金锭 | 从左至右最多五项。换行、空格或逗号分隔，可省略 `minecraft:`。过滤非法路径，空清单仅喷光 |
| `fill`、`particles`、`seed` | #E87927、开、18 | 满屏光底色、光屑开关和分布 |
| `showLabel`、`label`、`font` | 关、战利品 / Loot、内嵌无衬线粗体 | 可选单行标题，按实际字宽和字高缩小 |
| `anchor`、`scale`、`margin` | 中央、1.22、36 | 主体停靠、缩放、参考像素边距 |
| `showFloor`、`structure` | 关、`minecraft:trial_chambers/chamber/chamber_1` | 可换成平顶小结构，外接盒顶部中心对齐箱底。凹顶可能悬空，缺失时保留接触阴影 |
| `inDuration`、`hold`、`outDuration` | 1.5、0.28、0.78 秒 | 上限 6、18、6 秒，合计最长 30 秒 |
| `openSound`、`volume` | `minecraft:block.chest.open`、0.8 | 开盖时播放，普通、补给、黑曜石的音高倍率 1、1.15、0.78 |
| `burstSound`、`burstVolume` | `minecraft:entity.experience_orb.pickup`、0.52 | 出箱时播放。两声按箱口定位，可分别置空或调至零音量 |

普通箱、补给箱、黑曜石箱预设各自指定一代配色。二代试排以金苹果为中心。强制 Unicode 预设开启标题并使用 `embedded:uniform`。默认画面无文字。

## 依据与资源

| 项目 | 依据与边界 |
|---|---|
| 构图与时序 | 目录 2.3 凭记忆描述。P-D8 的 `DUNGEONS_VIEW` 两代均为俯角 50°、偏航 45°、视高 18 格。箱型、镜头与运动曲线未量测 |
| 箱子 | 开合的方块实体，使用 `ctx.resources.entity('minecraft:chest')` 和 `controls.lid`。普通、补给、黑曜石分别选 `normal`、`trapped`、`ender`，对应 `minecraft:entity/chest/normal`、`minecraft:entity/chest/trapped`、`minecraft:entity/chest/ender`。后两者为 Java 模型近似。实体缺失时用原创镶板箱体和同一套活动铰链。模型角度和箱盖厚度待录屏核对 |
| 喷出物品 | 依据出箱后翻转、悬空的动作选 `item.single({ view: 'model' })`。平面物品挤出 1/16 厚度，方块物品显示立方体。缺失时只标四个角，保留槽位。交接包无原片，无法标出侧面帧号 |
| 物品与结构 | 默认及预设物品均在 `packages/assets/data/items.json`，命名空间 `minecraft:`，路径 `emerald`、`diamond_sword`、`gold_ingot`、`bread`、`arrow`、`amethyst_shard`、`netherite_sword`、`diamond`、`enchanted_book`、`golden_apple`、`bow`，对应 `minecraft:item/<路径>`。结构由公开 S3 接口按资源栈模型和状态绘制 |
| 光影画面 | `src/effects.ts` 按半径、角度和时间生成前沿与扇形光芒，P-D4 生成柔光、阴影和光束，使用直通 alpha。亮底表现待看。原版粒子 ID 无。自建粒子为方形光屑和十字闪星，参数集中于 `SPARKS` |
| 字体、音效 | 标题使用 `embedded:sans` 或 `embedded:uniform`。Java 26.1.2 两项事件的依据为 `docs/templates/dungeons-mission-complete.md` 的清单，缺音源静音。本次未读取游戏、未试听实机原声 |

## 验证范围

`tests/unit/T-TPL-D018.dungeons-chest-burst.test.ts` 用假资源检查公开入口、预设、三画幅投影、满屏平面的几何覆盖、时间窗、音效、资源缺失和乱序。主控另验 T-TPL-3/4/5 的真实像素、三画幅各五张基准、T-DEV-3、template-dev、全量检查和性能。尚无视觉通过结论。

## 实机人工对照条目（供 D3 汇总）

1. 一代与二代分别记版本、语言、默认界面缩放、亮度和录屏帧率。优先 1920 × 1080，进入关卡接近普通、补给、黑曜石箱，各录一次从操作前到物品离箱后的完整画面和原声。确认二代可用箱型，再看 9:16 与 1:1 的边界。
2. 逐帧对比箱底位置、顶面比例、锁扣和盖子的转轴、抖动次数、开盖首帧、出箱和最高点。模型对应 `src/chest.ts`，视角换算、轨迹和时刻对应 `src/layout.ts`。记录游戏动作结束处与模板转场延伸段的分界。
3. 分别核对三种光色、束宽、最亮帧和光屑，深浅底检查剪辑点前后一帧的四角与收光残边。调整 `src/effects.ts`。按补充标准留逐帧误差表、整段并排图、超标帧清单和铰链、物品侧边、光束前沿三处四倍局部图。
4. 单列近似项。核对箱体造型、Java 物品厚度、可选标题字重、开盖与喷光声的音色和声像。仅对获裁定的替代物轮廓外扩 2 像素作掩膜，分报内外误差，继续核对位置、大小、朝向和关键帧。
