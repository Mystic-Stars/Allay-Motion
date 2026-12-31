# GitCode 镜像与发行版同步

GitHub 为发布源。[GitCode](https://gitcode.com/Mystic-Stars/Allay-Motion/releases) 保持原生 [Pull 镜像](https://docs.gitcode.com/docs/help/home/org_project/project_manage/project_settings/repository_mirroring/)，它从 GitHub 拉取代码和标签。GitHub Actions 不再推送镜像仓库，避免 `CH.00905403`。从 v0.9.0 这个已核对的正式版开始，由独立 Linux 定时服务追赶新发布，不回填旧版。

## 正常发版

1. 按[发布清单](release-checklist.md)发布 GitHub 正式版。`release.yml` 手动触发只构建。镜像服务只接受已公开、非预发布的 `v主.次.修订` 标签。
2. 上轮结束约 5 分钟后，`allay-release-sync.timer` 再启动一次检查。两端仓库同名标签解引用到相同提交后才继续。标签尚未拉取时等待下一轮，不创建或强推标签。**5 分钟是检查间隔**，总延迟还包括 GitCode 原生镜像等待时间和文件传输时间。
3. 校验 GitHub 的 `SHA256SUMS.txt` 和附件元数据，在 GitCode 建预发布版，依次上传原始清单、Windows x64 EXE、Apple 芯片 DMG 和 Intel DMG。GitHub 保留两个 macOS ZIP。清单不改写，自动更新只读取对应安装包的那一行。
4. 同名文件先比对大小和摘要。相同就跳过，冲突时保留现有文件并报错。失败后下轮补传缺失项。上传后回读四个附件并复核标签、源文件及当前最新版本，再改为正式最新版。服务不运行安装包，不执行发行说明中的内容。
5. [检查 GitCode 发行版](https://github.com/Mystic-Stars/Allay-Motion/actions/workflows/gitcode-mirror.yml) 每天两次只读比对最新版本和四份附件，也可手动运行。刚发版 3 小时内两端版本不同会提示尚在等待，之后仍落后会报错。检查作业无需 GitCode 密钥，不传文件。

若停机期间有多次正式发布，服务按发布时间从已同步的最新版向前补齐。若找不到该起点、两边提交不同、文件校验冲突或检测到版本回退，先核实 GitHub 与 GitCode 的标签、镜像拉取记录和现有附件。不要删除旧版或重新推送发版标签来触发同步。旧版全量手动工具会包含 ZIP，不要与定时服务并行使用。

## 运行与隔离

`scripts/release-mirror/` 包含入口、构建脚本和 systemd 单元。仅限维护者在确认过的主机操作。用现有的 Node 24 和项目锁定的依赖在仓库根目录执行：

```sh
pnpm exec vitest run tests/unit/T-REL-MIRROR.test.ts
node --test tests/sync-gitcode-release.test.mjs tests/pull-github-release-assets.test.mjs
pnpm exec tsx scripts/release-mirror/build.ts
```

- 将构建产物 `dist/mirror.mjs` 与一份已核对的独立 Node 24 可执行文件安装到 `/opt/allay-release-sync/`，分别为 root 所有的 0644、0755。服务器另需 Git 和系统 CA。服务无需检出仓库，也不自动执行远端提交的新代码。脚本变更后需重新构建和部署，正常发版不需要重新部署脚本。
- 令牌保存在 `/etc/allay-release-sync/gitcode.token`，目录与文件均归 root，权限分别为 0700、0600。通过 `LoadCredential` 注入，不写进仓库、命令行参数或日志。服务不读激活配置，不监听端口，不需要修改 Web 服务器或防火墙。
- 使用 systemd 动态用户、独立缓存目录、低调度优先级和 3 小时超时。CPU 最多占用单核的 15%，内存上限 256 MiB。单文件串行，下载上限 1 MiB/s，上传上限 256 KiB/s。磁盘保留至少 5 GiB，不足时任务失败退出。
- 首次安装时将两个同名单元安装到 `/etc/systemd/system/`。用 `systemd-analyze verify` 校验后执行 `systemctl daemon-reload`。先按下节只读检查，再执行 `systemctl enable --now allay-release-sync.timer`。只有修改单元文件时才需要重新加载配置。

## 巡检和暂停

以下命令在服务器的 root 终端执行。最后一条只检查两端标签、版本、说明、清单和附件。若存在待同步项，它会以非零状态退出，不会写入远端。

```sh
systemctl list-timers --all allay-release-sync.timer
journalctl -u allay-release-sync.service -n 30 --no-pager
systemd-run --wait --pipe --collect -p DynamicUser=yes -p ProtectHome=yes -p ProtectSystem=strict \
  -p LoadCredential=gitcode.token:/etc/allay-release-sync/gitcode.token \
  -E CACHE_DIRECTORY=/var/cache/allay-release-sync \
  /opt/allay-release-sync/node /opt/allay-release-sync/mirror.mjs --check
```

需要立即补传时执行 `systemctl start allay-release-sync.service`。暂停后续检查用 `systemctl disable --now allay-release-sync.timer`。如有正在传输的作业也需要停止，只停 `allay-release-sync.service`。已上传且校验通过的文件会保留。

## 替换 GitCode 令牌

在 GitCode 创建可读取仓库和管理该仓库发行版的[访问令牌](https://docs.gitcode.com/docs/help/home/user_center/security_management/user_pat/)。在服务器的交互式 root Bash 中执行下列命令，看到提示再粘贴。新令牌下次运行自动载入。确认有效后撤销旧令牌。

```bash
(
  set -eu
  umask 077
  cd /etc/allay-release-sync
  tmp=$(mktemp .token.XXXXXXXX)
  trap 'rm -f -- "$tmp"' EXIT
  read -rsp 'GitCode token: ' token
  printf '\n'
  test -n "$token"
  printf '%s' "$token" > "$tmp"
  unset token
  mv -T -- "$tmp" gitcode.token
)
```

轮换后可对现有正式版调用[获取上传地址](https://docs.gitcode.com/docs/apis/get-api-v-5-repos-owner-repo-releases-tag-upload-url/)验证权限，无需上传测试附件。不要公开响应中的签名链接或请求头。
