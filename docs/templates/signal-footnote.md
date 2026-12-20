# C245 断讯脚注 / Signal footnote

`allay.builtin.signal-footnote` · 原片 333 · 1280 × 720 · 60 fps · 零基帧 0–90

用 PTS 登记的 SHA-256 核对视频，按帧号顺序解码为 640 × 360，逐帧比较 draft1。下表按最大颜色通道大于 145 量原片字面，框为左闭右开。较暗的背景符文单独观察。

| 帧 | 原片 | draft1 与修订 |
| --- | --- | --- |
| 0–8 | 首帧已有完整的 `Everything is`，0 帧 [204,167,436,197)，8 帧 [200,167,440,197)。 | 首轮从空白慢慢淡入，现从第一个可见帧给完整白字。 |
| 29、41 | 29 帧 [197,167,443,197)，41 帧 [193,166,447,198)。左青右红，光晕比字面宽。 | 29 帧首轮宽约 223，高约 28，底部缺少下伸空间。按字形墨迹居中，中心 y=181.8。 |
| 42、43 | 42 帧硬切紫色 `Random`，字框 [218,162,422,199)。43 帧增宽到 206。白字同时消失。 | 42 帧首轮仍是白字，随后出现重叠错带。改为依据当前曝光的中心帧选唯一正文。 |
| 55、75 | 紫字宽约 217、223。后方符文从 42 帧的等宽轮廓向两侧扩到约 303、389，并逐渐变暗。 | 首轮是同一句的固定比例重影。现在正文、符文分开栅格化，按两条曲线缩放。 |
| 89、90 | 90 帧仍有字面 [207,161,433,199)，亮部中位色约 #EC17F5。 | 首轮 85 帧后提前变淡。现保持至 90，另补第 91 帧透明。 |

正文用两组游戏字体参数，强调词默认粗体。42、55 帧背景的双点、折线和方角是附魔符文字形，用 `minecraft:alt` 排同一重点词，小写映射。缺少符文字库时经公开字体链回退。高斯光晕只在 setup 按墨迹卷积一次。正文保留向右下的暗影，亮紫字带细亮边。偏移控制白字色散和符文强度。备用预设关闭偏移，字幕下移 99，开启实底。默认可透明叠加，预览深底可用“满幕实底”复核，中央色约 #0B0C0A，四角约 #040404。原片水印不绘制。

三段间隔 6、78、7，共 91/60 秒。原片第 0 和 90 帧有内容，模板第 0 帧按约定留空，第 90 帧保留正文，末补第 91 帧透明，共 92 帧。音量峰值 3、44 注册到对应时间，声音可换或置空。三画幅使用相同版心和独立字宽约束。第 29、55 帧只有正面排字与光效。扁平物品图标、立体物品、方块、玩家、原版粒子和自建粒子均无。

待主控复拍确认符文的上沿、光晕强度、端点及合成底色。未在剪辑软件验证导出。

## English

Reference 333 contains 91 frames at 60 fps. The white line cuts to a bold violet word at frame 42. A separate enchanting-table font supplies the expanding outline behind it. Edit either phrase, the three fonts, channel offset, color, background, timing and sound. The alternate preset moves the caption down and removes the fringe and runes. Frame 90 keeps the violet word. Frames 0 and 91 are transparent, giving 92 output frames. Cues follow frames 3 and 44. There are no items or particles. Capture and editor review are pending.

## 2026-12-19 真实资源复核

r1 共 91 帧，按可选深色底的中心色和暗角合成。返修前整幅平均 MAE 为 2.495，固定区 [186,155,454,205) 为 16.560。第 3 帧行中 t 左端参考约 314，实拍 311。第 42 帧已按时切字，但 n 左端参考约 290，实拍 287。两行分别修正行中位移，保持左右外沿。第 55 帧 [207,155,433,161) 蓝通道均值约 54 对 40，已分别调整透明和实底的符文边缘、光晕强度。原片第 90 帧仍有紫字，r1 已清空，改为片尾补帧。尚待复拍复测。

The earlier capture lost the last visible frame and understated the rune outline. Tracking and glow now follow separate controls for the two lines. Revised capture is pending.
