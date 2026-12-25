import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { watchOwner } from '../../apps/desktop/src/main/test-owner';
import { readTestSwitches } from '../../apps/desktop/src/main/test-switches';

describe('T-E2E-ORPHAN 测试拉起的应用跟着测试进程退出', () => {
  it('那个进程还在时不动，没了只通知一次', async () => {
    const owner = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true });
    await once(owner, 'spawn');
    const gone = vi.fn();
    const stop = watchOwner(owner.pid!, gone, 20);
    try {
      await new Promise((r) => setTimeout(r, 200));
      expect(gone).not.toHaveBeenCalled();
      owner.kill();
      await once(owner, 'exit');
      await vi.waitFor(() => expect(gone).toHaveBeenCalled(), { timeout: 5000 });
      await new Promise((r) => setTimeout(r, 100));
      expect(gone).toHaveBeenCalledTimes(1);
    } finally {
      stop();
      owner.kill();
    }
  });

  it('打包后忽略这个开关；不是正整数的也不认', () => {
    expect(readTestSwitches(true, { ALLAY_E2E_OWNER_PID: '1234' }).ownerPid).toBeNull();
    expect(readTestSwitches(false, { ALLAY_E2E_OWNER_PID: '1234' }).ownerPid).toBe(1234);
    for (const bad of [undefined, '', '0', '-5', '1.5', 'abc']) expect(readTestSwitches(false, { ALLAY_E2E_OWNER_PID: bad }).ownerPid).toBeNull();
  });
});
