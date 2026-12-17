# C222 遭遇记分牌 `allay.builtin.encounter-mark`

生物模型从中心放大，发亮的物品横穿画面，白色像素烟团向上漂散。 叠加层，首末帧透明。参考片 337，60 fps，共 112 帧。核对任务包 SHA-256，逐帧解码到 640 × 360，坐标从左上角量。分段点为第 45、58 帧，三段时长独立缩放。

## 同帧测量和实现

黑灰棋盘示意透明。第 5、10、20、35、45 帧模型高 139、180、230、262、268；第 35 帧 x242–398、y49–310，按模型投影包围盒居中，偏航 44°、俯视约 30°。第 48 帧物品进入左缘，55 帧生物泛红，58 帧白团 x242–387、y98–286。以最大通道超过 65 量全前景，第 62 帧 y72–294，87 帧右缘约 x623。第 79 帧物品横向，93 帧离开下缘。第 97 帧余烟 x261–372，103 帧清空。建议 60 fps、8 子帧、180°。

## 可替换内容

| 键 | 用途 | 类型 | 默认值（英文） |
|---|---|---|---|
| `motionBlur` | 动态模糊 | boolean | True |
| `mob` | 生物 | enum | minecraft:zombie |
| `item` | 飞过的物品 | item | minecraft:diamond_sword |
| `glint` | 附魔光泽 | boolean | True |
| `smoke` | 像素烟团 | boolean | True |
| `cloud` | 烟团颜色 | color | #E3DFE2 |
| `scale` | 大小 | number | 1 |
| `inDuration` | 进入 | duration | 0.75 |
| `hold` | 停留 | duration | 0.21666666666666667 |
| `outDuration` | 退出 | duration | 0.9 |
| `sound` | 提示音 1 | sound | minecraft:entity.item.pickup |
| `sound2` | 提示音 2 | sound | minecraft:entity.zombie.death |
| `volume` | 音量 | number | 0.3 |

预设为标准演示和翠绿烟雾。声音按参考片第 1、59 帧映射，使用可替换的游戏声音，未复制音轨。原版粒子 ID 无。自建粒子“像素烟团”，PUFFS 与 BITS 定义 18 组的位置、尺寸、寿命、速度和格子占位。

## 验证范围

专测 `T-TPL-C222.encounter-mark.test.ts` 覆盖关键帧、两套预设、变速与乱序回取。生物由资源栈建模，像素烟团用手排团簇近似，未复制粒子纹理。 未在剪辑软件核对导出，视觉验收待确认。
