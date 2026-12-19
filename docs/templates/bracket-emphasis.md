# C248 框选关键词 / Bracket emphasis

`allay.builtin.bracket-emphasis` · 参考片 190 · 60 fps

左上角任务框依次展开描边、紫色标题与两行目标。任务框左上角约 (10,13)，品牌词换为 custom，可改为只框中间一行。按 640 × 360 坐标估算首行字框约 144 × 15。参考帧从 0 起算，进入至 55，停留至 362，退出至 373。提示音取帧 16。更改三段时长会同步调整音效。

可调整文案、关键词、尾语、线宽、强调色、仅框选关键词、字体、动态模糊和音量。备用预设改动为 `lineWidth=1, keywordOnly=true`。默认文案沿用参考片语言。无粒子。

用 `ctx.clip` 将框内的字形裁到描边内沿。只框关键词时，标题和尾语独立保留。逐字运动和字体仍需与实际资源栈复核，未在剪辑软件验证。

## English

A corner objective panel draws its border, purple heading and two lines of text in sequence. The panel starts near (10,13). The word custom replaces the brand. The alternate style frames just the middle line. Reference 190 runs at 60 fps. The three phases end at frames 55, 362 and 373. The cue at frame 16 follows the adjusted phase lengths.

Edit the three lines, border width, accent, font, motion blur and volume. The alternate preset uses `lineWidth=1, keywordOnly=true`. The clip follows the inner border and leaves the other two lines visible. Visual sign-off and editor export checks are pending.
