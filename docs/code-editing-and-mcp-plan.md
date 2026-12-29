# 代码编辑与 MCP：准备方案

状态：第 4 节的准备和 P0（模板开发模式）已由用户于 2026-11-13 确认纳入本次交付（里程碑 MD，见 `docs/08-milestones.md`）。**P1 内嵌编辑器已实现**（用户 2026-11-15 要求“允许直接在软件里纯代码编辑模板和动画”，即对 H-CODE-EDITOR 答复“做”）：可选模块 `packages/optional/code-editor/`，随开发模式启用，见第 9 节。P2、P3 仍是方案。MCP 默认只读，本次连接可单独申请创建和编辑一段几何动画，范围和配置见第 10 节。开发验证只用自建模拟客户端，工程内容共享仍未获授权。2026-11-13 由主控根据三路调研汇总。调研里凡是没有读到一手出处的结论，本文都标了“未核实”。

## 1. 目标与约束

**目标**：让写模板的人能直接改模板代码并实时看到结果（“纯代码编辑动画”）；将来可能让 AI 助手通过 MCP 操作应用。

**用户提出的硬性要求**：这两项必须解耦。它们如果不好用、不实用，要能整块砍掉而不牵连主程序。

**不变的约束**：

- 画面是时间的纯函数（`AGENTS.md` 硬性规则 2）。代码编辑是在现有模板格式上加编辑体验，不换写动画的方式。
- 模板代码只在引擎 Worker 里运行（规则 3）；`docs/01-product-architecture.md` 1.6 的安全基线一条不放宽（规则 4）。
- 应用不联网（规则 10）。MCP 若启用，应用自身只在 IPv4 回环 `127.0.0.1` 上开一个随机端口，外部网络不可达（`docs/decisions.md`“MCP 改用回环端口”）；但模板代码和渲染出的画面会经 AI 客户端到达云端模型，**启用前需要用户明确同意**，设置里的说明必须写清。
- 不引入 Theatre.js（规则 7）；本文只把它当结构上的参照。
- 依赖许可只允许 MIT、BSD、ISC、Apache-2.0。

## 2. 调研结论

### 2.1 代码驱动的动画工具

| 写法 | 代表 | 对我们 |
|---|---|---|
| 时间的纯函数 | Remotion、Shadertoy、After Effects 表达式 | 就是现有契约。任意顺序取帧、子帧、热重载都简单；排时间靠算术，物理要用闭式或预计算 |
| 生成器按顺序往下演 | Motion Canvas | 跳帧要从头重放，与任意顺序渲染子帧冲突，不采用 |
| 声明式关键帧 | Theatre.js、基岩版动画 | 可视化友好，过程化和逐实例运动弱 |
| 有状态的逐步推进 | Rive 脚本、Cavalry 的求解器 | 违反规则 2，不采用 |

要点：

- **最接近我们的两个工具（Remotion、Motion Canvas）都不带内嵌代码编辑器**，做法是外部编辑器加自动刷新的预览。
- 专业软件里附带的代码框普遍不受欢迎：After Effects 用户抱怨报错含糊、补全不准、窗口局促，要求外部文件和 VS Code；Blender 用户说内置编辑器只适合短脚本。没有找到使用率统计，这是用户讨论里的定性证据。
- Remotion 把界面改动写回源码只对最简单的写法有效，复杂一点就灰掉。结论：**界面不反写代码**。代码管行为，manifest 管参数声明和默认值，工程文件管取值。
- Remotion 的四条确定性规则（重复调用结果相同、不依赖帧序、暂停时不动、随机只用带种子的）与我们一致，它用 lint 拦 `Math.random`。
- 值得借的小设计：Motion Canvas 的“代码里声明命名时间点、时间轴上可拖”；Rive 的“脚手架约束脚本结构”；Blockbench 的“表达式里声明滑块”。Minecraft 圈熟悉的是“关键帧加一小段表达式”。
- 模块边界的范本是 Theatre.js：运行时和编辑界面是两个包，编辑界面只在开发时加载。

### 2.2 应用内编辑器的技术

- **CodeMirror 6 优于 Monaco**：
  - 体积：CodeMirror 基础约 373 KB（压缩后 119 KB）；Monaco 核心 2.47 MB，TypeScript worker 另加 7 MB。
  - 许可：Monaco 附带的图标字体是 CC-BY-4.0，不在允许列表里，而且是需要登记来源的二进制素材。CodeMirror 全部 MIT。
  - CodeMirror 不需要 worker，主题可直接读我们的 CSS 变量。
  - p5.js 编辑器、cables.gl 用的是 CodeMirror 6。
- **TypeScript 语言服务代价高且前景差**：TypeScript 7 是 Go 重写版，没有稳定的 JS 接口；浏览器里跑语言服务只能钉在 6.x（约 3.5 MB），`@valtown/codemirror-ts` 已进入维护模式。
- **便宜的替代**：构建时从 template-sdk 的类型定义生成一份接口 JSON，喂给 CodeMirror 的补全和悬停。几 KB，不需要 worker。
- **模板保持 JS 加 JSDoc，不改成 TS**。改 TS 会让转译成为主程序的职责，破坏可拆性。`esbuild-wasm` 和 `swc-wasm` 在我们的 CSP 下不能用（需要 `wasm-unsafe-eval`）。
- 两个编辑器在中文输入法下都有零星问题报告，CodeMirror 的集中在组合输入旁边有内嵌小部件时。做颜色块、数字拖动之前要用微软拼音和搜狗实测。
- 风险（未核实）：Windows 上对 `.js` 文件调用 `shell.openPath` 可能交给 Windows Script Host 执行。“在外部编辑器中打开”只能打开文件夹，或用参数数组启动用户配置的编辑器。

### 2.3 MCP

- 最新规范是 **2026-07-28**，相对 2025-11-25 是大改：取消会话握手，改为无状态请求加服务端签发的句柄；Roots、Sampling、Logging、HTTP+SSE 进入弃用期；长任务移到扩展里。**现在不实现是对的**，真做时按当时版本写。
- 同类软件的主流接法是“AI 客户端启动的桥接小进程”连到正在运行的应用（Blender、达芬奇、Ableton、Unity、After Effects）。
- 最常见的事故：应用里开一个不验证身份的本机端口，再提供“执行任意代码”的工具。MCP Inspector 的 CVE-2025-49596 就是网页经跨源请求打到本机端口（这条只读到二手报道）。
- 做得稳的共同点：默认关闭；少量带类型的组合工具（达芬奇默认 37 个，全量 390 个）；先给便宜的结构化读取，再给昂贵的；图像只在被请求时返回并限尺寸。
- Remotion 于 2026-10-26 关停了自己的 MCP 服务，改为提供 Agent Skills，理由是数据陈旧、占上下文、调用不稳。**MCP 未必是最终形态**，这进一步要求它可拆；同时说明“一份好的模板接口类型定义加编写指南”本身就有独立价值。

## 3. 解耦的架构

### 3.1 原则

1. **主程序不认识可选模块。** 任何包都不得引用可选模块；可选模块只能引用一个由主程序拥有的宿主接口包。
2. **只有两个接入口**：界面注册表（面板、标签页、菜单项、命令）和命令层（带输入输出校验的命令）。界面按钮、快捷键、命令面板、将来的 MCP，调的是同一套命令。
3. **不产生自己的数据。** 代码编辑读写的就是主程序已有的模板文件；MCP 不存任何专有格式，AI 写的模板就是普通用户模板，`.allay` 不加字段。
4. **默认关闭，关着就不加载。** 设置里一个通用的 `optionalModules` 开关表；没打开时模块的代码块不加载，MCP 的管道不创建。
5. **用测试证明能拆。** CI 加一项：删掉可选模块的目录后，`pnpm check` 和打包冒烟照常通过。

### 3.2 布局

```
packages/host-api/                 主程序拥有：宿主接口的类型（没有可选模块时也有用）
packages/optional/code-editor/     可选：内嵌编辑器（CodeMirror 等依赖都在这里）
packages/optional/mcp/             可选：管道监听、令牌、stdio 桥、MCP SDK、工具定义
```

- 主程序用按目录的惰性发现加载 `packages/optional/*/src/index.ts`，目录不存在就是空表，删目录不需要改主程序。（`import.meta.glob` 指向 Vite 根目录之外是否可行未核实，要先做小实验。）
- 每个可选模块只导出 `activate(host): Disposable`；它的测试、文案、依赖都在自己的目录里。
- 依赖方向规则（`docs/01` 1.4 的表）加两行，并各配一个故意违规的夹具，做法同 T-ARC-1。

### 3.3 宿主接口（草案）

```ts
export interface EditorHost {
  templates: {
    read(id: TemplateId): Promise<{ source: string; version: string }>;
    write(id: TemplateId, source: string, baseVersion: string): Promise<WriteResult>;
    onExternalChange(id: TemplateId, cb: (version: string) => void): Disposable;
  };
  engine: {
    onDiagnostics(id: TemplateId, cb: (d: TemplateDiagnostic[]) => void): Disposable;
    requestReload(id: TemplateId, source: string): Promise<ReloadResult>; // 不落盘的试载
  };
  playhead: { get(): number; subscribe(cb: (t: number) => void): Disposable };
  domain: { blockIds(): readonly string[]; easings(): readonly string[]; sdkApi(): SdkApiDoc };
  ui: {
    registerPanel(p: PanelContribution): Disposable;
    registerCommand(c: CommandContribution): Disposable;
    registerMessages(locale: 'zh-CN' | 'en', m: Record<string, string>): Disposable;
  };
}
```

## 4. 主程序侧的准备（不管最后做不做可选模块都值得做）

这是全部的“准备工作”。每一项对主程序自身都有用。

| # | 内容 | 现状 | 谁受益 |
|---|---|---|---|
| H1 | 界面注册表：面板、标签页、菜单项、命令由注册表驱动，核心功能也经它注册 | 界面重设计正在做 | 主界面、两个可选模块 |
| H2 | 命令带类型：`{ id, input, output, effect: read \| write \| destructive, undoLabel }`，输入输出用 zod | 现在的命令只有 `run()`，没有参数和返回值 | 命令面板、快捷键、e2e、MCP |
| H3 | 工程状态加修订号 | 状态已可序列化，没有修订号 | 并发保护、MCP、外部改动检测 |
| H4 | “渲染某一时刻为一张图”的统一接口，带尺寸上限 | 散在封面生成和试运行两处 | 封面、评审截图、MCP |
| H5 | 结构化诊断：`compile \| load \| setup \| update \| watchdog \| determinism`，带行号列号 | 试运行失败只返回一段文字 | 模板开发、错误卡片、编辑器、MCP |
| H6 | 撤销分组并标明来源 | 有撤销，没有来源标签 | 界面、MCP |
| H7 | 导出做成任务：编号、进度、取消 | 属于 M7 的范围 | 导出对话框、MCP |
| H8 | 模板接口的类型定义和编写指南自动生成（`template-api.d.ts`、接口 JSON、指南） | 类型在 template-sdk 里，没有对外产物 | 外部编辑器补全、内嵌编辑器、AI |
| H9 | 热重载管线：防抖 → 静态检查 → 在备用 Worker 里试载并试渲当前帧 → 成功才切换，失败保留旧 Worker 和上一帧；参数按键名和类型重新对上 | 现在换模板是整体重载 | 模板开发、编辑器 |
| H10 | 主进程监视模板目录，内容哈希去重，变更通知界面 | 没有 | 模板开发、编辑器 |
| H11 | 通用的“主进程到界面”的命令通道，两端 zod 校验 | 没有 | 文件关联、第二实例参数、MCP |
| H12 | 确定性 lint：拦 `Math.random`、`Date.now`、`performance.now`、`import` | 运行时有拦截和双渲比对，没有静态提示 | 模板开发 |

## 5. 分阶段

| 阶段 | 内容 | 增加的体积 | 耦合 |
|---|---|---|---|
| **P0 模板开发模式** | “打开模板文件夹”；监视并热重载（H9、H10）；保住播放位置和参数；错误浮层带行号列号并保留上一帧（H5）；往模板文件夹写 `template-api.d.ts` 和 `jsconfig.json`，让 VS Code 有完整补全（H8）；从内置模板复制出一份可改的 | 界面 0 KB | 无可选模块，全在主程序里，砍掉编辑器也留着 |
| P1 内嵌编辑器 | 可选模块：CodeMirror 6、JS 高亮、行内诊断、保存即重载、`ctx` 补全与悬停、确定性 lint | 约 480 KB，惰性加载（估计值） | 只经宿主接口 |
| P2 行内小部件 | 数字拖动、颜色块、方块 ID 补全、格式化 | 约 15 KB，格式化另加约 620 KB 惰性 | 同上 |
| P3 语言服务 | TypeScript 6 的语言服务 worker | 约 3.5 MB | 同上；前景差，放最后 |
| M 可选的 MCP | stdio 桥 → 127.0.0.1 回环端口（随机端口、每次启动的令牌、一次一个客户端、界面上有“已连接”提示）→ 主进程 → 界面命令层；约 13 个组合工具，不提供执行代码和删除 | 应用内很小；桥是单独的脚本 | 只经命令层 |

**先后顺序的理由**：P0 几乎不增加耦合，而且就算功能最后被砍，留下的东西对写模板的人仍然有用。P0 用下来确实有人要内嵌编辑器，再做 P1。

### MCP 工具面（草案，届时按当时的规范调整）

`list_templates`、`get_template`、`get_template_api`、`validate_template`、`save_template`、`get_project`、`get_param_schema`、`set_params`、`open_template`、`render_frames`（最多 6 个时刻，最长边不超过 1024）、`list_blocks`、`save_preset`、`start_export` / `get_export` / `cancel_export`。

- 导出路径只用用户上次在对话框里选的目录或重新弹对话框，不接受路径字符串（`docs/01` 1.6 第 6 条）。
- 返回给模型的模板名、说明、资源包名、错误信息都当数据字段、限长，不拼进指令。
- 验证“不联网”仍成立：扩展 T-ARC-3，模块关闭或不存在时进程没有任何 TCP/UDP 监听；模块开启时只在 `127.0.0.1` 上监听一个 TCP 端口，用本机非回环网卡地址连不上，没有 UDP。

## 6. 拆除清单

- 删除：`packages/optional/code-editor` 或 `packages/optional/mcp`（含各自的测试、文案、依赖），刷新 lockfile。
- 保留：宿主接口、注册表、命令层、监视与热重载管线、诊断、类型定义生成、全部模板文件。
- 无需迁移任何数据；设置里残留的开关键无害。

## 7. 需要用户决定的事

| 编号 | 事项 | 默认 |
|---|---|---|
| H-CODE-SCOPE | P0（模板开发模式）是否纳入这次交付。它在 `docs/08-milestones.md` 里原是“之后的方向”第 1 条，不在 v1 范围内 | **已确认纳入**（用户 2026-11-13 答复“纳入”），排在 M7 之后、M8 之前 |
| H-CODE-EDITOR | 是否做 P1 内嵌编辑器 | **已决定做**（用户 2026-11-15 的反馈清单：“允许直接在软件里纯代码编辑模板和动画”）。默认随开发模式开启 |
| ★ H-MCP | 是否允许真实客户端、工程数据、模板源码或画面共享 | **动画工程内容和预览画面已批准**经 MCP 传给 Claude（用户 2026-12-22 答复“允许”），另含编辑要用的素材编号目录。模板源码、资源包文件内容、本机路径、其他工程不在范围内。启动、每次授权、每次导出仍由用户在原生确认框里点 |

## 8. 不做的事

- 不在应用里开 HTTP 或 WebSocket 监听。
- 不提供执行任意代码的工具，不让任何东西够到主进程或 DOM。
- 不为这两项放宽 1.6 的任何一条，不打开 `RunAsNode`。
- 不让界面反写模板代码。
- 不把模板改成 TypeScript。
- 不向任何公开的 MCP 目录或注册表发布（规则 11）。
- ~~现在不写可选模块的任何代码，也不做占位界面。~~（P1 已做，见第 9 节；本地连接见第 10 节。）

## 9. P1 的落地（2026-11）

- **模块**：`packages/optional/code-editor/`（`@allay/optional-code-editor`），依赖 CodeMirror 6 的九个包（`@codemirror/state`、`view`、`commands`、`language`、`lang-javascript`、`lang-json`、`autocomplete`、`lint`、`search`）和 `@lezer/highlight`，全部 MIT。只引用 `@allay/host-api`。构建时是单独的惰性代码块（约 0.9 MB 未压缩），开发模式关着时不加载。
- **提供**：“模板代码”停靠面板（命令 `code-editor.open` / `close`）和代码视图（`ui.registerCodeView`，动画的“动画代码”面板用它）。
- **功能**：JS 高亮；行内诊断——打字时 300 ms 防抖做静态检查（`engine.lint`：语法、import、H12 的确定性规则），保存后热重载回来的结构化诊断（H5，带行列）；保存即热重载（`templates.write` 写盘，不算应用自己的写入，监视服务照常发现、走 H9 的管线）；`ctx.` 成员链的补全与悬停、`ctx.ease.` 的缓动名、字符串里的方块 ID 补全（H8 的 `template-api.json`）；内置模板只读，“复制为我的模板”后编辑；外部改过（内容版本对不上）时不覆盖，提示“重新读取”。
- **宿主接口新增**（`packages/host-api`，只加不改）：`templates.read` / `write` 从“未实现”改为已实现（主进程新 IPC `templates.readSource` / `writeSource`，版本是文件夹的内容哈希）；`templates.current` / `onCurrentChange`；`engine.lint`；`commands.dispatch`；`ui.registerCodeView`、`ui.t`、`ui.onLocaleChange`。
- **拆除**：删掉 `packages/optional/code-editor`、刷新 lockfile。主程序没有提到它的地方；动画的代码视图退回普通文本框，模板代码仍可用外部编辑器改（P0）。`pnpm check:removable` 验证。
- **默认开关**：可选模块随开发模式启用（`effectiveModuleSwitches`：开发模式关着时全关；开着时除非设置里单独关掉都开）。主程序仍不认识具体的模块。例外：动画的代码面板不看开发模式，只借用模块的代码视图（2026-12-23，`docs/animation-editor.md` 6.11）。
- **没做的**（P2）：行内小部件（数字拖动、颜色块）、格式化。中文输入法的组合输入用浏览器的组字接口测过（T-ANIM-99），真实输入法没有实测。

## 10. MCP 本地连接（2026-12-14）

### 启用和配置

1. 准备独立的 Node.js 24 和支持 stdio 的本地客户端。打开桌面端「设置 → AI 与外部连接」，MCP 本地连接显示「已关闭」。不需要打开开发模式。旧的 `optionalModules` 设置不会启动主进程服务，网页端没有本地服务。
2. 选择「启动」，阅读系统确认框。取消时不加载服务，不创建端点。选择「允许本次启动」后进入「正在等待本地客户端」。每次启动都要确认。
3. 选择「复制连接配置」，确认临时令牌的剪贴板提示。将复制的 JSON 中的 `mcpServers.mcp` 条目合并到受信任的本地客户端的 stdio 配置。保留它的 `command`、`args`、`env`。如客户端找不到 `node`，可在客户端里将 `command` 换成本机 Node 的完整路径。不要把配置粘贴到聊天、日志、同步设置或仓库里。剪贴板历史和客户端可能保留配置，使用后请从客户端移除失效条目。
4. 从客户端启动桥。认证后发送 `initialize` 和 `notifications/initialized`，应用显示「本地客户端已连接」。用 `tools/list` 查看工具列表。授权前动画工具都返回 `inactive`。开发模式打开时另有 `get_template_api`（参数为 `{}`），不需要授权，返回公开的 `formatVersion`、`members`、`easings`。
5. 若要让客户端读写动画，回到「AI 与外部连接」页点击「允许读写动画」并在原生对话框确认。已经打开的动画也可以授权，对话框写明动画名；没有打开动画时授权的是新建（当前工程有未保存的修改时不能授权）。每次授权都要点一次，默认按钮是取消。
6. 授权期间状态栏一直显示「客户端可读写当前动画」，旁边的「撤销授权」一点就收回，连接还在。在同一动画里手动修改和保存都不影响授权。重新打开工程、恢复副本、切换动画、断开连接、停止服务或重载窗口都会收回授权。即使恢复的文件与原稿同名，也需要重新确认。
7. 客户端自行退出后可用本次配置重连，但必须重新取得动画授权。应用中选择「断开」会释放客户端并轮换令牌，重连前需重新复制配置。选择「停止」、重载主窗口或退出应用会关闭端口并废弃凭据。关闭设置页本身不会停止服务。

正在绘制皮肤、纹理或编辑模型时，客户端可以读取当前动画并编辑无关图层。新建动画、撤销或改动正在编辑的图层会返回 `busy`。批量编辑若会改变受保护图层或其绑定参数，整批停止。

### 显示 Agent 光标

在「设置 → AI 与外部连接」打开「显示 Agent 光标」。默认关闭。本地服务仍需单独启动，读写动画仍需单独授权。

- 调用工具时，一个半透明光标会移到对应的控件、播放头、图层或关键帧。连续调用从当前位置衔接，调用结束后短暂停留并淡出。开启「减少动效」会直接定位。
- 如果目标不可见、请求被拒绝或有对话框打开，光标停在状态栏附近。它不会打开面板、移动系统鼠标、点击控件或改变键盘焦点。取帧和导出都不含光标。
- 只响应完成握手后带请求编号的 `tools/call`。握手、心跳、列工具及在传输层拒收的消息都不会触发光标。
- 窗口只处理当前调用，不保留历史。关闭显示、断开连接或停止服务时，光标立即消失。显示开关不影响确认提示、撤销编辑和撤销授权。

### 工具

以下均通过 `tools/call` 调用。除 `get_template_api` 外都要先授权。`get_template_api` 是写模板用的，只在开发模式打开时提供：关着时不在列表里，调用按未知工具拒绝。连接中途开关开发模式不断开连接，客户端要重新列一次工具才看得到变化。结果是一段 JSON 文本，`render_frames` 另带图片。

| 工具 | 作用 | 说明 |
|---|---|---|
| `get_template_api` | 公开的 SDK 成员名和缓动名 | 不需要授权，只在开发模式打开时提供 |
| `get_animation_format` | 动画文档的格式 | 从 `schema.ts` 生成的 JSON Schema、单位约定、上限；带 `layer` 时给一种图层的字段。新的图层类型自动出现 |
| `get_animation` | 读当前动画 | 文档、画布、时长、修订号、有没有未保存修改。`outline` 只列图层；`layers` 只取几个图层 |
| `review_animation` | 只读检查当前动画 | 按主时间轴定位脚滑、悬空、穿插、出画、镜头跳变、音画错位和素材问题。可按 `offset`、`limit` 分页，带 `revision` 可检测翻页期间的编辑 |
| `create_animation` | 新建空白动画 | 同一连接可以建多条。当前动画有未保存修改时返回 `unsaved` |
| `set_animation` | 换整份文档 | 带修订号 |
| `update_animation` | 改顶层字段 | 名字、时长、分类、镜头、音效、标记、参数等；`null` 去掉一个字段 |
| `edit_layers` | 一批图层操作 | `add`、`update`、`remove`、`duplicate`、`move`、`setKey`、`removeKey`、`setLoop`、`placeClip`、`saveClip`、`setIk`、`holdLimb`、`plantFeet`、`attach`、`setGaze`、`strike`；一段关键帧的 `setEase`、`smoothKeys`（匀速段换成连续的曲线）、`shiftKeys`、`scaleKeys`；`group`（`composite` 为真是预合成）、`ungroup`、`split`、`align`；`ground`（落到脚下的结构）、`scenePreset`。最多 200 步。时刻都是图层自己的时间。任一步不成立则整批不做，成功是一步撤销 |
| `get_script_guide` | 动画脚本怎么写 | 规则、能用的函数、例子、上限；和编辑器的补全取自同一份说明 |
| `get_script` | 读脚本 | 代码、参数和现在的取值、控制了哪些属性、`log()` 的输出、错在哪一行。`status` 是 `waiting` 时，脚本是文件里带来的，用户还没允许它运行 |
| `set_script` | 写、试跑、去掉脚本 | 写之前总要先把整段动画跑一遍，跑不起来就不写，`issues` 带行列。`dryRun` 只试跑；只给 `values` 就只调参数；`code: null` 去掉。带修订号，一步撤销 |
| `bake_script` | 把脚本转成普通关键帧 | `tolerance` 是位置的误差上限。带修订号，一步撤销 |
| `set_canvas` | 改画布 | 宽、高、帧率 |
| `create_model` | 用方块拼一个小模型，加成图层；`insert: false` 时只存，返回的编号自己放进图层 | 最多 256 个方块，整面一种颜色或逐像素画，颜色可以带透明度。坐标和画面一致：右、上、朝观众。模型存进本机的模型库，加图层是一步撤销。没写进动画的、被换下来的旧版本，动画和撤销记录里都没有了就删掉；别的即使没有图层用也留到退出；存进过文件或模板的不删 |
| `update_model` | 换掉一个模型图层的方块 | 要给整份方块；图层的位置、大小、关键帧不变 |
| `create_skin` | 画一张玩家皮肤 | 调色板加 64 行、每行 64 个字符，用标准的 64 × 64 布局；可选细手臂，外层不画就写点。存进本机的皮肤库，返回能直接写进玩家图层 `skin` 的值，动画不动。应用里在皮肤库看得到，右键玩家“编辑皮肤”可以接着画 |
| `update_skin` | 重画自己画的皮肤 | 要给整张。存成新的一张，动画里穿旧的那些玩家一起换，一步撤销，带修订号。只认这次启动应用以后 `create_skin` 画的；被换下来的旧版本，工程和撤销记录里都没有了就删掉，存进过文件或模板的、用户改过名的不删 |
| `create_structure` | 用游戏里的方块搭一个结构 | 存进本机的结构库，返回能写进结构图层的编号，动画不动。按步骤写：`place` 放几格，`fill` 填长方体、椭球、圆柱、圆锥（可只要外壳），`rows` 一层层写字符，`copy` 复制一段（可重复、镜像、转向），`replace` 换方块。每边最多 256 格，共 200 万格、256 种方块状态 |
| `update_structure` | 在自己写的结构上接着做几步 | 存成新的一份，动画里用到旧编号的图层一起换过去，一步撤销。带修订号。大的结构分几次写也用它 |
| `get_structure` | 读回自己写的结构 | 写法和 `rows` 一样，另有每种方块的数量。可只读一块，一次最多 20 万格 |
| `list_structures` | 列出结构 | 只有客户端写的和当前动画用到的：编号、名字、尺寸、方块数。`editable` 是能读能改的 |
| `save_motion` | 把一段关键帧存进动作库 | 动画不动。换一个工程也能用，留到用户删掉为止 |
| `list_motions` | 列出动作 | 只有客户端用 `save_motion` 存的：编号、名字、分类、长度、动了哪些属性。用户自己的不列，也不说有多少 |
| `update_motion` | 给动作改名、改分类 | 只认客户端自己存的，不能撤销。别的编号和不存在的一样，回 `invalid` |
| `list_assets` | 查素材编号 | 方块、物品、生物（带变种）、音效、字体、贴图、游戏里的结构、缓动。按编号和中英文名搜索，每页最多 200 条 |
| `render_frames` | 看画面 | 1 至 6 个时刻，最长边不超过 1024（缺省 640）。可以垫底色、开运动模糊。`view` 换一个角度看三维场景，`quality` 用高质量渲染，都见下。有图层因为素材不在本机没画出来时写在 `notes`；画不了时 `issues` 写原因 |
| `cancel_render` | 停掉高质量取帧 | 没有在画的返回 `unavailable` |
| `seek_preview` | 定位应用内的预览 | 只返回秒数 |
| `get_editor_state` | 用户在看什么 | 选中的图层和关键帧（各最多列 200 个）、预览停在哪一刻、在哪个工作区、打开了哪个合成、用户是不是正在拖动或画画（`busy`）、能不能撤自己的上一步 |
| `select_layers` | 选中图层给用户看 | 不改动画。折起来的上级会打开，图层短暂标出来；可以顺带换工作区、跳到某一刻。用户正在拖动、画皮肤、改模型时返回 `busy` |
| `undo_last_edit` | 撤掉这个连接的上一步 | 用户在那之后改过、撤销过就不撤，返回 `invalid`；可以接着往前撤。带修订号 |
| `save_animation` | 保存 | 每次授权后的第一次由用户在对话框里选位置，之后写回同一个文件。45 秒还没选好先返回 `waiting`。返回 `saved` 和 `unsaved`（保存期间用户又改过时为真） |
| `start_export`、`get_export`、`cancel_export` | 导出 | 每次由用户确认；只返回本连接最近一次任务的状态和进度，失败时 `reason` 写原因，不带本机路径 |

#### 让客户端协助核对动画

1. 先取得当前动画的读写授权。用 `review_animation` 传入 `{"limit": 20}` 检查全片。返回修订号 `revision`、问题总数 `total` 和当前页的 `issues`。每页默认 100 条，可选 1–100 条。下一页传入 `offset: 20` 和上次的 `revision`。每次按当前素材重新检查，收到 `conflict` 后从第一页重查。
2. 每项的 `index` 从 0 开始。`at` 和可选的 `until` 是主时间轴秒数。`layer`、`other`、`sound` 只给动画里的编号。有图层编号时可用 `select_layers` 定位。`offset` 问题的 `amount` 是音效偏差毫秒数，正数表示迟到。`float` 的 `amount` 单位为格。
3. `verified: false` 表示估算，建议再用 `render_frames` 看相应时刻。`samples` 是抽样次数。`sparse`、`limited`、`skippedScript`、`partialMedia` 和 `partialGround` 分别提示稀疏抽样、检查范围受限、脚本动画跳过几何检查、素材或地面检查不完整。没有发现问题也不能保证每一帧都正确。
4. `action` 只说明本地面板可以尝试的修正类别。由创作者打开[动画质量检查](creator/qa.md)，查看差异后决定接受或拒绝。调用工具不会打开面板、改动工程、执行脚本或传回工程名称、素材名称、路径和原始报错。

检查沿用 64 KiB 的答复上限。单次超过 45 秒返回 `timeout`。换工程或撤销授权后返回 `inactive`，检查中改动动画、画布或资源栈返回 `conflict`，不返回旧检查结果。封面和模板工程不适用。

#### 换角度与高质量取帧

`render_frames` 的 `view` 用来检查三维场景的前后关系，例如 `{"from": "top", "target": "house", "zoom": 2}`：

- `from`：`front`、`back`、`left`、`right`、`top`、`bottom`，或 `{ yaw, pitch }`（度；`yaw` 90 是从右边看，`pitch` 90 是俯视）。
- `target`：对准哪个场景或场景里的哪个图层。只有一个场景时可以不写；有好几个却没写、或写的不在场景里，返回 `invalid`。
- 镜头自动退到装得下目标的外框，几个时刻用同一个镜头；`zoom` 再放大或缩小。
- 场景外的图层、雾、景深和浮尘不画，免得挡住。场景自己的淡入淡出照样起作用。
- 只影响这几张画面：在取帧的 Worker 里换一份临时文档，工程、修订号、撤销历史和应用里的预览都不变（T-ANIM-113、T-DEV-4、T-MCP）。

`render_frames` 画到一半遇到显卡中断或 Worker 崩溃时，自动换新的 Worker 重画一次；还不行才报错，`issues` 写原因。应用一直没有答复时报 `timeout`。高质量渲染不自动重画。

`render_frames` 的 `quality` 缺省是 `realtime`；`high` 走应用里现成的高质量渲染（`docs/path-tracing.md`），可以和 `view`、`motionBlur`、`background` 一起用：

- 一次最多 2 个时刻，最长边不超过 1024，每像素合计 64 个采样（和高质量视频一样），不能由客户端加大。
- 20 秒没画完就先答复 `{"rendering": {"stage", "progress"}}`，客户端用**同样的参数**再调用，接着等同一次渲染，直到拿到图片。参数或动画变了就停掉原来的，重新画。
- 停下的情况：调用 `cancel_render`；60 秒没人再来问；断开、撤销授权、换工程；用户开始导出（返回 `busy`）；合计超过 300 秒（返回 `timeout`）。
- 画不了时返回 `unsupported`，`issues` 里写原因：开着光影包、没有带灯光的三维场景、不是透视镜头、显卡不支持、显存不够、显卡失去响应。不退回实时画面。
- 在单独的 Worker 里画，工程和应用里的预览画面不变；显卡是共用的，但 GTX 1050 Ti 上播放一个小场景时没有变慢（渲染前后都在每秒 150 帧以上）；很重的场景没有量过。

典型顺序：`get_animation_format` → `create_animation`（或 `get_animation`）→ `list_assets` → `edit_layers` → `render_frames` → 再改 → `save_animation`。写入的例子：

```json
{"revision": 12, "operations": [
  {"op": "add", "layer": {"id": "cube", "type": "block", "block": "minecraft:stone", "size": 300}},
  {"op": "setKey", "id": "cube", "prop": "rotY", "t": 0, "v": 0, "ease": "cubicOut"},
  {"op": "setKey", "id": "cube", "prop": "rotY", "t": 1, "v": 180}
]}
```

失败时 `isError` 为真，文本是 `{error, hint, issues?, revision?}`。`issues` 的 `path` 指到字段（如 `operations.1.fields.size`）。

| 错误码 | 意思 |
|---|---|
| `inactive` | 没有授权，或授权已收回 |
| `conflict` | 读过之后动画又变了，带当前修订号，什么都没改 |
| `invalid` | 参数或文档不合格式，什么都没改 |
| `unsaved` | 有未保存修改，不能另建 |
| `waiting` | 这个连接发起的保存还开着窗口，在等用户选位置。没有出错，也没有改动。再调用一次 `save_animation` 就接着等同一次，不会另弹窗口；这期间的写入也返回它 |
| `busy` | 正在导出、预览还没装载好、用户正在拖动，或代码视图里有没改完的文本 |
| `unavailable` | 用户拒绝了，或没有可操作的对象 |
| `tooLarge` | 文档或画面超过上限 |
| `timeout` | 取帧或动画检查超时，本次没有返回画面或检查清单 |
| `failed` | 应用没做成（含超时），授权不受影响 |

### 编辑器里有、这里还没有的

- 新增本机图片、导入字体、导入音效、导入皮肤、视频，以及用户导入的和自己搭的结构：只能由用户在应用里选，客户端只看得到占位，可以沿用已有的。
- 用户动作库里自己的动作：由用户在应用里放到角色上。放好以后就是普通关键帧，客户端能接着改。
- 转为模板、封面导出、光影设置、导出预设和画质：仍在应用里操作。
- 听声音：能加音效、调时间和音量，不能试听。

### 接口与授权边界

- `packages/optional/mcp/src/service.json` 提供双语说明，主进程按目录发现 `service.ts`，确认后才加载。只允许主窗口主框架通过 `host.services()` 和 `host.serviceAction(id, action)` 获取状态或请求启停、断开、复制配置和授权。令牌不传给渲染进程。删除 `packages/optional/mcp`，刷新工作区锁文件后重新构建即可移除该功能。
- 支持有状态 MCP `2025-11-25` 的上述子集和 `ping`。每行一条 UTF-8 JSON-RPC 2.0 消息。客户端发来的消息最多 64 KiB，只有 `set_animation`、`update_animation`、`edit_layers`、`set_script`、`create_model`、`update_model`、`create_structure`、`update_structure` 在握手完成后放宽到 960 KiB。返回的结果按工具限长：缺省 64 KiB，素材目录和结构列表 512 KiB，格式说明和结构内容 1 MiB，文档 5 MiB，画面 18 MiB（单张不超过 2 MiB，PNG 超过时改用 WebP）。
- 动画操作经 H11 命令 `local.animation` 在界面端执行，入参和结果在 MCP 模块、主进程、界面三处各自校验。没有联网、读写任意路径的工具。文档里能放代码的字段只有 `script`（动画脚本）：过同一套代码检查，只在引擎 Worker 里跑，没有 DOM、文件和网络，碰不到模板源码；出现多余字段一律拒绝。打开的工程里带来、用户还没同意的脚本，客户端不能运行，也不能改或去掉。
- 本机引用不外传：文档交给客户端之前，本机图片（`file:`、`asset:`）、导入的字体和音效、皮肤和视频库、用户的结构的编号都换成 `local:image-1` 这样的占位，写回时还原。哪些字段是引用从 schema 里看：能写任意文字的字段（图层名、文字内容、标记名等）原样进出，写着占位的样子也不会被换。编造的占位和直接写入的本机引用会被拒绝。
- 保存：写进文件的是开始保存时的那一份。选位置、写盘期间工程又被改过或换掉时，不清“已修改”、不换文件句柄（界面上的保存也一样）。客户端的保存没结束时，它的其他写入和新建返回 `waiting`。对话框开着时收回授权，选完位置也不写；已经开始写盘的那一次写完，文件是整份替换，不会留半个。
- `review_animation` 等只读工具带 `readOnlyHint`。改动画、模型、皮肤、结构、动作以及新建、保存、撤销等会改动数据的工具带 `destructiveHint`，客户端可据此先问用户。
- 取帧在独立的杂务 Worker 里走 `openStill`，和预览、导出是同一份引擎代码，带上工程的光影。
- 客户端使用独立 Node 启动 `out/main/bridges/mcp.cjs`（安装后在 `app.asar.unpacked` 内）。桥从环境变量 `LOCAL_MCP_PORT`、`LOCAL_MCP_TOKEN` 读取本次配置，地址写死为 `127.0.0.1`，不接受其他地址。应用只绑定 `127.0.0.1` 上由系统分配的随机端口（不用 `localhost`、`0.0.0.0` 或 IPv6），并拒绝非回环来源的连接；另用 256 位随机令牌认证（定长比较），3 秒内须完成认证和握手。每次只允许一个客户端，没有 UDP。两个平台做法相同。令牌不进入命令行、日志或应用的设置文件。
- 运行 `pnpm exec vitest run packages/optional/mcp/src/service.test.ts tests/unit/T-DEV-4 tests/unit/MD-b.host-commands.test.ts tests/unit/ipc.test.ts` 做针对性验证。构建后运行 `pnpm exec playwright test tests/e2e/local-services.spec.ts tests/e2e/ipc.spec.ts` 验证桌面接线。测试仅使用自建模拟客户端，端到端测试使用隔离的空模板目录，替换确认框与系统剪贴板，不接入任何真实外部客户端。
