// 时间轴上的每条动作都能独立移动。条内分隔线是循环接缝，末端手柄拉伸速度。
import { cn } from '@allay/ui/lib/utils';
import type { KeyboardEvent, PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { round, SNAP_PX, snapTime, timelineSnapPoints } from '../../../shared/animation/edit';
import { editMotionClip, type MotionRole } from '../../../shared/animation/motion-clips';
import { motionClipEnd } from '../../../shared/animation/motion-math';
import { timeShifts } from '../../../shared/animation/resolve';
import { MAX_ANIMATION_DURATION, type MotionClip } from '../../../shared/animation/schema';
import { trigger } from '../../app/registry';
import { beginGesture, endGesture, useProjectStore, withOrigin } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { editTime, seekEditTime, timelineDoc } from './composition';
import { easeEval } from './easeEval';
import { selectMotion, useMotionSelection } from './motionActions';
import { trackPointer } from './pointer';
import { currentAnimation, replaceDoc } from './source';
import { useAnimationUi } from './uiState';

interface Props {
  layer: MotionRole;
  nameWidth: number;
  rowHeight: number;
  start: number;
  span: number;
  duration: number;
}

export function MotionClipBars({ layer, nameWidth, rowHeight, start, span, duration }: Props) {
  const { t } = useTranslation();
  const selected = useMotionSelection((s) => s.layer === layer.id ? s.id : '');
  const fps = useProjectStore((s) => s.output.fps);
  const focus = (o: MotionClip) => {
    selectMotion(layer.id, o.id, true);
    useTransportStore.getState().setPlaying(false);
    seekEditTime(o.at);
  };
  const nudge = (e: KeyboardEvent, o: MotionClip) => {
    if (layer.locked || !['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'Delete'].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    const step = (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 10 : 1) / fps;
    const at = round(Math.max(0, Math.min(duration, o.at + step)));
    const action = e.key === 'Delete' ? { kind: 'remove' } : e.key === 'ArrowUp' ? { kind: 'raise' } : e.key === 'ArrowDown' ? { kind: 'lower' } : { kind: 'edit', patch: { at } };
    trigger('animEditMotionClip', { layer: layer.id, id: o.id, action });
  };
  const drag = (e: PointerEvent<HTMLButtonElement>, clip: MotionClip, stretch: boolean) => {
    e.stopPropagation();
    if (e.button !== 0 || layer.locked) return;
    const before = currentAnimation();
    if (!before) return;
    const { doc } = before;
    const inside = useAnimationUi.getState().inside;
    const shift = timeShifts(doc, inside).get(layer.id) ?? 0;
    const width = Math.max(1, e.currentTarget.parentElement!.getBoundingClientRect().width);
    const pixels = span / width;
    const x = e.clientX;
    const head = editTime();
    const time = timelineDoc(doc, inside);
    const end = motionClipEnd(clip);
    const points = timelineSnapPoints(time, head, []).filter((v) => v !== clip.at && v !== end);
    let moving = false;
    let current = doc;
    trackPointer(e, {
      move: (ev) => {
        if (!moving && Math.abs(ev.clientX - x) < 3) return;
        if (currentAnimation()?.doc !== current) return;
        if (!moving) {
          moving = true;
          useTransportStore.getState().setPlaying(false);
          selectMotion(layer.id, clip.id);
          beginGesture();
        }
        const dx = (ev.clientX - x) * pixels;
        const raw = (stretch ? end : clip.at) + dx;
        const snap = useAnimationUi.getState().snap && !ev.altKey;
        const nearest = snap ? snapTime(raw, points, pixels * SNAP_PX) : raw;
        const time = snap && nearest === raw ? Math.round(raw * fps) / fps : nearest;
        const at = round(Math.min(duration, shift + MAX_ANIMATION_DURATION, Math.max(0, shift, time)));
        const speed = round(Math.max(0.1, Math.min(10, clip.length * clip.repeat / Math.max(0.001, time - clip.at - clip.hold - clip.fadeOut))));
        const next = editMotionClip(doc, layer.id, clip.id, { kind: 'edit', patch: stretch ? { speed } : { at } }, easeEval);
        if ('error' in next) return;
        if (withOrigin({ labelKey: 'clipsFlow.edit', source: 'command' }, () => replaceDoc(next.doc))) current = currentAnimation()?.doc ?? current;
      },
      up: (ev) => {
        if (moving) {
          if (ev.type === 'pointercancel' && currentAnimation()?.doc === current) replaceDoc(doc);
          endGesture();
        } else if (ev.type === 'pointerup') focus(clip);
      },
    });
  };
  return <>{[...(layer.motionClips ?? [])].reverse().map((o) => {
    const end = motionClipEnd(o);
    const pct = (t: number) => `${((t - start) / span) * 100}%`;
    const width = (n: number) => `${(n / span) * 100}%`;
    const name = t('clipsFlow.bar', { name: o.name, at: round(o.at, 2), end: round(end, 2), repeat: o.repeat, speed: o.speed });
    const chosen = selected === o.id;
    return (
      <div key={o.id} className="flex min-w-0 items-center" style={{ height: rowHeight }} data-testid="motion-lane" data-layer-row={layer.id} onPointerDown={(e) => e.stopPropagation()}>
        <button type="button" className="h-6 shrink-0 truncate rounded-sm pr-2 pl-7 text-left text-xs text-fg-muted hover:text-foreground aria-pressed:text-primary-text" style={{ width: nameWidth }}
          title={name} aria-pressed={chosen} onClick={() => focus(o)} onKeyDown={(e) => nudge(e, o)}>{o.name} · {o.repeat}×</button>
        <div className="relative h-full min-w-0 flex-1 overflow-x-clip">
          <div className="absolute top-1/2 h-px w-full bg-divider" />
          <button type="button" aria-label={name} title={t('clipsFlow.dragHint', { name })} data-testid="motion-bar" data-id={o.id} aria-pressed={chosen} disabled={layer.locked}
            className={cn('absolute top-0 h-6 min-w-1 cursor-grab overflow-hidden rounded-sm bg-control-hi text-left text-xs text-fg-muted hover:text-foreground active:cursor-grabbing aria-pressed:bg-primary-soft aria-pressed:text-primary-text disabled:cursor-default', o.off && 'opacity-50')}
            style={{ left: pct(o.at), width: width(end - o.at) }} onPointerDown={(e) => drag(e, o, false)} onClick={(e) => { if (e.detail === 0) focus(o); }} onKeyDown={(e) => nudge(e, o)}>
            {Array.from({ length: o.repeat - 1 }, (_, i) => <span key={i} aria-hidden="true" className="absolute top-1 bottom-1 w-px bg-fg-faint" style={{ left: `${(100 * (i + 1) * o.length) / o.speed / (end - o.at)}%` }} />)}
            <span className="relative block truncate px-2">{o.name} · {o.speed}×</span>
          </button>
          <button type="button" tabIndex={-1} title={t('clipsFlow.stretch')} aria-label={t('clipsFlow.stretch')} data-testid="motion-stretch" disabled={layer.locked}
            className="absolute top-0 h-6 w-2 -translate-x-1/2 cursor-ew-resize rounded-sm hover:bg-fg-muted disabled:cursor-default" style={{ left: pct(end) }} onPointerDown={(e) => drag(e, o, true)} />
        </div>
      </div>
    );
  })}</>;
}
