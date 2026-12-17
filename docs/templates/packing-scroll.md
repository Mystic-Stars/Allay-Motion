# C306 装箱卷单 `allay.builtin.packing-scroll`

卷单从下方升起，三件物品在标题下弹出，双轴合拢后下落。 overlay，`cutTime = null`。参考片 118，60 fps，共 271 帧，首末留透明帧。分段边界在第 75、185 帧，三段独立伸缩。以下按帧号从 0 解码，坐标以 640 × 360 左上角为原点。预览棋盘和水印不入画。

## 量测与实现

第 4 帧下方露头，第 8、12、16、28 帧顶边 y=208、136、99、60。第 48、52、56、60 帧外接宽度约 172、250、351、386。第 121 帧纸自 x=116 到 527，杆顶 y=64、底 y=307，上下卷边各有约 3 的破口台阶。标题约 x=238–410、y=104–128。左右物品中心约 (213,211)、(436,215)，中间物品约 (322,207)。原片的三件定制物品以原版附魔书、涡流旗帜图案、纸替代，画幅和摆角按参考估计。从物品句柄的首张贴图提取轮廓，按透明度沿斜轴挤出六级暗侧面。缺图时略去该物品。多层模型与附魔流光暂未还原。

第 185 帧开始合拢，204、212、224 帧宽 346、145、68，约 258 帧下落离场。音效取第 15、58、213、255 帧。原版粒子 ID 无，自建粒子无。未见需要光影包的画面。

第 52–54 帧沿 y=180 取纸边右端 x 约 441、458、473，第 53 帧亮纸到暗底的渐变带约 8 像素，停稳第 128 帧约 2 像素。描边会干扰明暗分界，按约半帧曝光拟合。

第 48 帧只见前三字的一部分，第 58 帧末尾仍在落下，第 66 帧排齐。默认三件替代物沿斜轴挤出侧面，用各自纹理亮度染成紫、青绿和浅蓝白。改用其他物品保留其本色。

## 参数与预设

| 键 | 用途 | 类型 | 默认 |
|---|---|---|---|
| `motionBlur` | 动态模糊 | boolean | 开 |
| `title` | 标题 | text | Main Text |
| `titleFont` | 标题字体 | font | minecraft:default |
| `item1` | 物品 1 | item | minecraft:enchanted_book |
| `item2` | 物品 2 | item | minecraft:flow_banner_pattern |
| `item3` | 物品 3 | item | minecraft:paper |
| `paper` | 纸色 | color | #CFBC98 |
| `ink` | 字色 | color | #FFFFFF |
| `scale` | 大小 | number | 1 |
| `inDuration` | 进入 | duration | 1.25 |
| `hold` | 停留 | duration | 1.83333 |
| `outDuration` | 退出 | duration | 1.43333 |
| `sound` | 提示音 | sound | minecraft:item.book.page_turn |
| `volume` | 音量 | number | 0.3 |
| `turnSound` | 升降声 | sound | minecraft:block.piston.extend |
| `turnVolume` | 升降声音量 | number | 0.3 |

标准演示用默认值。矿石样品覆盖 `{"item1": "minecraft:emerald", "item2": "minecraft:diamond", "item3": "minecraft:amethyst_shard"}`。声音均为资源栈的可换事件，可清空。建议 60 fps、8 子帧、180° 快门起调。

## 验证

`tests/unit/T-TPL-C306.packing-scroll.test.ts` 核对关键动作、双语预设、时长和跳帧。基准用假资源。尚未人工验收，未在剪辑软件验证导出。
