// 关窗口、退出、装更新之前先确认未保存的改动（docs/decisions.md“关窗口不丢工作”）。
//
// 界面随时把“现在关掉会不会丢东西”告诉主进程（window.setUnsaved），没有东西可丢就直接关，不用来回问。
// 有的话请界面弹对话框：界面要先回一声“收到”（ask），用户的选择之后经 window.closeAnswer 交回，等多久都行。
// 收不到回音说明界面卡死或已经崩了，改弹系统对话框，用户可以强制关闭；这时恢复文件留着，下次启动能找回。
import type { Logger } from './logger';

export type CloseVerdict =
  /** 没有东西可丢，或用户已经存好、选了不保存 */
  | 'close'
  /** 界面没有响应，用户选了强制关闭：直接销毁窗口，恢复文件留着 */
  | 'force'
  | 'stay';

export interface CloseGuardOptions {
  /** 请界面弹出确认；界面收到就返回 true，没有回音（超时、窗口没了、对话框弹不出来）返回 false */
  ask(): Promise<boolean>;
  /** 界面没有响应时的系统对话框：true 是强制关闭，false 是继续等 */
  askForce(): Promise<boolean>;
  log: Logger;
  /** 自动化测试里不拦（测试自己随时关应用），只有专门的测试打开 */
  enabled: boolean;
}

export class CloseGuard {
  private unsaved = false;
  private passed: 'close' | 'force' | null = null;
  private crashed = false;
  private waiting: { promise: Promise<CloseVerdict>; settle(v: CloseVerdict): void } | null = null;
  private forcing: Promise<boolean> | null = null;

  constructor(private readonly o: CloseGuardOptions) {}

  setUnsaved(unsaved: boolean): void {
    this.unsaved = unsaved;
  }

  /** 要不要拦（测试里不拦） */
  get enabled(): boolean {
    return this.o.enabled;
  }

  /** 现在关要不要先问 */
  get mustAsk(): boolean {
    return this.o.enabled && this.unsaved && this.passed === null;
  }

  /** 退出时要不要把恢复文件留到下次启动 */
  get keepRecovery(): boolean {
    return this.crashed || this.passed === 'force';
  }

  /** 要关了：需要问就问。已经在问时再点一次关闭，只重新确认界面还活着，不会弹第二个对话框 */
  request(): Promise<CloseVerdict> {
    if (this.passed) return Promise.resolve(this.passed);
    if (!this.mustAsk) return Promise.resolve('close');
    if (!this.waiting) {
      let settle!: (v: CloseVerdict) => void;
      const promise = new Promise<CloseVerdict>((resolve) => (settle = resolve));
      this.waiting = { promise, settle };
    }
    const current = this.waiting;
    void this.o.ask().then(async (alive) => {
      if (alive || this.waiting !== current) return;
      this.o.log.warn('close', 'renderer did not answer the close request');
      const force = await this.confirmForce();
      // 等用户回答系统对话框的时候界面可能缓过来并给出了答案
      if (this.waiting === current) this.settle(force ? 'force' : 'stay');
    });
    return current.promise;
  }

  /** 界面交回用户的选择 */
  answer(close: boolean): void {
    this.settle(close ? 'close' : 'stay');
  }

  /** 问用户要不要强制关闭（同一时刻只有一个对话框） */
  confirmForce(): Promise<boolean> {
    this.forcing ??= this.o.askForce().finally(() => (this.forcing = null));
    return this.forcing;
  }

  /** 已经决定强制关闭 */
  force(): void {
    this.settle('force');
    this.passed = 'force';
  }

  /** 准备退出却没有退成（安装程序没能启动）：之后再关仍然要问 */
  reopen(): void {
    this.passed = null;
  }

  /** 页面重新加载：新页面从头报告 */
  pageLoading(): void {
    this.unsaved = false;
    this.crashed = false;
    this.settle('stay');
  }

  /** 界面进程没了：没有东西可问，也没人回答；没保存的改动只剩恢复文件里那份 */
  rendererGone(): void {
    this.unsaved = false;
    this.crashed = true;
    this.settle('close');
  }

  private settle(v: CloseVerdict): void {
    const w = this.waiting;
    if (!w) return;
    this.waiting = null;
    if (v !== 'stay') this.passed = v;
    w.settle(v);
  }
}
