# Allay Motion（悦灵动画）

一个桌面应用，给 Minecraft 视频创作者做 YouTube 风格的转场动画：选模板、调参数、实时预览、导出带透明通道的短片。

技术栈：Electron + TypeScript + React + shadcn/ui（Base UI）+ Three.js，导出交给独立进程的 FFmpeg。

项目已有实现；修改前先了解现有代码和对应规格。

## 先读什么

| 文档 | 内容 | 什么时候读 |
|---|---|---|
| `docs/01-product-architecture.md` | 产品范围、技术栈、仓库结构、进程模型、安全基线、IPC | 开工前通读 |
| `docs/08-milestones.md` | 各里程碑（M0–M8、MD）和验收条件 | 开工前通读；做某个里程碑里的事之前重读对应一节 |
| `docs/02-engine.md` | 渲染引擎、帧管线、确定性 | 改引擎、渲染 |
| `docs/05-export.md` | 导出流程、实测过的 FFmpeg 命令行 | 改导出 |
| `docs/03-assets.md` | 三层资源栈、内置素材、方块目录 | 改素材、资源包、选择器 |
| `docs/04-templates.md` | 模板格式、参数类型、运行时接口、六个内置模板 | 改模板或模板接口 |
| `docs/06-ui-design.md` | 设计变量、布局、组件、文案 | 改界面 |
| `docs/07-allay-mascot.md` | 悦灵的形象、组件、出场编排 | 改悦灵 |
| `docs/animation-editor.md` | 动画文档格式、动画编辑器、三维场景、特效 | 改动画编辑器或 MCP 的动画工具（篇幅长，读相关的节） |
| `docs/structures.md`、`docs/entity-models.md` | 结构导入与编辑、生物和玩家模型 | 改结构、存档导入、实体（篇幅长，读相关的节） |
| `docs/spectral-gi.md` | 导出成 SpectralGI 的场景、接入方案（还没接） | 改这个导出，或者接外部渲染器 |
| `docs/model-editor.md`、`docs/cover-maker.md` | 建模编辑与 Blockbench 组件、封面制作 | 改对应功能 |
| `docs/09-compliance.md` | 素材与品牌的规则、许可、需要人确认的事项 | 开工前通读；引入任何素材或依赖之前 |

## 硬性规则

1. **不把 Mojang 的任何文件放进仓库或安装包。** 贴图、音效、字体、模型、官方图片、从 Wiki 下载的图都不行，测试夹具也不行。需要素材就用脚本生成。
2. **画面是时间的纯函数。** 模板的 `update(t)` 不读真实时间、不用 `Math.random`、不依赖调用顺序。预览和导出走同一份代码。
3. **模板代码只在引擎 Worker 里运行。** 不给它 DOM、IPC、文件或网络。
4. **不放宽 `docs/01-product-architecture.md` 1.6 的任何一条安全设置**，开发时图方便也不行。
5. **内置模板只用公开的模板接口**，和用户模板走同一条装载路径。
6. **每个二进制素材都登记来源**（`ASSETS_PROVENANCE.json`）；每个依赖的许可都在允许列表里。两项都有 CI 检查，不要绕过。
7. **不引入 GSAP 和 Theatre.js。** 原因在 `docs/09-compliance.md` 9.8。
8. **导出的色彩和透明通道照 `docs/05-export.md` 5.4 做。** 那些要求来自实测，不是风格偏好。
9. **品牌资产只放在 `packages/mascot` 和 `packages/ui/src/brand/`。** 其他地方的用户可见文字里不写死产品名和“悦灵”。
10. **应用不联网。** 不加遥测、在线素材、崩溃上报。例外只有三处，都由用户授权、只在主进程、边界写死在各自的文件里：运行时从 Mojang 下载原版素材（`docs/decisions.md` M2a）、从本仓库的 GitHub / GitCode Release 自动更新（`docs/decisions.md`“自动更新”，可在设置里关闭）、用户点“下载”后从 GitHub 取内嵌的 Blockbench 组件（`docs/decisions.md`“由用户下载、内嵌的 Blockbench”）。
11. **按约定的发版流程发布。** 推送 `v*` 标签会在构建和打包检查通过后自动发布，并同步到 GitCode；不要擅自创建发版标签。

## 怎么干活

- 正式推进里程碑时按 `docs/08-milestones.md` 的顺序验收，没通过不进入下一个。日常修改按下节选择检查范围。
- 规格里每条验收测试都有编号（`T-ENG-1` 这样的）。测试用这个编号命名，这样能一眼看出哪条还没做。
- 规格没说清楚的地方：选更简单、且不违背硬性规则的做法，记进 `docs/decisions.md`，继续干。不用为这种事停下来。
- 规格和现实对不上的地方（库的接口变了、某个命令行参数在固定的 FFmpeg 版本上行为不同）：以通过验收测试为准，把偏差和原因记进 `docs/decisions.md`。
- 规格里的版本号是 2026-11 查到的。安装时取当时的最新稳定版，锁进 lockfile。
- 性能数字是预算。达不到时先量出瓶颈再优化，不要靠降低画质或跳过子帧来凑数。

## 本地检查（按改动范围）

**默认只跑能验证本次改动的最小一组检查。** 先看本次 diff、新增文件和直接受影响的调用方。多轮修改后合并验证，后续只重跑受新改动影响的部分。测试在后台运行。

| 改动 | 优先检查 |
|---|---|
| 文档、说明、纯文案 | 核对内容、链接、相关文案键和 `git diff --check`。纯文档无需编译或跑应用测试 |
| 独立逻辑、缺陷修复 | 指定测试文件或编号，例如 `pnpm exec vitest run tests/unit/T-SUP`。修复缺陷要覆盖复现用例 |
| TypeScript、IPC、共享接口 | 对改动文件跑 `pnpm exec eslint <文件> --max-warnings 0`，按需用 `pnpm exec tsc -p <对应 tsconfig> --noEmit` 或 `pnpm --filter <包名> typecheck`。接口变更补查直接调用方和边界测试 |
| 界面、引擎、模板、官网、导出 | 只构建相关目标，按文件或用例筛选相应的 Playwright、引擎或 FFmpeg 测试。已有最新构建产物就复用。无关改动不启动 GPU、端到端或编码测试 |
| 素材、依赖、可选模块 | 分别执行相关的来源检查、许可检查或下节的可拆除验证 |

- 相关用例失败先单独复现。只有存在具体的跨模块影响或现有检查覆盖不足时，才逐步扩大到相关包或套件。无关失败单独记录，不反复重跑整仓。
- **仅在用户明确要求全量检查，或正式执行 `docs/08-milestones.md` 的整阶段验收时，才在本机跑 `pnpm check`。** 日常开发、阶段内的小任务、提交前和回复用户前均不自动跑全量。不要拆成 `check:ci`、`check:gpu` 或无筛选的全仓类型、lint、单测等命令来重复全量检查。

## CI 与发布

- `.github/workflows/ci.yml` 对任意分支的推送、PR 和手动触发运行，在 Windows 上只执行 `pnpm check:ci`：类型、lint、单元、导出（FFmpeg 编码与回读）、素材来源、许可。要渲染画面的检查 `pnpm check:gpu`（引擎测试含内置模板验收、官网、端到端）不在 GitHub 上跑——runner 没有显卡，软件渲染下计时测试反复超预算（`docs/decisions.md` 2026-12-19）——改在有显卡的开发机上跑；`pnpm check` = `check:ci` + `check:gpu`。全量模板压力测试通过 `pnpm test:engine:stress` 手动运行。推送和 PR 是独立事件，存在 PR 时同一次推送可能触发两次运行。
- `pnpm check:removable` 验证移除 `packages/optional` 后项目仍能工作；日常 CI 不重复运行。修改可选模块或其装载方式时，在 GitHub Actions 的 `ci` 工作流手动运行并勾选 `check_removable`。
- `check:ci` 以 GitHub Actions 结果为准；`check:gpu` 由改动者在本机有显卡时跑与改动相关的部分（合并前说明跑了哪些），测试保持后台运行。
- `.github/workflows/release.yml` 在推送 `v*` 标签时构建和自动发布；手动触发只产出构建结果。`.github/workflows/gitcode-mirror.yml` 单向同步代码、标签和已发布 Release，具体见 `docs/gitcode-mirror.md`。

## 必须停下来问人的情况

- 要引入第三方的贴图、音效、字体，而它不在 `docs/09-compliance.md` 9.7 的推荐项里，或者许可信息有任何含糊。
- 要放宽硬性规则里的任何一条，或者发现有两条互相冲突。
- 里程碑里标了“人工确认”的事项（H-M1、H-ART、H-ALY 等）。把要看的东西准备好，说清楚要人判断什么，然后可以继续做不依赖这个确认的部分。
- 需要花钱或需要账号的事：代码签名证书、发布渠道、域名。
- 需要改产品范围：想做 `docs/01-product-architecture.md` 1.2 里“v1 不做”的东西，或者想砍掉“v1 做”的东西。

## 完成的定义

一项工作算完成，需要同时满足：

- 本次改动对应的验收用例和上节选定的检查通过。全量检查仅适用于上节明确的两种情况。
- 不得通过跳过、标成待办或放宽标准来掩盖失败。确实无法完成的相关验收，在 `docs/decisions.md` 写明原因并告诉人。按范围未选中的无关测试无需登记。
- 界面上新增的文字两种语言都有。
- 新增的素材已登记来源，新增的依赖许可合规。
- 汇报时如实说明哪些验证过、哪些没验证。没在真实剪辑软件里看过的导出结果，不能说成“已验证”。

## 代码约定

- TypeScript 严格模式，不用 `any`。进程之间、线程之间、文件读写的边界都用 zod 校验。
- 标识符用英文，注释和文档用中文。
- 提交信息用 Conventional Commits 的格式，描述用中文。一个提交只做一件事。
- 命令见 `docs/01-product-architecture.md` 1.10。
