# C160 错带字幕 / Shear band type

`allay.builtin.shear-band-type` · 参考片 45 · 60 fps

青色立体字依次弹入并横向回摆，末尾整行下坠。按 640 × 360 坐标估算首行字框约 326 × 48。参考帧从 0 起算，进入至 39，停留至 241，退出至 286。提示音取帧 13、285。更改三段时长会同步调整音效。

可调整文案、错位值、高光带数、强调色、字体、动态模糊和音量。备用预设改动为 `bands=2, shift=16`。默认文案沿用参考片语言。无粒子。

通过 `ctx.text.rasterize` 取得字形墨迹，裁去空白并按轮廓生成正面和黑色侧壁。着色器计算高光带，字形自带边界，不使用矩形裁切。返修后的字形和运动仍需重新实拍，未在剪辑软件验证。

## English

Cyan letters spring in with horizontal shifts and drop away together. Reference 45 runs at 60 fps. The three phases end at frames 39, 241 and 286. Cues at frames 13 and 285 follow the adjusted phase lengths.

Edit text, shift, highlight bands, accent, font, motion blur and volume. The alternate preset changes `bands=2, shift=16`. Each glyph is a mesh built from the selected font's ink, with dark side walls and highlights on its face. The initial capture filled narrow counters and stretched too far on the drop. The revised strokes preserve openings and use less vertical stretch. New capture and editor checks are pending.

## 2026-12-19 实拍返修

参考与 R1 同为 287 帧，已按解码序号逐帧对齐，旧 `frames.json` 整幅 MAE 均值 2.73877，峰值 3.37941（f278）。两者外框同为 f3–281，但固定区域有 279 帧超限。f120 在 y174，参考 R 的青色笔画之间有约 4 px 的孔，实拍填满。Y、X 的上部也被原来的四向加粗连成片。改用运行时粗体原有的斜笔，保护半格与整格开口，重定字宽、词距、顶缘高光和黑色侧壁。

f279–281 字面上缘参考 y296、316、339，实拍 y294、314、336。缩小随下坠增加的纵向拉伸，保留原启动、错拍及退出帧。新专测覆盖空格、斜笔、字腔和下坠边界。实际字体转角、子帧边缘与局部颜色仍待复拍。
