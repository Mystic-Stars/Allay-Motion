# C164 亲和属性像 / Affinity Portrait

`allay.builtin.affinity-portrait` · 119 · 60 fps · 257 帧 · 叠加层

## 2026-12-19 实拍返修

按解码序号核对 640 × 360 参考片、原版资源 R1 的 257 张 RGBA 和 257 帧左右对拍。以下误差来自返修前的 `r1/C164/frames.json`，同帧 RGB MAE 均值 105.45784，峰值 162.60940（f37），241 帧整幅超限、253 帧固定区域超限。参考外框 f12–236，实拍 f3–253。f37 原片已是深紫远景，实拍透出大面积棋盘，人物偏小，标题和卷轴出现的顺序也不同。f149 原片画面中位 RGB 为 (16,14,31)。

参考片展示一人、一把剑和六行卷轴说明，与早期四个属性徽章的设计稿不同。时轴含 f0、256 两个透明端点，分段为 35、185、36 个间隔。三段改速后使用同一参考时钟。

| 参考帧 | 观察和调整 |
| --- | --- |
| 0–11、12、19、26、35 | 开头留空，中心像素窗按 55 列和 55 行取格心。f12 外框约 35 × 32，f19 半径约 113，f26 约 267，f35 覆盖四角。遮罩同时作用于人物、背景、字和物品。 |
| 19–225 | 衣领由 y158 移到 y143，脚下椭圆由 y289 移到 y328。按衣领和身高推算脚底，逐渐转身、摆臂迈步。标题逐字从下沿展开，稳态目标 x177–459、y22–53，黑色下投影。 |
| 36–95 | 卷轴先从右下移到右栏，随倾角回正拉开上下轴。左牌 f48 伸展。剑 f60 露出，f64、80、120 亮区高约 51、156、208 px。文字从中间各行依次露出，随卷轴倾斜和浮动。 |
| 222–236、237–256 | 收窗，f235 和 f236 外框约 292 × 296 和 198 × 190。f237 起全部透明，保留 20 帧空尾。 |

紫雾、离焦块面、两处透光口、地面光带和牌侧短划在卡内计算。默认 `density=0.99`，可调至 0 留出透明背景，`solid` 强制窗内实底。原片定制剑改用资源栈 `minecraft:diamond_sword` 的立体模型，`tint` 控制紫色染色，调至 0 恢复原色。默认宽臂皮肤、物品、附魔、标题、副标题、六行正文、字体、色彩、声音与动态模糊均可调。原片卷轴带来源宣传，沿用双语原创说明。无外带模型、图片、字库、标志、棋盘、水印或粒子。

新加 `T-TPL-C164-5/6` 检查窗口、留白、双牌、立剑和角色节奏。更改后尚未打包复拍。远景纹理、角色光照与姿态、字体和替代剑的轮廓仍需复验，不据旧数据判定达标。声音听感、三画幅、实际剪辑软件导出未验证。

## English

The pixelated iris first opens on frame 12 and cuts to clear after frame 236. All 257 frames are retained. The camera moves closer as the player takes a step. The scroll and left panel open separately, and the sword appears on frame 60. Adjust the backdrop opacity or force a solid scene. The sword uses the local item model with an adjustable tint. The six editable lines use original copy. The first capture exposed the checkerboard across much of the shot. New renders, audio and editor checks are pending.
