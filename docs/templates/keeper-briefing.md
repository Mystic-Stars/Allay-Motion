# C282 委托人案页 `allay.builtin.keeper-briefing`

冷色烟纹揭开委托案页，角色在左，交付要求和两行奖励在右。 叠加层，首末帧透明。参考片 175，60 fps，共 320 帧。核对任务包 SHA-256，逐帧解码到 640 × 360，坐标从左上角量。分段点为第 108、290 帧，三段时长独立缩放。

## 同帧测量和实现

光影画面。第 12 帧底部出现烟纹，16、18、20、25 帧差分面积约 4.9、10.6、15.1、20.4 万像素。第 160 帧立绘 x75–228、y56–325，姓名 y45，双层深色面板 x287–574、y40–319，标题 y80 和 97，正文 x306、y146 和 161，奖励 y218、235、251；蓝色弧线圆心约 (574,321)、半径 111，菱形中心约 (494,243)，两者随面板上下浮动。左后方 (253,219) #384A5D，右侧 (461,179) #080C1A。第 292、293、295 帧右沿 x571、423、192，303 帧完全透明。建议 60 fps、8 子帧、180°。

## 可替换内容

| 键 | 用途 | 类型 | 默认值（英文） |
|---|---|---|---|
| `motionBlur` | 动态模糊 | boolean | True |
| `portrait` | 委托人图片 | texture |  |
| `item` | 任务物品 | item | minecraft:blue_orchid |
| `name` | 委托人 | text | SCIENTIST |
| `kind` | 任务类型 | text | FETCH & DELIVER |
| `title` | 任务名 | text | QUEST |
| `first` | 正文 | text | You have 15 minutes to Fetch & |
| `verb` | 交付 | text | Deliver |
| `target` | 目标 | text | 1 Blue Orchid! |
| `reward` | 奖励标题 | text | Reward: |
| `points` | 奖励一 | text | 250–500 Gems |
| `bonus` | 奖励二 | text | Partial Antidote |
| `font` | 字体 | font | embedded:default |
| `headline` | 标题字体 | font | embedded:default |
| `blue` | 光带 | color | #1A95EC |
| `ink` | 任务名 | color | #02D7F9 |
| `scale` | 大小 | number | 1 |
| `inDuration` | 进入 | duration | 1.8 |
| `hold` | 停留 | duration | 3.033333333333333 |
| `outDuration` | 退出 | duration | 0.5 |
| `sound` | 提示音 1 | sound | minecraft:block.portal.trigger |
| `sound2` | 提示音 2 | sound | minecraft:item.book.page_turn |
| `sound3` | 提示音 3 | sound | minecraft:block.note_block.bit |
| `sound4` | 提示音 4 | sound | minecraft:entity.item.pickup |
| `sound5` | 提示音 5 | sound | minecraft:entity.experience_orb.pickup |
| `sound6` | 提示音 6 | sound | minecraft:item.book.page_turn |
| `volume` | 音量 | number | 0.3 |

预设为标准演示和采矿委托。声音按参考片第 17、25、48、85、100、296 帧映射，使用可替换的游戏声音，未复制音轨。原版粒子 ID 无。自建粒子无。

## 验证范围

专测 `T-TPL-C282.keeper-briefing.test.ts` 覆盖关键帧、两套预设、变速与乱序回取。人物图片槽 153 × 269，未选或贴图不可用时不画人像、色块和脚下投影。第 16 帧 y210 墨线中心约 x154、210、327、353、421、549。第 18 帧 y50 已露出 x49、162、207、342、414、534。按第 13–26 帧的高反差边缘测得横、纵各 85 格（每格约 7.53 × 4.24 像素）。沿主干和分支给出折点、到达帧和扩散速度，运行时计算各格首次显露时间。烟尖在第 12、14、16、18 帧分别到 y290、211、64、12，第 23 帧触顶。第 19 帧底边仍有空洞，第 20 帧底边合拢，顶部仍有细缝直到第 35 帧。背景含虚焦灯箱、柜体斜面、立柱、栏杆、窗格和地面反光。第 290 帧开始整页左滑，模糊随引擎子帧曝光计算。按青色字顶边和右端光带分别追踪，面板先自下上移，随后每 120 帧浮动一周。第 80、140、200 帧光带右端上沿分别约 y198、212、198。第 33 帧菱形的银色下尖在 (484,323)，第 59 帧到 (494,272) 并回正。以蓝花绿叶的上沿和下沿校准默认兰花的缩放和偏移，使用本地资源栈的物品模型，用户换物品后恢复中心对齐。默认 QUEST 按五个独立的方头字绘制，替换文字或样式后使用所选字体。标题、说明和奖励均从左到右出现。第 76 帧奖励小标题起字，第 87 帧红绿两行同时起字，第二行的绿色标记稍后才出现。用生成的 2∶1 横图检查了等比装入，未实拍用户立绘。 未在剪辑软件核对导出，视觉验收待确认。
