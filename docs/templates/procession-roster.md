# C299 列阵行列 / Procession Roster

`allay.builtin.procession-roster` · title · 参考 216 · 60 fps

## 背景预设

“擦入擦出 · 保留透明”（默认）让下层素材从擦幕的透明区域透出。“擦入擦出 · 深色实底”开启“擦入擦出时填深色底”（`solid`），用深色填充这些区域。两种预设在停留时都显示铺满画面的山景和屏风，首末帧都透明。

Choose **Wipes over transparency** to show the footage underneath, or **Wipes over a dark background** to fill those areas with a dark color. Both presets show the mountain landscape and screens across the full frame during the hold and leave the first and last frames transparent.

## 原片证据

按 `reference-pts/C299.json` 的 SHA-256 核对本机原片，按 n 解码，Lanczos 缩到 640 × 360。193 张图对应第 0–192 帧，时间轴为 29 + 133 + 30 个帧间隔，末端 3.2 秒。首版多计了一个间隔。第 0 帧右侧和下边已露出局部，成片首末须透明。以第 192 帧估计空场，第 2、7、9、11、14 帧偏离棋盘超过 29 级的面积约为 24%、59%、74%、83%、94%。第 174–191 帧向相反方向消退。按两侧和下沿三个起点扩散，以分形噪声改变羽化边缘。

- 第 22、30、40、60、100 帧，x=280–291 的门架首段暗色瓦檐依次位于 y=232、201、166、144、135 附近。五扇屏风先展开，屋檐和人物动作每两三帧更新，幕边逐帧推进。
- 第 45 帧从左到右脚底约为 (163,286)、(233,294)、(324,308)、(421,291)。中央白衣成员从第 38 帧起转头，第 110 帧朝另一侧看。第四人在后半程转头。
- 第 92 帧第五人从加号位置出现，紫色范围第 100 帧为 [490,204,504,233)，第 105 帧为 [474,180,522,264)，第 112 帧达到过冲，约第 120 帧落到 (497,282)。侧栏第 95 帧出现约 4 × 4 的新头像，第 100 帧已占满。第 112、161 帧左上仍为 4/5。保留 0/5、007、選手団、侧栏、顶栏、左下五行可编辑说明和右下角小标题。队徽为可选空槽，文案用中性词。所有文字默认读游戏字体，实际笔画受本机字体影响。
- 音效从本机资源栈读取，入场、第五人加入和退场按分段重算。参数置空可静音。

## 画法与复核

五名玩家用 `resources.player` 和独立皮肤槽，默认传 null。第 45、112 帧头部可见侧面，肢体有遮挡，右侧五个正面头像用 `resources.entity('minecraft:player_head')`。人物服饰与皮肤一起替换。场景里的山、花树、塔、屏风和门架属于装饰画与舞台，按曲面瓦檐、立柱、横梁、丝网网点和分枝程序绘制。原版物品、放置方块、穿戴装备均无。光影画面包括地面接触阴影、反光、红光和门后亮斑。原版粒子无，自建粒子无。半调点与花瓣色块是屏画纹理。三画幅按短边等比容纳队列，环境延伸到画面边缘。

draft1 共 194 张，初测以深灰替代首帧已有内容的棋盘，原片 193 帧整幅平均绝对误差 69.11。第 45 帧旧画面缺少屏画和装备栏，第 93 帧旧头像提前补齐，第 112 帧旧人数变成 5/5。修订后须用新实拍核对烟幕边缘、屏风明暗、门架高度、字宽与替换皮肤轮廓。遮罩按人物头、肩臂、腿及单个侧栏头像给出未扩边框，文字和画面结构照常参与比较。端点、音频、显卡成片与剪辑软件效果由主控复核。

The five players and their portraits use runtime skin slots. The fifth player emerges on frame 92, the last portrait starts on frame 95 and the displayed count stays at 4/5. The 193-frame take includes both endpoints.
