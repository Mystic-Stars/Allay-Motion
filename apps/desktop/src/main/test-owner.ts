// 测试拉起的应用跟着测试进程退出（docs/decisions.md 2026-12-25）。只在未打包、设了测试开关时用。

/** 那个进程还在不在。没有权限问（EPERM）说明它在 */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

/** 每隔一会儿看一眼 pid，没了就调一次 gone，之后不再看。返回停止函数 */
export function watchOwner(pid: number, gone: () => void, everyMs = 3000): () => void {
  const timer = setInterval(() => {
    if (alive(pid)) return;
    clearInterval(timer);
    gone();
  }, everyMs);
  return () => clearInterval(timer);
}
