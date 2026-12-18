# C332 朴素游戏字幕 `allay.builtin.plain-game-caption`

参考片 41，1920 × 1080，60 fps，共 268 帧。叠加层，`cutTime = null`。原片中粉紫色主标题先出现，第 22 帧后白色说明逐渐亮起。第 52 帧主标题达到稳定亮度，第 80 帧两行都亮足，第 197 帧后共同淡出。原片首尾尚有微弱字迹，为满足叠加层首尾全透明要求，模板在输出边界清零。

`line` 和 `description` 分别用 `font`、`descriptionFont`，默认采用运行时的 `embedded:default`，无游戏字体时由内嵌字体回退。`size` 改变两行字号，`scale` 控制整体大小，`ink` 控制主标题字色，`shadow` 只影响字影。「无影小字」关字影、字号为 3。「山谷」清空说明并居中单行标题。

`inDuration`、`hold`、`outDuration` 分别控制三段时长。原片无音轨，`sound` 默认为空，用户指定声音后在第一行文字亮足时发声，`volume` 控制音量。字体、亮度及首尾截断仍需实片复核，未在剪辑软件验证。
