# 076 倒计时 `allay.builtin.countdown`

标题，没有剪辑点。屏幕中央的大数字依次出现，最后是一个词（“开始！”）。

## 1. 画面与动画

- 字号以标题命令的标题为准：界面像素的 4 倍（038 `title-command` 的 `TITLE_SCALE`），一个界面像素 = `guiScale` 个设计单位（默认 6，1080p 下数字约 170 个设计单位高）。字在画面正中；放不下画面宽度（两侧各留 8 个界面像素）的字自己缩小。
- 时间表：第一个数字在第一帧之后（pad = 1 / fps）出现，每个数字占 `interval`；数完紧接着是最后一个词，停 `finalHold`，再用 `outDuration` 退出。总时长 = 数字个数 × `interval` + `finalHold` + `outDuration`，所有合法参数下不超过 10 × 2 + 5 + 2 = 27 秒。
- **数字**：从 2.4 倍大“砸”下来（0.22 秒，backOut 缓动，略微压过原大小再弹回），同时淡入；停留时慢慢缩到 0.94；一格的最后 0.15 秒淡出并再缩一点。间隔很短时砸下和淡出的时长按间隔的四成、三成缩短。
- **方框波纹**（`ring`）：每个数字落定的那一刻，从它的外框（外扩 6 个界面像素）扩出一圈 2 像素宽的方框，0.45 秒里扩到 1.9 倍、不透明度从 70% 降到 0，颜色同那个数字。
- **最后一个词**：和数字反过来，从 0.2 倍弹出来（0.4 秒，回弹更大的 backOut），弹到一半时也扩一圈波纹；停留时轻轻呼吸（±3%，每秒 1.5 次）；退出时放大到 1.6 倍并淡出。
- 颜色：1、2、3 各一种，4 及以上一种，最后一个词一种。
- 首末帧全透明：第一帧时第一个数字还没出现，出现的那一刻不透明度是 0；退出结束时最后一个词不透明度是 0。`finalText` 为空时数到 1 就没有东西了，后面的停留和退出是空白。

## 2. 参数表

| 参数 | 类型 | 默认 | 范围 / 选项 |
|---|---|---|---|
| `from` | integer | 3 | 1–10 |
| `finalText` | text | “开始！” / “GO!” | 最长 24 字，可为空 |
| `ring` | boolean | true | — |
| `colorHigh` / `color3` / `color2` / `color1` / `finalColor` | color | `#FFFFFF` / `#FF5555` / `#FFAA00` / `#FFFF55` / `#55FF55` | 色板 `chat` |
| `font` | font | `embedded:default`，带阴影 | — |
| `guiScale` | number | 6 | 1–10 |
| `interval` | duration | 0.9 | 0.3–2 |

`interval` 默认 0.9 秒而不是 1 秒：模板库的封面取前 4 秒的中间（2.00 秒），1 秒一个数字时那一刻正好是“2”淡完、“1”还没出现，封面是空的。
| `finalHold` | duration | 1.2 | 0.3–5 |
| `outDuration` | duration | 0.4 | 0.1–2 |
| `tickSound` / `tickVolume` | sound / number | `minecraft:block.note_block.hat` / 0.8 | 可为空 / 0–1 |
| `goSound` / `goVolume` | sound / number | `minecraft:block.note_block.pling` / 0.8 | 可为空 / 0–1 |

**有意不声明 `timeline.segments`（主控 2026-11-26 定的例外）**：总时长 = 数字个数 × `interval` + `finalHold` + `outDuration`，“个数 × 间隔”不是一个 `duration` 参数，写不成首尾相接的时间段。保留 `interval`（“每个数字隔多久”对创作者更直观），不改成“数完要多久”这类总时长参数。代价：播放条只显示总时长，不能拖动分界线改各段（`docs/04-templates.md` 4.3）。

自带预设：新年倒计时（从 10 数起，金色，“新年快乐！”，烟花爆炸声；目录 1.9 要的，烟花接 `firework-show` 由用户在剪辑软件里拼）、快速开局（每个数字 0.6 秒）、五秒白字（无波纹、没有最后一个词）、强制 Unicode 字体。

## 3. 依据表

| 数值 | 来自 | 可靠程度 |
|---|---|---|
| 数字是界面像素的 4 倍大 | 标题命令的标题字号（038 的 `TITLE_SCALE`） | 凭记忆（同 `docs/templates/title-command.md`） |
| 文字带阴影 | 标题文字的绘制 | 凭记忆 |
| 倒计时本身、砸下、波纹、弹出、呼吸、颜色 | 无原版出处；小游戏服务器常见的倒计时 | 模板自己定的 |
| 音效用音符盒的 hat 和 pling | 无原版出处；小游戏服务器常用 | 模板自己定的 |

## 4. 素材核对

对照的游戏版本：Java 版 26.1.2（本机 `versions/26.1.2` 的客户端 jar 的文件清单、`font/include/default.json` 和资源索引 30 的 `sounds.json`）。本机没有 1.21.x、1.20.1。

| 素材 | 26.1.2 | 1.21.1 / 1.20.1 | 没有时 |
|---|---|---|---|
| 字体 `embedded:default`（预设“强制 Unicode 字体”用 `embedded:uniform`） | 有。数字、`!` 在 `font/ascii.png` 里；全角的 `！`（中文默认值）不在 Mojangles 里，走内嵌 Unifont | 凭记忆：有 | 没有原版素材时全部用内嵌 Unifont，位置公式不变 |
| 音效 `minecraft:block.note_block.hat`（默认） | 有：`note/hat`，4.5 KB | 凭记忆：有 | 素材里没有时不响，画面不变 |
| 音效 `minecraft:block.note_block.pling`（默认） | 有：`note/pling`，7.1 KB | 凭记忆：有 | 同上 |
| 音效 `minecraft:entity.firework_rocket.blast`（预设“新年倒计时”） | 有：`fireworks/blast1`，11.8 KB | 凭记忆：有 | 同上 |

不用任何贴图。

## 5. 没做的

- 砸下（2.4 倍）和最后一个词退出时放大（1.6 倍）时，整体缩放有上限：字不超出画面（四边各留 2 个界面像素）。长词在 9:16 里因此放大得少一些，不出画。

- 数字的音高随数字变化（越数越高）：游戏里没有对应，默认每下一样。
- 最后一个词之后的烟花：交给 `firework-show`，不在这个模板里做。

## 6. 没验证的

- 没有跑引擎测试（T-TPL-3/4/5）、没有生成基准图、没有截图看过画面：这一轮按所有者的要求不在本机跑显卡，以 GitHub Actions 的结果为准。砸下、回弹、波纹的观感只在公式上推过，没有看过渲染结果。
- 没有在真实的原版字体上看过；没有在剪辑软件里看过导出结果。
