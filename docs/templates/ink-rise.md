# C247 渐墨跳字 / Ink rise

`allay.builtin.ink-rise` · 原片 23 · 1920 × 1080 · 60 fps · 零基帧 0–192

按 PTS 表中的 SHA-256 核对视频，顺序解码并以 Lanczos 缩到 640 × 360。用红通道超过 100 且绿通道超过 49 的连通列量各字的墨迹。坐标左闭右开，透明预览棋盘不进入字形。

| 帧 | 原片证据 | draft1 与返修 |
| --- | --- | --- |
| 3–15 | 3 帧首个 C 约 [200,241,205,248)，8 帧 [185,180,210,210)，15 帧到 [167,145,203,187)。 | 首轮 8 帧仍无明显亮字。改为逐字同时放大、升起和加深颜色，峰值约为稳定字号的 1.145 倍。 |
| 16–33 | 16 帧左端 x=165，24 帧 x=154，32 帧 x=142。空格占拍，第二词的 T 在 24 帧出现，句末 t 在 33 帧出现。 | 首轮左端从早期就固定在 x=137 附近。按所有字的中心轨迹分出整行左移和每个字弹跳时的横向摆动。 |
| 36–56 | 第二词的 T 在 36 帧到达 y=145，末字在 45 帧到达同样高度。随后下探再收回。 | 首轮按等宽列切分，窄字容易被截开。现按字素和实际字形边界分别运动，保留小写字的字高与共用基线。 |
| 32–102 | 34 帧亮带经过 C，43 帧经过 u 和 s，65 帧覆盖 m，71 帧进入空格，90 帧经过 x。 | 首轮缺少这一层。按亮像素分布拟合，在 y=180 的交点为 204、320、461（43、64、90 帧），每向下 1 px 向右约 0.41 px。亮带宽约 31，只给字面着色。 |
| 108–192 | 全行稳定在 [137,158,503,196)，上沿浅黄，左侧窄亮边，笔画内由约 #F1B808 渐变至 #EF9007。 | 首轮 112 帧约 [137,161,497,199)，文字偏细，187 帧后提前变淡。现保持到第 191 帧，192 帧按透明端点契约留空。 |

默认 `Custom Text`，游戏字体粗体。使用公开 `ctx.text.rasterize` 的半像素墨迹。顶边和左边在笔画内部按不同宽度求高光，笔画下沿有短投影。横屏、竖屏和方屏共用等比版心，长句按实际宽度收小。两端颜色、文字、字体、弹高、动态模糊及音效均可改。第二预设 `lift=0` 保留逐字上色和扫光。

默认 66、120、6 个帧间隔，合计 192/60 秒，含端点 193 帧。原片无有效音量峰值，默认静音，自选声音按参考第 10 帧随时长伸缩。原片 15、65、108 帧只有排字、字面反光和投影。扁平物品图标、立体物品、方块、人物、原版粒子和自建粒子均无。

对拍数值来自 draft1。待主控复拍核对小字的首次可见帧、扫光斜率和稳定段亮边，未在剪辑软件验证导出。

## English

Reference 23 contains 193 frames at 60 fps. The first letter appears on frame 3. The space counts as a beat, so the second word begins on 24 and the last letter peaks on 45. A diagonal glint crosses the strokes and leaves the line by frame 103. The caption holds through frame 191. The final frame is transparent. The alternate preset turns off vertical lift while retaining the color change and glint. Text, font, colors, motion blur and optional sound are editable. There are no items or particles. The revised render awaits capture and editor review.
