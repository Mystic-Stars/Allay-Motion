# C298 行者检物 / Wayfarer Inspection

`allay.builtin.wayfarer-inspection` · overlay · 235 · 60 fps

红月下的持剑人物，前景为可替换的方块台座。原片定制武器替换为横持的立体铁剑，台座为锻造台方块。

默认宽臂皮肤从运行时资源栈读取。实底只在显影时填充暗底，默认关闭。默认输出共 381 帧（f0–380），入场、停留、退出分别跨 13、353、14 个帧间隔。调整分段时长会同步移动提示音。

A player holds a blade above a replaceable block pedestal against a red moon. A horizontal iron sword replaces the custom weapon. A smithing table block forms the pedestal.

The default wide-arm skin comes from runtime resources. The solid backdrop is off by default. The 381 frames include both endpoints. Intro, hold and exit span 13, 353 and 14 frame intervals. Cues follow segment edits. Moonlight appears on frame 1. Shadows recede first and frames 375–380 stay transparent.

## 2026-12-19 横屏返修

R1 与参考片均为 381 帧。按解码序号以 f0 棋盘底合成，修前整幅 MAE 均值 114.49。f2 实拍近半幅直接显现，f190 月外仍透明，f375–379 人物和台座仍可见，原片已空。原片 y142–159 亮区宽度在 f13、190、370 约为 497、336、444 px，台面上沿 y291、247、262。改用月宽驱动镜头，台座和剑按各自的纵向轨迹定位，暗场与高光分层显影，保留末六帧透明。原版皮肤、铁剑、锻造台与原片定制服饰和武器不同，仅用运行时模型和逆光处理。新着色器、边缘、调色及剪辑软件效果待实拍复核。
