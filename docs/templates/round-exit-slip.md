# C167 赛程出局签 `allay.builtin.round-exit-slip`

白色角徽旋入深红菱形，红色字标逐个立起，最后碎成尖角退场。 叠加层，首末帧透明。参考片 110，60 fps，共 206 帧。核对任务包 SHA-256，逐帧解码到 640 × 360，坐标从左上角量。分段点为第 45、142 帧，三段时长独立缩放。

## 同帧测量和实现

透明底。第 3、10、20、40 帧白徽宽约 148、106、72、55，中心 (312,149)。菱形 x247–377、y87–210，下方约 7 像素厚的深色投影。第 7 帧字标从左下方显现，35 帧约 x208–413，61 帧 x206–416、y227–257，投影到 y263。第 3 帧原片白色区域上沿约 y69，徽记中心略高于稳态。第 18 帧红色光圈向外扩散，随后退去。角点由 #2A2A2A 增亮到 #692D2D，中央区域保持透明。约第 145 帧起从外围向内切出尖齿，162 帧徽记残余宽 39，168 帧白色消失，180 帧结束。建议 60 fps、8 子帧、180°。

## 可替换内容

| 键 | 用途 | 类型 | 默认值（英文） |
|---|---|---|---|
| `motionBlur` | 动态模糊 | boolean | True |
| `caption` | 出局文字 | text | YOUR TEXT |
| `font` | 字体 | font | embedded:default |
| `accent` | 光环 | color | #FF0808 |
| `ink` | 字面 | color | #FF2725 |
| `skull` | 徽记 | color | #F8F8F8 |
| `vignette` | 暗角 | number | 0.32 |
| `sparks` | 火星 | boolean | True |
| `scale` | 大小 | number | 1 |
| `inDuration` | 进入 | duration | 0.75 |
| `hold` | 停留 | duration | 1.6166666666666667 |
| `outDuration` | 退出 | duration | 1.0666666666666667 |
| `sound` | 提示音 1 | sound | minecraft:entity.item.pickup |
| `sound2` | 提示音 2 | sound | minecraft:block.respawn_anchor.charge |
| `sound3` | 提示音 3 | sound | minecraft:block.amethyst_block.hit |
| `sound4` | 提示音 4 | sound | minecraft:block.amethyst_block.hit |
| `sound5` | 提示音 5 | sound | minecraft:block.respawn_anchor.deplete |
| `volume` | 音量 | number | 0.3 |

预设为标准演示和离场。声音按参考片第 4、19、35、51、170 帧映射，使用可替换的游戏声音，未复制音轨。原版粒子 ID 无。自建粒子为菱形边缘的方格火星。按固定种子选取亮格，沿极角改变亮度和扩散距离，参数集中在 `SPARK` 表中。

## 验证范围

专测 `T-TPL-C167.round-exit-slip.test.ts` 覆盖关键帧、两套预设、变速与乱序回取。徽记为按角、眼和齿的相对位置重绘的对称点阵，收尾尖齿及亮点位置为程序拟合。 未在剪辑软件核对导出，视觉验收待确认。
