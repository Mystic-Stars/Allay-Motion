# 生物和方块实体模型的进度（F5）

接口：`ctx.resources.entity(id, { variant, baby, pose, optional })`，见 `docs/decisions.md`“生物和方块实体模型的接口”和 `docs/template-authoring.md`。
几何数据在 `packages/engine/src/entity-models.ts`，按公开的贴图布局写，用游戏 26.1.2 本机核对数值（反编译只在仓库外的 scratch 里看，仓库里不放代码原文）。
贴图运行时从用户游戏的原版素材取，不打包。

每个模型的核对：

- **数据**：单元测试 `T-ENG-ENTITY` 查部件枢轴、长方体尺寸、贴图位置、贴图坐标不越界、整体大小、控制量。
- **贴图覆盖**：每个面的贴图区域和用户 jar 里贴图的不透明像素对上（scratch 脚本）。
- **参考渲染**：和游戏里的截图比部件比例（截图只放 scratch）。

| 实体 | 变种 | 控制量 | 数据测试 | 贴图覆盖 | 参考渲染 | 卡片 |
|---|---|---|---|---|---|---|
| `minecraft:chest` | normal、trapped、christmas、ender、铜箱子四种 | lid | ✓ | ✓ | ✓ | C117 |
| `minecraft:double_chest` | 同上（没有 ender） | lid | ✓ | ✓ | ✓ | |
| `minecraft:shulker_box` | 16 色、default | open | ✓ | ✓ | ✓ | C117 |
| `minecraft:shulker` | 16 色、default | peek、头 | ✓ | ✓ | ✓ | |
| `minecraft:zombie` | default | 头、走路、`aggressive`（僵尸平举 −π/2.25，追击时 −π/1.5）、`age`（手臂待机摆动） | ✓ | ✓ | ✓ | C222 |
| `minecraft:husk` | default（1.0625 倍） | 头、走路、`aggressive`（僵尸平举 −π/2.25，追击时 −π/1.5）、`age`（手臂待机摆动） | ✓ | ✓ | ✓ | |
| `minecraft:skeleton` | default | 头、走路、`age`（手臂待机摆动） | ✓ | ✓ | ✓ | |
| `minecraft:wither_skeleton` | default（1.2 倍） | 头、走路、`age`（手臂待机摆动） | ✓ | ✓ | ✓ | |
| `minecraft:creeper` | default、charged（电流层，灰色加法叠上，按 `age` 滚动） | 头、走路、`age` | ✓ | ✓ | ✓ | |
| `minecraft:spider` | default，眼睛层 | 头、走路 | ✓ | ✓ | ✓ | |
| `minecraft:cave_spider` | default（0.7 倍），眼睛层 | 头、走路 | ✓ | ✓ | ✓ | |
| `minecraft:pig` | temperate、cold（外扩的毛）、warm；幼年专门模型（BabyPigModel，三种共用，不画鞍） | 头、走路、`saddle`（鞍） | ✓ | ✓ | ✓ | |
| `minecraft:cow` | temperate、cold（长毛、转过的角）、warm（横着的角）；幼年专门模型（BabyCowModel，三种共用） | 头、走路 | ✓ | ✓ | ✓ | |
| `minecraft:mooshroom` | red、brown（温带牛的身子；背上两朵、头上一朵蘑菇是方块模型，幼年不画）；幼年专门模型（BabyCowModel，同牛） | 头、走路 | ✓ | ✓ | |
| `minecraft:sheep` | default，羊毛层（`color` 染色）；幼年专门模型（BabySheepModel，羊毛同网格不外扩） | 头、走路 | ✓ | ✓ | ✓ | |
| `minecraft:chicken` | temperate、cold（羽冠、尾羽）、warm；幼年专门模型（BabyChickenModel，三种共用，不转头） | 头、走路、flap | ✓ | ✓ | ✓ | |
| `minecraft:villager` | 七种生物群系 × 十四种职业 × 五级徽章（`plains`、`plains/farmer`、`plains/farmer/3`），职业的帽子按贴图的帽子信息挡住衣服的帽子 | 头、走路 | ✓ | ✓ | ✓ | |
| `minecraft:zombie_villager` | 同村民（贴图在 `entity/zombie_villager/` 下），两臂分开、僵尸平举 | 头、走路、`aggressive`（僵尸平举 −π/2.25，追击时 −π/1.5）、`age`（手臂待机摆动） | ✓ | ✓ | |
| `minecraft:bogged` | default（外衣 bogged_overlay，头上六片蘑菇） | 头、走路、`age`（手臂待机摆动） | ✓ | ✓ | |
| `minecraft:breeze` | default（旋风层滚动、眼睛层发光） | `age`（贴图滚动、待机动画） | ✓ | ✓ | |
| `minecraft:silverfish` | default | `age`（扭身子） | ✓ | ✓ | |
| `minecraft:piglin` | default（玩家粗手臂的网格，袖子、裤子外扩 0.25，猪灵的头和耳朵） | 头、走路、`age`（耳朵扇、手臂待机摆动）、`armPose`（0 平时、1 看金子、2 跳舞、3 端弩、4 上弩按 `charge`、5 举着武器） | ✓ | ✓ | ✓
| `minecraft:enderman` | default，眼睛层 | 头、走路、`age`（手臂待机摆动） | ✓ | ✓ | ✓ | |
| `minecraft:slime` | small、medium、big，半透明外壳 | — | ✓ | ✓ | ✓ | |
| `minecraft:blaze` | default | 头、spin | ✓ | ✓ | ✓ | |
| `minecraft:ghast` | default、shooting（4.5 倍） | age（触手摆动） | ✓ | ✓ | ✓ | |
| `minecraft:magma_cube` | small、medium、big | squish | ✓ | ✓ | ✓ | |
| `minecraft:witch` | default（0.9375 倍） | 头、走路 | ✓ | ✓ | ✓ | |
| `minecraft:pillager` | default（0.9375 倍） | 头、走路、armPose（垂手 / 端弩 / 交叉） | ✓ | ✓ | ✓ | |
| `minecraft:iron_golem` | intact，裂纹层 low、medium、high | 头、走路 | ✓ | ✓ | ✓ | |
| `minecraft:wolf` | 九种 × 野生、tame、angry；幼年专门模型（BabyWolfModel，带项圈层，不画狼铠） | 头、走路（尾巴跟着摆）、`armor`（狼铠）、`armorDyed`（overlay 按 color 染色）、`armorCracks`（裂纹 1–3）、`collar`（项圈：染料序号 + 1） | ✓ | ✓ | ✓ | |
| `minecraft:cat` | 十一种（0.8 倍） | 头、走路、`crouching`、`sprinting`、`sitting`（坐）、`lieDown`、`lieDownTail`（侧躺，0–1）、`relax`（躺着仰头，0–1）、`collar`（项圈：染料序号 + 1） | ✓ | ✓ | ✓ | |
| `minecraft:horse` | 七种毛色（1.1 倍） | 头、走路、`eating`（吃草）、`standing`（立起来）、`feeding`（嚼）、`tailWag`（甩尾巴）、`inWater`、`age`、`saddle`（鞍）、`ridden`（缰绳）、`armor`（马铠：1 皮革（用 color 染色）、2 铜、3 铁、4 金、5 钻石、6 下界合金）、`markings`（花纹：1 白蹄、2 白斑、3 白点、4 黑点） | ✓ | ✓ | ✓ | |
| `minecraft:squid` | default（整体落 0.7 格） | tentacles | ✓ | ✓ | ✓ | |
| `minecraft:glow_squid` | default | tentacles | ✓ | ✓ | ✓ | |
| `minecraft:wither` | default、invulnerable（2 倍） | 中间的头、age（肋骨起伏） | ✓ | ✓ | ✓ | |
| `minecraft:ender_dragon` | default，眼睛层 | flap、perch | ✓ | ✓ | ✓ | |
| `minecraft:warden` | default，五层发光（生物发光、两层脉动斑点、触须、心脏） | 头、走路、age、tendrils、heart | ✓ | ✓ | ✓ | |
| `minecraft:guardian` | default | 头、age、spikes、swim | ✓ | ✓ | ✓ | |
| `minecraft:elder_guardian` | default（2.35 倍） | 同上 | ✓ | ✓ | ✓ | |
| `minecraft:drowned` | default，外层（外扩 0.25） | 头、走路、`aggressive`（僵尸平举 −π/2.25，追击时 −π/1.5）、`age`（手臂待机摆动） | ✓ | ✓ | ✓ | |
| `minecraft:stray` | default，外衣（外扩 0.25） | 头、走路、`age`（手臂待机摆动） | ✓ | ✓ | ✓ | |
| `minecraft:skeleton_skull`、`wither_skeleton_skull`、`creeper_head` | default（各生物本体的贴图，64 × 32） | — | ✓ | ✓ | 待看 | |
| `minecraft:zombie_head` | default，帽子层（外扩 0.25） | — | ✓ | ✓ | 待看 | |
| `minecraft:player_head` | default（默认皮肤），`skin` 换皮肤，帽子层（外扩 0.25） | — | ✓ | ✓ | 待看 | |
| `minecraft:piglin_head` | default | animation（耳朵） | ✓ | ✓ | 待看 | |
| `minecraft:dragon_head` | default（整个头 0.75 倍） | animation（下巴） | ✓ | ✓ | 待看 | |
| `minecraft:bed` | 16 色（整张床两格长、平放，床头朝 +z，部件 head_* / foot_*） | — | ✓ | ✓ | ✓ | |
| `minecraft:banner` | 16 种底色，`patterns` 叠图案（最多 16 层；2/3 大，旗面朝 +z） | phase（旗面摆动） | ✓ | ✓ | ✓ | |
| `minecraft:wall_banner` | 同上（没有旗杆，挂在 −z 一侧） | phase | ✓ | ✓ | ✓ | |
| `minecraft:shield` | default（没有图案）、16 种底色加 `patterns` | — | ✓ | ✓ | ✓ | |
| `minecraft:conduit` | default（没激活的壳，6 × 6 × 6） | — | ✓ | ✓ | 待看 | |
| `minecraft:decorated_pot` | default（四面素面） | — | ✓ | ✓ | 待看 | |
| `minecraft:bell` | default（只有钟身，挂在 (8, 12, 8)，架子是方块模型） | — | ✓ | ✓ | 待看 | |
| `minecraft:copper_golem_statue` | 姿势 standing、running、sitting、star；氧化了的写 `exposed/sitting` 这样 | — | ✓ | ✓ | 待看 | |
| `minecraft:zombified_piglin` | default（几何同猪灵） | 头、走路、`aggressive`（僵尸平举 −π/2.25，追击时 −π/1.5）、`age`（耳朵扇、手臂待机摆动） | ✓ | ✓ | ✓
| `minecraft:piglin_brute` | default（几何、动作同猪灵） | 头、走路、`age`（耳朵扇、手臂待机摆动）、`armPose`（0 平时、1 看金子、2 跳舞、3 端弩、4 上弩按 `charge`、5 举着武器） | ✓ | ✓ | ✓
| `minecraft:hoglin` | default（128 × 64，鬃毛是 0 厚的面） | 头（只左右转）、走路、`headbutt`（顶撞 0–1） | ✓ | ✓ | ✓
| `minecraft:zoglin` | default（几何、动作同疣猪兽） | 头（只左右转）、走路、`headbutt` | ✓ | ✓ | ✓
| `minecraft:vindicator` | default（几何同掠夺者） | 头、走路、armPose（默认 2 交叉双手） | ✓ | ✓ | ✓
| `minecraft:evoker` | default（几何同掠夺者） | 头、走路、armPose（默认 2 交叉，3 施法、4 欢呼）、`age` | ✓ | ✓ | ✓
| `minecraft:vex` | default、charging（冲刺的贴图） | 头、`age`（手臂、翅膀扇）、`charging`（冲刺姿势） | ✓ | ✓ | ✓
| `minecraft:ravager` | default（128 × 128） | 头、走路、`attack`（攻击剩下的刻数）、`stunned`（眩晕）、`roar`（吼叫） | ✓ | ✓ | ✓ |
| `minecraft:phantom` | default（眼睛层发光） | `age`（扇翅膀、摆尾巴）、`size`（大小，整体放大 1 + 0.15·size） | ✓ | ✓ | ✓
| `minecraft:rabbit` | brown、white、black、white_splotched、gold、salt、toast、caerbannog | 头、`hop`（跳的动画，tick）、`tilt`（歪头的待机动画，tick） | ✓ | ✓ | ✓
| `minecraft:fox` | red、snow、red_sleeping、snow_sleeping（睡着的闭眼贴图） | 头、走路、`pose`（0 站、1 坐、2 睡、3 蹲）、`crouch`、`age`（睡着晃头、蹲着扭）、`pounce`（扑）、`faceplant`（栽进雪里）、`pitch`（扑和栽时整个身子的俯仰，度） | ✓ | ✓ | ✓
| `minecraft:bee` | default、angry、nectar、angry_nectar | `age`（扇翅膀、上下浮）、`flying`、`angry`（不浮）、`roll`（翻身）、`stinger`（有没有刺） | ✓ | ✓ | ✓
| `minecraft:llama` | creamy、white、brown、gray；`毛色/颜色` 铺上 16 色地毯（外扩 0.5 的一层） | 头、走路、`chest`（两侧的箱子） | ✓ | ✓ | ✓
| `minecraft:trader_llama` | 同羊驼；没铺地毯时铺 trader_llama | 头、走路、`chest` | ✓ | ✓ | ✓
| `minecraft:goat` | default | 头、走路、`leftHorn`、`rightHorn`（角在不在）、`ram`（冲撞低头，弧度） | ✓ | ✓ | ✓
| `minecraft:panda` | normal、lazy、worried、playful、brown、weak、aggressive | 头、走路、`age`、`unhappy`（摇头）、`sneeze`（打喷嚏，tick）、`sit`（坐）、`eating`（坐着吃）、`scared`（坐着害怕）、`lieOnBack`（躺着蹬腿）、`roll`（打滚的计时，tick）、`rollAmount`（打滚时头和腿）；坐、躺、打滚整个身子的转法在 rootPose | ✓ | ✓ | ✓
| `minecraft:polar_bear` | default（成年放大 1.2，幼年不放大） | 头、走路、`stand`（站起来 0–1） | ✓ | ✓ | ✓
| `minecraft:turtle` | default | 头、走路、`onLand`（岸上划、水里游）、`layingEgg`（下蛋）、`egg`（大肚子） | ✓ | ✓ | ✓
| `minecraft:dolphin` | default | 头（整个身子跟着转）、`age`、`moving`（游动时摆尾） | ✓ | ✓ | ✓
| `minecraft:bat` | default | `age`（飞、倒挂的关键帧动画）、`resting`（倒挂）、倒挂时的 headYaw | ✓ | ✓ | ✓
| `minecraft:cod` | default | `age`（摆尾、身子左右摆）、`inWater`（0 是离开水，侧躺、摆得更厉害） | ✓ | | ✓ | |
| `minecraft:salmon` | medium、small、large（网格 0.5、1.5 倍；右胸鳍的贴图坐标游戏里就落到贴图外，照抄） | `age`（后半节摆、身子左右摆）、`inWater`（0 是离开水，侧躺、摆得更快更大） | ✓ | | ✓ | |
| `minecraft:pufferfish` | small、mid、big（鼓起的三档，三套网格） | `age`（胸鳍扇、上下浮） | ✓ | | ✓ | |
| `minecraft:tropical_fish` | 12 种花纹 kob、sunstreak、snooper、dasher、brinely、spotty（小的）和 flopper、stripey、glitter、blockfish、betty、clayfish（大的）；小的尾巴的贴图坐标游戏里就落到贴图外，照抄 | `baseColor`、`patternColor`（染料序号 0–15）、`age`（摆尾、身子左右摆）、`inWater` | ✓ | | ✓ | |
| `minecraft:axolotl` | lucy、wild、gold、cyan、blue | `headYaw`（身子跟着转）、`headPitch`（游时身子俯仰）、`age`、`moving`、`inWater`、`onGround`、`playingDead`（0–1，混合游、悬着、爬、趴着、装死） | ✓ | | ✓ | |
| `minecraft:tadpole` | default | `age`（摆尾）、`inWater`（0 是离开水，摆得更厉害） | ✓ | | ✓ | |
| `minecraft:frog` | temperate、warm、cold | 走路（`swimming` 时换成游）、`jump`、`croak`（叫，下巴鼓起来）、`tongue`、`idleWater`（各自动画开始了多少 tick，关键帧动画） | ✓ | | ✓ | |
| `minecraft:parrot` | red_blue、blue、green、yellow_blue、gray | 头、走路、`pose`（0 站、1 飞、2 坐、3 跳舞）、`flap`（扇翅膀的角度）、`age`（跳舞） | ✓ | | ✓ | |
| `minecraft:ocelot` | default（网格同猫，不缩放） | 头、走路、`crouching`（蹲着走）、`sprinting`（跑） | ✓ | | ✓ | |
| `minecraft:snow_golem` | pumpkin（套雕刻南瓜，方块模型）、sheared | 头（上半身跟着转 1/4，手跟着上半身） | ✓ | | ✓ | |
| `minecraft:endermite` | default | `age`（四节扭动） | ✓ | | ✓ | |
| `minecraft:wandering_trader` | default（网格同村民） | 头、走路、`unhappy`（摇头，按 `age`） | ✓ | | ✓ | |
| `minecraft:armadillo` | default | 头（有限位）、走路（关键帧）、`hiding`（缩在壳里）、`rollUp`、`rollOut`、`peek`（各自动画开始了多少 tick） | ✓ | | ✓ | |
| `minecraft:donkey` | default（马的网格换长耳朵，缩小 0.87） | 同马，加 `chest`（两侧挂箱子）、`saddle`（鞍）、`ridden`（缰绳） | ✓ | | ✓ | |
| `minecraft:mule` | default（马的网格换长耳朵，缩小 0.92） | 同马，加 `chest`（两侧挂箱子）、`saddle`（鞍）、`ridden`（缰绳） | ✓ | | ✓ | |
| `minecraft:skeleton_horse` | default（网格同马，不放大） | 同马、`saddle`（鞍）、`ridden`（缰绳）、`armor`（马铠：1 皮革（用 color 染色）、2 铜、3 铁、4 金、5 钻石、6 下界合金） | ✓ | | ✓ | |
| `minecraft:zombie_horse` | default（网格同马，不放大） | 同马、`saddle`（鞍）、`ridden`（缰绳）、`armor`（马铠：1 皮革（用 color 染色）、2 铜、3 铁、4 金、5 钻石、6 下界合金） | ✓ | | ✓ | |
| `minecraft:camel` | default | 头（有限位、`jumpCooldown` 时低头）、走路（关键帧）、`sit`、`sitPose`、`standup`、`idle`、`dash`（各自动画开始了多少 tick）、`saddle`（鞍）、`ridden`（缰绳） | ✓ | | ✓ | |
| `minecraft:camel_husk` | default | 头（有限位、`jumpCooldown` 时低头）、走路（关键帧）、`sit`、`sitPose`、`standup`、`idle`、`dash`（各自动画开始了多少 tick）、`saddle`（鞍）、`ridden`（缰绳） | ✓ | | ✓ | |
| `minecraft:sniffer` | default | 头、走路（关键帧，`searching` 时边走边嗅）、`dig`、`longSniff`、`standUp`、`happy`、`sniffSniff`（各自动画开始了多少 tick） | ✓ | | ✓ | |
| `minecraft:strider` | default、cold | 头（身子跟着转，`ridden` 时不转）、走路、`age`（鬃毛飘）、`shaking`（冻着时抖）、`saddle`（鞍） | ✓ | | ✓ | |
| `minecraft:happy_ghast` | default（没套挽具）、16 种颜色（套那个颜色的挽具，身子缩到 0.9375） | `age`（触手）、`ridden`（护目镜放下来）、`ropes`（套着挽具时拴着别的东西的绳子） | ✓ | | ✓ | |
| `minecraft:allay` | default（半透明，长方体全在一层 translucent 上） | 头、飞（`walk`、`walkAmount`）、`age`（扇翅膀、浮）、`holding`（抬手）、`dancing`（跳舞）、`spinning`（转圈的进度） | ✓ | | ✓ | |
| `minecraft:copper_golem` | unaffected、exposed、weathered、oxidized（氧化程度，眼睛层发光） | 头、走路（关键帧，`holding` 时端着东西走）、`idle`、`getItem`、`getNoItem`、`dropItem`、`dropNoItem`（各自动画开始了多少 tick） | ✓ | | ✓ | |
| `minecraft:creaking` | default（眼睛层只有头） | 头、走路（关键帧，`canMove` 为 0 时不动）、`eyesGlowing`（眼睛亮）、`attack`、`invulnerable`、`death`（各自动画开始了多少 tick） | ✓ | | ✓ | |
| `minecraft:nautilus` | default | 头（身子跟着转，限 ±10°）、游（关键帧，按 `walk`、`walkAmount`、`age` 一直在播）、`saddle`（鞍）、`armor`（护甲：1 铜、2 铁、3 金、4 钻石、5 下界合金） | ✓ | | ✓ | |
| `minecraft:zombie_nautilus` | temperate、warm（壳上长珊瑚） | 同鹦鹉螺、`saddle`（鞍）、`armor`（同鹦鹉螺；warm 套了护甲时珊瑚不画） | ✓ | | ✓ | |
| `minecraft:parched` | default（一张贴图两层） | 同骷髅 | ✓ | | ✓ | |
| `minecraft:illusioner` | default（掠夺者的网格加帽子层） | 头、走路、`armPose`（0 垂手、1 端弩、2 交叉、3 施法、4 欢呼、5 拉弓）、`age`、`invisible`（隐身时画四份分身）、`clone0x` … `clone3z`（各份的位移，格） | ✓ | | ✓ | |
| `minecraft:giant` | default（僵尸放大 6 倍） | 同僵尸 | ✓ | | ✓ | |

玩家的盔甲层（`player()` 的 `armor`，F3 的扩展）：数据测试 ✓、贴图覆盖 ✓、参考渲染 ✓。
人形怪的盔甲（`entity()` 的 `armor`，HumanoidArmorLayer，2026-12-11）：僵尸一家、骷髅一家、猪灵一家、僵尸村民、巨人，按各渲染器的盔甲网格（见 `mobArmorBoxes`）；数据测试 ✓，参考渲染 ✓（be39）。
头上戴的物品（`armor.head` 写 `{ item }`，CustomHeadLayer，2026-12-11）：人形怪几家（巨人除外）、灾厄村民一家、村民、流浪商人和玩家；头颅按头颅模型，别的按物品模型的 head 视角，Transforms 照各渲染器（村民、僵尸村民、猪灵各有一套）；数据测试 ✓，参考渲染还没看。
手里拿的东西（`entity()`、`player()` 的 `items`，ItemInHandLayer，2026-12-11）：人形怪几家、灾厄村民一家和玩家，狐狸、海豚嘴里和熊猫爪子里的（HoldingEntityRenderState，按 ground 的 display）；物品按资源栈里的物品模型（盾牌、旗帜、头颅按实体模型），放法是模型的 translateToHand、ItemInHandLayer 的那一串，再乘物品模型的第三人称 display（左手镜像）；数据测试 ✓，参考渲染 ✓（be39）。

头颅：放在地上的样子，底面中心在原点、正面朝 +z（`kind: 'skull'`）。物品里的头颅按物品定义的 special 和 transformation 画（物品栏图标、模板的 `item()`），戴在头上的按游戏放大 1.1875 倍挂在头部件上。贴图覆盖里骷髅头颅底面的贴图有一半透明、僵尸头和玩家头的帽子层是空的，原版贴图就是这样。结构里放着的箱子、潜影盒、床、旗帜、头颅、潮涌核心、饰纹陶罐、钟、铜傀儡雕像按这些模型、照游戏各自 Renderer 的放法画（docs/structures.md 5.7）。物品栏图标的参考渲染在创造物品栏里逐格比对过，全部对上。

“贴图覆盖”是本机 jar 的贴图对比（只在 scratch 跑）：每个模型本体的贴图里不透明的像素都落在某个面上（共用贴图的另一半、各层的贴图除外），没有画到空白区域上的面（游戏里也空着的面除外：骷髅身体底面、大箱子两半之间的面、村民本体贴图里的帽檐、女巫留着的村民帽檐、掠夺者交叉手臂那块——游戏里掠夺者总是分开手臂）。
厚度为 0 的面（末影龙的翼膜、监守者的肋骨和触须）只画正反两面；这些面的背面在贴图里是空的，游戏实体都不剔背面，所以正面那张从两边都看得到。
寒带猪、寒带鸡的贴图各有一小块不在任何面上（猪 (16,24)–(28,32)，鸡 (50,25)–(64,32)），游戏的模型也不用。
凋灵贴图里有约四分之一的不透明像素不在任何面上（贴图里多余的部分），其余首领全覆盖。
“参考渲染”是在应用里用真 jar 的贴图把所有模型排成一张图看比例和贴图（截图只在 scratch）。

### 幼年模型单独验收

上表的检查结果沿用成年模型。下表单独记录幼年，网格按项目盒子组件自行搭建，使用本地资源栈的贴图布局。空白表示还没核对。

| 幼年 | 检查重点 | 数据 | 贴图覆盖 | 参考渲染 |
|---|---|---|---|---|
| 猪、牛、哞菇、鸡、羊 | 变种、鞍、蘑菇、翅膀和羊毛 | ✓ | ✓ | ✓ |
| 狼 | 发怒、驯服和项圈 | ✓ | 见下文 | ✓ |
| 北极熊 | 站立时头和前腿随躯干转，后脚不滑动 | ✓ | ✓ | 待复看 |
| 山羊 | 角和耳朵分左右取样，小角可分别隐藏，冲撞结束恢复低头 π/8 | ✓ | ✓ | ✓ |
| 海龟 | 鳍在岸上和水中分别摆动，不画大肚子 | ✓ | ✓ | ✓ |
| 鱿鱼 | 八条触手同步张合，整体下移 0.35 格 | ✓ | ✓ | ✓ |
| 发光鱿鱼 | 独立贴图，复用鱿鱼的触手和位移 | ✓ | ✓ | ✓ |
| 海豚 | 摆尾、俯仰和嘴边的物品 | ✓ | ✓ | ✓ |
| 狐狸 | 坐卧、走动、蹲伏、扑跳、鼻尖挂点 | ✓ | ✓ | ✓ |

be40（2026-12-13）：本机 26.1.2 素材，四页静帧，运行时无警告。46 张幼年贴图均无越界，45 张覆盖全部不透明像素。浅色发怒幼狼 wolf_angry_baby 的 (22,16) 起 2 × 2 区域未取样，正面斜视图未见破洞。山羊左右角、耳朵分别取样后已全覆盖。北极熊全站时前腿遮挡。

be41（2026-12-13）：本机 26.1.2 素材，四页静帧，运行时无警告。51 张贴图均无越界，50 张覆盖全部不透明像素，仅余 be40 的幼狼例外。幼海豚游动与俯仰时鱼跟着鼻尖，幼狐坐卧、扑跳和蹲伏时浆果跟着嘴部。幼熊全站时头身相连、后脚位置稳定，但正面前爪遮住口鼻，调整后待复看。

还没做的：

- 幼年的专门模型（`EntityModelDef.baby`，一个生物一个提交）：已做猪、牛、哞菇、鸡、羊、狼、北极熊、山羊、海龟、鱿鱼、发光鱿鱼、海豚、狐狸；其余的幼年现在只是整体缩小一半。幼年拿东西的偏移、幼年的盔甲网格跟着各生物一起做。
- 铜傀儡头上戴的物品（它的 translateToHead 另有挪动和缩放）。
- 手里拿东西的其余几种：allay、恼鬼、铜傀儡、女巫、村民和流浪商人（交叉双手里的）。狐狸嘴里的东西游戏还跟着歪头的角转，这里没有歪头。三叉戟拿在手里游戏画立体的三叉戟模型（special 的 trident），这里还是平面物品。幻术师隐身时的分身不带手里的东西。卫道士举斧头的 ATTACKING 姿势还没做（现在按 armPose 不是交叉时画斧头）。
- 苦力怕膨胀时的白色闪烁。
- 拴绳（拴在栅栏或别的实体上的那根绳）：它不是生物模型的一层，而是两个实体之间的一根绳，要有拴着的另一端；现在的 `entity()` 接口里没有这个概念，要先有两个实体之间的连线接口。游戏画绳子的 LeashFeatureRenderer 也还没反编译到，不猜绳子的几何。
- 马的花纹层（白斑、黑点等五种，和毛色是两个维度）、狼和猫的项圈、鱿鱼游动时整个身体的俯仰。
- 凋灵血量过半后的能量护甲（滚动贴图）、守卫者的激光和眼睛跟着目标转、末影龙死亡的光束和爆裂贴图、监守者的攻击和咆哮等关键帧动画。
- 接着做（主控 2026-12-10）：鞍、马铠这些装备层，猫的坐、躺、放松，手持物品；再做幼年的专门模型。

卡片：

- C222 的参考片是一个普通僵尸：先受伤变红，再死亡化成烟。
- C175 的参考片是一个自定义的盔甲骑士，不是原版生物，更适合用 `player()` 加皮肤来做。

## 还没做的（排在鞘翅之前）

按 F5 的做法补，同时替换结构里的 `particle` 立方体和物品栏里的旧退回图标：

1. **旗帜的图案层（结构里）**：已做。主进程解析三种格式的方块实体数据，引擎按 `patterns` 叠层，编辑器改格子、撤销、复制粘贴、旋转镜像、保存时都带着。还没在应用里看过。
2. **告示牌**（各种木头，立着、挂墙、悬挂，前后两面）：已做（结构里的板和文字，游戏字体、发光、染色）。还没在应用里看过。
3. **饰纹陶罐的陶片（结构里）**：已做（按 `sherds` 换四面的图案），其余同 1。
4. 别的方块实体：刷怪笼和试炼刷怪笼里的生物已做（结构里，有模型的生物；还没在应用里看过）；营火上的食物、宝库里的物品也已做（结构里，还没在应用里看过）。

5. **刷怪笼里会出现的生物**（主控 2026-12-10，按常见程度排）：
   1. 旋风人（breeze）：已做，`age` 驱动旋风那层的贴图滚动和待机动画（见 decisions.md 2026-12-10 旋风人）；
   2. 沼骸（bogged）：已做，形状同骷髅、多了蘑菇；
   3. 蠹虫（silverfish）：已做，`age` 控制扭动。
   补了模型，结构里的刷怪笼就自动画出来；旋风人（高 1.77）、沼骸（高 1.99）的碰撞箱超过 1 格，已加进 block-entities.ts 的 MOB_EXTENT。三样都在应用里看过（见下）。

参考渲染（2026-12-10，应用里截图，截图只在 scratch 的 be33–be35）：旋风人的风层滚动和待机动画（两个时刻）、僵尸村民四种（衣服、职业帽子）、沼骸、蠹虫、哞菇红棕两种（背上两朵、头上一朵蘑菇）都单独放大看过。

参考渲染（2026-12-10，be36 正面、be37 背面和斜后方）：猪灵一家（含五种手势）、疣猪兽、僵尸疣猪兽、卫道士、唤魔者（施法、欢呼）、恼鬼（两种）、劫掠兽（正面、侧面、斜后方、攻击、吼叫）、人形的待机摆动，以及幻翼、兔子、狐狸（站、坐、睡、蹲）、蜜蜂、羊驼（地毯、箱子）、行商羊驼、山羊、熊猫、北极熊（站起来）、海龟、海豚、蝙蝠（飞、倒挂）在应用里放大看过，前后都对。这两次的构建早于整体变换（rootPose）；熊猫的坐、躺、打滚，狐狸的扑和栽进雪里，大幻翼的 size 在 be38 补看了。

参考渲染（2026-12-10，be38，正面和斜后方各一张）：熊猫（坐、仰躺、打滚到一半）、狐狸（扑、栽进雪里）、幻翼（size 0 和 4），以及 2026-12-10 补的 30 种：鳕鱼、鲑鱼、河豚、热带鱼、美西螈、蝌蚪、青蛙、鹦鹉、豹猫、雪傀儡、末影螨、流浪商人、犰狳、驴（箱子、鞍）、骡、骷髅马（鞍、缰绳）、僵尸马、骆驼（鞍、缰绳）、骆驼尸壳、嗅探兽、炽足兽（鞍）、快乐恶魂（蓝色挽具、护目镜）、allay、铜傀儡（眼睛层）、嘎枝（眼睛亮）、鹦鹉螺（鞍）、僵尸鹦鹉螺（warm，珊瑚）、焦骸、幻术师（帽子层、交叉双手）、巨人，在应用里看过，没有警告，前后都对。狐狸栽进雪里的那张没给 pitch，身子是平的（游戏里俯仰跟着实体的 pitch，模板自己给）。

参考渲染（2026-12-11，be39，应用里截图，截图只在 scratch）：鞍（猪、马和缰绳、骆驼和缰绳、鹦鹉螺；炽足兽的鞍在这个大小下看不清）、马铠和花纹（马六种组合、骷髅马、僵尸马）、狼铠（染色、裂纹）和狼、猫的项圈、猫的坐、侧躺、放松、鹦鹉螺和僵尸鹦鹉螺的护甲、快乐恶魂的绳子、allay 的半透明、幻术师的四个分身和拉弓、狐狸（站、睡）海豚熊猫叼着抱着的东西、人形怪的盔甲（僵尸两套、骷髅端弓、猪灵、僵尸村民、凋灵骷髅的海龟壳头盔和鞘翅）、手里拿的（掠夺者的弩、卫道士的斧头、唤魔者施法时的图腾、玩家的剑和盾、细手臂的玩家、溺尸的三叉戟和鹦鹉螺壳），没有警告，位置和朝向都对。

贴图覆盖（2026-12-10，scratch 脚本对本机 26.1.2 的贴图）：上面这些和哞菇、僵尸村民、沼骸、旋风人、蠹虫都核过。没覆盖到的不透明像素都在游戏自己的长方体也不取的地方：猪灵蛮兵贴图里玩家外套的那块（游戏的猪灵网格没有外套）、劫掠兽脖子贴图的空角、幻翼翅膀尖旁边一条、蜜蜂和海龟几个像素；僵尸猪灵的右耳在贴图里是透明的（游戏里就只有一只耳朵）。
刷怪笼里：哞菇的蘑菇、蠹虫透过笼子看得到；试炼刷怪笼的笼子很密，里面的沼骸、僵尸只看到一角，判断不了细节（转低视角后拉近对准的是笼子下面那格，真试炼密室截的块又被周围的墙挡住），没算确认。

已做：潮涌核心（没激活的壳）、饰纹陶罐（素面）、钟（钟身，架子是方块模型）、铜傀儡雕像（四种姿势、四种氧化程度）、附魔台和讲台上的书（只在结构里）。物品图标、结构里的方块和模板的 `entity()` 都用同一份模型。

## 生物的覆盖（26.1.2 的实体渲染器注册表对照，2026-12-10）

注册表里的生物都有模型了：2026-12-10 这一轮补的 30 种（鱼和水里的、常见的动物和怪、骑乘和大型的、少见的和新的）见上面的表，几何核对源码、一个生物一个提交。

不是生物的，动画编辑器要用的几种也做了（几何在 `object-models.ts`，26.4 的数值核对过）：

| 实体 | 变种 | 控制量 | 放法 |
|---|---|---|---|
| `minecraft:arrow` | normal、spectral、tipped | — | 箭头朝 +z，原点在箭头后面一点 |
| `minecraft:trident` | default | — | 叉尖朝 +z |
| `minecraft:boat` | 11 种木头（bamboo 是筏子）× 有没有 `/chest` | rowLeft、rowRight | 船头朝 +z |
| `minecraft:minecart` | empty、chest、furnace、hopper、tnt | — | 长边沿 z |
| `minecraft:armor_stand` | normal、small | arms（不写时有手臂，和游戏不同）、basePlate | 能穿盔甲、拿东西；腿的枢轴照盔甲的 11，比游戏的架子高 1 像素 |
| `minecraft:item_frame` | normal、glow | turn（0–7） | 背面贴着 −z 那边的墙；`items.mainHand` 是框里的物品 |
| `minecraft:tnt` | default | lit（点着多少刻，0 是没点） | 每 5 刻闪白，最后 10 刻鼓起来 |
| `minecraft:experience_orb` | small、medium、large、huge | age | 一片朝 +z 的面，正对镜头由调用方转 |

掉落物和雪球这类投掷物不是实体模型，是动画的物品图层（`docs/animation-editor.md` 12.14）。结构里的实体和展示实体仍不做。
