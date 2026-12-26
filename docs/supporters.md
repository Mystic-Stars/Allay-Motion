# 赞助者功能与上线操作

## 入口和依赖

- 唯一面向用户的取码页面在 [官网 /activate/](https://allay.mysticstars.cn/activate/)，源文件为 [页面](../apps/website/src/site/activate/main.tsx)。与主页共用导航、页脚、主题、语言、头像、图标和同一套 Vite 构建。官网继续由原 EdgeOne 项目发布。
- 正式域名 `allay-activate.mysticstars.cn` 由 [Cloudflare 网关](../apps/activation/src/gateway.ts)转发至 HTTPS 源站。[独立服务](../apps/activation/server/README.md)使用 Node 24 和单一 SQLite 台账，承载签发、公开鸣谢、资料和管理请求。历史 Durable Object 保持停写。测试域名为 `allay-activate-test.mysticstars.cn`，仍使用独立 Worker 和测试密钥。不要把官网或根域名交给 Worker。
- 首页在用户展开鸣谢墙时只向 `/api/community` 请求公开数据。激活页只在用户提交时发送相应表单，管理接口拒绝浏览器跨域请求。开发模式通过 Vite 仅把 `/api/activate` 和 `/api/community` 转到本机 8787。试玩仿真器的 CSP 不变。
- 桌面端在「设置 → 关于」生成设备码、复制网址、验证激活码、移除本机记录。身份生效后「设置 → 外观」可以切换顶栏标识和图标。官网试玩版隐藏真实激活界面。桌面应用不访问取码服务，工程、模板、引擎和导出不读取身份。
- [个人中心](https://allay.mysticstars.cn/activate/#profile)使用本人持有的永久资格码查看身份、下载 PNG 身份卡、选择公开昵称或匿名。只有赞助资格能认领一个 1–999999 的整数帧号，确认后永久占用。前 60 帧为[第一秒](https://allay.mysticstars.cn/activate/#credits)。匿名和暂停的记录保留帧号，隐藏昵称和创作者标记。退出或重新加载后需重新输入资格码。
- [创作者申请](https://allay.mysticstars.cn/activate/#creator)支持已有资格和无资格两条路径。无资格者先在浏览器生成并保存私人回执。审核通过后回执就是永久资格码。已有资格者使用原码，保留帧号及绑定。审核员要从主页简介核验申请 ID、粉丝量、视频归属及内容，不能让申请人公开回执。驳回后从上次提交起满 24 小时可重提。
- 角色或帧号有变动时，用原资格码和原设备码重新取码，在桌面「设置 → 关于」刷新。该操作不占用新名额。应用离线显示已签名的身份，不读取线上昵称。

### 桌面个性化

激活后到「设置 → 外观 → Pro 个性化」。顶栏可选择 Pro、已验证的身份或对应的帧号。图标和界面配色只影响本机。启动画面可选经典、日出或星夜。开启个人问候后可输入本机昵称及问候语，例如「欢迎回来，{name} · #{frame}」。没有帧号时对应位置留空，有多份资格时使用最小帧号。留空使用自动问候。移除全部资格后不再应用这些个性化设置。

### macOS 0.7.0 切换图标后无法启动

新版本保留顶栏选择，macOS 不再调用系统原生图标更新。如果暂时还在用 0.7.0，先完全退出应用，在终端执行以下两行。操作会备份设置并仅恢复默认图标。不要删除 `supporter-device.json` 和 `supporters.json`。

```sh
f="$HOME/Library/Application Support/AllayMotion/settings.json"
cp -p "$f" "$f.backup-$(date +%s)" && /usr/bin/sed -i '' -E 's/"supporterIcon"[[:space:]]*:[[:space:]]*"(amber|aurora)"/"supporterIcon": "default"/g' "$f"
```

## 三种码和设备身份

| 格式 | 作用 |
| --- | --- |
| `AM-K1.<随机值>` | 32 字节安全随机量。本人保存，在网页使用。持码人能占用剩余名额，不能公开。云端只保存完整资格码的 SHA-256 摘要 |
| `AM-D1.<设备摘要>.<校验段>` | 桌面主进程按本机安装身份生成。校验段仅用于发现抄录错误 |
| `AM-A1.<kid>.<载荷>.<签名>` | 云端用 Ed25519 对前三段及中间点号的 ASCII 原文签名。载荷为 UTF-8 JSON，二进制段用无填充 Base64URL 编码 |

设备摘要为 UTF-8 前缀 `allay-motion/device/v1`、一个零字节和原始 32 字节种子依次拼接后的 SHA-256。校验段取前两段连同点号的 SHA-256 前四字节。[设备模块](../apps/desktop/src/main/supporters/device.ts)仅在主动申请时生成种子，使用 Electron 异步 `safeStorage` 保护后原子存入 `userData/supporter-device.json`，首次写入读回验证。无需采集硬件序列号。普通升级保留设备身份，切换系统用户、重装系统或清空数据可能需换绑。

[本地存储](../apps/desktop/src/main/supporters/store.ts)按资格 ID 管理 `userData/supporters.json`，最多留存 8 份不同资格。同一资格更新帧号时覆盖旧凭证。启动重新验签，主窗口只获得角色、资格 ID 和可选帧号。文件损坏时保留原文件，用户确认后才归档重建。临时无法解密时提示重试。移除本机激活不释放名额。**每份资格最多 5 条当前登记。** 替换登记或退款后无法即时撤销旧机器持有的永久离线凭证。

网页另可申请 `AM-C1.` 开头的短期认领码，有效期 48 小时，新码替换旧码。它只用于把赞助记录和帧号对应起来，不能用于激活或换绑。

### 取码后的备份与恢复

- 生成激活码后，可主动下载私人 TXT，内含资格码、该次设备码、激活码和可选的短期认领码。创作者也可单独下载申请回执。文件是明文，只在私人设备上下载，勿转发或发给客服。
- 在「激活 Pro」「个人中心」或「创作者申请」选择「从备份导入」，页面只在本机提取资格码，既不上传原文件也不自动提交。更换电脑后应从新电脑复制设备码。相同设备补发不占新名额。
- 没有备份时，先从爱发电、原赠送消息或申请回执找回资格码。原资格码无法从服务器摘要还原，确实遗失时请维护者核实原渠道记录后重置。不要单凭设备尾号、截图或公开帧号重新交付。
- 在本页切换功能时保留刚生成的激活结果，退出并清除、重新加载或离开页面后不保留。提交中或尚未请求下载备份时，浏览器可能在离开页面前弹出提醒。下载按钮只表示已请求下载，请自行核对文件。

## 维护者工具

Windows 双击 [start-production.cmd](../scripts/supporter-console/start-production.cmd) 打开本机管理台。终端运行 `corepack pnpm exec tsx scripts/supporter-console/server.ts production` 效果相同。管理台仅在维护机的随机回环端口可用。浏览器通过带临时令牌的本地链接打开，令牌从地址栏移除。用页面内「刷新台账」更新数据，按 Ctrl+C 结束服务。切勿转发临时链接。

| 页面 | 操作 |
|---|---|
| 资格与设备 | 按资格 ID、绑定、帧号或昵称筛选，按资格码查找、换绑、追加创作者、重置、暂停和恢复。退款仍需在收款平台操作 |
| 批次与交付 | 选择角色和数量生成批次。确认登记成功后，只把该批 TXT 导入平台一次。已绑定数不等于已销售数 |
| 创作者审核 | 检查申请 ID、主页和视频，批准或写明驳回原因。不要索取平台密码 |
| 审计与认领 | 查看事件，处理旧版人工认领、导出私有备份。请在独立加密介质上保管备份 |

在仓库根目录使用 Node 24、pnpm 12.18 和支持 `--secrets-file` 的 Wrangler 4。脚本使用 `local`、`staging`、`production` 三套独立配置。下文用 PowerShell 举例。示例参数需替换成实际 ID 或路径。

```powershell
pnpm exec tsx scripts/supporters.ts staging init
$secrets = Join-Path $HOME '.allay-supporters/staging/worker-secrets.json'
wrangler deploy --config apps/activation/wrangler.jsonc --dry-run
# 仅在确认账号、测试域名和费用后执行下一行
wrangler deploy --config apps/activation/wrangler.jsonc --secrets-file $secrets
pnpm exec tsx scripts/supporters.ts staging smoke
```

`init` 在当前用户主目录的 `.allay-supporters/<环境>/` 生成文件，拒绝覆盖已有文件。请限制目录权限并做加密备份。连续部署同一环境时使用原密钥，不要重新生成。

| 文件 | 用途 |
| --- | --- |
| `admin.pem` | 本地管理签名私钥。永不上传、不粘贴到聊天或浏览器 |
| `worker-secrets.json` | 签发私钥、签发标识和管理公钥。正式环境只交给独立服务，测试环境交给对应 Worker |
| `gateway.json` | 正式 HTTPS 源站地址和独立的随机网关凭证。只用于配置网关及源站反代 |
| `issuer-public.json` | 桌面验证公钥。正式环境用 `trust` 合并，旧公钥保留 |
| `batch-*.json`、`batch-*.txt` | 私有批次台账和待交付的明文资格码。只把要销售的一批 TXT 导入指定平台 |
| `backup-*.json` | 线上台账快照，不含私钥与资格码明文。单独加密保管 |

正式部署按[服务维护说明](../apps/activation/server/README.md)操作。正式网关配置为 `apps/activation/wrangler.production.jsonc`，不要把它切回旧的独立台账入口。两套配置都不开放 workers.dev 和预览地址。每次 `smoke` 会创建一份测试礼物，验证官网预检、实际签名和并发名额后自动暂停，保留审计记录。

**正式桌面版必须执行 `pnpm exec tsx scripts/supporters.ts production trust` 后重新构建。** 仅将公开的 [release-keys.json](../apps/desktop/src/main/supporters/release-keys.json) 随源码提交。客户端只认内置的 `prod-` 公钥。不得让正式版接受临时测试公钥。轮换时先发布含新旧公钥的桌面版本，再切签发端。旧版本不会在线同步信任表。

### 建码与售后

以下各行均接在 `pnpm exec tsx scripts/supporters.ts production` 后使用。管理请求由本地 Ed25519 管理私钥签名，绑定接口来源、路径和请求体，服务端校验 2 分钟时差和一次性请求 ID。管理私钥与签发私钥分离。

| 参数 | 效果 |
| --- | --- |
| `issue supporter 20` | 生成 20 份赞助资格，单批 1–100 份。先保存私有 JSON，再登记摘要，成功才生成每行一码的 TXT |
| `retry batch-…` | 用原批次重试，避免网络中断后重复发放。若 TXT 已存在先核对，禁止再次导入同批库存 |
| `issue creator 1` / `issue gift 3` | 合作创作者和赠送给粉丝的独立资格，分别有自己的 5 个名额 |
| `list <grantId>` | 查看身份、帧号、绑定 ID、设备摘要尾号和状态，不返回设备种子 |
| `creator <grantId>` | 给已有资格追加创作者角色，不改变绑定。用户用原设备码重新领取更新身份 |
| `replace <grantId> <旧bindingId> <新设备码>` | 核实持有人、让其明确选择旧名额后，原子替换。之后用户自行到官网重新获取本机激活码 |
| `pause <grantId>` / `resume <grantId>` | 停止或恢复后续发码。适用于退款核对或泄露调查 |
| `reset <grantId>` | 重置永久资格码，保留原设备绑定。仅在确认成功后交付新 TXT |
| `claim <认领码文件路径> 27` | 文件只含认领码。核销并登记第 27 帧。用户需同机重新取码，免费刷新原凭证 |
| `backup` / `restore <快照文件路径>` | 导出，或在空台账内按事务恢复。包括资料、申请、有效认领码摘要及防重放标记。恢复上限 4 MiB |
| `freeze` / `thaw` | 迁移时暂停或恢复写入。切换后只允许一处写入 |

### 公开展示与平台

- 爱发电一笔符合条件的 ¥50 早鸟订单自动发一份永久资格码。导入库存前实测是否能匹配订单和码。累计补差、重复订单、退款、找回和批次归属仍需人工核对。订单号、昵称和设备尾号都不能单独作为身份凭据。
- 创作者申请按 B 站 1 万或抖音 2.5 万粉丝和一期相关视频核实。用现有资格追加 Creator 或单独发放。礼物码私信给获赠者，一份只交给一个人。
- 官网构建变量 `ALLAY_SPONSOR_URL` 可配置真实爱发电主页或商品地址，只接受允许的 HTTPS 路径。未配置时隐藏付费入口，领取页仍可用。
- 鸣谢墙从服务实时读取帧号、公开昵称和公开创作者标记。不再将署名编入站点静态文件。用户撤回署名后重新读取即可生效。维护者也可通过管理台隐藏署名。

## 定向验证

```powershell
pnpm exec vitest run tests/unit/T-SUP tests/unit/ipc.test.ts tests/unit/settings.test.ts tests/unit/T-UX-1.settings.test.ts
pnpm exec tsc -p apps/activation/tsconfig.json --noEmit
pnpm exec tsc -p apps/desktop/tsconfig.node.json --noEmit
pnpm exec tsc -p apps/desktop/tsconfig.web.json --noEmit
pnpm --filter @allay/website typecheck
pnpm --filter @allay/website build
pnpm exec playwright test --config playwright.website.config.ts tests/website/activation.spec.ts
pnpm --filter @allay/desktop build
pnpm exec playwright test tests/e2e/supporters.spec.ts tests/e2e/ipc.spec.ts
```

仅在缺少最新构建时重新构建。桌面端测试还需已构建的模板包。正常修改按 AGENTS.md 选择相关子集。真实 macOS 钥匙串、覆盖升级、Windows 固定快捷方式、真实订单与公网 DNS / TLS 仍需分别核验，不能从本机模拟测试推断。
