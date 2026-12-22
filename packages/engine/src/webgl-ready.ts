// 等 WebGL2 可用。显卡驱动更新、显卡复位、GPU 进程崩溃之后，Chromium 会重启 GPU 进程；重启的那一小段时间里
// getContext('webgl2') 返回 null，过几百毫秒就恢复（1050 Ti 上实测：失败约 40 ms，约 0.25 秒后可用）。
// 只试一次的话，正好撞上就会把“暂时没有”当成“不支持”（docs/decisions.md 2026-12-22“已知问题清理（一）”）。

/** 每次没取到之后等多久再试（毫秒），一共约 3 秒；要小于 Worker 装载的看门狗时限（10 秒） */
export const WEBGL_RETRY_DELAYS_MS: readonly number[] = [50, 100, 200, 400, 800, 1500];

/** 现在能不能取到 WebGL2。探测用的上下文立即释放，不占浏览器的名额 */
export function probeWebGL2(): boolean {
  try {
    const gl = new OffscreenCanvas(1, 1).getContext('webgl2');
    if (!gl) return false;
    const ok = !gl.isContextLost();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return ok;
  } catch {
    return false;
  }
}

/** 取不到就隔一会儿再试；试完仍取不到为 false */
export async function waitForWebGL2(
  probe: () => boolean = probeWebGL2,
  delays: readonly number[] = WEBGL_RETRY_DELAYS_MS,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<boolean> {
  if (probe()) return true;
  for (const ms of delays) {
    await sleep(ms);
    if (probe()) return true;
  }
  return false;
}
