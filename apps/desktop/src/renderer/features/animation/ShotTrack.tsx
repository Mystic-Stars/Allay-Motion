import { Button } from '@allay/ui/components/button';
import { ICON } from '@allay/ui/lib/icons';
import { cn } from '@allay/ui/lib/utils';
import { FilmSlate } from '@phosphor-icons/react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { SNAP_PX, snapTime } from '../../../shared/animation/edit';
import type { ShotBoard } from '../../../shared/animation/schema';
import { cameraName, dropShotCut, moveShotCut, shotIndex, type ShotScene } from '../../../shared/animation/shots';
import { beginGesture, endGesture, useProjectStore } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { CameraTrack } from './CameraTrack';
import { trackPointer } from './pointer';
import { editShots, seekShot, useShotSelection } from './shotTools';
import { setView } from './stageTools';
import { useTimeUnits } from './TimeField';
import { useAnimationUi } from './uiState';

interface Props {
  scene: ShotScene;
  nameWidth: number;
  duration: number;
  fps: number;
  fx(time: number): number;
  span: number;
  targets: number[];
}

/** 切点只在主时间轴上画。机位的运动键继续和场景组自己的时间轴一致。 */
export function SceneCameraTracks({ main, fullDuration, showKeys, ...props }: Props & { main: boolean; fullDuration: number; showKeys: boolean }) {
  const { scene } = props;
  const { camera, id } = useShotSelection(scene, fullDuration);
  const name = scene.shots ? cameraName(scene.shots, id) : scene.name;
  return <>
    {main && scene.shots && <ShotTrack {...props} board={scene.shots} />}
    {showKeys && camera?.motion && <CameraTrack {...props} key={id} cameraId={id} scene={{ id: scene.id, name }} camera={camera} motion={camera.motion} />}
  </>;
}

function ShotTrack({ scene, board, nameWidth, duration, fps, fx, span, targets }: Props & { board: ShotBoard }) {
  const { t } = useTranslation();
  const { format } = useTimeUnits();
  const current = useTransportStore((s) => shotIndex(board, s.time, duration));
  const select = (time: number) => {
    seekShot(time);
    useAnimationUi.getState().selectLayers([scene.id]);
  };
  const nudge = (e: KeyboardEvent, i: number) => {
    if (!['ArrowLeft', 'ArrowRight', 'Delete', 'Backspace', 'Enter', ' '].includes(e.key)) return;
    e.stopPropagation();
    e.preventDefault();
    const time = board.cuts[i]!.t;
    if (e.key === 'Enter' || e.key === ' ') return select(time);
    if (scene.locked) return;
    const value = time + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1) / fps;
    const remove = e.key === 'Delete' || e.key === 'Backspace';
    const next = remove ? dropShotCut(board, i) : moveShotCut(board, i, value, duration, fps);
    if (next !== board && editShots(scene.id, () => next)) select(remove ? time : next.cuts[i]!.t);
  };
  const drag = (e: PointerEvent, i: number) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    const tr = useTransportStore.getState();
    tr.setPlaying(false);
    const time = board.cuts[i]!.t;
    const width = e.currentTarget.parentElement!.getBoundingClientRect().width;
    if (scene.locked || width <= 0) return select(time);
    const epoch = useProjectStore.getState().epoch;
    let dragging = false;
    let at = time;
    const guide = [tr.time, ...targets];
    trackPointer(e, {
      move(ev) {
        const dx = ev.clientX - e.clientX;
        if (epoch !== useProjectStore.getState().epoch || (!dragging && Math.abs(dx) < 3)) return;
        if (!dragging) {
          setView(null);
          beginGesture();
          dragging = true;
        }
        const value = time + dx * span / width;
        const to = useAnimationUi.getState().snap && !ev.altKey ? snapTime(value, guide, SNAP_PX * span / width) : value;
        let moved = at;
        const changed = editShots(scene.id, (b) => {
          if (!b || b.cuts[i]?.t !== at) return b;
          const next = moveShotCut(b, i, to, duration, fps);
          moved = next.cuts[i]!.t;
          return next;
        });
        if (changed) {
          at = moved;
          tr.setTime(at);
        }
      },
      up(ev) {
        if (dragging) endGesture();
        if (ev.type === 'pointerup' && epoch === useProjectStore.getState().epoch) select(at);
      },
    });
  };

  return <div className="flex h-7 items-center" data-testid="anim-shot-track" data-scene={scene.id}>
    <Button variant="ghost" size="sm" className="shrink-0 justify-start" style={{ width: nameWidth }} onClick={() => select(useTransportStore.getState().time)}>
      <FilmSlate size={ICON.sm} /><span className="truncate" title={scene.name}>{t('shotsFlow.track', { name: scene.name })}</span>
    </Button>
    <div className="relative h-full min-w-0 flex-1 overflow-hidden rounded-md">
      {board.cuts.map(({ t: from, camera }, i) => {
        const to = Math.min(board.cuts[i + 1]?.t ?? duration, duration);
        const left = Math.max(0, fx(from));
        const right = Math.min(1, fx(to));
        if (from >= duration || left >= right) return null;
        const name = cameraName(board, camera);
        const label = t('shotsFlow.jump', { n: i + 1, name, from: format(from), to: format(to) });
        return <button type="button" key={i} data-testid="anim-shot-segment" aria-pressed={current === i} aria-label={label} title={label}
          className={cn('absolute inset-y-1 truncate rounded-sm px-2 text-left text-xs text-fg-muted hover:brightness-110', i % 2 ? 'bg-control-hi' : 'bg-control', current === i && 'bg-primary/20 text-primary-text')}
          style={{ left: `${left * 100}%`, width: `${(right - left) * 100}%` }} onClick={() => select(from)}>
          <span className="num mr-1.5">{i + 1}</span>{name}
        </button>;
      })}
      {board.cuts.map(({ t: at }, i) => {
        const x = fx(at);
        if (!i || x < 0 || x > 1 || at >= duration) return null;
        const label = t('shotsFlow.boundary', { n: i + 1, time: format(at) });
        return <span key={i} role="slider" aria-orientation="horizontal" aria-label={label} aria-disabled={!!scene.locked}
          aria-valuemin={board.cuts[i - 1]!.t} aria-valuemax={Math.min(duration, board.cuts[i + 1]?.t ?? duration)}
          aria-valuenow={at} aria-valuetext={format(at)} title={label} tabIndex={0} data-testid="anim-shot-boundary"
          className={cn('group absolute inset-y-0 grid w-3 -translate-x-1/2 place-items-center rounded-sm focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary', !scene.locked && 'cursor-ew-resize')}
          style={{ left: `${x * 100}%` }} onKeyDown={(e) => nudge(e, i)} onPointerDown={(e) => drag(e, i)}>
          <span className="h-5 w-1 rounded-full bg-fg-subtle ring-1 ring-surface-1 group-focus-visible:bg-primary group-hover:bg-primary" />
        </span>;
      })}
    </div>
  </div>;
}
