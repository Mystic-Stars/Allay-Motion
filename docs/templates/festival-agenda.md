# C300 庆典日程签 `allay.builtin.festival-agenda`

红绸卷首翻开两排十格的庆典日程，格子依次填入物品。 叠加层，首末帧透明。参考片 219，60 fps，共 166 帧。核对任务包 SHA-256，逐帧解码到 640 × 360，坐标从左上角量。分段点为第 92、124 帧，三段时长独立缩放。

## 同帧测量和实现

第 1 帧为 y83–89 的薄线，16 帧纸面可见下缘约 y190，21 帧拉开，37 帧上半页翻折，85 帧展开。卷轴两端 x92–558，红绸 x121–527、y62–141，纸 x137–511、y137–302。第 16 帧卷首侧立，随后小字和标题随绸面转正。十格宽约 57，中心 x197、261、325、390、454。按第 85 帧中列上下边线量得两排中心约 y181、245。第 85 帧 (307,90) #89212D、(149,195) #C5BAA0、(267,290) #BBB49A。150 帧约缩至 .79 倍，162 帧清空。建议 60 fps、8 子帧、180°。

沿水平方向寻找五列之间的亮缝，用缝距的突变区分不同纸页。第 22 帧卷首下方的窄页露出约 5 像素，其后各页下沿约为 y111、172、251、294。第 32–34 帧前页下沿约 y136、146、157，后一页下沿约 y256、283、302。第 39 帧前页到 y257，第 41 帧到 y302，第 42 帧过冲到 y305，第 53 帧回弹到 y271。以上是折面控制点，扣除纸边缺口后第 53 帧可见下缘约 y269。

每页都有两行图案。后页在遮挡处保留被盖住的纸面高度，格心按同一透视关系换算到模型坐标。上排和下排符文分别在第 29–38 和 34–42 帧渐显，图标之间仍能看到笔画。按原片暗像素首次成片出现的帧号，十格依次在第 45、48、53、57、60、65、71、75、82、86 帧出现。留空的插画格只在用户提供图片或选用物品时显示内容。

## 可替换内容

| 键 | 用途 | 类型 | 默认值（英文） |
|---|---|---|---|
| `motionBlur` | 动态模糊 | boolean | True |
| `title` | 卷首 | text | Events |
| `caption` | 卷首小字 | text | カレンダー |
| `font` | 字体 | font | embedded:default |
| `picturesAsItems` | 插画留空时显示对应物品 | boolean | false |
| `image3`、`image6`、`image8`、`image10` | 第 3、6、8、10 格的插画 | texture | 空 |
| `item1` | 日程 1 | item | minecraft:chest |
| `item2` | 日程 2 | item | minecraft:wooden_sword |
| `item3` | 日程 3 | item | minecraft:iron_helmet |
| `item4` | 日程 4 | item | minecraft:wooden_sword |
| `item5` | 日程 5 | item | minecraft:obsidian |
| `item6` | 日程 6 | item | minecraft:totem_of_undying |
| `item7` | 日程 7 | item | minecraft:wooden_sword |
| `item8` | 日程 8 | item | minecraft:nether_bricks |
| `item9` | 日程 9 | item | minecraft:wooden_sword |
| `item10` | 日程 10 | item | minecraft:clock |
| `paper` | 纸色 | color | #E0D2B2 |
| `silk` | 绸色 | color | #8A222E |
| `ink` | 字色 | color | #44141A |
| `slot` | 格子 | color | #93705D |
| `scale` | 大小 | number | 1 |
| `inDuration` | 进入 | duration | 1.5333333333333334 |
| `hold` | 停留 | duration | 0.5333333333333333 |
| `outDuration` | 退出 | duration | 0.6833333333333333 |
| `sound` | 提示音 1 | sound | minecraft:item.book.page_turn |
| `sound2` | 提示音 2 | sound | minecraft:block.wood.place |
| `sound3` | 提示音 3 | sound | minecraft:ui.button.click |
| `sound4` | 提示音 4 | sound | minecraft:entity.item.pickup |
| `sound5` | 提示音 5 | sound | minecraft:item.book.page_turn |
| `volume` | 音量 | number | 0.3 |

预设为标准演示和冬季庆典。声音按参考片第 23、58、73、87、156 帧映射，使用可替换的游戏声音，未复制音轨。原版粒子 ID 无。自建粒子无。

## 验证范围

专测 `T-TPL-C300.festival-agenda.test.ts` 覆盖关键帧、两套预设、变速与乱序回取。绸纹、纸面纤维和磨边均为程序生成，标题和卷首小字可替换。标准预设第 3、6、8、10 格保留空框，用户插画居中裁剪至 43 × 43。打开「插画留空时显示对应物品」后，空框用各自的物品参数填充，冬季预设默认打开。第一格优先用资源栈箱子模型，箱盖在第 61 帧打开到位、第 124 帧闭合，模型缺失则回退物品。第五格用黑曜石和紫色光幕近似原片传送门。箱盖开度按直角比例测量，传给模型前抵消其内置的三次缓出。第 50 帧的目标开角约为 52°。第 160、161 帧以空底绿色通道差超过 75 测得宽 168、112，高 89、59。162–165 帧该阈值下无前景。 未在剪辑软件核对导出，视觉验收待确认。

## 2026-12-19 横屏返修

R1 输出 167 帧，参考 166 帧，共有帧按序号合成后整幅 MAE 均值 10.46。f162–165 参考已无成片前景，实拍 f162 尚有 7 个与首帧 RGB 绝对差之和超过 178 的像素。退出改为 41 个间隔，f161 后留半帧曝光，保留 f156 提示音。f16 同阈值下卷首外接宽实拍 474、参考 457 px，已收窄卷首。f95 实拍交叉剑几乎顶到格边，缩小四组双剑，减弱纸面外阴影并调整绸边、旧纸色和小字。四个插画空槽仍须用户选图。以上为返修前结果，修后边线、色差和素材替换待重拍。

The 166 frames include both endpoints. The last visible calendar frame is 161. Frames 162–165 are clear.
