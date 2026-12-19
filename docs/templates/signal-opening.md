# C244 失真开场题 / Signal opening

`allay.builtin.signal-opening` · 本地参考 327 · 1280 × 720 · 60 fps · 零基帧 0–140

按 PTS 登记的 SHA-256 核对原片，逐帧解码后以 Lanczos 缩到 640 × 360。下表字面取最大颜色通道大于 100 的范围，右侧及下侧端点不含。叶形水印和透明预览棋盘只用于辨别原片覆盖范围。

| 帧 | 原片及处理 | draft1 对照 |
| --- | --- | --- |
| 0–20 | 第 0 帧已有很淡的首字。白色 `This is` 分六次从 y=200 的裁切线升起，第二个 i 从 7 到 11，尾字从 13 到 20。 | 整行按等高横带拉开，17 帧才铺到尾字。 |
| 28–52 | 28 帧白字约 [245,163,394,197)，52 帧到 [240,162,400,198)。青左红右，各约 1.6 px，投影向右下。 | 28 帧约 [257,163,380,197)，字距太紧。 |
| 53–108 | 53 帧整行换字，范围 [184,162,455,198)。绿字宽度从约 270 增至 396，高度从 35 增至约 43。中位色约 #92FF58，顶沿两级浅黄绿高光。 | 53 帧仍为白字，108 帧字面宽约 429，竖笔偏细。 |
| 118–140 | 右边缘先露出棋盘，124–127 帧绿通道 127 附近的裁切线依次到 x=493、436、358、240。128 帧标题消失，130 帧深色底退出。 | 129 帧仍残留左侧笔画，背景全程透明。 |

原片有随标题一起擦出的深色底，默认开启，颜色取 #0B0C0A，带轻微暗角。关闭“满幕实底”可只导出文字。章节号默认隐藏，第二预设显示第 1 章并关闭色散。品牌词换为同为九个大写字母的通用名词 `MINESHAFT`，按字框、字重和间距核查。引句与章题从公开 `ctx.text.rasterize` 取当前字体的字形，按字素排布，章题横向加粗。两行、字体、强调色、色散偏移、底色、动态模糊及声音均可调。横、竖、方屏按共同版心等比适配。

三段默认分别为 20、98、22 帧间隔，合计 140/60 秒，含端点 141 帧。原片首帧的微弱残影让位给模板透明端点。音量峰值 2、55、127 对应三个可变速提示，`sound=null` 静音。画面只有字形和背景，53、110 帧的明暗来自字面斜面和投影。扁平物品图标、立体物品、方块、人物、原版粒子、自建粒子均无。

以上误差来自 draft1。待主控实拍复查字形、擦除软边和底色，未做剪辑软件导出复验。

## English

Reference 327 has 141 frames including both endpoints. Six glyphs rise through a lower clip, the green title replaces the opening line on frame 53, and the wipe clears the text by frame 128. The neutral nine-letter title preserves the original line length. The game font is loaded at runtime. Switch off the backdrop for a text-only overlay. The alternate preset shows chapter 1 with zero channel offset. Cues at 2, 55 and 127 follow the timing controls. There are no items, characters or particles. The revised render awaits capture and editor review.
