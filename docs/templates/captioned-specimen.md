# C209 带说明的标本 `allay.builtin.captioned-specimen`

带光泽的物品和紫边说明框从接缝处弹开，附魔信息分两行写入。 叠加层，首末帧透明。参考片 18，50 fps，共 149 帧。核对任务包 SHA-256，逐帧解码到 640 × 360，坐标从左上角量。分段点为第 39、123 帧，三段时长独立缩放。

## 同帧测量和实现

LIMITED_REFERENCE_ONLY。只有目录缩略片（OFFICIAL_MOTION_THUMBNAIL_ONLY，400 × 224、50 fps），无高清原片。按 149 帧、2.98 秒拟合，缩放到 640 × 360 后细边与字宽有约 2 像素量化误差。目录布纹和标志不绘入成片。弓亮区第 3、6、9、12、18 帧宽约 7、39、123、152、160。第 65 帧弓 x116–264，面板 x267–465、y135–228；(416,147) #120213，(355,135) #1B0245。标题 x285 y150，白字 x289 y178 和 y202。第 135、145、146、147 帧弓宽约 167、136、113、40，第 148 帧弓消失，说明框在 x317–345 仍有小段残影。两者的缩放中心独立，第 8 帧紫边约在 x286–409，第 18 帧在 x266–480，第 65 帧在 x266–465。按粉字和白字的亮度变化分别拟合三行，第 10、16、22 帧开始可见，相邻字符错开长大。建议 50 fps、8 子帧、180°。

桌面实拍固定用 60 fps 时，按每段的时间窗口取样。第 162、174、176 个输出帧分别最接近原片第 135、145、147 帧。第 176 个输出帧实际落在参考帧 146.51，正处于缩放从 .757 急降到 .27 的区间，不能按整数帧 147 的宽度直接比较。默认预设保留原片 50 fps。

## 可替换内容

| 键 | 用途 | 类型 | 默认值（英文） |
|---|---|---|---|
| `motionBlur` | 动态模糊 | boolean | True |
| `item` | 物品 | item | minecraft:bow |
| `glint` | 附魔光泽 | boolean | True |
| `title` | 物品名 | text | Item Name |
| `first` | 附魔一 | text | Enchant IV |
| `second` | 附魔二 | text | Enchant XII |
| `font` | 字体 | font | embedded:default |
| `bold` | 标题字体 | font | embedded:default |
| `titleColor` | 标题 | color | #F542FD |
| `border` | 边框 | color | #260352 |
| `fill` | 底板 | color | #140217 |
| `scale` | 大小 | number | 1 |
| `inDuration` | 进入 | duration | 0.78 |
| `hold` | 停留 | duration | 1.68 |
| `outDuration` | 退出 | duration | 0.52 |
| `sound` | 提示音 1 | sound | minecraft:entity.item.pickup |
| `sound2` | 提示音 2 | sound | minecraft:ui.button.click |
| `volume` | 音量 | number | 0.3 |

预设为标准演示和绿色标本。声音按参考片第 4、142 帧映射，使用可替换的游戏声音，未复制音轨。原版粒子 ID 无。自建粒子无。

## 验证范围

专测 `T-TPL-C209.captioned-specimen.test.ts` 覆盖关键帧、两套预设、变速与乱序回取。附魔光泽由引擎物品材质决定，无法从缩略片确定光带相位和原始字体。 未在剪辑软件核对导出，视觉验收待确认。
