# C329 三工具并展 `allay.builtin.tool-triptych`

白色圆幕向外展开，三块渐变色展板先后升起，再从边缘化为菱形。 叠加层，首末帧透明。参考片 279，60 fps，共 200 帧。核对任务包 SHA-256，逐帧解码到 640 × 360，坐标从左上角量。分段点为第 88、175 帧，三段时长独立缩放。

## 同帧测量和实现

三栏各自记录上沿轨迹和字母出现时刻。白幕圆心约 (318.8,179)。在六条水平截线上取亮区两端，按到圆心的距离估算半径。第 10、20、30 帧半径约 48.5、164.2、275.5，第 175 帧缩回到 364.1，第 190、195 帧约 198.3、62。首尾各有两帧淡变。圆边的亮度过渡宽约 1 像素，按输出帧取样，板面仍按子帧取样。第 33–35 帧中板上沿 y262、227、204，第 40 帧中板上沿约 y146，左板 y199。第 81 帧左中右三栏上沿约 y61、59、67。圆幕展开时，左侧 x214、y149 附近先透出一片倾斜青光，下方反光位于 x382 附近。两侧粉色的明度、展板边光和前景雾的高度分别拟合。第 105 帧细框 x17、623，顶线 y19；三栏左沿 x79、247、414，宽 143，顶部 y54、下方尖角起于 y267。左上 (15,30) #F467FA，三栏 (97,140) #411B4A、(363,252) #25FF9F、(486,254) #6F1746。第 181 帧两侧先出现交错菱孔。建议 60 fps、8 子帧、180°。

## 可替换内容

| 键 | 用途 | 类型 | 默认值（英文） |
|---|---|---|---|
| `motionBlur` | 动态模糊 | boolean | True |
| `tag` | 小标题 | text | LEGENDARY |
| `title` | 主标题 | text | WEAPONS |
| `item1` | 工具 1 | item | minecraft:iron_sword |
| `label1` | 分类 1 | text | HIVEMIND |
| `name1` | 名称 1 | text | SWORD |
| `color1` | 展板 1 | color | #833FC9 |
| `item2` | 工具 2 | item | minecraft:bow |
| `label2` | 分类 2 | text | DAWN'S |
| `name2` | 名称 2 | text | BOW |
| `color2` | 展板 2 | color | #00F597 |
| `item3` | 工具 3 | item | minecraft:crossbow |
| `label3` | 分类 3 | text | RUIN |
| `name3` | 名称 3 | text | VANDAL |
| `color3` | 展板 3 | color | #A91A57 |
| `font` | 字体 | font | embedded:sans |
| `bold` | 标题字体 | font | embedded:sans |
| `sky` | 上方色 | color | #FA65FA |
| `mist` | 雾色 | color | #B8FCFF |
| `ink` | 标题色 | color | #2D1534 |
| `scale` | 大小 | number | 1 |
| `inDuration` | 进入 | duration | 1.4666666666666666 |
| `hold` | 停留 | duration | 1.45 |
| `outDuration` | 退出 | duration | 0.4166666666666667 |
| `sound` | 提示音 1 | sound | minecraft:block.piston.extend |
| `sound2` | 提示音 2 | sound | minecraft:item.book.page_turn |
| `sound3` | 提示音 3 | sound | minecraft:item.book.page_turn |
| `sound4` | 提示音 4 | sound | minecraft:item.book.page_turn |
| `sound5` | 提示音 5 | sound | minecraft:block.piston.contract |
| `volume` | 音量 | number | 0.3 |

预设为标准演示和资源收集。声音按参考片第 15、32、45、66、195 帧映射，使用可替换的游戏声音，未复制音轨。原版粒子 ID 无。自建粒子无。

## 验证范围

专测 `T-TPL-C329.tool-triptych.test.ts` 覆盖关键帧、两套预设、变速与乱序回取。默认物品用原版铁剑、弓和弩对应原片的三件自制物件。默认英文大写采用自绘几何笔画，其他字符和自选字体由文字接口排版。第 28 帧标题露出 WE，40 帧只见左栏开始排字，右栏上沿仍在 y308。中栏分类的人名以同字符数的中性词替换，保留所有格。三栏、物品和名称共用横向周期约 36.4 像素的菱形网格，相邻行错开半格。第 175 帧外沿开始透光。第 182 帧左右两栏外沿的孔半径约 10 像素，第 189 帧中栏中心仅约 2 像素，到第 192 帧约 10 像素。退场过程中展板保持原位，孔从外向内逐渐扩大。标题第 174 帧开始收字，左沿向中间移动，第 190 帧还保留首字。底雾叠在物品前方。 未在剪辑软件核对导出，视觉验收待确认。
