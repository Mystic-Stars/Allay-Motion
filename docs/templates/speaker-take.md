# C304 旅人发言镜 / Speaker Take

`allay.builtin.speaker-take` · overlay · 223 · 60 fps

紫色光晕下的发言人点头并抬臂，底部显示大字和说明。第 105–145 帧抬臂并向内回摆，点头按动画时间驱动，不需要录音。

默认宽臂皮肤从运行时资源栈读取。实底默认关闭。默认输出共 210 帧（f0–209），入场、停留、退出分别跨 22、169、18 个帧间隔。调整分段时长会同步移动提示音。云幕为默认预设。另有实底和透明底两种选择。

A speaker nods and gestures under a violet halo, above a headline and caption. The speaker raises an arm over frames 105–145. Nods follow animation time without audio input.

The default wide-arm skin comes from runtime resources. The solid backdrop is off by default. The 210 frames include both endpoints. Intro, hold and exit span 22, 169 and 18 frame intervals. Cues follow segment edits. The sky fades in stages. Sky opacity can be set to zero. A new capture and editor verification are pending.

## 2026-12-20 本地逐帧返修

以下数据仅来自返修前的 r1。英文默认参数，60 fps，640 × 360。PyAV 从 f0 顺序解码 210 帧，实拍 210 帧，按序号比较重合的 210 帧。直通 alpha 在显示色域合成到原片 f0 底图。整幅 RGB MAE 均值 91.939，峰值 100.959（f37）。统计包含水印和替代内容，缺帧不补零。

原片 f5 开始露出天空和人物，f8、10、13 分级扩展，f200、203 分两次退去，f205 天空消失。r1 从 f7 才有非零 alpha，主要只有人物和一层局部光晕。f62 的右侧天空区 [390,585) × [75,210) 误差 109.13。原片 f118 的右手向外伸，f133 已向胸前回摆，旧版此时仍朝外。

按源片相隔 3、2 帧的节拍换姿，入场缩至腰部近景，重排右臂抬起、外展和回收。紫色天空、左上光环和低云按时间计算，增加可调的 `skyOpacity`。主标题改为五字，补上阴影、分行说明、角标和旋转十字。重拍重点为 f5–20、f110–145 和 f190–205。默认玩家仍取本机皮肤，原片服装、标志和版权小字不复制。

本次只核对源码与本卡专测。返修后未重拍，尚不能判定静止整幅 ≤3、运动整幅 ≤6、固定区域 ≤3、关键边 ≤1 px 和事件零帧偏差是否达到。未做剪辑软件验收。
