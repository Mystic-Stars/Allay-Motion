# 在单台 Linux 主机运行签发接口

本服务把 Node 24 的 HTTP 和 SQLite 接到已有的 Worker 与同一个台账。官网、桌面端和维护工具继续使用原有域名、路径和签名协议。每个环境运行一个进程，用本地持久磁盘。不同环境的密钥、数据库、端口、服务单元和域名各自独立。

## 构建和本机演练

在仓库根目录执行以下命令。构建只需要已有开发依赖。产物 `apps/activation/server/dist/server.mjs` 可独立运行，包含 Zod 和许可文本、桌面端公开信任表。轮换公钥后要重新构建。

```powershell
corepack pnpm exec tsc -p apps/activation/server/tsconfig.json --noEmit
corepack pnpm exec vitest run tests/unit/T-SUP-13.server.test.ts
corepack pnpm exec tsx apps/activation/server/build.ts
```

本机联调用下面的 PowerShell 示例。仅在第一次创建 **local** 环境时执行 `init`。已有环境沿用原密钥。用第二个终端运行 `corepack pnpm exec tsx scripts/supporters.ts local smoke` 可检查跨域、签发及并发名额，此命令会建立并暂停一份测试资格。

```powershell
corepack pnpm exec tsx scripts/supporters.ts local init
$env:ACTIVATION_STAGE = 'local'
$env:ACTIVATION_SECRETS = Join-Path $HOME '.allay-supporters/local/worker-secrets.json'
$env:ACTIVATION_DB = Join-Path $HOME '.allay-supporters/local/ledger.sqlite'
node apps/activation/server/dist/server.mjs --init-db   # 仅创建新库时
node apps/activation/server/dist/server.mjs
```

| 环境变量 | 约束 |
| --- | --- |
| `ACTIVATION_STAGE` | 必填，`production` 和 `staging` 分别采用[固定的正式和测试来源](../../desktop/src/shared/supporter-links.ts)，`local` 固定为 `http://127.0.0.1:8787`。请求中的 Host、协议和转发头不能改变签名来源 |
| `ACTIVATION_PORT` | 可选，默认 8787。只监听 `127.0.0.1`。改端口不改变签名来源 |
| `ACTIVATION_DB` | 本机 SQLite 文件的绝对路径。父目录须存在，仅服务用户可写。程序需在同目录创建 WAL 文件 |
| `ACTIVATION_SECRETS` | 原环境 `worker-secrets.json` 的绝对路径，仅含签发私钥、签发 ID 和管理公钥。Linux 文件权限 0400 或 0600。Windows 请限制用户目录的 ACL |

正式环境启动时从私钥派生公钥并核对桌面端内置的 `prod-` 信任表，测试和本机环境只接受独立的 `dev-` 密钥。启动时检查数据库的环境、必需表、SQLite 快速检查和外键。普通启动不会自动建库，`--init-db` 拒绝覆盖任何现有文件。

## 主机准备

先在测试环境演练。以下 Debian 13 示例使用正式配置中的路径。演练时将环境、服务名、端口、目录、证书和主机名换成测试值。若在同一台机器运行两份 nginx 配置，限流区也要分别命名。先确认主机上的 `/usr/bin/node` 是 Node 24，并且 systemd 支持 `LoadCredential` 和 `%d`。

1. 使用专门的无登录用户和组 `allay-activation`。将 [服务模板](allay-activation.service) 安装到 `/etc/systemd/system/`，将 `server.mjs` 放在 `/opt/allay-activation/`。这些文件都归 root 所有，服务用户只读。
2. 通过已有的加密运维通道，把该环境原有的 `worker-secrets.json` 放到 `/etc/allay-activation/`，目录归 root 所有、权限 0700，文件归 root 所有、权限 0600。由 systemd 注入只读副本。**管理私钥 admin.pem 始终保留在维护者本机。** 不上传整个维护目录、库存明文或批次文件，不把密钥内容放在命令参数、日志或环境变量中。
3. 在主机检查配置，再用服务身份一次性初始化空库。下面的初始化命令只适用于全新路径。旧库升级直接启动服务。数据库丢失或校验失败时先调查和恢复，避免误建空库。

```sh
sudo systemd-analyze verify /etc/systemd/system/allay-activation.service
sudo systemctl daemon-reload
sudo systemd-run --unit=allay-activation-init --wait --collect \
  -p User=allay-activation -p Group=allay-activation -p UMask=0077 -p LimitCORE=0 \
  -p StateDirectory=allay-activation -p StateDirectoryMode=0700 \
  -p RuntimeDirectory=allay-init -p RuntimeDirectoryMode=0700 \
  -p LoadCredential=worker-secrets.json:/etc/allay-activation/worker-secrets.json \
  -E ACTIVATION_STAGE=production -E ACTIVATION_DB=/var/lib/allay-activation/ledger.sqlite \
  /bin/sh -ec 'export ACTIVATION_SECRETS="$RUNTIME_DIRECTORY/worker-secrets.json"
    install -m 0400 "$CREDENTIALS_DIRECTORY/worker-secrets.json" "$ACTIVATION_SECRETS"
    exec /usr/bin/node /opt/allay-activation/server.mjs --init-db'
sudo systemctl enable --now allay-activation.service
curl -fsS http://127.0.0.1:8787/healthz
```

健康检查只回答 `{"status":"ok"}`，反映服务可读数据库。它无法判断迁移是否完整。SIGTERM 或 SIGINT 会停止接受新请求，给当前连接 10 秒排空，再关闭 SQLite。维护前使用 `systemctl stop allay-activation.service`。运行中直接复制单个 SQLite 文件可能遗漏 WAL 中的提交，备份使用签名管理接口，快照加密保管。

## HTTPS 和访问边界

把 [nginx 模板](nginx.conf) 作为独立站点放到 OpenResty 的 `/www/server/openresty/nginx/conf/sites-enabled/`。确认该目录被 `http` 作用域引入，站点名无冲突。按 Certbot 实际签发目录核对证书链、私钥和续期方式，保留原有的证书验证路径。核对上游端口和 OpenResty 实际使用的二进制及配置前缀后执行配置检查，例如 `sudo /www/server/openresty/nginx/sbin/nginx -t`。只将准备好的签发子域名接到此服务。官网、根域名和其它主机保持原配置。完成下节迁移核对前保持新入口不接收公网写入。

- 预期拓扑为客户端直连同机 nginx，再转到回环端口。安全组不开放 8787。使用可信主机，避免其他用户进程直接访问回环端口。nginx 用实际对端地址覆盖 `X-Real-IP`，不透传访客的 Cookie、`CF-Connecting-IP` 或 `X-Forwarded-For`。若前面另有代理，先核对可信上游地址范围及实际取址，防止多人共享一个限额或客户端伪造来源。
- 仅转发 `/api/activate`、`/api/community` 和 `/api/manage`，CORS 由 Worker 处理。取码和社区正文上限各 2048 字节，签名管理正文上限 4 MiB，分块传输同样检查长度。禁用缓存、请求和响应落盘缓冲及访问日志，不开启请求正文调试。
- Node 进程对 IP 与资格摘要分别按 60 秒 30 次限流，最多保留 2 万个活跃计数，满载时拒绝新键。进程重启重置计数。nginx 另有连接和请求速率限制。多进程会拆分限额。

### 正式环境的网关模式

正式环境保留外部域名的 [Worker 网关](../src/gateway.ts)，只让网关通过独立 HTTPS 主机访问源站。部署主机、登录信息和凭据留在私有运维配置中。使用专用 Node 24 二进制时，把单元和初始化命令里的 `/usr/bin/node` 一并替换。首次安装后续升级只需验证、替换构建物并重启服务，**不执行初始化或恢复**。

1. 在仓库外的生产目录保管 `gateway.json`，包含 `UPSTREAM_ORIGIN`（完整 HTTPS 来源，不带末尾斜杠）与 `UPSTREAM_TOKEN`（独立的 32 字节安全随机数，小写十六进制）。禁止把管理员私钥、资格码、设备码和签发密钥放入网关配置。
2. 把 nginx 模板中的主机名和证书路径替换为源站域名。保留 80 端口的 ACME 验证路径，其他请求返回 404。HTTPS 站点在任何代理前通过 root 专属配置文件校验 `$http_x_activation_token` 与独立令牌相符，缺失或不符返回 403。只有通过验证后才把 `X-Real-IP` 设置成 `$http_x_activation_ip`。严禁把带令牌的实际配置或 `nginx -T` 输出上传。执行 `nginx -t` 后重载。直接访问源站必须返回 403。
3. 迁移核对完成后，使用 `wrangler deploy --config apps/activation/wrangler.production.jsonc --secrets-file "$HOME/.allay-supporters/production/gateway.json" --keep-vars`。只允许三个固定路径，原管理签名绑定的来源不变。网关没有自动降级到旧台账的逻辑。不可把旧的业务 Worker 重新部署到正在使用的网关。

## 迁移、验收与回退

维护机可使用 `ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:18787:127.0.0.1:8787 <已核实的主机别名>` 建立隧道。只在维护机上运行 `corepack pnpm exec tsx scripts/supporter-migrate.ts <环境> <操作> 18787`，其中环境为 `local`、`staging` 或 `production`。先核实本地端口确实由本次隧道占用，避免把快照发给其他进程。

1. 依照[维护与迁移说明](../../../docs/supporters.md)先验证原服务具备冻结和完整快照能力，再安排停写。确认新旧服务使用同一环境的签发与管理密钥，系统时钟已同步，目标库为空。先在独立测试环境走完整流程，使用 `rehearse` 演练。
2. `rehearse` 不冻结原库，只向演练空库恢复只读快照。正式执行 `transfer` 会先冻结源台账，再取得最终快照。旧版缺少认领、防重放、公开资料或申请数据的历史快照不适合作为无损迁移依据。恢复命令含签名信封的正文必须在 4 MiB 内。超限时保留原服务并暂停切换，禁止截断或跳过记录。
3. 使用 `transfer` 通过隧道迁移，管理请求仍按对应环境的固定公开来源签名。只有目标为空才恢复。保持目标冻结，用 `verify` 再次核对。逐项检查资格及启停状态、绑定、帧号、公开资料、申请、仍有效的认领与防重放记录和审计事件。允许恢复事件、新管理请求及自然过期的差异。只看总数不足以证明恢复完整。
4. 核对通过后再启用 HTTPS 配置并切换独立接口域名，保持旧台账冻结。确认域名解析、证书、官网跨域预检、页面及签名管理请求均指向新服务，再仅解冻新库。通过专用测试资格检查签发、离线验签、补发和并发上限。不要使用待交付的库存码做测试。
5. 若新库尚未接受业务写入，先隔离新库，恢复旧路由并只解冻旧库。若新库已有写入，先冻结并导出增量后的完整快照，在独立空库恢复、核对后再切回。严禁直接解冻旧快照让两处同时受理请求。
