# C252 十五席分配簿 / Quartermaster Register

`allay.builtin.quartermaster-register` 是透明叠加层，`cutTime = null`。参考片 470，60 fps，327 帧（0–326）。暗色砖墙从下方张开，绿色标题逐字落下，三行五列的刷怪蛋错峰弹出，每格有独立名牌。

## 2026-12-19 实拍定位

640 × 360 顺序解码。原片第 0 帧下方仍有一小段圆弧，故以无内容的第 326 帧棋盘为底合成 r1。修前实拍 330 帧，多出的第 327–329 帧单列，未加入 MAE。327 对整幅 RGB MAE 均值 27.767，峰值 94.354（第 314 帧）。第 100 帧整幅 26.215，格阵区 [140,495) × [100,320) 为 51.228。

第 314 帧原片前景上沿为 y=0，实拍只到 y=107。原先把退场圆心也放在画面下方。另一处偏差是格阵没有缓慢放大，名牌白字与图标重合，第二格与第十一、十三格的轮廓和颜色不符。

## 本轮实现

- 三段为 62/60、238/60、26/60 秒。按端点计 327 帧。第 0 帧按模板要求透明，第 1 帧已露出圆弧。第 325 帧还有内容，第 326 帧透明。
- 第 8 帧标题飞入，逐字带水平位移、回弹和外倾。标题独立于圆形遮罩。格子由灰转彩，图标错峰弹出。刷怪蛋上移，下方黄字黑底名牌按可用宽度缩放。
- 第 100 帧格阵中心约 (318,209)，每格 60 × 60，横距 66.9、纵距 68.5。缩放从第 15 帧的 0.865 到第 100 帧的 1，再到第 300 帧的 1.062。
- 退出开始时仍覆盖全屏，圆心在 300–302 帧移到 (317,194.5) 附近。314 帧半径约 286.2，325 帧约 31.1。时间插值在 `src/motion.ts`，布局和物品在 `layout.ts`，板面由 `board.ts` 使用公开接口绘制。

## 参数与复核

`title`、`tag1`…`tag15` 双语可改，名牌最多 16 字。`item1`…`item15` 接受运行时贴图或本地图片。默认依次取 allay、zombified_piglin、axolotl、bat、blaze、bee、panda、armadillo、fox、parrot、breeze、warden、creaking、endermite、guardian 的刷怪蛋。第二、十一、十三格按色形选近似物，源码与 manifest 保持一致。`font` 默认内嵌字体带阴影，`accent` 为 #7CFF2C，`backdrop` 默认磨制黑石砖。进入、退出各 0.2–3 秒，停留 0.5–20 秒。保留标准和深暗之域两套预设。

自制头像与原版刷怪蛋有差异，需复拍检查三项替换、格边、字形和收圈。没有打包任何贴图、字体或水印。上述误差均来自修前 r1，未在剪辑软件里验证。

## English

The default timeline now spans 327 frames. The title moves independently of the iris. The fifteen eggs appear at different times above fitted labels. The closing circle moves to the center before its edge reaches the screen. The template keeps frame zero transparent. The replacement icons and all error figures need a new capture for sign-off.
