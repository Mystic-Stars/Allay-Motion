# 模板编写指南

<!-- 由 pnpm templates:api 从 scripts/template-api/authoring.md 生成，不要直接改这份文件。 -->

这份指南写给用自己的编辑器写模板的人。规格的原文在 `docs/04-templates.md`（4.3–4.6）和 `docs/02-engine.md`（2.4–2.9）；这里讲怎么写，以及容易出错的地方。

## 1. 模板是什么

一个脚本模板是一个文件夹：

```
manifest.json        模板的身份和参数声明
template.js          模板代码：不含任何 import 的单文件 ES 模块
assets/              可选：模板自带的图片，代码里用 asset:文件名 引用
template-api.d.ts    可选：外部编辑器用的类型定义（应用会写进来）
jsconfig.json        可选：让编辑器用上面的类型检查 template.js（应用会写进来）
```

- 代码只能用 `ctx` 给的东西。`THREE` 也从 `ctx.THREE` 拿，不能 `import`，也不能自带依赖。
- 代码在一个与界面隔离的 Worker 里运行：没有 DOM、没有网络、不能读写文件。
- 代码不经过转译：你写的是什么，运行的就是什么，所以错误信息里的行号列号就是你文件里的行号列号。

## 2. 契约

`template.js` 默认导出一个带 `setup(ctx)` 的对象。`setup` 可以是 `async` 的，返回一个实例：

| 成员 | 说明 |
|---|---|
| `duration` | 时长，秒，0.1–300 |
| `cutTime` | 剪辑点，秒；转场类必填，其他类型可以是 `null` |
| `update(t)` | 把画面摆到时刻 `t`（秒）。引擎可能按任意顺序、在同一帧里多次调用它（运动模糊的子帧） |
| `dispose()` | 可选：释放 `setup` 里自己创建的几何体、材质、贴图 |

参数一变，引擎就销毁旧实例、用新参数重新 `setup`。不需要写增量更新。

在编辑器里给默认导出加上类型注解，就能对 `ctx` 补全：

```js
/** @type {import('./template-api').TemplateModule} */
export default {
  async setup(ctx) {
    // ctx. 后面会有补全
  },
};
```

## 3. ctx 的能力

{{CTX_TABLE}}

缓动的预设名（`ctx.ease` 的成员，也是 `easing` 参数的取值）：

{{EASINGS}}

### 在播放中改变音量

`ctx.audio.cue(sound, at, options)` 在 `setup` 里声明声音。下面让声音在时间轴第 2 秒开始播放，从文件第 0.5 秒开始取样。到时间轴第 3 秒时，声音渐弱到原来的四分之一，半秒后再逐渐恢复。

```js
ctx.audio.cue('demo:narration', 2, {
  gain: 0.8, offset: 0.5, duration: 3, fadeIn: 0.1, fadeOut: 0.2,
  gainKeys: [{ t: 0, v: 1 }, { t: 1, v: 0.25 }, { t: 1.5, v: 0.25 }, { t: 2, v: 1 }]
});
```

请把事件名换成资源栈中可用的声音。`gainKeys` 省略时倍率恒为 1。设置时写 1–256 个关键帧，`t` 是相对声音开始时刻的秒数，必须严格递增，`v` 是 0–2 倍的音量。两键之间按直线变化，首键之前和末键之后保持端点值。倍率与 `gain`、淡入淡出相乘。播放速度 `rate` 只改变取样速度，`offset` 是源文件的秒数，`duration`、淡化和音量曲线都按播放秒数计算。

模板图层从中间开始时，宿主用 `trimStart` 记录裁掉的播放秒数。实际音源入点为 `offset + trimStart × 实际播放速率`，其中速率含变体音高。淡入从已播放到的位置继续，音量关键帧的时间由父模板同步换算到可见片头。普通音效不需要填写这个字段。

## 4. 确定性：画面只能是时间的函数

预览、导出、缩略图都用同一份代码，按任意顺序取帧。只要 `update(t)` 的结果只取决于 `t`，它们就一致。具体的规则：

1. `update(t)` 只能依赖 `t` 和 `setup` 时建立的状态。不读真实时间（`Date.now()`、`new Date()`、`performance.now()`），不用 `Math.random()`，不改跨帧保留的状态（比如每调用一次加一的计数器）。
2. 要随机就用 `ctx.random(key)`：同一个种子和 key 总是给出同一串数。在 `setup` 里把随机数预先算好存起来，`update` 里只查表。
3. 所有资源在 `setup` 里 `await` 完；`update` 里没有异步操作，不创建几何体、材质、贴图。
4. `ctx.audio.cue` 只在 `setup` 里调用。
5. 布局由 `ctx.stage` 推出（短边恒为 1080 个设计单位），16:9、9:16、1:1 三种画幅都要成立。

应用分三层抓不确定性：

| 时机 | 做什么 | 结果 |
|---|---|---|
| 写代码时 | 静态检查：代码里出现 `Math.random`、`Date.now`、`new Date()`、`performance.now`、`import` | 提示（rule），带位置；字符串和注释里的不算 |
| 开发构建预览时 | `update(t)` 期间调用上面几个函数会直接抛错 | 错误（determinism），指向调用的那一行 |
| 安装时 | 同一帧渲染两次，中间穿插渲染别的帧，比较像素 | 不一致时模板卡片标注“预览与导出可能不一致” |

## 5. 时间余量：首末帧全透明，剪辑点完全不透明

- **首帧和末帧必须全透明**（`t = 0` 和 `t = duration`），片段盖到素材上时才不会突然出现或消失。
- **转场类模板在 `cutTime` 必须完全不透明**，剪辑软件里在这一帧切换素材。

开了运动模糊时，一帧由几个子帧平均而成，子帧最多偏离帧时刻半帧（快门角 360° 时）；剪辑点那一帧离 `cutTime` 也最多半帧。所以动画要留出一帧的余量，记 `pad = 1 / ctx.stage.fps`：

- 进入阶段从 `pad` 开始，最晚在 `cutTime − pad` 结束；
- 退出阶段最早从 `cutTime + pad` 开始，在 `duration − pad` 结束。

这样 `[0, pad]` 和 `[duration − pad, duration]` 里画面全空，`[cutTime − pad, cutTime + pad]` 里画面全满，任何画质、任何快门角下首末帧和剪辑点都满足要求。帧率极低、一帧比半个阶段还长时余量做不到，安装时会给出警告。下面的示例就是这样做的。

## 6. 参数声明

参数在 `manifest.json` 的 `params` 里声明，代码从 `ctx.params` 读。应用按声明生成属性面板，并在交给代码之前清洗参数值：类型不对的回到默认值，越界的钳制，多余的键丢弃，缺的补默认值。所以 `ctx.params` 总是完整的一组，但代码里仍应按类型取值（`typeof v === 'number' ? v : 默认值`），类型检查器才知道它是什么。

| `type` | 值 | 专有字段 |
|---|---|---|
| `number` | 数字 | `default` `min` `max` `step?` `unit?` `ui?` |
| `integer` | 整数 | `default` `min` `max` `ui?` |
| `boolean` | 布尔 | `default` |
| `enum` | 字符串 | `default` `options: { value, label }[]` |
| `color` | `#RRGGBB` 或 `#RRGGBBAA` | `default` `alpha?` `palette?` |
| `text` | 字符串 | `default`（可以是多语言） `maxLength?` `multiline?` |
| `block` / `item` | 方块、物品 ID | `default` |
| `blockList` | `{ id, weight }[]` | `default` `max?` |
| `texture` | 资源 ID、`asset:路径` 或用户选的图片 | `default` `allowFile?` |
| `video` | `null` 或用户选择的 `{ id, loop, offset, speed }` | `default` 通常为 `null` |
| `sound` | 音效事件 ID 或 `null` | `default` |
| `easing` | 预设名或 `[x1, y1, x2, y2]` | `default` |
| `duration` | 秒 | `default` `min` `max` |
| `angle` | 度 | `default` `snap?` |
| `seed` | 整数 | `default` |
| `font` | `{ family, bold, italic, underline, strikethrough, shadow, outline }` | `default`（至少写 `family`，其余缺省为关、`outline` 为 `null`） |

- 每个参数都有 `key`（`^[a-z][a-zA-Z0-9]*$`，模板内唯一）和 `label`；可选 `hint`、`group`、`visibleWhen`。
- 模板有 `seed` 参数时，`ctx.random` 以它为种子。
- `texture` 参数的值可以原样交给 `ctx.resources.texture()`；`easing` 参数的值交给 `ctx.ease.from()`。
- 视频在 `setup` 里用 `const video = await ctx.resources.video(ctx.params.video)` 取得。空值或素材缺失时返回 `null`，可以回退到图片。将 `video.texture` 交给精灵或材质，按 `video.aspect` 布局。在画面可见的每个 `update(t)` 里同步调用 `video.sample(t)`。引擎在绘制前按 `offset + t × speed` 取画面，负速倒放，零速定格，不带音轨。视频属于本机库，模板包不包含源文件。
- `font` 参数的值可以原样交给 `ctx.text.create({ ..., font: ctx.params.titleFont })`：用户在属性面板里选的字体和样式优先于你在同一次调用里写的 `shadow` 等字段。
- 一段文字里要多种颜色、样式（游戏的 §a、§l、§k 这类格式码）时，`text` 给分段数组：`ctx.text.create({ text: [{ text: '稀有', color: '#55FFFF', bold: true }, { text: ' 物品' }], size: 2, font: ctx.params.font })`。各段接着排版、换行，没写的字段取整段的；`obfuscated: true` 是乱码字，每个游戏刻换一次字形，引擎自己按 t 更新。
  `family` 可以是资源栈里的字体（`minecraft:default` 游戏默认字体、`minecraft:uniform` Unifont、`minecraft:alt` 标准银河字母、`minecraft:illageralt` 灾厄村民文字，或者资源包自己加的字体 ID）、
  `system:sans`（这台机器的系统字体）、`user:<哈希>`（用户导入的字体文件），或者随应用内嵌的 GNU Unifont 的两种模式：
  `embedded:default`（普通模式：英文和符号用 Mojangles，它没有的字形如中文用内嵌 Unifont）、`embedded:uniform`（强制 Unicode 模式：全部用内嵌 Unifont）。
  想让中文在任何机器上、有没有原版素材都一样，用 `embedded:default`，例如 manifest 里写 `{ "key": "titleFont", "type": "font", "default": { "family": "embedded:default", "shadow": true } }`，
  代码里 `ctx.text.create({ text: ctx.params.title, size: 4, font: ctx.params.titleFont })`。字体文件由应用提供，模板包里不用带。
  资源栈里没有的字体退回 `minecraft:default`，缺的字形再用系统字体补；
  没有原版素材时整段用系统字体。系统字体取决于机器上装了什么，换一台机器可能不同。
  只有 font 参数里出现的字体会在 `setup` 之前载入；在代码里临时写别的字体 ID 会退回默认字体并记一条警告。
- 样式照游戏的文字效果：粗体向右重描一次（前进宽度加 1），斜体把每一行错切（顶边右移、底边左移），阴影在右下 1 个字体像素、颜色取正文的 1/4，
  描边默认是八个方向的一圈（发光墨囊告示牌的样子，有描边时不画阴影）；`ctx.text.create` 写 `outlineDirections: 4` 时只描上下左右、字形外角缺一个像素（游戏画经验等级数字的样子）。Unifont 的字形按游戏画成一半大小，阴影和粗体也只偏半个字体像素；奇数界面缩放下这些边落在半个输出像素上，默认抗锯齿成半透明，写 `crisp: true` 时按输出像素取样、是游戏那样的硬边。
- 用户导入的 TTF、OTF、WOFF 字体按输出分辨率抗锯齿栅格化（一个 em 等于 10 个字体像素）；同一台机器上预览和导出一致，分辨率不同时边缘的抗锯齿会略有不同。
- 用 `timeline.segments` 把几个 `duration` 参数声明成首尾相接的时间段，播放条上可以拖分界线。
- 用 `presets` 自带几组参数（`[{ key, name, params }]`，最多 32 个），界面的预设菜单里排在用户预设前面。`text` 参数的值可以写成和默认值同样的多语言对象，
  套用时按界面语言取，例如 `{ "key": "day-100", "name": { "zh-CN": "第 100 天", "en": "Day 100" }, "params": { "title": { "zh-CN": "第 100 天", "en": "Day 100" } } }`。

## 7. 出错时看到什么

装载、渲染出错时，应用给出结构化的诊断，能定位的带行号列号：

{{DIAGNOSTIC_KINDS}}

## 8. 外部编辑器

应用往模板文件夹写两个文件：`template-api.d.ts`（`ctx` 的完整类型）和下面这份 `jsconfig.json`。用 VS Code 打开这个文件夹，`template.js` 里就有补全和类型检查。

```json
{{JSCONFIG}}
```

`template-api.d.ts` 不依赖任何包。`ctx.THREE` 只声明了模板常用的类和成员（与真实的 three.js 兼容）；没列出的成员运行时照样可用，只是没有补全。

## 9. 最小示例

`manifest.json`：

```json
{{EXAMPLE_MANIFEST}}
```

`template.js`：

```js
{{EXAMPLE_TEMPLATE}}
```
