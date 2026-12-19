# C221 入队登记窗 / Roster Application

源 205 的 `reference/original.mp4`，1920×1080、60 fps，按帧号缩至 640×360。原片是一体的红色队牌，末两人相继填进同一排，默认隐藏指针和新人名签。第二预设 `current=0`、`showPointer=false` 只登记第一人。分段端点 f68、148，f0–192 共 193 帧，时长 3.2 秒。无剪辑点。按音轨短峰在 f13、84、182 设可替换、可静音的提示。

## 同帧证据

- f5–187 可见。y58–126 的右边亮度过渡点在 f5、12、68、180、187 分别是 15.74、155.20、362.00、202.08、7.33。按相对停稳位置拟合横移，方屏、竖屏同样从舞台左侧出现。
- f68 顶签上边 y14.35，主板上边 y55.2，黑边在 y58.6、61.8、65.1 逐级伸出。下沿 y148.45 转暗红，y155.15 转黑，y158.8 后是柔影。离右边 1、5、10 像素实测暗化约 29%、20%、7%。主面 `#E80018`，槽内 `#AE000A`，上沿约 `#5B0000`、下沿约 `#ED1748`。分隔中线间距 60.96，五格横跨 x34.1–338.9、y75.55–136.65。第三格禁用符号在 y88–123，斜线和环共用阶梯格。
- 题签 `Team 459` 亮字 x41–150、y39–56，右下暗影偏移约 2.5 像素。按游戏字体分词，缩短词距，斜光沿亮面和槽内分开衰减。f74 和 f77 两个新头像各露出约 2 像素，f76、79 宽约 30。f84、87 峰值约 51，最终回落到 44。人数在 f77 随新人变化。
- f68、87、130 可见四个正面方形头像，侧面始终不可见。使用 `ctx.resources.entity('minecraft:player_head', { skin })`，默认宽臂皮肤，四席各自替换。仅为原片的定制皮肤生成四条按帧裁切的掩膜，保留槽底、空位、UI、字体及阴影参加比较。没有手持物、世界方块或装备。原版粒子无，自建粒子无。

## 对拍差异

draft1 为 194 帧，f4–188 可见，未扣替代区的全片平均 RGB 误差 4.27386，峰值 6.10516。f68 槽底红通道高 29 级，文字左缘偏左约 3 像素，阴影下缘少 2 像素。fix1 修正时长、滑动与回弹，重画阶梯角、高光、槽位、图标、投影和扫光。原皮肤、字体栅格和压缩边缘差异留待主控复拍比较。没有引入原片素材或水印。

## English

The red roster lasts 193 frames at 60 fps. The last existing member appears on frame 74, followed by the applicant on frame 77. Their portraits peak on frames 84 and 87. The Empty team preset places the applicant in the first slot. Skins, lettering, red accent, timing, background, motion blur, pointer and sound cues are editable. A new capture is pending.
