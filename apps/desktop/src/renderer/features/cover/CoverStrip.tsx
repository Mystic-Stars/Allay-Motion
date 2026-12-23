// 封面的选帧条（docs/cover-maker.md 2）：封面是一张图，时间轴默认收成这一条，只管看哪一刻、把哪一刻当封面；点“展开时间轴”换回完整的时间轴。
import { Button } from '@allay/ui/components/button';
import { Slider } from '@allay/ui/components/slider';
import { ICON } from '@allay/ui/lib/icons';
import { CaretDown, CaretUp } from '@phosphor-icons/react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { create } from 'zustand';
import { COVER_DURATION, snapCoverTime } from '../../../shared/animation/cover';
import { docDuration } from '../../../shared/animation/resolve';
import type { AnimationDoc } from '../../../shared/animation/schema';
import { trigger } from '../../app/registry';
import { useProjectStore } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { formatTimecode, usePlayback } from '../transport/TransportBar';
import { useCoverActive } from './commands';

export const COVER_STRIP_H = 44;

/** 用户手动展开、收起的选择，只对那一个工程有效（epoch） */
const useChoice = create<{ epoch: number; open: boolean }>(() => ({ epoch: -1, open: false }));

const setOpen = (open: boolean) => useChoice.setState({ epoch: useProjectStore.getState().epoch, open });

/** 封面里有东西会动（从动画截取的，或打过关键帧的）：要靠时间轴挑帧 */
export function coverMoves(doc: AnimationDoc): boolean {
  if (docDuration(doc) !== COVER_DURATION) return true;
  return doc.layers.some((l) => Object.values(l.props).some((v) => typeof v === 'object' && v !== null && 'keys' in v));
}

/** 该不该显示完整的时间轴：不是封面时总是；封面在打开时看里面动不动，之后听用户的 */
export function useCoverTimeline(): boolean {
  const cover = useCoverActive();
  const epoch = useProjectStore((s) => s.epoch);
  const choice = useChoice();
  const moves = useMemo(() => {
    const doc = useProjectStore.getState().template?.animation?.doc;
    return !!doc && coverMoves(doc);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 只在换工程时判断一次，编辑途中不自己开合
  }, [epoch, cover]);
  return !cover || (choice.epoch === epoch ? choice.open : moves);
}

export function CoverStrip() {
  const { t } = useTranslation();
  const time = useTransportStore((s) => s.time);
  const fps = useProjectStore((s) => s.output.fps);
  const doc = useProjectStore((s) => s.template?.animation?.doc);
  usePlayback();
  if (!doc) return null;
  const duration = docDuration(doc);
  const picked = doc.cover?.t === snapCoverTime(time, fps, duration);
  return (
    <section aria-label={t('cover.strip.region')} className="flex h-full items-center gap-3 rounded-xl bg-surface-1 pr-2 pl-3.5" data-testid="cover-strip">
      <span className="num shrink-0 text-sm text-fg-muted" data-testid="cover-strip-time">
        {formatTimecode(time, fps)}
      </span>
      <Slider
        className="min-w-0 flex-1"
        thumbLabel={t('transport.scrub')}
        min={0}
        max={duration}
        step={1 / fps}
        value={time}
        onValueChange={(v) => {
          useTransportStore.getState().setPlaying(false);
          useTransportStore.getState().setTime(v);
        }}
      />
      <Button variant="ghost" size="sm" className="shrink-0" disabled={picked} data-testid="cover-strip-pick" onClick={() => trigger('coverSetTime')}>
        {t(picked ? 'cover.strip.picked' : 'cover.strip.pick')}
      </Button>
      <Button variant="ghost" size="sm" className="shrink-0" aria-expanded={false} data-testid="cover-timeline-open" onClick={() => setOpen(true)}>
        <CaretUp size={ICON.sm} />
        {t('cover.strip.expand')}
      </Button>
    </section>
  );
}

/** 完整时间轴标题行最右边的“收起”；不是封面时没有 */
export function CoverCollapseButton() {
  const { t } = useTranslation();
  if (!useCoverActive()) return null;
  return (
    <Button variant="ghost" size="icon" aria-label={t('cover.strip.collapse')} title={t('cover.strip.collapse')} data-testid="cover-timeline-close" onClick={() => setOpen(false)}>
      <CaretDown size={ICON.md} />
    </Button>
  );
}
