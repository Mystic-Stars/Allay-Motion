# D011 Boss 血条 `allay.builtin.dungeons-boss-health`

《我的世界：地下城》风格的叠加层（`docs/template-catalog-dungeons.md` 2.2）。

## 1. 画面与动画

- **进入**（`inDuration`，默认 0.5 秒）：条从中间往两边展开（平滑），名字随展开渐显。
- **停留**（`hold`，默认 3 秒）：从停留开始 `changeAt` 秒时挨打——前景条立刻缩到 `to`；后面一段亮色的残血先停 `trailDelay` 秒，再用 `trailDuration` 秒平滑追上。条上的白点把条分成 `phases` 段。
- **退出**（`outDuration`）：整体淡出。首末帧全透明（时间窗首尾各让出一帧，`overlayWindows`）。

## 2. 参数表

| 参数 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `name` | 文字 | 腐化大锅 / Corrupted Cauldron | 名字 |
| `phases` | 数 1–6 | 3 | 阶段数（白点数 = 阶段数 − 1） |
| `from`、`to` | 数 0–1 | 1、0.6 | 挨打前后的血量 |
| `changeAt` | 数 | 0.8 | 停留开始后多少秒挨打 |
| `trailDelay`、`trailDuration` | 数 | 0.5、0.6 | 残血的停顿和追上用时 |
| `nameColor`、`nameFont` | 颜色、字体 | 白、游戏字体 + Unifont 带投影 | |
| `scale` | 数 | 1 | 1 = 1080p、界面缩放 100% 时的大小；放不下自动缩小 |
| `inDuration`、`hold`、`outDuration` | 时长 | 0.5、3、0.4 | |
| `appearSound`、`hitSound`、`volume` | 音效、数 | 袭击号角、空、0.8 | |

预设：腐化大锅（三阶段，掉一段血）、邪恶村民首领（单阶段，满血登场）、最后一段（快空了）、强制 Unicode 字体。

## 3. 依据

| 数值 | 来源 | 可靠程度 |
|---|---|---|
| 条居中、宽约 727、高约 16、上沿约 107 行；名字中线约 50 行 | 腐化大锅 Boss 战截图（800 × 450 JPEG，`refs/dungeons/Minecraft-dungeons-boss-corrupted-cauldron-05.jpg`）按 1920 宽换算 | 经截图量（低分辨率，±2 像素） |
| 填充横向渐变 `#f74935` → `#cd222a` → `#ad0b31`、白色分段点 | 同上（`allay:dungeons/boss/bar_fill`、`bar_tick`，colorOnly） | 经截图取色 |
| 展开动画、残血停顿约 0.5 秒 | 规划 2.2 | 凭记忆 |
| 空槽 `bar_track`、残血 `bar_trail` 的颜色 | 没找到参考（占位素材） | 凭记忆 |
| 名字的中英文 | 游戏里的专有名 | 凭记忆（中文译名没有对照游戏） |

## 4. 素材核对

- 内置层：`allay:dungeons/boss/bar_track`、`bar_trail`（占位）、`bar_fill`、`bar_tick`（colorOnly），线性过滤；缺了画纯色。
- 音效：`minecraft:event.raid.horn`（对照过 26.1.2 的 `sounds.json`，在）。地下城的 Boss 出场音是 Java 替代，听得出差别。

## 5. 没做的

- 名字左边的骷髅图标（游戏里有）：图标没有参考的清楚版本，没画。
- 二代的样式（规划 2.5：未核实）。

## 6. 没验证的

- 没上显卡：画面、三种画幅、T-TPL-3/4/5 都没跑。
- 没在游戏里对照（“看不出差别”的验收）。
