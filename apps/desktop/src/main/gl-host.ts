// 光影用的独立 OpenGL 进程：第一次用到才开，闲置一分钟后关掉。每个引擎 Worker 一条单独的端口。
import { join } from 'node:path';
import { MessageChannelMain, utilityProcess, type MessagePortMain, type UtilityProcess } from 'electron';
import type { HostPack } from '@allay/template-sdk';
import { z } from 'zod';
import type { Logger } from './logger';

const messageSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('ready'), renderer: z.string().max(1024) }),
  z.strictObject({ type: z.literal('unavailable'), reason: z.string().max(1024) }),
  z.strictObject({ type: z.literal('serving'), id: z.int() }),
  z.strictObject({ type: z.literal('idle') }),
]);
const START_TIMEOUT_MS = 30_000;
const IDLE_MS = 60_000;

export class GlHost {
  private host?: Promise<UtilityProcess>;
  private child?: UtilityProcess;
  private seq = 0;
  /** 等进程接下端口的调用 */
  private readonly waiting = new Map<number, (error?: Error) => void>();
  private idle?: ReturnType<typeof setTimeout>;
  constructor(private readonly log: Logger) {}

  /** 交给引擎的端口，和 pack 绑定：引擎那一头换不了包。开不了时抛错，message 说明原因 */
  async connect(pack: HostPack): Promise<MessagePortMain> {
    if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('OpenGL 4.6 rendering needs 64-bit Windows');
    clearTimeout(this.idle);
    const child = await (this.host ??= this.start());
    clearTimeout(this.idle);
    const { port1, port2 } = new MessageChannelMain();
    const id = ++this.seq;
    await new Promise<void>((resolve, reject) => {
      // 卡死的进程（着色器死循环等）不会应答：结束它，下次另开一个
      const timer = setTimeout(() => {
        if (this.child === child) this.stop();
        done(new Error('the OpenGL process is not responding'));
      }, START_TIMEOUT_MS);
      const done = (error?: Error) => {
        clearTimeout(timer);
        this.waiting.delete(id);
        if (error) reject(error); else resolve();
      };
      this.waiting.set(id, done);
      child.postMessage({ id, pack }, [port1]);
    });
    return port2;
  }
  private start(): Promise<UtilityProcess> {
    return new Promise((resolve, reject) => {
      const child = utilityProcess.fork(join(__dirname, 'gl-host.cjs'), [], { serviceName: 'shader-renderer', stdio: 'ignore' });
      this.child = child;
      const fail = (reason: string) => {
        clearTimeout(timer);
        if (this.child === child) this.child = this.host = undefined;
        child.kill();
        reject(new Error(reason));
      };
      const timer = setTimeout(() => fail('the OpenGL process did not start in time'), START_TIMEOUT_MS);
      child.on('message', (raw: unknown) => {
        const message = messageSchema.safeParse(raw).data;
        if (message?.type === 'ready') {
          clearTimeout(timer);
          this.log.info('gl-host', 'ready', { renderer: message.renderer });
          resolve(child);
        } else if (message?.type === 'unavailable') {
          this.log.warn('gl-host', 'unavailable', { reason: message.reason });
          fail(message.reason);
        } else if (message?.type === 'serving') {
          this.waiting.get(message.id)?.();
        } else if (message?.type === 'idle') {
          clearTimeout(this.idle);
          this.idle = setTimeout(() => { if (this.child === child) this.stop(); }, IDLE_MS);
        }
      });
      child.once('exit', (code) => {
        this.log.info('gl-host', 'exited', { code });
        fail('the OpenGL process exited');
        for (const done of [...this.waiting.values()]) done(new Error('the OpenGL process exited'));
      });
    });
  }
  stop(): void {
    clearTimeout(this.idle);
    const { child } = this;
    this.child = this.host = undefined;
    child?.kill();
  }
}
