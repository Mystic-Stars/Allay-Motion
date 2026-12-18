# 051 服务器条目 `server-list-entry`

`allay.builtin.server-list-entry`，叠加层。第 2 批（`docs/templates/batch-2.md`）。

## 1. 画面与动画

- **进入**（`inDuration`，默认 0.3 秒）：条目从下面滑上来 8 个界面像素、淡入（停在画面上半时从上面滑下来）。游戏里服务器列表是整屏一起出现的，这一段是这里加的。
- **停留**（`hold`，默认 3.5 秒）：
  - 检测中（从开头到进入完成后 `pingTime`，默认 0.8 秒，不超过停留的 40%）：简介那一行是灰色的“检测中…”，没有人数，信号格是 `pinging_1–5` 来回闪（每 100 毫秒一帧，1 2 3 4 5 4 3 2，按 t 算）。这和游戏一样：开始检测时简介被换成“检测中…”。
  - 检测完：直接换成两行简介、“人数/上限”和结果的信号格（游戏里也是一下子换上）。`ping` 为 −1 时是连不上：简介是红字“无法连接至服务器”，没有人数，信号格是红叉。
  - `hover` 打开时，检测完 0.7 秒后（不晚于停留的 60%）鼠标移到条目上：图标上盖一层 0xA0909090，再画加入箭头。
  - `click` 打开时，退出开始前 0.15 秒点击（放 `ui.button.click`）；点击前 0.35 秒鼠标移到图标右半边，箭头换成亮的那张。游戏里点了之后进入“正在连接”的画面，所以紧接着退出。
- **退出**（`outDuration`，默认 0.25 秒）：往回滑、淡出。
- 没有剪辑点。封面取中间一帧：检测完的条目（图标、名字、简介、人数、信号格）和悬停的加入箭头。

版式（局部原点是条目内容的左上角）：图标 32 × 32 在 (0, 0)；名字在 (35, 1)；简介两行在 (35, 12)、(35, 21)，默认 #808080；信号格 10 × 8 在 (290, 0)；人数右对齐到 285、上边 1；选中框外圈 (−2, −2) 起 305 × 36（有焦点白、没有灰），里面 (−1, −1) 起 303 × 34 的黑底。所有文字带阴影。整个条目的外框是选中框的外圈（不选中时也按它摆放）。

整组按 `anchor`（默认正中）+ `margin` 摆放；放不下时整体缩小（竖屏 1080 宽时界面缩放 5 放不下 305，会缩到约 3.5）。

## 2. 参数

| 参数 | 类型 | 默认 | 范围 / 选项 |
|---|---|---|---|
| `name` | text | Minecraft服务器 / Minecraft Server | 可用 § 格式码 |
| `motd` | text（多行） | `A Minecraft Server` | 最多两行，可用 § 格式码 |
| `icon` | texture（可选文件） | 空（`misc/unknown_server`） | |
| `players`、`maxPlayers` | integer | 12、20 | 0–99999；`ping` 为 −1 时隐藏 |
| `ping` | integer | 42 | −1–9999 毫秒 |
| `hover` | boolean | true | |
| `click` | boolean | true | 只在 `hover` 打开时显示 |
| `select` | enum | `focused` | `focused`（白边）、`unfocused`（灰边）、`none` |
| `pingingText`、`cantConnectText` | text | 检测中… / Pinging...，无法连接至服务器 / Can't connect to server | |
| `nameFont`、`motdFont`、`countFont` | font | `embedded:default`，带阴影 | |
| `anchor` | enum | `center` | 九个位置 |
| `margin` | number | 10 | 0–64 界面像素 |
| `guiScale` | number | 5 | 1–8，放不下时自动缩小 |
| `inDuration`、`hold`、`outDuration` | duration | 0.3、3.5、0.25 | 0.05–3、0.5–20、0.05–3 |
| `pingTime` | duration | 0.8 | 0–8，不超过停留的 40% |
| `sound` | sound | `minecraft:ui.button.click` | 可置空 |
| `volume` | number | 0.8 | 0–1 |

**简介的默认值**：游戏里服务器的简介由服务器设定，`server.properties` 的默认值是英文的“A Minecraft Server”，不随客户端语言翻译，所以两种语言都用这一句。

预设：生存服、小游戏服（灰边选中框、上千人）、满人服（只悬停不点）、连不上（红字、红叉，不悬停）、强制 Unicode 字体。

**和目录的差别**：加了 `maxPlayers`、`click`、`select`、`pingTime` 和两段状态文字；没有做“列表里另外几条灰掉的条目”的上下文（单条就看得出是服务器列表，多条要多一倍的文字对象）。

## 3. 依据

| 数值 | 来源 | 可靠程度 |
|---|---|---|
| 服务器名默认“Minecraft服务器 / Minecraft Server”；“检测中… / Pinging...”；“无法连接至服务器 / Can't connect to server”；人数“%s/%s” | 26.1.2 的 `en_us.json`（jar）和 `zh_cn.json`（资源索引 30）：`selectServer.defaultName`、`multiplayer.status.pinging`、`multiplayer.status.cannot_connect`、`multiplayer.status.player_count` | 对照过游戏文件 |
| 行宽 305、行高 36（内容 32）、图标 32 × 32 | `ServerSelectionList` | 图标和加入箭头的精灵尺寸对照过游戏文件（32 × 32）；行宽、行高凭记忆 |
| 名字在 (x + 35, y + 1) 白字；简介最多两行在 y + 12、y + 21，颜色 0xFF808080，按行宽 − 34 换行 | `ServerSelectionList.OnlineServerEntry.render` | 凭记忆 |
| 信号格在 x + 305 − 15；人数右对齐到信号格左边再空 5（x + 285）、y + 1；数字灰色、斜杠深灰 | 同上、`ServerStatusPinger` | 凭记忆。tpl-b2 给的是右对齐到 x + 305 − 15 − 2（= 288），按记忆里的“信号格 x − 宽 − 5”取 285 |
| 检测中的动画：(毫秒 / 100 + 行号 × 2) & 7，大于 4 取 8 − i | 同上 | 凭记忆 |
| 开始检测时简介换成“检测中…”；连不上时简介是红字 | `ServerStatusPinger.pingServer` | 凭记忆（1.20.1 是深红 §4，26.x 是 #FF0000，这里用 #FF0000） |
| 信号格档位 150、300、600、1000 毫秒，小于 0 是连不上 | 同上 | 凭记忆 |
| 悬停：图标上盖 0xA0909090，加入箭头 32 × 32；鼠标在图标右半边（16 < x < 32）时是亮的那张 | 同上 | 凭记忆 |
| 选中框：外圈从 (x − 2, y − 2) 到 (x + 303, y + 34)，有焦点 0xFFFFFFFF、没有 0xFF808080；里面缩进 1 的黑底 | `AbstractSelectionList.renderSelection` | 凭记忆。tpl-b2 给的下边是 y + 36 + 2，按“内容高 32 + 2”取 y + 34 |
| 只有一条时没有上移、下移的箭头（第一条没有上移，最后一条没有下移） | 同上 | 凭记忆 |
| 1.20.1：加入箭头在 `gui/server_selection` 的 [0, 0] 和 [0, 32]；信号格在 `gui/icons`，结果在 u = 0、检测中在 u = 10，v = 176 + 8l | 旧版 `ServerSelectionList` | 凭记忆 |
| 点击音效 `ui.button.click` | 游戏的按钮、列表点击 | 凭记忆（音效 ID 对照过） |

## 4. 素材核对

对照的是本机的 Java 版 26.1.2（客户端 jar 和资源索引 30）。1.21.1、1.20.1 本机没有，写的是记忆。

| ID | 26.1.2 | 1.21.1 / 1.20.1 | 缺了怎么办 |
|---|---|---|---|
| `minecraft:gui/sprites/server_list/join`、`join_highlighted` | 有，32 × 32，没有 `.mcmeta` | 1.21.1 有；1.20.1 没有（1.20.2 起的精灵，凭记忆） | 退回 `gui/server_selection` 的 [0, 0] / [0, 32]；再没有画半透明的白块 |
| `minecraft:gui/sprites/server_list/ping_1`…`ping_5`、`pinging_1`…`pinging_5`、`unreachable` | 有，都是 10 × 8 | 同上 | 退回 `gui/icons`；再没有画纯色块 |
| `minecraft:gui/server_selection`、`minecraft:gui/icons` | 没有 | 1.20.1 有（凭记忆） | 见上 |
| `minecraft:misc/unknown_server` | 有，128 × 128（画成 32 × 32） | 都有（凭记忆） | 画深灰块 |
| 音效 `minecraft:ui.button.click` | 有（7 KB） | 有（凭记忆） | 置空即无声 |
| 字体 `embedded:default`、`embedded:uniform` | 随应用内嵌 | — | — |

没有任何原版素材时：黑底白边的选中框、深灰的图标、纯色的信号格和加入箭头，文字照常。

## 5. 没做的

- 列表里的其他条目、列表背景（`menu_list_background`）、上下的按钮。
- 鼠标指针：游戏的指针是系统指针，不在游戏画面里。
- 悬停在人数、信号格上的提示框（玩家名单、延迟毫秒数）。
- 版本不兼容（红字版本号、`incompatible` 图标）、按简介宽度自动换行（这里一行就是一行，多于两行的丢掉）。
- 基岩版的服务器列表。

## 6. 没验证的

- 没在真实的原版素材上看过画面，也没生成基准图、评审截图（要显卡，由 tpl-b2 统一申请）。
- 用户选的图标文件（`file:`）没有实际选文件试过。
- 没在剪辑软件里看过导出结果。
- 性能是估算（未实测）：选中框、图标、悬停层、两张箭头、信号格（11 批里每帧只显示 1 批）各一次绘制，名字、检测中、两行简介、人数（3 段）约 7 个文字对象，合计约 14 次绘制调用；`update` 只切换可见性、改不透明度和位置。
