# C159 首次发现签 `allay.builtin.first-sighting`

白线从发现提示两端伸出，紫色标题逐字弹开，下方补上地点。 叠加层，首末帧透明。参考片 145，60 fps，共 328 帧。核对任务包 SHA-256，逐帧解码到 640 × 360，坐标从左上角量。分段点为第 95、285 帧，三段时长独立缩放。

## 同帧测量和实现

透明棋盘与水印不绘制。上横线 y145–149，第 2、6、10、20、45 帧全宽 79、212、307、381、417。第 150 帧提示位于 x276–368、y140–153，两端各隔约 6 像素。紫字第 30 帧从 (296,192) 开始，35、40、45、50、55 帧依次宽约 78、198、314、417、433，65 帧收回到 x113–529、y171–192。第 55 帧底线 x195–359，第 95 帧延至 x529，线高 5，地点左对齐 x113，y211–221。第 285 帧开始淡出，(176,147) 的亮度在 290、300、310 帧为 229、159、95，321 帧接近底色。上横线区域中位亮度在 294、296 帧为 197、186。紫字右下增加约 1.3 像素深色投影。白线与紫字有柔光，建议 60 fps、8 子帧、180°。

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
| `outDuration` | 退出 | duration | 0.7 |
| `sound` | 提示音 1 | sound | minecraft:ui.button.click |
| `sound2` | 提示音 2 | sound | minecraft:entity.player.levelup |
| `sound3` | 提示音 3 | sound | minecraft:entity.experience_orb.pickup |
| `volume` | 音量 | number | 0.3 |

预设为标准演示和新地标。声音按参考片第 7、48、68 帧映射，使用可替换的游戏声音，未复制音轨。原版粒子 ID 无。自建粒子无。

## 验证范围

专测 `T-TPL-C159.first-sighting.test.ts` 覆盖关键帧、两套预设、变速与乱序回取。标题的字距依当前字体宽度适配，逐字弹开的次序按包围盒拟合。 未在剪辑软件核对导出，视觉验收待确认。

## 2026-12-19 原版资源逐帧返修

按解码序号核对原片 328 帧及 R1 实拍 329 帧。旧 `frames.json` 整幅 MAE 均值 3.78443，f57 峰值 4.99294，318 帧固定区超限。f328 是多出的透明帧，退出改为 42 个间隔，三段合计 327/60 秒，保留 f0、327 两个透明端点。f1 原片上横线已约 62 px，实拍仅约 12 px。重新拟合开线和提示回弹，缩小提示与横线之间的空档。

f35 参考标题约 x256–334，实拍 x248–317，f45 参考右端 x464，实拍 x489。按已长出的字宽重新居中，f54 超调至约 434 px，f65 回到 417 px。默认标题取消粗体，从运行时字形压缩重复行，适配五格高字面、窄 I 和词间距。f51 底线实拍已伸出约 33 px，参考约 17 px，按逐帧宽度改速。地点为空时隐藏底线。标题转角、柔光、f316–321 渐隐边界及复拍误差待验证，尚未运行新增专测或检查剪辑软件。

## English

The overlay uses 328 frames including both clear endpoints. The first capture had one extra frame and overly thick, overlapping title letters. The revised title measures the live glyphs and grows from left to right. The lower line follows the location and disappears when it is blank. Capture and editor verification are pending.
