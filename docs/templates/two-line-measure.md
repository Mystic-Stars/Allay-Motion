# C277 双行简测 `allay.builtin.two-line-measure`

弓从右侧旋入紫色背景，两行名称下方依次弹出三条属性。 叠加层，首末帧透明。参考片 22，60 fps，共 296 帧。核对任务包 SHA-256，逐帧解码到 640 × 360，坐标从左上角量。分段点为第 103、246 帧，三段时长独立缩放。

## 同帧测量和实现

第 10、20 帧圆弧左缘为 x412、118；退出弧顶第 268、280、290 帧为 y43、188、347。第 140 帧角落 #0B0016，中部 (300,139) #30003F，采用缓慢移动的紫色明暗带。金色标签 x76–162、y63–82，标题 x75 起、y89–132 和 138–181，两行阴影下移约 6 像素。菱形中心 x82，三行字左沿 x99、中线 y225、257、289，物品约 x375–558、y58–330。建议 60 fps、8 子帧、180°。

## 可替换内容

| 键 | 用途 | 类型 | 默认值（英文） |
|---|---|---|---|
| `motionBlur` | 动态模糊 | boolean | True |
| `item` | 物品 | item | minecraft:bow |
| `title` | 物品名 | text | ITEM |
| `second` | 名称下行 | text | NAME |
| `rarity` | 稀有度 | text | RARITY |
| `info1` | 说明 1 | text | Description 1 |
| `info2` | 说明 2 | text | Description 2 |
| `info3` | 说明 3 | text | Description 3 |
| `font` | 字体 | font | embedded:default |
| `bold` | 标题字体 | font | embedded:default |
| `ink` | 标题色 | color | #F531FA |
| `gold` | 标签 | color | #FFBA04 |
| `dark` | 背景 | color | #410349 |
| `scale` | 大小 | number | 1 |
| `inDuration` | 进入 | duration | 1.7166666666666666 |
| `hold` | 停留 | duration | 2.3833333333333333 |
| `outDuration` | 退出 | duration | 0.8166666666666667 |
| `sound` | 提示音 1 | sound | minecraft:item.armor.equip_leather |
| `sound2` | 提示音 2 | sound | minecraft:block.note_block.bit |
| `sound3` | 提示音 3 | sound | minecraft:block.note_block.bit |
| `sound4` | 提示音 4 | sound | minecraft:block.note_block.bit |
| `sound5` | 提示音 5 | sound | minecraft:block.note_block.bit |
| `sound6` | 提示音 6 | sound | minecraft:item.book.page_turn |
| `volume` | 音量 | number | 0.3 |

预设为标准演示和水色。声音按参考片第 20、36、46、56、90、279 帧映射，使用可替换的游戏声音，未复制音轨。原版粒子 ID 无。自建粒子无。

## 验证范围

专测 `T-TPL-C277.two-line-measure.test.ts` 覆盖关键帧、两套预设、变速与乱序回取。弓由可替换物品渲染，第 20 帧弓已部分入画，第 30 帧上行已见 ITEM、下行刚见 N 和第一句说明，文字逐字升起，字面按位图边缘提亮，说明按行出现。字形和局部显字顺序仍有差异。 未在剪辑软件核对导出，视觉验收待确认。

## 2026-12-19 真实资源返修

以下数据均为修改前的 r1 实拍。以 60 fps 解码序号逐帧比较，640 × 360 直通透明度实拍合成到原片第 0 帧底图。仅统计双方都有的 296 帧，整幅 RGB MAE 平均 16.79，第 140 帧为 17.96。

实拍共 297 帧。第 1 帧参考右缘在 y180 已见 x633 附近的弧线，实拍第 5 帧才出现。第 26 帧参考弧线在 x36 左右，旧曲线已到 x5。第 280 帧参考弧顶约 y188，旧曲线为 y172。第 140 帧标题区（70,85，244×111）MAE 45.67，第一行亮字上沿实拍 y86、参考 y89，说明上沿早约 2 像素。

退出改为 49/60 秒，目标 296 帧。第 1–292 帧保留弧形内容，第 293–295 帧留空。按多行多列交点分别校正弧顶和曲率，调整紫色亮带、弓的入场与色调。保留两行原文字和三条说明，以公开字体接口逐字弹出，金签从左滑入，菱形与文字分开伸展。自制弓的外轮廓、描边和字形仍需复拍核对。

本次修改后尚未重新实拍。整幅静止 MAE ≤ 3、运动 ≤ 6、固定区域 ≤ 3、关键边误差 ≤ 1 像素和事件误差 0 帧均待复核，未做剪辑软件验收。
