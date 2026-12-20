# C289 人物报到 / Rollcall Portrait

`allay.builtin.rollcall-portrait` · title · 参考片 150 · 60 fps

人物先迈入画面，紫色林地从左侧展开，两行名字和三行介绍在墨迹上逐字出现。默认使用资源栈提供的宽臂玩家，皮肤、五行文字、字体、标题色和强调色都可替换。默认保留揭幕外的透明区域，实底预设在外侧铺上林地。提示音可清空。

默认输出 f0–195 共 196 帧，进入、停留和退出分别跨 30、159、6 个帧间隔。分段调时同步映射 f15、189 的提示音。无剪辑点。

A player steps in before a purple forest wipes across the screen. Two headline rows and three introduction lines appear over an ink splash. The skin, lettering, colors and sound can be changed. The default preset keeps the area outside the wipe transparent. Solid mode extends the forest across the canvas. The 196 frames include both transparent endpoints.

## 2026-12-19 真实资源逐帧返修

按解码序号对照 196 帧，640 × 360、60 fps。将 r1 直通透明实拍按 alpha 合成到原片 f0 上，以 RGB 三通道计算。**改前实拍**整幅 MAE 均值 138.278，峰值 152.088（f130）。原片底纹和水印也计入误差，模板不带入这些素材。

实拍与参考均为 196 帧。旧实拍 f2–193 可见，参考 f3–194 可见。旧稿没有铺满原片的深色林地，右侧墨迹过小，文字与位置也不同。f85 左侧 [0,260) 和右侧 [260,640) 整高区域 MAE 分别约 116.0 和 174.5。f194 原片与底图最大通道差大于 32 的像素仍有 5733 个，实拍只有 14 个。

将玩家、林地与文字分开计时。f3 先见手臂，f8 林地开始展开，f12、20、24 圆弧中段的右沿约为 x380、585、635。以双眼中点为锚，f30、80、120、180 的横坐标约为 81.4、101.35、114.75、130.65。取消循环踏步，按迈步、转身和倾斜的实际趋势移动。英文预设恢复两行姓名占位与三行简介，保留中文默认内容。逐列起字，标题由白到粉，墨迹、斑驳林地和点纹按程序绘制。f188 起从左往右擦出，f193、194 左缘约 x436、616，f195 透明。

待复拍重点为快速入场的肢体剪影、标题笔画与墨滴、光斑纹理，以及 f188–194 圆弧边缘。未取得参考片自制背景与展示字体，当前沿用运行时字体和程序背景。

以上数值均为返修前测量。本轮未复拍，静止帧 ≤3、运动帧 ≤6、固定区域 ≤3、关键边 ≤1 px 和事件零帧差仍待验证。
