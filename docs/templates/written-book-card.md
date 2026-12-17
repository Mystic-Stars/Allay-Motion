# 072 书页卡片 `allay.builtin.written-book-card`

叠加层。第 6 批（`docs/templates/batch-6.md`）。书页的版式用 `_lib/src/item-book.ts`（和 024 `book-flip` 共用）。

## 1. 画面与动画

照成书的阅读界面（`BookViewScreen`）的一页：`gui/book` 左上 192 × 192 个界面像素，默认界面缩放 4（768 个设计单位；第一版是 3，封面里字太小，评审后改大），停在画面中间，放不下时整体缩小。

- **进入**（`inDuration`，`backOut`）：书页从 0.85 倍弹到 1、淡入，同时响翻书声。游戏里界面是直接出现的，弹出是为了视频里有个进场。
- **停留**（`hold`）：页眉“第1页/共1页”右对齐到 x = 148、上边 16；正文从 (36, 30) 起一个字一个字写出来（`writeSpeed` 字每秒，停留里写不完时自动加快、在 85% 处写完），行高 9、行宽 114、最多 14 行，黑字不带阴影。有署名时正文最多 13 行，写完后最后一行右对齐淡入“史蒂夫 著”（深灰）。`pageCount` 大于 `page` 时右下 (116, 157) 有“下一页”按钮。
- **退出**（`outDuration`）：缩到 0.95、淡出。

折行照游戏：按每个字的前进宽度相加（每个不同的字量一次），优先在空格处断，没有空格（中文）就在超出的字前断，原文换行和空行保留。

## 2. 参数表

| 参数 | 类型 | 默认值 | 范围 / 选项 |
|---|---|---|---|
| `text` | text（多行） | 一段日记（中英各一） | 最多 400 字 |
| `textFont` / `labelFont` / `authorFont` | font | `embedded:default`，不带阴影 | |
| `pageLabel` | text | “第%1$s页/共%2$s页” / “Page %1$s of %2$s” | 游戏翻译原文 |
| `page` / `pageCount` | integer | 1 / 1 | 1–100 |
| `author` | text | “史蒂夫” / “Steve” | 空 = 不署名 |
| `authorFormat` | text | “%1$s 著” / “by %1$s” | 游戏翻译原文 |
| `textColor` / `authorColor` | color（chat 色板） | `#000000` / `#3F3F3F` | |
| `pageTint` | color | `#FFFFFF` | |
| `writeSpeed` | number | 30 | 2–200 字每秒 |
| `anchor` / `guiScale` / `margin` | | `center` / 4 / 40 | |
| `easing` | easing | `backOut` | 弹出 |
| `inDuration` / `hold` / `outDuration` | duration | 0.35 / 4 / 0.3 | 0.05–3 / 0.5–24 / 0.05–3 |
| `sound` | sound | `minecraft:item.book.page_turn` | 打开时 |
| `volume` | number | 0.8 | 0–1 |

预设：任务说明（第 2 页/共 5 页，带“下一页”按钮，停在右边）、信（暖色纸、慢写、署名“你的频道”）、强制 Unicode 字体。

## 3. 依据表

| 数值 | 来源 | 可靠程度 |
|---|---|---|
| 书页 192 × 192，画在 ((w − 192) / 2, 2) | `BookViewScreen` | 凭记忆 |
| 正文 (36, 32)、行高 9、14 行、行宽 114 | `BookViewScreen`；目录也写的是 114 宽、14 行 | 凭记忆 |
| 页码右边对齐到 x + 148、y = 18，黑字不带阴影 | 同上 | 凭记忆 |
| “下一页”按钮 23 × 13，在 (x + 116, 159) | 同上；贴图尺寸对照过 26.1.2 | 位置凭记忆，尺寸对照过游戏文件 |
| “Page %1$s of %2$s”、“by %1$s” | 26.1.2 jar 的 `en_us.json`（`book.pageIndicator`、`book.byAuthor`） | 对照过游戏文件 |
| “第%1$s页/共%2$s页”、“%1$s 著” | 26.1.2 资源索引里的 `zh_cn.json` | 对照过游戏文件 |
| 署名放在页面最后一行 | 自己定的（游戏里署名只在签名界面和物品提示里） | 不是游戏数值 |
| 署名深灰 `#3F3F3F` | 凭记忆 | 凭记忆 |

## 4. 素材核对（对照的是 26.1.2）

| ID | 26.1.2 | 更早的版本 | 缺了怎样 |
|---|---|---|---|
| `minecraft:gui/book` | 在，256 × 256（左上 192 × 192 是书页，下面是空的） | 同一路径；1.20.2 之前翻页箭头在这张图的 (0, 192) 起（凭记忆） | 皮面色的底加纸色的里子 |
| `minecraft:gui/sprites/widget/page_forward` | 在，23 × 13 | 1.20.2 起；之前用 `gui/book` 的 (0, 192) 那块 | 不画按钮 |
| `minecraft:item.book.page_turn` | 在 | — | — |
| 字体 `embedded:default` / `embedded:uniform` | 随应用内嵌 | — | — |

## 5. 没做的

- 只画一页；翻到下一页要接 024 `book-flip` 或再放一个卡片。
- 游戏里成书的正文支持 § 格式码和点击事件；这里正文是纯文本。
- 写字没有声音（游戏里看书也没有），只在打开时响一下。

## 6. 没验证的

- 版式数值凭记忆，画面没截图看过；中文用内嵌 Unifont 时一行能放几个字没在画面上数过。
- 没在剪辑软件里看过导出结果。
