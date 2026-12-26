# 封面模板的构图参考

2026-12-26 核对了下列 15 张 YouTube 视频缩略图。记录以当时看到的图为准，作者有可能换图或修改标题。视频 ID 仅供研发追溯。应用不访问这些地址，也不随包分发原图或作者皮肤。

| 封面模板 | 视频 | 取景与排版 |
|---|---|---|
| 百日生存 `hundred-days` | [Luke TheNotable · HDEC9cwdxGg](https://www.youtube.com/watch?v=HDEC9cwdxGg) | 把生存时长和场景名分成两行，近景玩家看向高举的工具。 |
| 村庄全景 `village` | [Grian · F4HPp9Xbxbc](https://www.youtube.com/watch?v=F4HPp9Xbxbc) | 俯视建筑群。巷道、河流、农田和房屋各自分层。 |
| 猎人追击 `chase` | [Dream · cIY95KCnnNk](https://www.youtube.com/watch?v=cIY95KCnnNk) | 地表追兵和地下藏身处形成上下两层叙事。 |
| 隐形金库 `vault` | [Mumbo Jumbo · nwQ2RsvUUao](https://www.youtube.com/watch?v=nwQ2RsvUUao) | 左侧两行短标题和弯箭头指向右侧机关。 |
| 末日小队 `team` | [Dream · 44wLAzydRFU](https://www.youtube.com/watch?v=44wLAzydRFU) | 前景背身主角，左右两翼围堵。 |
| 改造前后 `makeover` | [sandiction · -p7nJEaR6l4](https://www.youtube.com/watch?v=-p7nJEaR6l4) | 左右对照、跨栏指向和独立集数。 |
| 单方块百日 `one-block` | [aCookieGod · NnM24Ed2uK4](https://www.youtube.com/watch?v=NnM24Ed2uK4) | 两边使用同一个玩家，分别配置道具、装备和天数。 |
| 云端城堡 `sky-castle` | [fWhip · G7d0E2KNWvk](https://www.youtube.com/watch?v=G7d0E2KNWvk) | 前景玩家背对镜头，把视线引向偏左的建筑。 |
| 全自动农场 `farm` | [Shulkercraft · ttFQshQxfwM](https://www.youtube.com/watch?v=ttFQshQxfwM) | 农场居中，数值和标题上下呼应，角色分居两侧。 |
| 和平与战争 `build-off` | [ish · ef568d0CrRY](https://www.youtube.com/watch?v=ef568d0CrRY) | 两侧用反差明显的场景和短标签区分阵营。 |
| 洞穴奇晶 `crystal` | [SB737 · 7_CZ8mA0cCE](https://www.youtube.com/watch?v=7_CZ8mA0cCE) | 左侧是圈定的区域，右侧放大目标，数量和箭头独立。 |
| 王城扩建 `mansion` | [Grian · frQR7t5jLio](https://www.youtube.com/watch?v=frQR7t5jLio) | 建筑全景，左下角集数与右上角角色分开。 |
| 满级信标 `beacon` | [WadZee · I_lMZ4girWc](https://www.youtube.com/watch?v=I_lMZ4girWc) | 用轮廓、光束与背景虚化突出中心物体，标题可选。 |
| 一贫如洗到富可敌国 `rich-poor` | [ish · YUlHh8VC-no](https://www.youtube.com/watch?v=YUlHh8VC-no) | 两种资源条件和两种造型并排，标题一左一右。 |
| 第一座小屋 `starter` | [Grian · 9RPfY79R6zM](https://www.youtube.com/watch?v=9RPfY79R6zM) | 右侧小屋，左侧玩家，集数压在前景。 |

另九张为独立设计。巅峰对决用冷暖分割与交兵处的光点，只剩一颗心用独立生命值标记，空岛开局和极寒之夜给环境留空间。断桥逃生和一箭定胜负分别处理相向动作和过肩瞄准。连发巨炮、隐藏陷阱、宝箱里有什么分别展示机关、剖面与近景道具。

## 编辑器交互

对照 [AThumbNail 的本地版本](https://github.com/Goatamos-oss/AThumbNail/tree/c7e0967857bf8fd8c6f293eed890483208fd719d)、[参考索引](https://github.com/Goatamos-oss/AThumbNail/blob/c7e0967857bf8fd8c6f293eed890483208fd719d/docs/REFERENCES.md)和[背景说明](https://github.com/Goatamos-oss/AThumbNail/blob/c7e0967857bf8fd8c6f293eed890483208fd719d/docs/BACKGROUNDS.md)研究了同一构图如何更换人物、动作、光源和道具。重点核对了模板卡片、字效与多行组合、动作镜像、对照图、小尺寸缩略图和分开导出。实现使用现有动画文档、资源栈与引擎 Worker，未引入对方的代码、卡片数据、图片或生成式背景。

每张封面保存为可改的图层和材质引用。大部分场景用方块和网格复制器搭建。天空、远山和光点由自有脚本生成。用户可以换本机图片、切换布景、改视角，或只取前景叠在已有工程上。操作与素材边界见[封面制作](cover-maker.md)。
