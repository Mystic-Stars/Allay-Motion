import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { appEnv, DESKTOP_DIR, ELECTRON_PATH, makeUserDataDir, removeUserDataDir, seedSettings } from './helpers';

test('T-E2E-ORPHAN 测试进程被强行结束后，它拉起的应用自己退出', async () => {
  const dir = makeUserDataDir();
  seedSettings(dir);
  // 顶替测试进程的角色：应用只认这个进程号
  const owner = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true });
  await once(owner, 'spawn');
  const app = spawn(ELECTRON_PATH, [DESKTOP_DIR], { cwd: DESKTOP_DIR, env: appEnv(dir, { ALLAY_E2E_OWNER_PID: String(owner.pid) }), stdio: 'ignore', windowsHide: true });
  try {
    const log = join(dir, 'logs/main.log');
    await expect.poll(() => existsSync(log) && readFileSync(log, 'utf8').includes('renderer-ready'), { timeout: 40_000 }).toBe(true);
    expect(app.exitCode).toBeNull();
    owner.kill();
    await expect.poll(() => app.exitCode, { timeout: 15_000 }).toBe(0);
    expect(readFileSync(log, 'utf8')).toContain('test process is gone');
  } finally {
    owner.kill();
    app.kill();
    removeUserDataDir(dir);
  }
});
