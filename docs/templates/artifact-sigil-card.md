# C280 遗物印记牌 `allay.builtin.artifact-sigil-card`

青色光带穿过倾斜的展示板，菱形网格揭开两行发光题字。 叠加层，首末帧透明。参考片 550，60 fps，共 180 帧。核对任务包 SHA-256，逐帧解码到 640 × 360，坐标从左上角量。分段点为第 63、160 帧，三段时长独立缩放。

## 同帧测量和实现

光影画面。第 10 帧菱形开口 x59–581，12 帧中心题字初现，44 帧卡板下沿约 y234。第 89 帧青光从左上至右下，(50,60) #16FFFD、(455,135) #010412。玻璃板左斜，约 x187–465、y25–270。紫色标签 x296–343、y17–29，双行标题中线 y259、293，脚注 y323。第 175–177 帧放大闪白，178 帧透明。建议 60 fps、8 子帧、180°。

## 可替换内容

| 键 | 用途 | 类型 | 默认值（英文） |
|---|---|---|---|
| `motionBlur` | 动态模糊 | boolean | True |
| `item` | 展示物品 | item | minecraft:diamond_sword |
| `title` | 标题 | text | Diamond |
| `second` | 名称下行 | text | Glow Sword |
| `note` | 小字 | text | New Sword Coming to Adventure! |
| `rarity` | 标签 | text | MYTHICAL |
| `font` | 字体 | font | embedded:default |
| `small` | 小字字体 | font | embedded:sans |
| `beam` | 光带 | color | #25FFFA |
| `ink` | 字面 | color | #67FFF9 |
| `tag` | 标签色 | color | #DA37D7 |
| `night` | 夜色 | color | #020111 |
| `scale` | 大小 | number | 1 |
| `inDuration` | 进入 | duration | 1.05 |
| `hold` | 停留 | duration | 1.6166666666666667 |
| `outDuration` | 退出 | duration | 0.3333333333333333 |
| `sound` | 提示音 1 | sound | minecraft:block.beacon.activate |
| `sound2` | 提示音 2 | sound | minecraft:block.beacon.deactivate |
| `volume` | 音量 | number | 0.3 |

预设为标准演示和火红印记。声音按参考片第 5、173 帧映射，使用可替换的游戏声音，未复制音轨。原版粒子 ID 无。自建竖向光丝用 `STREAK` 表控制列宽、密度、相位、速度和亮度。

## 验证范围

专测 `T-TPL-C280.artifact-sigil-card.test.ts` 覆盖关键帧、两套预设、变速与乱序回取。板面与物品围绕同一中心放大，脚注限宽 97 像素，以等长中性词 Adventure 替换品牌名。第 34 帧两行字和脚注仍比稳态低约 11 像素。第 174 帧起白光同时覆盖前景和光带，178 帧清空。玻璃折射和标题斜面近似。 未在剪辑软件核对导出，视觉验收待确认。
