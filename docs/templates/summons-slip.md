# 邀请通知笺 / Summons Slip（C249）

参考 385，60 fps，210 帧。顶部紫黑色面板下滑，第 18 帧可见黄色邀请文字，第 37 帧写完，第 204 帧离开画面。原片第 0 帧还有面板边缘，模板按要求留透明首帧。原片一直保留勾、叉两个按钮，标准演示默认等待。可选择在第 155 帧模拟接受或婉拒，届时只保留对应的勾或叉。只有模拟答复才播放确认音。进出音按第 8、200 帧放置。

头像支持本地图片，未选或缺失时使用原创像素头像。没有链接和网络操作。外观组的动态模糊默认开启，切换后影响整张通知的进出和文字揭示。原图头像、品牌图样和音轨未复制，字面和音色待复核。

## 2026-12-19 本地逐帧返修

参考片 385 与 r1 共 210 对，按解码顺序将实拍叠到第 209 帧空棋盘上。修前整幅 RGB MAE 均值 2.161，峰值 2.805（第 187 帧）。第 100 帧整幅 2.361，[175,465) × [0,105) 为 17.625。该帧正文两行亮像素原片为 y=54–63、66–75，实拍为 53–62、64–73，首列也偏左 1 像素。实拍按钮符号下沿偏低，面板内缘偏薄。

正文按行内墨宽揭示，修正第 23–24、29–30 帧词间停顿和第 32–33 帧换行停顿，增加字影。调深面板、加宽内框，校准发送者、头像、按钮高光和勾叉投影。退出单独补偿第 187、195、203 帧附近的边缘位置。第 0 帧原片剩约 7 像素面板，模板保留全透明，末帧亦透明。用户可替换头像，默认仍为独立占位，未复制品牌或原片头像。待复拍核对局部误差和小字号边缘。

## English

The panel and button edges, title position and line spacing were adjusted. Yellow text begins at frame 18, pauses at the line break and completes at frame 37. The editable local portrait remains optional. The source has a small panel edge at frame zero, where the template requires transparency. All figures describe r1. A new capture and editor export check are pending.
