# C168 符印发现 `allay.builtin.rune-discovery`

细线从中心亮起，旋转的菱形让上下两行字逐片显现。 叠加层，首末帧透明。参考片 166，60 fps，共 328 帧。核对任务包 SHA-256，逐帧解码到 640 × 360，坐标从左上角量。分段点为第 85、272 帧，三段时长独立缩放。

## 同帧测量和实现

透明底，棋盘、水印省略。第 19、24、30、45、60 帧中线宽约 43、195、307、375、394，中心 y180，最厚 4，边缘渐尖。菱形中心 (319,180)，第 27 帧高约 12，35 帧高约 33，用洋红内芯四阶中心矩解开 90° 周期，第 44、53 帧分别为 40.8°、−11.5°，71 帧稳定在 45°。下方紫字 x162–477、y200–220，第 30、45、60 帧紫色像素数 64、1679、3238。上方白字 x195–448、y141–157，第 35、45、60 帧白色像素数 27、425、908。第 272 帧开始整体淡出，(167,205) 红通道第 284、300、315 帧为 216、143、88。建议 60 fps、8 子帧、180°。

## 可替换内容

| 键 | 用途 | 类型 | 默认值（英文） |
|---|---|---|---|
| `motionBlur` | 动态模糊 | boolean | True |
| `notice` | 发现提示 | text | You Have Made A Discovery! |
| `title` | 发现名称 | text | NEW DISCOVERY NAME |
| `font` | 字体 | font | embedded:default |
| `titleFont` | 标题字体 | font | embedded:default |
| `ink` | 符印颜色 | color | #FF1DFA |
| `line` | 分隔线和小字 | color | #FFFFFF |
| `glow` | 柔光 | number | 0.26 |
| `scale` | 大小 | number | 1 |
| `inDuration` | 进入 | duration | 1.4166666666666667 |
| `hold` | 停留 | duration | 3.1166666666666667 |
| `outDuration` | 退出 | duration | 0.9333333333333333 |
| `sound` | 提示音 1 | sound | minecraft:block.amethyst_block.chime |
| `sound2` | 提示音 2 | sound | minecraft:block.enchantment_table.use |
| `sound3` | 提示音 3 | sound | minecraft:entity.player.levelup |
| `sound4` | 提示音 4 | sound | minecraft:entity.experience_orb.pickup |
| `volume` | 音量 | number | 0.3 |

预设为标准演示和琥珀色。声音按参考片第 24、36、55、84 帧映射，使用可替换的游戏声音，未复制音轨。原版粒子 ID 无。自建粒子无。

## 验证范围

专测 `T-TPL-C168.rune-discovery.test.ts` 覆盖关键帧、两套预设、变速与乱序回取。小块形状和显现顺序按亮起面积拟合，字形由用户字体决定。 未在剪辑软件核对导出，视觉验收待确认。
