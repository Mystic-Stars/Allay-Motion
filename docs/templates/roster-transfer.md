# C135 换队登记 / Roster Transfer

`allay.builtin.roster-transfer`，叠加层，60 fps。依据本地源 140（1920×1080，SHA-256 前缀 `f24947187f59`）逐帧解码，缩至 640×360 量测。源有 236 帧，首尾为 f0 和 f235。工程时长 235/60 秒，三段为 67、124、44 个帧间隔，退出窗口在 f234 结束。调整三段时长后相应重映射动作和声音。

## 原片和首轮实拍

- 原片是单列滚动名册，能看到第 3 至第 10 队。弧顶 f4 约 y332、f12 约 y97、f20 到顶，f36 完全铺开。退出时 f211 约 y49、f223 约 y345，f224 起为空场。圆弧曲率随高度变化。底板顶部中位灰度 197，底部约 165。首轮底板关闭，f81 整幅 RGB 平均绝对误差 116.499。现按原片默认打开渐变底板，可关闭。
- f24 第七队上沿约 y203，轨道左边约 x562，滑块顶边 y169。f81 上沿 y65.3，目标行上沿 y155.8，轨道 x541.5–574.5，滑块 y202.55–234.35。指针尖在 (562,210)，黑边、白芯和斜杆随滑块走。横屏使用参考坐标，方屏与竖屏按可用宽高等比居中，深度裁掉滚出名册的行。
- f81 队签文字宽约 76、91，白色游戏字带右下偏移 2.35 的暗影。队签和五格凹槽从 x82.3 延至 x450.3，格距 50.5。紫色签中段约 (100,32,213)，槽底约 (156,128,221)。中英文界面中的文字值均可编辑，默认显示原片英文，字体来自资源栈。
- 上排末格在 f134、141、181 始终有头像。下排末格在 f134 仍为空位，f135 出现新头像，f147 约宽 49，f157 回缩到约 30，f167 再到约 36.5，随后稳定到 33.6。首轮在 f136 移除上排末格，峰值只约宽 40.6。默认把转出者算作第六名候补，人数从 6+4 变为 5+5。原队人数为五及以下时转出末个可见席位。“单人换队”使用 `leftSize=1`、`rightSize=0`。
- f10、18、62、147、225 调度可换的资源音效，可分别静音。原版粒子和自建粒子均无。未观察到光影包效果。

## 席位与皮肤

转队成员始终使用独立的 `skin`，包括转入后坐在第 12 席的情况。各队留队成员从左到右共用 `skin1` 至 `skin11`。原队有 `leftSize - 1` 名留队成员，目标队有 `rightSize` 名，两边各最多 11 名。旧工程和预设里的 `skin12` 由 SDK 按多余键忽略，其他皮肤的键名和对应席位不变。

背景队伍会用到前 5 席。第 6 至 11 席中，第 n 席在原队人数至少为 n + 1 或目标队人数至少为 n 时使用。`visibleWhen` 只能判断一个参数，因此这些席位保留可见，并在悬停提示中列出两队的人数条件。

## 物件与对拍

f24、81、147 正对镜头的头像使用公开的 `entity('minecraft:player_head')` 和皮肤参数，默认从本机取宽臂皮肤。短投影单独绘制。名单、文字、禁用符号、滑块为界面几何。片中没有独立手持物品、盔甲或放置方块。掩膜来源仅为自定义头像换为默认皮肤，按每格实际头像尺寸及弧线可见部分逐帧裁切，阴影、空位和底板均参与比较。首轮 237 帧，返修后的帧数、放大对照与误差由主控复拍复核。

## English

An arched panel scrolls to My Team. The departing member starts on the bench for a roster larger than five. The solo preset transfers the only visible member to an empty team. Change the team labels, typeface, skins, color and cues independently. The three timing segments cover frames 0–235 at 60 fps.

The transferring member uses `skin` even when joining seat 12. Other members share `skin1` through `skin11` by seat number across teams. Hover over seats 6–11 for the team sizes that use them. Older projects and presets can still load with the unused `skin12` key ignored.
