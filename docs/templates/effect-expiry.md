# C163 状态到期牌 / Effect Expiry

`allay.builtin.effect-expiry` · 参考片 115 · 60 fps · 192 帧 · 叠加层

## 2026-12-19 实拍返修

参考片按解码序号逐帧量测，坐标统一为 640 × 360。旧版 R1 只有 180 张实拍，缺 12 帧。`r1/C163/frames.json` 报告平均 RGB MAE 3.58716，峰值 8.03998（f8），170 帧固定区域超限。外框事件参考 f2、13、175，实拍 f2、14、176。以上均为返修前数据。

- 默认改为 23、131、37 个帧间隔，合计 191/60 秒。f0 透明，f177–191 保留原片空尾。f8 参考外框约 x125–516，实拍 x148–492，f175 参考 x279–361，实拍 x242–398。用底板黑边重测缩放，f13 约 1.035 倍，f23 落稳，f154 开始退出，f174–176 快缩。
- f90 底板九宫格本体基本一致，旧版投影使上下边界各多出约 3 px。缩短实心投影区，默认强度 0.12。图标墨迹由实拍 55 × 56 调向参考 60 × 60，效果名上缘由 y147 调到 y148，字面略加高，纯黑投影右下各约 4.7 px。计时无额外黑影。长名称限宽，三画幅按短边适配。
- f12–172 观察到分和秒分开滚动。f90 原片是 29:53，实拍是 29:12。默认分栏每帧增加 0.375 分和 3.75 秒，秒栏满 60 回绕，保留 f14、18、22、138、146 的半秒向下取整。f171 为 59:56，f172 为 60:00。最后几个小字受缩放模糊影响。关闭分栏按总秒数匀速显示，满小时用 h:mm:ss。倒数预设关闭分栏。

## 参数与资源

| 键 | 默认与用途 |
| --- | --- |
| `effect`、`name` | 原版幸运效果图标与双语效果名称。支持本地图片。 |
| `from`、`to`、`rollSeconds` | 0 至 3600 秒，默认分栏。范围 0–359999，支持倒数。 |
| `font`、`nameColor`、`timeColor` | 普通字体，名称投影开启，名称 #FF6EFB，时间 #777777。 |
| `scale`、`shadow` | 大小 1，底板投影 0.12。 |
| `inDuration`、`hold`、`outDuration` | 三段独立变速，不访问真实时钟。 |

底板 `minecraft:gui/sprites/container/inventory/effect_background` 和图标 `minecraft:mob_effect/luck` 由运行时资源栈提供，缺失时保留纯色占位。无粒子。新加 `T-TPL-C163-4/5` 检查全部帧时间、分栏读数、变速和倒数。新渲染的亚像素边界、极小读数、测试和剪辑软件导出待复验。

## English

The 192-frame overlay pops up, shows a running effect timer, then shrinks to clear at frame 177. The default minute and second fields roll independently. Turn that option off for elapsed time or a countdown. The local resource stack supplies the icon and inventory panel. The earlier capture was 12 frames short. New capture and editor checks are pending.
