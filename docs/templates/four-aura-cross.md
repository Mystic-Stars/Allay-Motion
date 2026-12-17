# C294 四象光域 `allay.builtin.four-aura-cross`

四件物品在各自的彩色光域中漂浮，点光和标题一同隐入暗场。 叠加层，首末帧透明。参考片 307，60 fps，共 175 帧。核对任务包 SHA-256，逐帧解码到 640 × 360，坐标从左上角量。分段点为第 48、132 帧，三段时长独立缩放。

## 同帧测量和实现

光影画面。按左下方棋盘与暗场的亮度差估算，第 1、4、8、24 帧覆盖率约 7%、23%、51%、91%，第 158、168 帧仍约 87%、27%。原片第 0 帧留有约 4% 的灰影，模板按叠加层约定保留全透明端点。第 8 帧尚未合焦，第 17、24、27、40 帧标题上沿依次约 y1、17、22、36。第 88 帧底色 (0,0) #171717、(618,344) #181A19，标题 x182–458、y42–83，四件物品中心 x127、273、390、513，光域依次为青、红、青绿、金色。默认用重锤、烈焰棒、钻石剑和不死图腾对应四个自制剪影。紫蓝底光中心 (232,172)，标题光跟随文字。第 150 帧开始向中心回收，158 帧失焦，第 169 帧清空。建议 60 fps、8 子帧、180°。

## 可替换内容

| 键 | 用途 | 类型 | 默认值（英文） |
|---|---|---|---|
| `motionBlur` | 动态模糊 | boolean | True |
| `item1` | 物品 1 | item | minecraft:mace |
| `halo1` | 光晕 1 | color | #36E6FF |
| `item2` | 物品 2 | item | minecraft:blaze_rod |
| `halo2` | 光晕 2 | color | #FF0A35 |
| `item3` | 物品 3 | item | minecraft:diamond_sword |
| `halo3` | 光晕 3 | color | #50FFD5 |
| `item4` | 物品 4 | item | minecraft:totem_of_undying |
| `halo4` | 光晕 4 | color | #FFDD1A |
| `title` | 标题 | text | WEAPON |
| `font` | 字体 | font | embedded:default |
| `ink` | 标题色 | color | #B664F4 |
| `base` | 暗场 | color | #181818 |
| `sparks` | 微尘 | boolean | True |
| `scale` | 大小 | number | 1 |
| `inDuration` | 进入 | duration | 0.8 |
| `hold` | 停留 | duration | 1.4 |
| `outDuration` | 退出 | duration | 0.7166666666666667 |
| `sound` | 提示音 1 | sound | minecraft:block.beacon.activate |
| `sound2` | 提示音 2 | sound | minecraft:block.amethyst_block.hit |
| `sound3` | 提示音 3 | sound | minecraft:block.beacon.deactivate |
| `volume` | 音量 | number | 0.3 |

预设为标准演示和宝石。声音按参考片第 17、152、160 帧映射，使用可替换的游戏声音，未复制音轨。原版粒子 ID 无。自建粒子“微尘”，DUST 固定格距、种子和出现阈值。

## 验证范围

专测 `T-TPL-C294.four-aura-cross.test.ts` 覆盖关键帧、两套预设、变速与乱序回取。使用原版物品代替原创模型。平面物品读取运行时透明轮廓，外扩 5 格，按半径 2.4 格高斯模糊，失焦时叠加物品本色。将物品贴图归一到 64 格，预乘后对四通道分别卷积，避免透明像素带入暗边。默认英文标题有六个自绘方头字，竖笔 15–16、横笔 8 像素，按清晰、中度失焦和散焦三层混合。换词或字体后用公开文字接口。方块和不可读贴图回退到环境光域与模型交叉淡变。未做全屏景深滤镜。省略署名与标志。 未在剪辑软件核对导出，视觉验收待确认。
