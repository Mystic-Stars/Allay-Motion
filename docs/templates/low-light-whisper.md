# C195 暗处低语 / Low light whisper

`allay.builtin.low-light-whisper` · 参考片 179 · 60 fps · 640 × 360 测量坐标

## 首轮实拍和参考片

2026-12-19 15:18 UTC 首轮实拍使用本机原版层 26.2 和默认英文参数。按解码顺序对齐参考片和实拍 PNG 共 420 对，另看了并排片及 f9、243、412 局部。以下数值来自**返修前**的 `r1/C195/frames.json` 及同号帧，帧号从 0 起。

- 整幅平均 MAE 14.81631，最高 50.01362（f7），固定区平均 24.35809。无缺帧、无额外帧。首轮有 412 帧整幅超限、410 帧固定区超限、341 帧边缘判定未过。
- 自动事件定位参考为 f3、394、414，首轮为 f5、402、410。另测两侧空白处，暗带亮度到 f401 仍稳定，f402 开始明显升高。f413、414、415 的全画面红绿通道均差仍有 3.70、2.49、1.42，f416 降至约 0.03。故按可见内容保留至 f415。自动事件和可见性分开复核。
- f7 参考的黑带左缘约在 x=354，左侧字下方能看到偏右下的暗影。首轮把黑带从中线向上、下展开，提前压暗了左侧。f210 左侧空白区两种底格的绿色中位数约为 31、37，首轮合成约 31、34。
- f105、210、314 主笔划在 R−G > 95 时均约占 x=138–503。首轮 f210 为 x=137–501，外宽接近，但 S 的弯部、A 的分叉、T 的竖笔和 E 的末横没有对齐。按同一底图合成的局部复查，f210 上下沿区域约贡献 8.1 个整幅 MAE 点，中央文字区约 6.2 点。

## 本轮调整

共 **420 帧，0–419**，工程时长 `419/60` 秒，首末帧透明，无剪辑点，无需追加透明尾帧。`SEG` 仍为 `1、38、401、418`，三段分别为 `38/60、363/60、18/60` 秒。第 15 帧注册一次提示音，随进入段伸缩。

| 参考帧 | 动作 |
| --- | --- |
| 0–2 | 全透明 |
| 3–14 | 黑带保持带高，自右向左扫入。前沿 f3、7、10、13 约为 x=634、354、134、18，f14 铺满 |
| 3–38 | 六个字依次在 f3、4、6、8、10、12 出现。从字面下方弹起，分别横摆，约隔 1.82 帧到峰值。首字 f15 约 1.25 倍，f30 约 0.93 倍 |
| 38–401 | 进入停留段后仍有衰减回弹。读帧字面稳定，上下毛边各自起伏 |
| 402–415 | 文字、光晕、残影和底带作为一层按 `(416−f)/15` 线性淡出，整行原位保留 |
| 416–419 | 全透明 |

`layout.ts` 按参考帧求值，无需前一帧。底带用 `strip.ts` 中的上下两条三次样条，每 28 帧一组轮廓，横向控制点间距 10 个设计单位。短波毛边与碎屑由着色器生成。底带色为深灰，实心段不透明度 0.88，透出用户底片。

默认 `WASTED` 字面宽 366，基准点为 (320, 168)。`brush.ts` 按输入组合斜刷大写字母，分成至多六组独立裁切的纹理行。每组从运行时笔画生成柔光，字下方另有右移 2.2、下移 8.4 的深色投影。关字体阴影同时关闭这两层。其他文字和自选字体用公开的 `ctx.text.rasterize` 保留整行字距。长行静止限宽 540，空行不显示。错边、字色、字体、动态模糊、底带、时长、音效仍可调，备用预设仅改 `fray=0`。无外部字体、参考像素、底图或水印。

## 验证边界

专测保留原有时长、两套预设、回拖、变速、首末满快门及换字检查，按实测更正原 f413 清空的假设，增加逐帧透明度、逐字出现、变换、轮廓和光晕断言。CPU 侧核对了 420 个时间点的状态和运行时笔画。**本轮尚无返修后实拍数值**，未运行 Vitest、GPU 渲染或剪辑软件验证。复拍需检查入场、淡出、细笔、暗影和动态毛边。程序生成的飞白和碎屑仍可能与原片有差异。验收仍按静止 ≤3、运动 ≤6、固定区 ≤3、关键边 ≤1 px、事件偏差 0 帧。

## English

Reference 179 has 420 frames at 60 fps. The project lasts 419/60 seconds with transparent endpoints. The three durations remain 38/60, 363/60 and 18/60 seconds. The cue follows frame 15. The strip sweeps from right to left on frames 3–14. The six letter groups appear on frames 3, 4, 6, 8, 10 and 12, then bounce and settle independently. The entire layer fades on frames 402–415 and clears on frame 416.

Editable capitals use tapered strokes, separate glow and a downward shadow. Other text uses the public rasterizer. The first capture averaged 14.81631 MAE and peaked at 50.01362 on frame 7. These are pre-repair measurements. A new GPU capture, frame comparison, unit tests and editing software review are pending.
