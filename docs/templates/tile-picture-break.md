# C297 方片拆图 `allay.builtin.tile-picture-break`

图片升起后从锯齿缝断开，逐渐失色，两半分向左右坠落。 overlay，`cutTime = null`。参考片 367，60 fps，共 113 帧，输出另加一帧透明尾帧，共 114 帧。分段边界在第 52、63 帧，三段独立伸缩。以下按帧号从 0 解码，坐标以 640 × 360 左上角为原点。预览棋盘和水印不入画。

参考片 367。第 0 帧已有图像上缘，以整片的底层棋盘为透明参照，直接取四列前景交点。第 1、8、16、24、40、54 帧上缘 y≈276、187、149、126、105、100。稳定画面为 x=178–462、y=100–260，外侧有约 5 的柔影。第 63 帧上跳并开始断裂，第 64、66、70 帧色彩由彩色逐步过渡到灰阶，第 80、98、108 帧下落加速。声音峰 18、64。

实片为两大块。第 82 帧 y=128、176、212、230、254 的中缝中心 x 约 323、308、337、326、336。横纵分格控制缝的宽度和折点，先反转左右两半的位移与转角，再在同一图窗坐标上判归属。两半沿断口各露出一道白色毛边。原片标志与字样不内置。原版粒子和自建粒子均无。

空槽仅沿外接矩形画约 1.2 像素的轮廓，内部透明。用户图片直接使用自身 alpha。

## 参数与预设

| 键 | 用途 | 类型 | 默认 |
|---|---|---|---|
| `motionBlur` | 动态模糊 | boolean | 开 |
| `image` | 图片 | texture | 空 |
| `blank` | 空槽描边 | color | #7195AE |
| `cols` | 横向分格 | integer | 6 |
| `rows` | 纵向分格 | integer | 4 |
| `spread` | 散开距离 | integer | 33 |
| `scale` | 大小 | number | 1 |
| `inDuration` | 进入 | duration | 0.866667 |
| `hold` | 停留 | duration | 0.183333 |
| `outDuration` | 退出 | duration | 0.833333 |
| `sound` | 提示音 | sound | minecraft:entity.item.pickup |
| `volume` | 音量 | number | 0.3 |
| `breakSound` | 断裂声 | sound | minecraft:block.stone.break |
| `breakVolume` | 断裂声音量 | number | 0.3 |

标准演示用默认值。低密方片覆盖 `{"cols": 3, "rows": 2, "spread": 50}`。声音均为资源栈的可换事件，可清空。建议 60 fps、8 子帧、180° 快门起调。

## 验证

`tests/unit/T-TPL-C297.tile-picture-break.test.ts` 核对关键动作、双语预设、时长和跳帧。基准用假资源。尚未人工验收，未在剪辑软件验证导出。

## 2026-12-19 横屏返修

按解码序号对比 R1 的前 113 帧，估计棋盘合成后整幅 MAE 均值 20.22。实拍使用默认空图槽，参考片有整张彩色插画，不能用描边证明图内像素达标。f108、110 参考坠落上沿约为 y282、309，实拍非零边缘（alpha > 10）约 y279、306。f112 参考 y347 以下仍有残片，实拍最高 alpha 仅 127，旧门限截掉了一半曝光。调整后半段横移、下落、投影和末帧门限，保留 f112，f113 全透明，f0 按模板契约留空。须用用户授权的图片重拍检查断口、阴影与失色。

The source still has visible fragments at frame 112. Frame 113 is an extra transparent endpoint. The empty slot stays transparent inside.
