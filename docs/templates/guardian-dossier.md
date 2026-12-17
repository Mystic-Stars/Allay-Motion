# C175 守关者档案 `allay.builtin.guardian-dossier`

暗红烟云自中心向两侧展开，守关者在逆光下现身，底部浮出两行名号。 叠加层，首末帧透明。参考片 379，60 fps，共 243 帧。核对任务包 SHA-256，逐帧解码到 640 × 360，坐标从左上角量。分段点为第 47、191 帧，三段时长独立缩放。

## 同帧测量和实现

光影画面。以 y175、绿通道小于 140 量开口，中心约 x317。第 3、9、15、24、36 帧宽 36、177、362、511、606，47 帧全开。第 191 帧收回，213、223、226、230、233 帧宽 511、345、254、105、35，234 帧合拢。左右上角导航文字 y17，两行白字分别在 (319,281) 和 (319,314)。第 90 帧角落约 #0C0A0B，顶部中心 #90716C，烟带在 (140,144) 为 #3B1414。第 80 帧以绿通道大于 33 量得六组导航横向覆盖 x21–56、74–113、134–165、495–511、533–552、572–618。默认三组分开限宽，改成单句时按整行限宽。烟带用两层不同尺度的噪声沿弧线展开，叠加上方窄逆光、侧面树影和下方残光。默认人物框 400 × 350 留空。图片优先等比居中，只有选中具体生物且没有可用图片时才请求模型。建议 60 fps、8 子帧、180°。

## 可替换内容

| 键 | 用途 | 类型 | 默认值（英文） |
|---|---|---|---|
| `motionBlur` | 动态模糊 | boolean | True |
| `guardian` | 生物 | enum | none |
| `portrait` | 替代立绘 | texture |  |
| `title` | 称号 | text | FALLEN |
| `name` | 名字 | text | DEFENDER |
| `footer` | 底部小字 | text | The world remembers those who stood guard. |
| `left` | 左上导航 | text | TEAMMATES    INVENTORY    SKILL TREE |
| `right` | 右上导航 | text | CLASS    QUEST    WORLD EVENTS |
| `font` | 字体 | font | embedded:sans |
| `mist` | 烟色 | color | #AB3220 |
| `ink` | 字色 | color | #FFF6EE |
| `scale` | 大小 | number | 1 |
| `inDuration` | 进入 | duration | 0.7833333333333333 |
| `hold` | 停留 | duration | 2.4 |
| `outDuration` | 退出 | duration | 0.8666666666666667 |
| `sound` | 提示音 1 | sound | minecraft:entity.warden.emerge |
| `sound2` | 提示音 2 | sound | minecraft:block.beacon.activate |
| `sound3` | 提示音 3 | sound | minecraft:block.beacon.deactivate |
| `sound4` | 提示音 4 | sound | minecraft:block.portal.travel |
| `volume` | 音量 | number | 0.3 |

预设为标准演示和铁傀儡。声音按参考片第 6、16、212、230 帧映射，使用可替换的游戏声音，未复制音轨。原版粒子 ID 无。自建粒子无。

## 验证范围

专测 `T-TPL-C175.guardian-dossier.test.ts` 覆盖关键帧、两套预设、变速与乱序回取。可选生物使用公开接口。底部 y337 的低对比度文字无法逐字辨认，采用中性说明。两行默认标题使用共享衬线笔画，字高 19，行宽 98、146。按实际字形的三角面生成双层柔光，随标题文字更新。自选字体按整行回退。 未在剪辑软件核对导出，视觉验收待确认。
