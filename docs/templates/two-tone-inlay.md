# C161 双色嵌字 / Two Tone Inlay

`allay.builtin.two-tone-inlay` · 参考片 284 · 1280 × 720 · 60 fps · 299 帧

## 原片与时间

按解码帧号量测，以下坐标换算为 640 × 360，边界右下端不含。首末帧计入总帧数，所以三段为 52、206、40 个间隔，合计 298/60 秒。第 0、298 帧全透明。三段若分别变速，弹跳、倾角和提示音都通过同一时间窗换算。

- 第 1 帧已能看到 P、i 和微小的 x。第 3 帧第一个 e 出现，第 16 帧末字 d 出现。P 在第 10 帧、l 在第 20 帧、d 在第 31 帧达到各自的弹起峰值。第 29 帧主体面积最大，阈值包围框为 [83,129,549,235)。
- 对原分辨率下的笔画边沿逐帧拟合。第 10 帧 P 的七格字身中心约 (124.84,175.76)，顺时针角为 −9°。第 149 帧 P 在 (134.68,179.31)，角度 5.33°，同帧 a 在 (350.52,180.20)，角度 −7.18°。每格从 8.3 px 弹至约 9.2 px。停留时仍会绕下方约 35.5 px 的支点轻摆。
- 退出时 d 在第 273 帧再弹一下，第 282 帧仍可见，第 283 帧退净。P 在第 287 帧再弹，第 296 帧剩淡影，第 297 帧起为空。
- 原声第一段 RMS 峰在第 10 帧。片尾第 284 帧开始持续上升，到第 298 帧达到峰值。可选游戏音效在 10、284 帧触发，以给片尾声音留出播放时间。音量可调，音效可设为空。

## 画法与参数

第 10、149、250 帧均为一行带厚度的像素文字。默认两种语言都使用 `Pixelated`，字体为资源栈的 `minecraft:default` 粗体。按字素调用公开的 `ctx.text.rasterize`，修剪左右留白，保留各字在整行的基线。名义字距按每格 8 px 排，长句等比缩至 540 px 内。横、方、竖屏按 640 × 360 等比居中。

两字一组交替着色。首组为绿，第二组为橙。两种颜色都能编辑，`split` 控制亮面位置，备用预设为 0.72。笔画距离场用来做约 2 px 黑边和白色上沿，字内叠加分块折射。背面向画面中轴收窄约 4.3%，向下偏约 9 px，另有柔影。关闭字体阴影会隐藏背面与软影。动态模糊由宿主控制。底图和叶形水印只用于辨认透明区域。

第 149 帧放大可见暗边沿着字形，随笔画旋转，没有独立的物品、方块、玩家或场景光影。原版粒子与自建粒子均无。没有需要豁免的替代物。

## 对拍与复验

draft1 实拍 301 帧，原片 299 帧，同帧全片平均 RGB 绝对误差 14.06093。第 149 帧原片主体 [91,134,552,235)，实拍 [125,146,508,223)，整幅误差 14.92934。旧版将窄字按等宽列切断，停留角度固定，投影偏薄。此次按各字墨宽、各自支点和独立出入曲线重排。复拍重点为 P 与 i 的间隙、e 底横的反光、d 的投影和片尾淡影。上述误差均为修改前的实拍。返修版三画幅复拍、音效听感和剪辑软件导出检查待主控复验。

## English

Reference 284 has 299 frames at 60 fps, including both endpoints. The nine letters in “Pixelated” bounce up in pairs of alternating colors, sway independently, then drop from right to left. Edit the text, game font, pair colors, highlight split, shadow, motion blur and sound. The alternate preset moves the split to 0.72. The first and last letter peak at frames 10 and 31 on entry, then 287 and 273 on exit. Game audio cues start at frames 10 and 284. The first capture was two frames too long and cropped narrow letters. The revised render awaits capture and editorial review.

## 2026-12-19 原版资源逐帧返修

本轮参考、R1 各 299 帧，按解码序号同帧核对。旧 `frames.json` 整幅 RGB MAE 均值 3.41653，峰值 3.89180（f20），固定区 299 帧超限。外框首末同为 f1、296，保留现有错拍和摆动。f149 外框原片 [92,135,551,235)，实拍 [93,136,550,234)，中位 RGB 分别为 (136,148,92) 与 (127,142,77)。第二个 e 的下横、高光和背面偏暗，P 下部 (116,203) 处五像素方窗中位 RGB 原片 (126,255,74)，实拍 (78,223,49)。

上沿距离计算过去把已扩大的影子当作上一行笔画。现先扫描全部墨迹，再独立外扩绿通道的影子，增加下沿反光、橙字斜亮带和绿字底部亮度，轻微加宽柔影并校正背面落差。专测锁定两条孤立横笔的亮边和透明间隙。原片折射、局部颜色和边界仍需新实拍验证。

The 299-frame capture showed missing highlights on internal strokes. The new pass keeps ink separate from the expanded shadow and corrects the lower reflections. Render verification is pending.
