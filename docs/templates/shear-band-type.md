# C160 错带字幕 / Shear band type

`allay.builtin.shear-band-type` · 参考片 45 · 60 fps

青色立体字依次弹入并横向回摆，末尾整行下坠。按 640 × 360 坐标估算首行字框约 326 × 48。参考帧从 0 起算，进入至 39，停留至 241，退出至 286。提示音取帧 13、285。更改三段时长会同步调整音效。

可调整文案、错位值、高光带数、强调色、字体、动态模糊和音量。备用预设改动为 `bands=2, shift=16`。默认文案沿用参考片语言。无粒子。

通过 `ctx.text.rasterize` 取得字形墨迹，裁去空白并按轮廓生成正面和黑色侧壁。着色器计算高光带，字形自带边界，不使用矩形裁切。字形和运动仍需逐帧复核，未在剪辑软件验证。

## English

Cyan letters spring in with horizontal shifts and drop away together. Reference 45 runs at 60 fps. The three phases end at frames 39, 241 and 286. Cues at frames 13 and 285 follow the adjusted phase lengths.

Edit text, shift, highlight bands, accent, font, motion blur and volume. The alternate preset changes `bands=2, shift=16`. Each glyph is a mesh built from the selected font's ink, with dark side walls and highlights on its face. Frame-by-frame and editing software checks are pending.
