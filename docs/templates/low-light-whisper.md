# C195 暗处低语 / Low light whisper

`allay.builtin.low-light-whisper` · 参考片 179 · 60 fps

## 默认时序

参考片共 **420 帧，编号 0–419**。引擎计入首末帧，末帧时刻和工程时长均为 `419/60` 秒。叠加层没有剪辑点，`overlayWindows` 在两端各留一帧，`SEG` 取 `1、38、401、418`。三段独立伸缩，提示音按第 15 帧的 `timeAtRef` 注册一次。

| 阶段 | 清单默认秒数 | 模板动作（参考帧号） |
| --- | --- | --- |
| 进入 | `38/60` | 0–2 透明，随后黑带展开，字面自左向右显现。9、22 两次局部错边，15 写满并提示，20 放大至 1.17 倍，35 回落 |
| 停留 | `363/60` | 38–401 字面和暗光稳定，黑带上下沿分别缓慢变化 |
| 退出 | `18/60` | 402 开始从末字擦退，407 再次错边，413–419 透明 |

## 局部测量与实现

在 640 × 360 坐标下读取参考帧 105、210、314。以红通道比绿通道高 100 以上估算主笔画范围，三帧均为 x=138–503，宽约 366，纵向约 y=120–216，另有细长收笔。逐列取暗带上下沿，三帧上沿中位数分别为 77、78、77，下沿为 281、278、280。参考 0–2 和 417–419 只见底图。旧仓库基准 `16x9-cut.png` 同一色差下的主笔画为 x=179–446，宽约 268。

默认文案 `WASTED` 的排版宽 366，字身高 80，中心在 (320, 168)。默认样式的拉丁大写按输入逐字组合自绘笔画，沿笔心改变半径，提笔处露出细刷毛。其他文字或选用其他字体时，从 `ctx.text.rasterize` 取整行墨迹，裁去字面空白后等比缩放。长行静止限宽 540，放大时版心最多占 580，两侧给笔锋留出空间。空行隐藏整层。文案、字体、字色、错边、底带、动态模糊和音效仍可编辑，备用预设只改 `fray=0`。关闭字体阴影会关闭暗光。

**局部裁切已在片元着色器中实现。** 每次采样检查带光晕余量的字框，越界返回零。错位只影响局部笔画边缘，字框外只可能出现独立开关的黑带。无需额外的 `ctx.clip`。没有引入原片像素、字体或贴图。

以上观测来自给定静帧和修改前的基准。入退场细节沿用模板关键节点做近似。专项单测覆盖时序、可见性、回拖和运行时笔画范围。修改后的 GPU 画面、全片对拍和剪辑软件导出尚未验证。

## English

Reference 179 contains 420 frames at 60 fps, numbered 0–419. Both endpoints count, so the project duration is 419/60 seconds. The three durations are 38/60, 363/60 and 18/60 seconds. The active boundaries are 1, 38, 401 and 418. The cue follows frame 15 when retimed. The lettering settles after a brief overshoot, stays still above moving ragged edges and clears by frame 413.

The default editable capitals use tapered brush strokes across 366 design units. Other text and selected fonts use the public text rasterizer. The fragment shader clips all lettering and glow samples to a padded local box. The strip has its own switch. The alternate preset only changes `fray=0`. GPU playback, full reference comparison and editing software exports remain unverified.
