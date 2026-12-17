# C190 建筑剖面注解 `allay.builtin.survey-slices`

弧形遮罩揭开绿色建筑档案，两张相框叠放在说明旁，文字间歇错行。 叠加层，首末帧透明。参考片 246，60 fps，共 374 帧。核对任务包 SHA-256，逐帧解码到 640 × 360，坐标从左上角量。分段点为第 34、353 帧，三段时长独立缩放。

## 同帧测量和实现

光影画面。以 x320 量遮罩，原片第 0 帧已有 4 像素残影，模板首帧留空。第 6、12、15、18、19 帧上沿 y327、264、203、97、55。第 363、366、368、372 帧下沿 y335、227、151、18。先用 13 列棋盘边缘确定圆弧，再以 85 列中有反差的边界拟合圆心横坐标约 326.25、半径约 411.5。第 18 帧台阶在 x6、14、21、29、36、44 左右，横向步长约 7.58 像素，纵向约 4.26 像素。第 363 帧左右边的末行约为 y178、194，中央到 y335。第 55 帧左侧 x25 从 y72、162、272 的 #1E7F1F、#0C360C、#021004 过渡到黑色，树冠、林窗、斜阶、屋檐与前排灌木分层绘制。左边 x10–23、y115–128 绿通道中位值在第 22、30、45 帧为 189、159、113，在第 346、353、360 帧为 126、152、183，按比值拟合首尾提亮。主标题 x30–352、y56–96，三段文字左沿约 x62，首行限宽 155，次行限宽 71，第一段随遮罩露出，首行 y137、193、249；第二段约第 94 帧、第三段第 198 帧起显。照片外宽 163、高 221，内框 134 × 184，前框左上角从第 19 帧约 (435,143) 移至第 172 帧 (334,96)。可选用公开结构网格生成两个视角，前框剖开上层。建议 60 fps、8 子帧、180°。

## 可替换内容

| 键 | 用途 | 类型 | 默认值（英文） |
|---|---|---|---|
| `motionBlur` | 动态模糊 | boolean | True |
| `frontPhoto` | 前景照片 | texture | 空 |
| `backPhoto` | 后景照片 | texture | 空 |
| `showStructures` | 空相框显示结构 | boolean | False |
| `code` | 故障码 | text | ﾌﾊﾊﾘﾆ ﾎﾌ∴ﾌﾊﾊﾘﾆ ﾎﾌ∴ |
| `structure` | 前景结构 | structure | minecraft:trial_chambers/chamber/chamber_4 |
| `building` | 后景结构 | structure | minecraft:village/plains/houses/plains_small_house_1 |
| `item` | 缺结构时的物品 | item | minecraft:crafting_table |
| `category` | 类别 | text | STRUCTURE |
| `name` | 建筑名 | text | STRONGHOLD |
| `line1` | 说明 1 | text | Your Description 1goes |
| `line2` | 说明 2 | text | Your Description 2goes |
| `line3` | 说明 3 | text | Your Description 3goes |
| `suffix` | 说明下行 | text | right here! |
| `status` | 状态 | text | PROTECTED |
| `statusTag` | 状态标签 | text | STATUS: |
| `coords` | 坐标 | text | 224, 87, 1299 |
| `coordTag` | 坐标标签 | text | COORDINATES: |
| `font` | 字体 | font | embedded:default |
| `titleFont` | 标题字体 | font | embedded:default |
| `wash` | 背景色 | color | #36F83C |
| `paper` | 相框 | color | #DDD9D4 |
| `scale` | 大小 | number | 1 |
| `inDuration` | 进入 | duration | 0.5666666666666667 |
| `hold` | 停留 | duration | 5.316666666666666 |
| `outDuration` | 退出 | duration | 0.35 |
| `sound` | 提示音 1 | sound | minecraft:block.piston.extend |
| `sound2` | 提示音 2 | sound | minecraft:block.note_block.bit |
| `sound3` | 提示音 3 | sound | minecraft:block.note_block.bit |
| `sound4` | 提示音 4 | sound | minecraft:block.note_block.bit |
| `sound5` | 提示音 5 | sound | minecraft:block.piston.contract |
| `volume` | 音量 | number | 0.3 |

预设为标准演示和村落。声音按参考片第 10、27、107、210、371 帧映射，使用可替换的游戏声音，未复制音轨。原版粒子 ID 无。自建粒子无。

## 验证范围

专测 `T-TPL-C190.survey-slices.test.ts` 覆盖关键帧、两套预设、变速与乱序回取。默认保留两个透明空框。导入的照片居中裁切，优先于结构。村落预设开启结构，缺结构时使用可选物品。第 19 帧弧顶仍在 y55。对 x110–314 的蓝通道逐行比较相邻帧，第 24、210 帧没有明显横向突变。第 40、62、63、66、94、95、122、139、149、263、281、282、286、287 帧局部行段出现约 2–6 像素的偏移。默认英文大字用本卡的方头斜体笔画和左下挤出阴影，其他字体或字库外字符走公开文字接口。半角片假名在底栏滚动，第 20、55、110 帧可见窗口宽约 130、166、203 像素。 未在剪辑软件核对导出，视觉验收待确认。
