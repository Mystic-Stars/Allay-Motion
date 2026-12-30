import i18next from 'i18next';
import { currentStamp } from '../../stores/resourceStore';
import { askChoice, confirmReady } from '../project/confirm';

/** 与预检、结果页使用相同的计数，列出前几个声音事件方便回到工程定位。 */
export function missingSoundNotice(events: readonly string[]): string {
  return i18next.t('delivery.check.silent', { count: events.length }) + ' ' + events.slice(0, 5).join(' · ') + (events.length > 5 ? '…' : '');
}

/** 同一次导出同一种缺声只问一次。资源栈变更、新任务、失败重试和恢复队列都要重新核对。 */
export class SoundApproval {
  private readonly accepted: Set<string>;
  private stamp = currentStamp();

  constructor(events: readonly string[] = []) {
    this.accepted = new Set(events);
  }

  /** 预检结束后素材仍可能失联。以实际混音为准，在创建输出任务和任何文件之前再检查一次。 */
  async check(missing: readonly string[], signal: AbortSignal): Promise<'ok' | 'canceled' | 'unavailable'> {
    if (signal.aborted) return 'canceled';
    if (!missing.length) return 'ok';
    if (this.stamp !== currentStamp()) {
      this.stamp = currentStamp();
      this.accepted.clear();
    }
    const pending = [...new Set(missing)].filter((id) => !this.accepted.has(id));
    if (!pending.length) return 'ok';
    if (!confirmReady()) return 'unavailable';
    const t = i18next.t.bind(i18next);
    const answer = await askChoice({
      title: t('delivery.check.soundTitle'),
      body: missingSoundNotice(pending),
      signal,
      choices: [{ id: 'ignore', label: t('delivery.check.ignoreSounds'), variant: 'secondary', testId: 'delivery-ignore-sounds' }],
    });
    if (signal.aborted || answer !== 'ignore' || this.stamp !== currentStamp()) return 'canceled';
    for (const id of pending) this.accepted.add(id);
    return 'ok';
  }
}

// 与 withOrigin 一样只包住注册表同步启动任务的这一段。第一批任务取走后立即清空，
// 不进入命令参数、快照、文件或客户端协议。未启动、校验失败也不会把同意留给下一次调用。
let pendingApproval: SoundApproval | null = null;
export function withReviewedSounds<T>(reviewed: readonly string[], start: () => T): T {
  const previous = pendingApproval;
  pendingApproval = new SoundApproval(reviewed);
  try {
    return start();
  } finally {
    pendingApproval = previous;
  }
}

export function takeSoundApproval(): SoundApproval {
  const approval = pendingApproval;
  pendingApproval = null;
  return approval ?? new SoundApproval();
}
