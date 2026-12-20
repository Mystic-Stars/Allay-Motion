# C162 渐染底签 / Painted Caption Strip

`allay.builtin.painted-caption-strip` · 参考片 46 · 1920 × 1080 · 60 fps · 216 帧

## 原片证据

按帧号顺序解码，在 640 × 360 坐标量测。第 0、215 帧是透明端点，进入、停留、退出分别占 75、114、26 个帧间隔。默认时长为 215/60 秒，变速时三段独立映射。

| 帧 | 可见位置与动作 |
| --- | --- |
| 7–12 | 中心竖线开始显现。第 9 帧过框阈值，第 12 帧有效宽约 21 px。 |
| 20、24、36 | Y 的左边缘依次约为 292.7、263.3、218 px。字母从左到右错开长大，起初字距为负，相邻笔画会相叠。 |
| 54、75 | 底签先到约 324 px，随后字距才完全打开。稳定时底签中心 (320,180)，高约 50.3 px，圆角约 8.5 px。 |
| 80、150 | 字面约 [182.7,166.7,458.3,190)，底端对齐。右下角黑色硬影各偏 4.66 px，外侧另有柔影。 |
| 108、112、116 | 白光从末词向左扫过中间词和首词。第 123 帧恢复原渐变。 |
| 189–211 | 字面与底签一起内收。第 200、206、208、210 帧底签有效宽约 281、138、35、3 px，高度保持约 50 px。第 211 帧起为空。 |

第 80 帧空白底签内棋盘两档约 89、112，对应黑色约 56% 遮盖。第 150 帧字面从桃紫过浅紫到浅青，首、中、尾笔画抽样中位数约为 (239,98,246)、(238,233,253)、(142,254,252)。出场前半段先呈亮紫，随后青色从右侧铺开。声轨的两次主要 RMS 峰在第 18、206 帧。模板用可选的资源栈提示音对齐；可改音量或清空音效。

## 排版与可编辑参数

两种语言默认均为 `Your Custom Text`。从公开的 `ctx.text.rasterize` 读取 `minecraft:default` 或用户所选字体，按字素测墨迹，默认样式用半格字距、大小写不同的字面高度和词间空隙。字面高光、黑色投影、柔影与底签独立。颜色沿整个句子连续插值。可改首色、尾色、底色、文案、字体、阴影、三段时间、动态模糊和声音。备用预设使用 `#92AADD` 和 `#91E4C6`。底签跟随句长，整体限宽 540 px，横屏、方屏、竖屏等比居中。空文案整层透明。

第 24、80、108、206 帧都只有二维字幕、字影和底签。原版粒子、自建粒子、物品、方块、玩家和替代物均无。叶形水印和棋盘属于参考预览背景。

## 对拍与复验

draft1 实拍 218 帧，基于原片的 216 个同帧对照有 63 帧触发检查，整段平均 RGB 绝对误差 2.10193，最大框偏差 35 px。第 206 帧原片 [247,154,393,205)，实拍 [228,166,412,194)。原实现将底签纵向缩短，字间距固定，缺少反向白光。本次按原片开合、字面增长、字距和扫光分别拟合。复拍重点为第 24 帧相叠笔画、第 108–116 帧白光和第 206 帧圆角。游戏字体与原片笔形、快门下的尾帧边界需要主控实拍复核。返修后误差、实机声音与剪辑软件导出尚待验证。

## English

Reference 46 has 216 frames including both endpoints. The centered plate opens horizontally and reaches full width near frame 54. The letters finish spreading near frame 75. A white highlight crosses the caption from right to left around frames 108–116. The plate retains its height during the closing motion. Change the text, font, gradient endpoints, plate color, shadow, timing, motion blur and audio. The cool preset uses #92AADD and #91E4C6. The first capture was two frames too long and compressed the plate vertically. The new font treatment and timing await a fresh capture.

## 2026-12-19 原版资源逐帧返修

参考、R1 各 216 帧，按解码序号逐帧比较。旧 `frames.json` 整幅 MAE 均值 0.82630，峰值 0.99806（f62），固定区 184 帧超限。f9 原片识别到 [319,157,322,200)，实拍到 f10 才过阈值，窄签中心改为右移约半像素，f22 回正。f206 原片 x247–393，实拍 x248–392，保留已有收缩时间和高度。

f150 原片和实拍底签空白处 (167,177) 都为 RGB (89,89,89)，整块主体中位 RGB 却分别为 (90,89,90) 和 (99,98,99)。放大可见 m 中竖提前断掉、t 横笔偏低、字影偏浅。因此仅对运行时字体作字腔和中竖适配，修正半覆盖外沿、上沿反光、硬影与柔影，保留 56% 底签。前半句略提前长出。新增专测检查窄签、居中时间和中竖。字体笔形、扫光和 f9 的阈值事件尚待新实拍。

The 216-frame first capture crossed the opening threshold a frame late. The revision shifts the narrow plate, preserves the center stroke of a wide lowercase m and darkens the letter shadows. New capture is pending.
