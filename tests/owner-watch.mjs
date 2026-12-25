import { app } from 'electron';

// 引擎测试和官网测试的 Electron 主进程用：测试进程（ALLAY_E2E_OWNER_PID，由 Playwright 配置写入）没了就退出。
// Playwright 在 Windows 上经 cmd 拉起 Electron，测试进程被强行结束时只有 cmd 会被带走。应用自己的那一份在 apps/desktop/src/main/test-owner.ts
const pid = Number(process.env.ALLAY_E2E_OWNER_PID);
if (Number.isInteger(pid) && pid > 0)
  setInterval(() => {
    try {
      process.kill(pid, 0);
    } catch (error) {
      if (error.code === 'ESRCH') app.exit(0);
    }
  }, 3000);
