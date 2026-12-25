// 用户同意运行过的动画脚本（docs/animation-editor.md 15.5）：userData/trusted-scripts.json 里只有内容的 SHA-256。
// 在这台电脑上写的脚本这次运行里直接认；工程存盘（或写恢复文件、转成模板）时才记下来，打字途中的每一版不进文件。
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import type { Logger } from './logger';
import { writeJsonAtomic } from './settings-store';

/** 最多记多少段，超过时忘掉最早的（下次打开再问一次） */
export const MAX_TRUSTED_SCRIPTS = 5000;
const FileSchema = z.object({ formatVersion: z.literal(1), hashes: z.array(z.string().regex(/^[0-9a-f]{64}$/)).max(MAX_TRUSTED_SCRIPTS) });

export class TrustedScripts {
  private readonly file: string;
  /** 这次运行里写的、同意过的 */
  private readonly session = new Set<string>();
  private readonly kept = new Set<string>();
  private loaded: Promise<void> | null = null;
  private queue: Promise<void> = Promise.resolve();

  constructor(
    userDataDir: string,
    private readonly log: Logger,
  ) {
    this.file = join(userDataDir, 'trusted-scripts.json');
  }

  private static hash(code: string): string {
    return createHash('sha256').update(code, 'utf8').digest('hex');
  }

  private load(): Promise<void> {
    this.loaded ??= (async () => {
      try {
        for (const h of FileSchema.parse(JSON.parse(await readFile(this.file, 'utf8'))).hashes) this.kept.add(h);
      } catch (error) {
        // 读不懂就当成都没同意过：再问一次，不放行
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') this.log.warn('scripts', 'trusted scripts unreadable', { error: error instanceof Error ? error.name : 'unknown' });
      }
    })();
    return this.loaded;
  }

  async has(code: string): Promise<boolean> {
    await this.load();
    const h = TrustedScripts.hash(code);
    return this.session.has(h) || this.kept.has(h);
  }

  /** keep：现在就记进文件（用户对着提示点了“运行脚本”） */
  async trust(code: string, keep: boolean): Promise<void> {
    this.session.add(TrustedScripts.hash(code));
    if (keep) await this.keep(code);
  }

  /** 带着这段脚本的东西存盘了：认过的才记下 */
  async keep(code: string | undefined): Promise<void> {
    if (!code) return;
    const h = TrustedScripts.hash(code);
    if (!this.session.has(h)) return;
    await this.load();
    if (this.kept.has(h)) return;
    this.kept.add(h);
    if (this.kept.size > MAX_TRUSTED_SCRIPTS) this.kept.delete(this.kept.values().next().value!);
    this.queue = this.queue.then(() =>
      writeJsonAtomic(this.file, { formatVersion: 1, hashes: [...this.kept] }).catch((error: unknown) => {
        this.log.warn('scripts', 'could not save trusted scripts', { error: error instanceof Error ? error.name : 'unknown' });
      }),
    );
    await this.queue;
  }
}
