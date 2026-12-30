# 01 产品与架构

## 1.1 产品定义

Allay Motion（悦灵动画）是一个桌面应用，给 Minecraft 视频创作者做 YouTube 风格的转场和小动画。

用法：选一个模板，调参数，实时预览，导出一个带透明通道的短片，拖进剪辑软件，盖在两段素材的接缝上。

要达到的体验：

1. 从打开应用到导出第一个转场，不超过 30 秒，不需要读任何说明。
2. 每个参数的变化都立刻出现在预览里。
3. 导出的每一帧都和预览里看到的一样。
4. 没装游戏也能用；装了游戏、加了资源包，画面跟着变。

## 1.2 范围

**v1 做**

- 原始六个内置模板（`04-templates.md` 4.10）与扩展模板库。内置和用户模板都经公开接口加载。动画可引用模板的确切版本作为[可编辑图层](creator/layers.md)。
- 由参数定义自动生成的属性面板；预设；派生模板；模板包的导入导出；脚本模板。
- 三层资源栈：自制内置素材、本机原版素材、用户资源包。
- 导出：透明 MOV、PNG 序列、透明 WebM、绿幕 MP4、成片 MP4；运动模糊；音效。
- 2026-12-28 的创作扩展包括本机视频作为素材、动作编排、分镜、录音和字幕编辑、覆盖保存历史、工程打包、区间导出、合成通道、批量队列和可选断点缓存。详见[创作指南](creator/README.md)。
- 悦灵的加载与反馈系统。
- 中文和英文；深色和浅色主题。
- Windows x64 安装包。
- 自动更新：从本仓库 GitHub / GitCode 的 Release 检查并下载新版本，可在设置里关闭（仓库所有者于 2026-11-14 要求加入，`docs/decisions.md`“自动更新”）。
- 结构：导入 `.litematic`、`.schem`、`.nbt`，选用用户游戏文件里的原版零件，也可按种子拼装原版结构，应用内搭建（上帝视角、第一人称），搭建动画；结构里的方块按运行时从资源栈读到的方块状态和模型 JSON 画（用户于 2026-11-30 经主控要求加入，`docs/structures.md`、`docs/decisions.md`“结构与方块模型”）。原来“v1 不做”里有“读取资源包自带的模型 JSON”。
- 从 Java 版存档导入：选存档文件夹或 zip，在俯视图上框一块区域，存成结构（用户于 2026-12-24 经主控要求加入，`docs/structures.md` 第 15 节、`docs/decisions.md`“从 Java 版存档导入”）。

- 封面制作：视频封面（缩略图这类静态图）是一种单帧的动画合成，用动画编辑器编辑，导出 PNG（可透明）和 JPG（用户于 2026-12-19 经主控要求加入，`docs/cover-maker.md`、`docs/decisions.md`“封面制作”）。

- 动画编辑器（“新建动画”）：通用关键帧时间轴、多图层合成，和模板工程同级（由用户要求加入，`docs/animation-editor.md`）。原来“v1 不做”里有“通用关键帧时间轴”和“多图层合成”。

- 动画编辑器的三维场景：方块、物品、角色和结构共用一个有灯光和影子的三维空间（用户于 2026-12-22 经主控要求加入，`docs/animation-editor.md` 第 12 节、`docs/decisions.md`“动画编辑器的三维场景”）。

**v1 不做**

| 不做 | 原因 |
|---|---|
| 可视化模板编辑器 | 工作量相当于再做一个产品。模板的“自定义”由预设、派生模板、脚本模板承担 |
| 导入用户的视频并对画面本身做变形 | 需要视频解码和合成。v1 只输出盖在上面的叠加层 |
| 账号、云同步、在线模板市场、遥测 | v1 不联网（例外只有用户触发的原版素材下载、自动更新和用户点击后下载 Blockbench 组件，`docs/decisions.md` M2a、“自动更新”、“由用户下载、内嵌的 Blockbench”）。可选的 MCP 本地连接只监听 `127.0.0.1`，由用户启动并逐次授权，不算联网（`docs/decisions.md`“2026-12-22 MCP 能读写整个动画、能看画面”）。原来这一行还写着“自动更新” |
| Linux 安装包 | 代码保持可移植，但 v1 只在 Windows 和 macOS 上构建。macOS 的 dmg、zip 由仓库所有者于 2026-11-14 要求加入（`docs/decisions.md`“macOS 构建”），原来这一行写的是“macOS、Linux 安装包” |
| 基岩版资源包；1.12 及更早的 Java 版资源包 | 格式不同 |
| 结构里的实体、容器物品和未支持的方块实体内容 | 旗帜、告示牌、陶罐等已支持的展示字段见 `docs/structures.md` 3.2 |

## 1.3 技术栈

版本是 2026-11 查到的最新大版本。安装时取当时的最新稳定版并用 lockfile 锁定；如果大版本已经和下表不同，先读迁移说明。

| 层 | 选择 | 说明 |
|---|---|---|
| 应用壳 | Electron 45 | 自带固定版本的 Chromium，所有用户是同一个渲染内核 |
| 构建 | electron-vite 6、Vite 8、electron-builder 26 | |
| 语言 | TypeScript（严格模式） | 引擎、界面、模板同一门语言 |
| 界面框架 | React 19 | |
| 样式 | Tailwind CSS 4 | 设计变量见 `06-ui-design.md` |
| 组件 | shadcn/ui，`shadcn init -b base` | 底层用 Base UI（`@base-ui/react`），组件源码在仓库里 |
| 渲染 | Three.js r187，`WebGLRenderer`（WebGL2） | 场景很轻，不需要 WebGPU。如果届时 `WebGLRenderer` 已被标为弃用，改用新渲染器的 WebGL2 后端，帧管线的语义不变。可选的高质量渲染另开一个 WebGPU 设备（`docs/path-tracing.md`），用到时才装载 |
| 状态 | Zustand 5，撤销用 zundo | |
| 校验 | Zod 4 | manifest、参数、IPC 入参 |
| 线程通信 | Comlink | 主线程与引擎 Worker |
| 压缩包读取 | yauzl | 主进程读 zip 和 jar |
| 视频编码 | FFmpeg，独立进程 | 见 `05-export.md` |
| 音频 | Web Audio | 预览实时播放，导出离线混音 |
| 多语言 | i18next、react-i18next | |
| 界面辅助库 | react-resizable-panels、cmdk、Sonner、react-colorful、TanStack Virtual、dnd-kit、Motion、Lucide | |
| 模板工具 | esbuild（打包内置模板）、es-module-lexer（检查导入） | |
| 测试 | Vitest 5、Playwright 1.65 | |
| 包管理 | pnpm workspace | |

Three.js 的类名和选项以当时的文档为准。本规格用到的概念是：实例化网格、带多重采样的渲染目标、半浮点渲染目标、色彩管理、自定义着色器的全屏通道。

关键帧和缓动自己实现，不引入动画库（原因见 `09-compliance.md` 9.8）。

## 1.4 仓库结构

```
apps/desktop/
  src/main/            主进程：窗口、协议、IPC、资源层的 Node 实现、工程文件、导出任务
  src/preload/         用 contextBridge 暴露 window.allay
  src/renderer/        React 应用
    app/               布局与顶层组件
    features/          gallery、preview、params、transport、export、resources、settings
    stores/            Zustand
    engine-host/       创建 Worker、Comlink 封装、看门狗、资源回调
    audio/             cue 调度与离线混音
    i18n/
  src/splash/          启动画面（静态 HTML 和 CSS）
packages/
  engine/              渲染引擎（Worker 入口和库）
  template-sdk/        模板类型、manifest 与参数的 schema 和校验
  templates/           内置模板，每个一个目录
  assets/              资源栈的纯逻辑、方块与物品目录、名称表
  mascot/              悦灵的模型、烘焙、图集、组件
  ui/                  设计变量、shadcn 组件、编辑器控件、品牌
resources/
  builtin-pack/        自制内置素材（生成后提交）
  templates/           构建产物：内置模板包（不提交）
  ffmpeg/              构建时下载（不提交）
scripts/               生成、构建、检查脚本
tests/
  fixtures/            脚本生成的假资源包、假游戏目录、测试模板
  e2e/
docs/
```

**依赖方向**（用 lint 规则强制）：

| 包 | 可以依赖 | 不可以依赖 |
|---|---|---|
| `template-sdk` | zod；`three` 仅限类型 | 其他一切 |
| `assets` | zod | React、Electron、Node、`three` 的运行时 |
| `engine` | `three`、`template-sdk`、`assets`；只有 `path-trace/tracer.ts` 另可用 `three-gpu-pathtracer`、`oidn-webgpu` | React、Electron、Node、DOM |
| `templates/*` | `template-sdk`（仅类型） | 其他一切，包括 `three` 的运行时 |
| `ui` | React、Base UI 等界面库 | `engine`、Electron、Node |
| `mascot` | React、`ui`、`template-sdk`（仅类型） | `engine` 的内部、Electron、Node |
| 渲染进程 | 以上全部 | Electron、Node（只能通过 `window.allay`） |
| 主进程 | Node、Electron、`assets`、`template-sdk` | React、`engine` |

## 1.5 进程与线程

```
主进程 ───────── IPC（经 preload 的 window.allay）───────── 渲染进程主线程（React 界面）
 ├ 窗口、对话框、文件关联                                     ├ 预览引擎 Worker（常驻，画到预览画布）
 ├ 资源层：内置目录、zip、文件夹、游戏 jar                    ├ 导出引擎 Worker（导出时创建）
 ├ 工程、预设、模板、设置的读写                               ├ 杂务引擎 Worker（缩略图、模板试运行）
 ├ OpenGL 渲染进程（utilityProcess，用到时才开）               │
 └ FFmpeg 子进程（stdin 接收原始帧）                          └ Web Audio（预览播放、离线混音）
```

- 模板代码只在引擎 Worker 里运行。
- 贴图等资源由主线程向主进程要，再交给 Worker。Worker 自己不能读任何东西。
- OpenGL 渲染进程只画 WebGL2 画不了的光影包（`02-engine.md` 2.13）。每个引擎 Worker 经主进程要一条私有端口，之后直接和它收发，每条消息两端都用 zod 校验。这个进程的代码不联网、不读写文件；崩溃或卡死只影响光影，画面退回普通渲染。端口过不了 `contextBridge`，由 preload 用同源的 `window.postMessage` 转交，页面仍只有 `window.allay` 一个接口。
- 导出的像素从 Worker 零拷贝传到主线程，再经 IPC 到主进程，写进 FFmpeg 的 stdin。
- 窗口设 `backgroundThrottling: false`，保证最小化时导出照常进行。

## 1.6 安全基线

用户会导入别人写的模板脚本，所以下面每一条都是硬性要求，任何一条都不许为了方便而放宽。

1. 窗口的 `webPreferences`：`contextIsolation: true`、`sandbox: true`、`nodeIntegration: false`、`nodeIntegrationInWorker: false`、`nodeIntegrationInSubFrames: false`、`webSecurity: true`。
2. 渲染进程的页面由自定义协议 `app://` 提供（注册为 standard、secure），每个响应都带同一份内容安全策略：
   `default-src 'none'; script-src 'self' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; font-src 'self'; connect-src 'self'`。
   开发模式额外放行本机的开发服务器。
3. **会话级网络拦截**：`session.webRequest.onBeforeRequest` 取消一切不是 `app:`、`blob:`、`data:`、`devtools:`（以及开发模式下本机开发服务器）的请求。这是模板脚本无法外传数据的真正保证。
4. 拒绝一切新窗口（`setWindowOpenHandler`）、一切页面跳转（`will-navigate`）、一切权限请求。
   **唯一的具名例外**（用户 2026-12-01 同意）：主窗口主框架、自家页面（`app://renderer` 或开发服务器）发起的 `pointerLock`，结构编辑器第一人称转视角要锁定鼠标。别的权限、子框架、别的窗口发起的 `pointerLock` 照旧拒绝（`security-policy.ts` 的 `isPermissionAllowed`，T-ARC-8）。
5. preload 只暴露一个有类型的 `window.allay`。主进程的每个 IPC 处理函数都用 zod 校验入参，并确认调用来自主窗口的主框架。
6. **渲染进程不能让主进程读写任意路径。** 路径只有三个来源：主进程自己弹出的文件对话框；拖放的文件（preload 里用 `webUtils.getPathForFile` 取路径，暴露给页面的函数只接收 `File` 对象）；应用数据目录下的固定位置。
7. 引擎 Worker 拿不到 `window.allay`，并在装载模板前删掉联网和存储相关的全局对象（`02-engine.md` 2.4）。
8. 打包时设置 Electron fuses：关闭 `RunAsNode` 和 `EnableNodeOptionsEnvironmentVariable`、`EnableNodeCliInspectArguments`，开启 `OnlyLoadAppFromAsar` 和 asar 完整性校验。
9. 解压任何 zip 都要防路径穿越和解压炸弹（`03-assets.md` 3.5、`04-templates.md` 4.8）。
10. 应用不在网页存储（IndexedDB、localStorage）里放任何重要数据；设置和工程都由主进程写成文件。

模板脚本在这套边界内最坏能做到的事：白白消耗 CPU 和显卡，或者画出一帧垃圾。看门狗会终止它。

**模板脚本不能提供着色器源码。** 模板脚本和引擎在同一个 Worker 里，能改掉引擎发给 OpenGL 渲染进程（1.5）的消息，所以这个进程不信任从那边收到的任何东西：

- 光影包由主进程从自己扫描到的文件里读出来，连同端口一起直接交给这个进程，和端口绑定。端口另一头换不了包，消息里带源码、选项或包 id 的整条拒绝。
- 开哪个包、用什么选项由页面主线程按用户的选择给。Worker 要端口时报的包只用来核对，和用户现在选的不一样就不给；用户没有开光影时也不给，这个进程不启动。
- 选项会写进源码，所以只认包自己声明的选项名和列出的可选值。格式上不允许空白、换行和其他符号，不在列表里的当没给。
- 场景里的方块、实体名只用来查包里的编号表，不会变成源码。
- 进程自己按尺寸和格式算出每段数据该有多长，核对下标、范围、格式组合和总量，不对就整条拒绝，不调用 OpenGL（`verify.ts`，T-ENG-SHADER-HOST）；调用驱动的那一层再核对一次长度。上下文开了越界保护（robust access），着色器越界取数时按规范不会读到缓冲以外。

**剩下的风险来自用户自己装的光影包。** WebGL2 画不了的包由显卡驱动直接编译，不经过 ANGLE 的校验，也不在 Chromium 的沙箱里（这个进程是 Electron 的 utilityProcess）。恶意的包通常只能让画面卡死或显卡重置；显卡驱动本身有漏洞时，后果是在用户权限下执行代码。这和在游戏里装这个包的风险是同一类。光影面板里提示只装信得过来源的光影包。

## 1.7 状态与撤销

| Store | 内容 | 可撤销 |
|---|---|---|
| `projectStore` | 当前模板、参数、输出设置、工程名、是否有未保存改动 | 是 |
| `transportStore` | 当前时间、是否播放、是否循环、时长、剪辑点 | 否 |
| `resourceStore` | 资源栈各层、`resourceStamp` | 否 |
| `exportStore` | 导出任务的状态和进度 | 否 |
| `uiStore` | 面板宽度、折叠状态、主题、语言 | 否 |

- 撤销用 zundo，只记录 `projectStore` 里的模板和参数。
- 一次连续操作（拖滑块、拖数字、拖时间轴上的分界线）只算一步：指针按下时暂停记录，松开时提交一条。
- 参数变化的流向：控件 → `projectStore` →（每个动画帧最多一次）→ `engine.setParams` → 用返回的时长、剪辑点、音频 cue 更新 `transportStore` → 重画当前时间。

## 1.8 IPC 接口

`window.allay` 按命名空间组织，全部返回 Promise；事件用 `onXxx(callback)` 订阅，返回取消函数。

| 命名空间 | 方法 |
|---|---|
| `app` | `info`（版本、平台、数据目录）、`onOpenFile`（双击关联文件时） |
| `project` | `open`、`openRecent`、`openRequested`、`save`、`saveAs`、`recents`、`versions`、`openVersion`、`writeRecovery`、`recoveryInfo()`、`recoveryList()`、`restoreRecovery(id)`、`discardRecovery(id)`（版本与崩溃恢复，1.9），`inspectImages`、`relinkFolder`（[工程素材](project-media.md)），`archive`（[迁移清单与打包](creator/archive.md)） |
| `templates` | `list`、`read`（manifest 和代码）、`readAsset`、`install`、`installDropped(file)`、`remove`、`exportPackage` |
| `presets` | `list`、`save`、`remove`、`importFile`、`exportFile` |
| `resources` | `layers`、`stamp`、`read(path)`、`readMany(paths)`（方块状态、物品定义、方块和物品模型 JSON，见 `docs/structures.md` 4.3）、`readTexture(id)`（贴图 PNG 与同层 `.mcmeta`）、`gameLang()`（桌面端，返回 `{ zh, en }` 两份按前缀筛选的游戏语言表，各自可为 `null`）、`blockNames()`（同一份缓存中的方块名）、`list(prefix)`、`detectMinecraft`、`setVanilla`、`addPack`、`addDroppedPack(file)`、`removeLayer`、`reorder`、`setEnabled`、`onChanged` |
| `videos` | `import()`（主进程选 MP4、WebM、MOV、MKV），返回 `{ok:true, video}`、`{canceled:true}` 或 `{ok:false, error}`。`list()` 返回元数据，`frame(id, frameIndex, maxEdge)` 返回 `{width,height,rgba}`，帧号从零开始，最长边 16–4096。`remove(id)` 返回是否删除，`rename(id,name)` 返回元数据或 `null`，`onChanged(cb)` 广播 `[id]` 并返回取消订阅函数 |
| `skins` | `import()`（主进程选 PNG，返回 `{ok:true, skin}`、`{canceled:true}` 或 `{ok:false, error}`）、`list()`（元数据数组）、`read(id)` 和 `readDefault(model)`（PNG 字节或 `null`）、`remove(id)`（是否删除）、`rename(id, name)`（更新后的元数据或 `null`）、`onChanged(cb)`（所有窗口收到 `[id]`，返回取消订阅函数） |
| `recipes` | `list()`（桌面端，从已授权且启用的原版基底读取配方，返回版本、配方表和跳过数，见 `docs/structures.md` 4.3） |
| `worlds` | `open(kind)`、`tile(request)`、`inspect(request)`、`import(request, name)`、`close(id)`：从存档取一块区域，见 `docs/structures.md` 15.5 |
| `structures` | `vanillaPools()`（当前原版基底的 jigsaw 结构及默认深度）、`assemble({structure 或 startPool, seed, depth?, maxSize?})`（存入用户结构库，返回条目和拼装统计，见 `docs/structures.md` 14）、`list`、`info(id)`、`read(id)`（含物品栏，无快照时为 `null`）、`import`、`importDropped(file)`、`remove(id)`、`save(request)`（可传 `inventory` 和 `replaces`）、`rename(id, name)`、`export(id, format)`（主进程弹保存对话框）、`onChanged(cb)`（所有窗口接收已变更的用户 ID，返回取消订阅函数，见 `docs/structures.md` 4.3） |
| `files` | `pickImage`、`read(ref)`（用户为 `texture` 参数选的图片） |
| `export` | `start`、`writeFrame`、`writeAudio`、`finish`、`cancel`、`probeEncoders`、`ffmpegInfo` |
| `cover` | `save(req)` 保存单张 PNG / JPEG，`beginBatch(plan)` 选目录并固定批量清单，`writeBatch(id, req)` 顺序保存下一张，`finishBatch(id)` 收回授权。主进程检查文件头、字节数上限和文件名，原子写入。`reveal(id)` 只认本进程保存过的图片。见 `docs/cover-maker.md` 6 |
| `cache` | `getThumb`、`putThumb`、`clear`、`usage` |
| `settings` | `get`、`set`、`onChanged` |
| `shell` | `showItemInFolder`、`openLink(key)`（只能打开应用内置白名单里的链接） |
| `window` | `setTitleBarColors`、`setUnsaved`（现在关窗口会不会丢东西）、`closeAnswer`（用户在关闭确认里的选择） |
| `updates` | `state`、`check`、`download`、`cancel`、`install`、`onChanged`（自动更新，`docs/decisions.md`“自动更新”） |

## 1.9 数据目录与工程文件

应用数据目录（`app.getPath('userData')`）：

```
settings.json          设置，包括资源栈的配置和上次选的游戏目录
recovery/              没保存的工程的副本：current.json 是这次运行写的，previous.json 是上次没有正常退出留下的
project-history/       覆盖保存前的工程原件，按文件路径区分，每个工程最多 10 版，总计 256 MiB。只存工程数据，打开时作为未保存副本
presets/               预设
templates/<id>/<版本>/  用户安装的模板
packs/                 用户添加的资源包（zip 按内容哈希命名）
structures/            用户导入的结构（按内容哈希命名，docs/structures.md 4.2）
videos/<sha256>/       用户视频原文件 source 和版本化 meta.json（含尺寸、帧率、帧数、时长和 alpha）
skins/<sha256>/        用户皮肤的 skin.png 和 meta.json（显示名、尺寸和首次导入时间）
cache/thumbs/          缩略图和模板封面，可随时清空
logs/
```

- 资源栈是**应用级**的设置，不随工程保存。
- `video` 参数仅存 `null` 或 `{id, loop, offset, speed}`。工程沿用当前格式版本，视频字节留在应用数据目录。打开时 `missingVideos` 列出工程参数及动画参数默认值中缺失的 `{key, id}`，同一键和哈希只报一次。重新导入相同内容后可恢复。
- `skin` 参数把来源、模型及用户皮肤的内容哈希存入工程，图片保存在本机皮肤库。打开时 `missingSkins` 列出缺失的 `{key, id}`（含动画参数默认值）；保留引用，显示时可用同模型的默认皮肤，重新导入原图即可恢复。旧工程仍按原版本读取。
- 所有 JSON 文件都带 `formatVersion`，写入采用“先写临时文件再改名”。工程文件和恢复文件在改名之前先落盘。
- **关闭前确认**：有没保存的改动、导出还在进行、结构编辑器里有没存的东西时，关窗口、退出和安装更新都先问用户（`06-ui-design.md` 6.4）。主进程请界面弹对话框，5 秒没有回音就改用系统对话框，可以强制关闭。
- **崩溃恢复**。有没保存的改动时，停手 2 秒（一直不停手时最多 15 秒）写入 `recovery/current.json`。启动时先校验，再改名为 `previous.json` 并询问用户。保存历史可直接选择最近 3 份待处理记录。主进程只给出本次运行的编号和摘要，按编号重读时核对文件身份和内容，编号过期则拒绝。写入发出后等待落盘回执，失败保留旧稿、提示重试，并阻止错误页直接重新载入。恢复工程后，直到新的恢复副本写入成功才清除所选的旧副本。正常保存、换工程或退出清掉当前副本。
- **保存历史**。按工程原路径分组。覆盖已存在的工程前把完整原文件原子写入本机历史，失败则原件不动。历史副本重新打开后是无句柄的未保存工程。外部素材按当时保存的引用和本机授权读取。界面从来不接收历史文件路径。

工程文件 `.allay`（JSON）：

```json
{
  "formatVersion": 1,
  "appVersion": "0.1.0",
  "name": "未命名工程",
  "template": { "id": "allay.builtin.block-wipe", "version": "1.0.0" },
  "params": { "cols": 16, "inPattern": "centerOut" },
  "output": { "width": 1920, "height": 1080, "fps": 60 },
  "export": { "preset": "prores4444", "quality": "standard", "shutterAngle": 180 },
  "preview": { "background": "checker" },
  "files": { "logo": "D:/Videos/logo.png" },
  "resourceHint": ["vanilla", "pack:Faithful 32x"]
}
```

- `params` 只存与默认值不同的项。
- `files` 记录 `texture` 参数里 `file:` 引用对应的本机路径。文件失联或缺少本机授权时保留离线引用，未获得权限前不读外部路径。参见[工程素材与离线重连](project-media.md)。
- `resourceHint` 只是记一笔保存时启用了哪些层。打开工程时如果当前资源栈不同，提示一次，不自动改动资源栈。
- 引用的模板没有安装时，工程打不开，并说明缺哪个模板。

## 1.10 工具链与命令

| 命令 | 作用 |
|---|---|
| `pnpm dev` | 启动开发模式的应用 |
| `pnpm typecheck` / `pnpm lint` | 类型检查 / 代码与依赖方向检查 |
| `pnpm test` | 单元测试（Vitest），加 GitCode 同步脚本的 Node 测试 |
| `pnpm test:engine` | 引擎和模板的渲染测试（在真实 Chromium 里跑 WebGL）；内置模板默认跑抽样验收，可用 `ALLAY_TPL_SHARD="i/n"` 分片、`ALLAY_TPL_ONLY` 指定模板 |
| `pnpm test:engine:templates` | 只跑内置模板的引擎测试（`tests/engine/templates.spec.ts`），CI 的“模板引擎测试”作业用它 |
| `pnpm test:engine:stress` | 内置模板的全帧全量压力测试（设 `ALLAY_TPL_STRESS=1` 跑上一条）；不在 `pnpm check` 和日常 CI 里，按需手动运行 |
| `pnpm test:export` | 导出的编码与回读测试（需要 FFmpeg） |
| `pnpm review:export [输出父目录]` | 离线生成各导出预设的同源样片、回读结果与剪辑软件验收表，见 [导入兼容性验收](creator/encode.md) |
| `pnpm test:website` | 构建官网并跑冒烟测试 |
| `pnpm test:e2e` | Playwright 驱动 Electron 的端到端测试 |
| `pnpm check:provenance` / `pnpm check:licenses` | 素材来源登记检查 / 依赖许可检查 |
| `pnpm check` | 依次跑类型检查、lint、`test`、`test:engine`、`test:export`、来源登记检查、许可检查、`test:website`、`test:e2e`（不含 `test:engine:stress`） |
| `pnpm check:removable` | 移除 `packages/optional` 后 `pnpm check` 照常通过；日常 CI 不跑，手动触发 CI 时勾选 |
| `pnpm assets:gen` | 占位，尚未实现：范围变更后不内置贴图和音效（`decisions.md` M2a），运行时只打印说明 |
| `pnpm templates:build` | 打包内置模板 |
| `pnpm mascot:bake` | 烘焙悦灵图集和图标 |
| `pnpm ffmpeg:fetch` | 下载并校验固定版本的 FFmpeg（macOS 上从官方源码编译） |
| `pnpm licenses:gen` | 依赖变了之后重新生成第三方许可清单 |
| `pnpm dist` | 按当前机器打包并跑打包后的检查：Windows 上生成 x64 安装包，macOS 上生成本机架构的 dmg 和 zip |

- TypeScript 严格模式，不用 `any`；跨进程和跨线程的边界都有 schema。
- CI（`.github/workflows/ci.yml`，Windows）只跑 `pnpm check:ci`；要渲染画面的 `pnpm check:gpu` 在有显卡的开发机上跑（`docs/decisions.md` 2026-12-19）。内置模板的引擎测试默认是抽样验收，全量压力测试按需手动跑。`pnpm dist` 在发版工作流（`release.yml`）里跑，Windows 和 macOS 各自打包。
- 找不到 WebGL2 时，应用显示一个说明页（显卡或驱动不支持）并附诊断信息，不白屏。

## 1.11 验收测试

| 编号 | 内容 | 判定 |
|---|---|---|
| T-ARC-1 | 依赖方向：正常代码通过 lint；一个故意违规的夹具文件（引擎里导入 React） | 前者通过，后者被拦下 |
| T-ARC-2 | 渲染进程里检查 `require`、`process`；打包后检查 fuses | 都不存在；fuses 与 1.6 一致 |
| T-ARC-3 | 从渲染进程主线程和引擎 Worker 各发起一次对外部地址的请求 | 都失败；主进程日志里有拦截记录 |
| T-ARC-4 | 一个测试模板尝试访问 `window`、`self.allay`、`fetch`、`indexedDB`、动态 `import()` | 全部不可用或被拒绝 |
| T-ARC-5 | 一个在 `update` 里死循环的测试模板 | 看门狗在时限内终止并重建 Worker；期间界面主线程没有超过 100 ms 的卡顿；界面给出“模板无响应” |
| T-ARC-6 | 向每个 IPC 方法发畸形参数；请求读取对话框没有授权过的路径 | 全部被拒绝，主进程不崩溃 |
| T-ARC-7 | 打包后的应用在参考机器上冷启动 | 启动画面 0.5 秒内出现；3 秒内主界面可交互 |
| T-ARC-8 | 权限请求：主窗口主框架的 `pointerLock`；其余每种权限；子框架、别的窗口、外部页面的 `pointerLock` | 只有第一种放行，其余全部拒绝 |
| T-ARC-9 | 有没保存的改动时关窗口、退出；界面卡死时关窗口；只换过模板的新工程关窗口 | 保存、不保存、取消各按所选；保存被取消或失败时窗口还在；卡死时能强制关；最后一种直接关 |
| T-ARC-10 | 有没保存的改动时结束进程再启动；恢复文件损坏 | 能恢复，恢复后仍算没保存、对着原来的文件；选不恢复后不再问；坏文件不影响启动 |
