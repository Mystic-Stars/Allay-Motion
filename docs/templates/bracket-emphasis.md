# C248 框选关键词 / Bracket emphasis

`allay.builtin.bracket-emphasis` · 参考片 190 · 60 fps

左上角任务框依次展开描边、紫色标题与两行目标。任务框左上角约 (10,12)，品牌词换为 custom，可改为只框中间一行。按 640 × 360 坐标估算首行字框约 144 × 15。参考帧从 0 起算，进入至 55，停留至 362，退出至 373。提示音取帧 16。更改三段时长会同步调整音效。

可调整文案、关键词、尾语、线宽、强调色、仅框选关键词、字体、动态模糊和音量。备用预设改动为 `lineWidth=1, keywordOnly=true`。默认文案沿用参考片语言。无粒子。

用 `ctx.clip` 将框内的字形裁到描边内沿。只框关键词时，标题和尾语独立保留。保持游戏字形。参考片中的品牌词和水印不随模板分发。

## English

A corner objective panel draws its border, purple heading and two lines of text in sequence. The panel starts near (10,12). The word custom replaces the brand. The alternate style frames just the middle line. Reference 190 runs at 60 fps. The three phases end at frames 55, 362 and 373. The cue at frame 16 follows the adjusted phase lengths.

Edit the three lines, border width, accent, font, motion blur and volume. The alternate preset uses `lineWidth=1, keywordOnly=true`. The clip follows the inner border and leaves the other two lines visible. Visual sign-off and editor export checks are pending.

## 2026-12-19 本地逐帧返修

以 60 fps、640 × 360 的参考片 190 顺序解码，实拍 r1 按同序号直通透明度叠在第 0 帧棋盘底上。修前共 374 对，整幅 RGB MAE 均值 2.472，峰值 3.341（第 39 帧）。第 100 帧整幅 2.654，左上 [0,372) × [0,124) 为 12.400。原片末行有效墨迹右沿约 x=151，实拍 x=153，框底也多出 1 像素。第 13 行上边框的 RGB 原片约 (240,69,228)，实拍 (242,77,229)。

保留第 3 帧起笔、17 / 21 / 32 帧三行起跳与 373 帧全透明。缩短词间距，按行校准横向比例与基线，调整紫色、框高和内衬高度。淡出量按输出帧采样，避免第 362 帧在子帧曝光中提前变淡。保留可调描边宽度和仅框关键词模式。需复拍确认 39 帧运动边、100 帧固定区及尾部淡出。品牌替换区域仍会不同。

The r1 errors above predate this revision. The frame count stays at 374. Spacing, baselines, border color and fade sampling changed. A new capture and an editor export check are pending.
