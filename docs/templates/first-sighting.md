# C159 首次发现签 `allay.builtin.first-sighting`

白线从发现提示两端伸出，紫色标题逐字弹开，下方补上地点。 叠加层，首末帧透明。参考片 145，60 fps，共 328 帧。核对任务包 SHA-256，逐帧解码到 640 × 360，坐标从左上角量。分段点为第 95、285 帧，三段时长独立缩放。

## 同帧测量和实现

透明棋盘与水印不绘制。上横线 y145–149，第 2、6、10、20、45 帧全宽 79、212、307、381、417。第 150 帧提示位于 x276–368、y140–153，两端各隔约 6 像素。紫字第 30 帧从 (296,192) 开始，35、40、45、50、55 帧依次宽约 78、198、314、417、433，65 帧收回到 x113–529、y171–192。第 55 帧底线 x195–359，第 95 帧延至 x529，线高 5，地点左对齐 x113，y211–221。第 285 帧开始淡出，(176,147) 的亮度在 290、300、310 帧为 229、159、95，321 帧接近底色。上横线区域中位亮度在 294、296 帧为 197、186。紫字右下增加 1 像素深紫投影。白线与紫字有柔光，建议 60 fps、8 子帧、180°。

## 可替换内容

| 键 | 用途 | 类型 | 默认值（英文） |
|---|---|---|---|
| `motionBlur` | 动态模糊 | boolean | True |
| `notice` | 提示 | text | Discovery! |
| `title` | 发现名称 | text | NEW DISCOVERY NAME |
| `location` | 地点 | text | The End? |
| `font` | 字体 | font | embedded:default |
| `titleFont` | 标题字体 | font | embedded:default |
| `ink` | 标题颜色 | color | #FA50FC |
| `line` | 横线和小字 | color | #FFFFFF |
| `glow` | 柔光 | number | 0.12 |
| `scale` | 大小 | number | 1 |
| `inDuration` | 进入 | duration | 1.5833333333333333 |
| `hold` | 停留 | duration | 3.1666666666666665 |
| `outDuration` | 退出 | duration | 0.7166666666666667 |
| `sound` | 提示音 1 | sound | minecraft:ui.button.click |
| `sound2` | 提示音 2 | sound | minecraft:entity.player.levelup |
| `sound3` | 提示音 3 | sound | minecraft:entity.experience_orb.pickup |
| `volume` | 音量 | number | 0.3 |

预设为标准演示和新地标。声音按参考片第 7、48、68 帧映射，使用可替换的游戏声音，未复制音轨。原版粒子 ID 无。自建粒子无。

## 验证范围

专测 `T-TPL-C159.first-sighting.test.ts` 覆盖关键帧、两套预设、变速与乱序回取。标题的字距依当前字体宽度适配，逐字弹开的次序按包围盒拟合。 未在剪辑软件核对导出，视觉验收待确认。
