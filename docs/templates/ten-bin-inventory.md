# C251 十格点货单 / Ten Bin Inventory

`allay.builtin.ten-bin-inventory` 是透明叠加层，`cutTime = null`。参考片 54，60 fps，362 帧（0–361）。在原版磨制黑石砖墙上排两行五列。白色括角滑入，橙粉标题从上方逐字飞入，生物分批弹出，底部显示说明。

## 2026-12-19 实拍定位

参考片和 r1 均以 640 × 360 比较。按解码序号将 r1 直通透明度叠在参考片第 0 帧棋盘上。修前实拍只有 333 帧，缺 333–361 共 29 帧，未用空画面代填。333 对整幅 RGB MAE 均值 38.647，峰值 188.342（第 326 帧）。第 100 帧整幅 24.221，格阵区 [138,500) × [115,268) 为 46.618。

实拍第 2 帧就出现，原片直到 18 帧才出现。第 326 帧原片仍伸到四边，实拍只剩约 80 × 80 的小圆。格子填色太亮，墙面过暗，标题细且被圆截断。实拍格阵固定，原片在停留段仍然放大。

## 本轮实现

- 默认三段改为 80/60、240/60、41/60 秒。首尾全透明，保留原片的空场。时长可分别调整，按分段换算参考帧号。
- 第 18 帧从下方露出。第 25 帧起，标题逐字越过圆边飞入、下冲、回弹。第 30–56 帧依次显示说明。四角和格边括角分开定位。
- 以第 100 帧为基准，格心起点约 (184.2,157.4)，横距 66.9、纵距 68.5，边长 60。第 30、100、318 帧缩放分别取 0.838、1、1.062。按中心亮像素校正各实体的可见起点，补偿原先按成形判断产生的 0–6 帧提前量。实体模型改为朝左，按包围盒居中。
- 第 320 帧起向 (317,195) 附近收圈，第 332 帧半径约 286.2。标题另行缩小至第 343 帧消失。第 346 帧保留圆心小点，347–361 为空。
- `src/layout.ts` 记录尺寸、物品、时长和圆的半径，`motion.ts` 取样，`board.ts` 使用公开字形、砖面、格子和圆形深度遮罩。按原版贴图的亮度叠加行高 36 像素的砖缝明暗，无外带图片。

## 参数与复核

`title`、`caption` 双语可改，`font` 默认内嵌字体带阴影。`item1`…`item10` 可从 27 种实体及空格中选。默认女巫、狼、流浪者、掠夺者、凋灵骷髅、溺尸、尸壳、骷髅、苦力怕、烈焰人。`accent` 默认白色，`backdrop` 默认 `minecraft:block/polished_blackstone_bricks`。进入和退出各 0.2–3 秒，停留 0.5–20 秒。有标准、下界一队两套预设。

原片的自制地下城生物没有对应原版外形，使用用户资源栈中的实体，缺失时留空。未复制字形、标志和水印。需复拍核对色调、圆形边缘、标题和实体轮廓。上述 MAE 均为修前数据，尚未进行剪辑软件验证。

## English

The default timeline now preserves all 362 frames, including the blank lead and tail. The heading flies in independently of the circular mask. The grid enlarges slowly and contracts toward the center. All ten slots use editable runtime entities, so their silhouettes differ from the custom creatures. The measurements describe r1. New visual and editor checks are pending.
