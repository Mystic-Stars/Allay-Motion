# C247 渐墨跳字 / Ink rise

`allay.builtin.ink-rise` · 原片 23 · 1920 × 1080 · 60 fps · 零基帧 0–192

按 PTS 表中的 SHA-256 核对视频，顺序解码并以 Lanczos 缩到 640 × 360。用红通道超过 100 且绿通道超过 49 的连通列量各字的墨迹。坐标左闭右开，透明预览棋盘不进入字形。

| 帧 | 原片证据 | draft1 与返修 |
| --- | --- | --- |
| 3–15 | 3 帧首个 C 约 [200,241,205,248)，8 帧 [185,180,210,210)，15 帧到 [167,145,203,187)。 | 首轮 8 帧仍无明显亮字。改为逐字同时放大、升起和加深颜色，峰值约为稳定字号的 1.145 倍。 |
| 16–33 | 16 帧左端 x=165，24 帧 x=154，32 帧 x=142。空格占拍，第二词的 T 在 24 帧出现，句末 t 在 33 帧出现。 | 首轮左端从早期就固定在 x=137 附近。按所有字的中心轨迹分出整行左移和每个字弹跳时的横向摆动。 |
| 36–56 | 第二词的 T 在 36 帧到达 y=145，末字在 45 帧到达同样高度。随后下探再收回。 | 首轮按等宽列切分，窄字容易被截开。现按字素和实际字形边界分别运动，保留小写字的字高与共用基线。 |
| 32–102 | 34 帧亮带经过 C，43 帧经过 u 和 s，65 帧覆盖 m，71 帧进入空格，90 帧经过 x。 | 首轮缺少这一层。按亮像素分布拟合，在 y=180 的交点为 204、320、461（43、64、90 帧），每向下 1 px 向右约 0.41 px。亮带宽约 31，只给字面着色。 |
| 108–192 | 全行稳定在 [137,158,503,196)，上沿浅黄，左侧窄亮边，笔画内由约 #F1B808 渐变至 #EF9007。 | 首轮 112 帧约 [137,161,497,199)，文字偏细，187 帧后提前变淡。保留第 192 帧字面，在 193 帧补透明端点。 |

默认 `Custom Text`，游戏字体粗体。使用公开 `ctx.text.rasterize` 的半像素墨迹。顶边和左边在笔画内部按不同宽度求高光，笔画下沿有短投影。横屏、竖屏和方屏共用等比版心，长句按实际宽度收小。两端颜色、文字、字体、弹高、动态模糊及音效均可改。第二预设 `lift=0` 保留逐字上色和扫光。

默认 66、120、7 个帧间隔，合计 193/60 秒，含端点输出 194 帧。原片无有效音量峰值，默认静音，自选声音按参考第 10 帧随时长伸缩。原片 15、65、108 帧只有排字、字面反光和投影。扁平物品图标、立体物品、方块、人物、原版粒子和自建粒子均无。

对拍数值来自 draft1。待主控复拍核对小字的首次可见帧、扫光斜率和稳定段亮边，未在剪辑软件验证导出。

## English

Reference 23 contains 193 frames at 60 fps. The first letter appears on frame 3. The space counts as a beat, so the second word begins on 24 and the last letter peaks on 45. A diagonal glint crosses the strokes and leaves the line by frame 103. The caption holds through frame 192. Frame 193 is an extra transparent endpoint. The alternate preset turns off vertical lift while retaining the color change and glint. Text, font, colors, motion blur and optional sound are editable. There are no items or particles. The revised render awaits capture and editor review.

## 2026-12-19 真实资源复核

原片和 r1 实拍各 193 帧，按第 0 帧棋盘合成。返修前全幅平均 MAE 为 0.744，固定区 [132,151,508,204) 为 6.574。以红大于 100 且绿大于 49 量字面，第 3 帧首字参考 [200,241,205,248)，旧实拍只剩 [200,243,201,246)。调整每字起跳时的曝光斜率与初始尺寸。第 119 帧稳定上沿参考 y=158、旧实拍 159，字脚均为 196。以字脚为锚点修正高度，收窄边缘采样，调整顶边、左边亮度和短投影。第 65 帧亮带中位位置约 326.0 对 326.3，保留扫光轨迹。

第 192 帧参考仍有完整正文，旧实拍已清空，按要求追加一帧透明。以上为旧实拍，待复拍逐字首现、稳定亮边与末帧。

Initial exposure and stroke edges have been adjusted. The sweep path is unchanged. All measurements describe the earlier capture.
