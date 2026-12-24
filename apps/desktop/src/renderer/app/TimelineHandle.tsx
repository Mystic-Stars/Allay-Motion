import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { DEFAULT_ANIM_AREAS } from '../../shared/anim-layout';
import { DEFAULT_LAYOUT, TIMELINE_HEIGHT } from '../../shared/settings';
import { setAreas, useAnimArea, useWorkspaceId } from '../features/animation/areas';
import { useUiStore } from '../stores/uiStore';

// 动画时间轴上沿的分隔条（docs/06-ui-design.md 6.3）：往上拖变高，高度记进设置。
// 存的是用户拖到的高度；窗口变矮时只在显示时收小，窗口再变高就回到原来的高度。

/** 顶栏、状态栏和留缝，加上预览至少要留的高度 */
const RESERVED = 340;

const subscribe = (f: () => void) => {
  window.addEventListener('resize', f);
  return () => window.removeEventListener('resize', f);
};
const maxHeight = () => Math.max(TIMELINE_HEIGHT.min, Math.min(TIMELINE_HEIGHT.max, window.innerHeight - RESERVED));
const clamp = (h: number, max: number) => Math.round(Math.min(max, Math.max(TIMELINE_HEIGHT.min, h)));

/** 没拖过的时间轴最多占窗口的四成：小窗口里画面才不会只剩一条 */
const untouchedHeight = () => Math.round(window.innerHeight * 0.4);

export function useTimelineHeight(): number {
  const natural = useSyncExternalStore(subscribe, untouchedHeight);
  const max = useSyncExternalStore(subscribe, maxHeight);
  // “布局”工作区沿用原来的高度，其他工作区各记各的
  const workspace = useWorkspaceId();
  const first = workspace === 'layout';
  const base = useUiStore((s) => s.settings.layout.timeline);
  const own = useAnimArea('timeline');
  return clamp(first ? base : own === DEFAULT_ANIM_AREAS[workspace].timeline ? Math.min(own, natural) : own, max);
}

export function TimelineHandle({ onDragging }: { onDragging(on: boolean): void }) {
  const { t } = useTranslation();
  const height = useTimelineHeight();
  const workspace = useWorkspaceId();
  const first = workspace === 'layout';
  const set = (h: number) => (first ? useUiStore.getState().setTimelineHeight(clamp(h, maxHeight())) : setAreas({ timeline: clamp(h, maxHeight()) }));
  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label={t('layout.timelineHandle')}
      aria-valuemin={TIMELINE_HEIGHT.min}
      aria-valuemax={maxHeight()}
      aria-valuenow={height}
      tabIndex={0}
      title={t('layout.timelineHandleHint')}
      data-testid="handle-timeline"
      className="absolute inset-x-0 -top-gap z-10 h-gap cursor-row-resize touch-none rounded-full transition-colors duration-(--dur-1) hover:bg-control-hi active:bg-primary"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        const el = e.currentTarget;
        const y0 = e.clientY;
        const h0 = height;
        el.focus();
        el.setPointerCapture(e.pointerId);
        onDragging(true);
        const move = (ev: PointerEvent) => set(h0 + y0 - ev.clientY);
        const end = () => {
          el.removeEventListener('pointermove', move);
          onDragging(false);
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('lostpointercapture', end, { once: true });
      }}
      onDoubleClick={() => set(first ? DEFAULT_LAYOUT.timeline : DEFAULT_ANIM_AREAS[workspace].timeline)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 50 : 10;
        const next = { ArrowUp: height + step, ArrowDown: height - step, Home: TIMELINE_HEIGHT.min, End: maxHeight() }[e.key];
        if (next === undefined) return;
        // 方向键在别处是挪播放头
        e.preventDefault();
        e.stopPropagation();
        set(next);
      }}
    />
  );
}
