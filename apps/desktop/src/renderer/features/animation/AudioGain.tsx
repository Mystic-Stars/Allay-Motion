// 片段音量曲线。主时间轴定位，曲线使用相对入点的秒数。拖动只记一次撤销。
import { MAX_AUDIO_GAIN_KEYS, type AudioGainKey } from '@allay/template-sdk';
import { Button } from '@allay/ui/components/button';
import { ScrubNumberField } from '@allay/ui/editor';
import { ICON } from '@allay/ui/lib/icons';
import { CaretLeft, CaretRight, Diamond, Trash } from '@phosphor-icons/react';
import { useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { gainAt, gainKeyIndex, gainWindow, setGainKey } from '../../../shared/animation/audio-gain';
import { SNAP_PX, snapTime } from '../../../shared/animation/edit';
import type { AnimationDoc, AnimSound } from '../../../shared/animation/schema';
import { beginGesture, endGesture, projectRevision, withOrigin } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { Group, Row } from './InspectorFields';
import { trackPointer } from './pointer';
import { currentAnimation, replaceDoc } from './source';
import { TimeField, useTimeUnits } from './TimeField';
import { useAnimationUi } from './uiState';

const HEIGHT = 64;
const PAD = 8;
const yOf = (v: number) => PAD + (2 - v) * (HEIGHT / 2 - PAD);
const limit = (v: number, max: number) => Math.max(0, Math.min(max, v));
const percent = (v: number) => Math.round(v * 1000) / 10;
const seek = (t: number) => {
  useTransportStore.getState().setPlaying(false);
  useTransportStore.getState().setTime(t);
};

function writeKeys(id: string, keys: AudioGainKey[], base?: AnimationDoc): boolean {
  const current = currentAnimation();
  const ui = useAnimationUi.getState();
  if (!current || current.issues.length || ui.inside || ui.sound !== id) return false;
  const doc = base ?? current.doc;
  const index = doc.sounds.findIndex((s) => s.id === id);
  if (index < 0) return false;
  const next = { ...doc, sounds: [...doc.sounds] };
  const sound = { ...next.sounds[index]! };
  if (keys.length) sound.gainKeys = keys;
  else delete sound.gainKeys;
  next.sounds[index] = sound;
  return withOrigin({ source: 'command', labelKey: 'audioEdit.curve.title' }, () => replaceDoc(next));
}

interface GainProps {
  clip: AnimSound;
  id: string;
  length: number;
}

/** 按播放头读写一个音量键。已有键时改值或删除，不在关键帧上时自动插入新键。 */
export function AudioGainFields({ clip, id, length }: GainProps) {
  const { t } = useTranslation();
  const { format } = useTimeUnits();
  const elapsed = useTransportStore((s) => s.time) - clip.at;
  const keys = clip.gainKeys ?? [];
  const visible = keys.filter((key) => key.t >= 0 && key.t <= length);
  const prev = visible.findLast((key) => key.t < elapsed - 1e-7);
  const next = visible.find((key) => key.t > elapsed + 1e-7);
  const index = gainKeyIndex(keys, elapsed);
  const full = index < 0 && keys.length >= MAX_AUDIO_GAIN_KEYS;
  const inside = length > 0 && elapsed >= -1e-7 && elapsed <= length + 1e-7;
  const at = limit(elapsed, length);
  const value = gainAt(keys, at);
  const change = (v: number) => {
    if (!inside || full) return;
    const edited = setGainKey(keys, index < 0 ? at : keys[index]!.t, v, index);
    if (edited) writeKeys(id, edited);
  };
  const action = t(index < 0 ? 'audioEdit.curve.add' : 'audioEdit.curve.remove');
  return (
    <Group id="audio-gain" title={t('audioEdit.curve.title')}>
      <Row label={t('audioEdit.curve.at')}>
        <div className="flex items-center gap-1">
          <Button size="icon-xs" variant="ghost" aria-label={t('audioEdit.curve.prev')} title={t('audioEdit.curve.prev')}
            disabled={!prev} onClick={() => prev && seek(clip.at + prev.t)} data-testid="audio-gain-prev"><CaretLeft size={ICON.sm} /></Button>
          <Button size="icon-xs" variant="ghost" aria-pressed={index >= 0} aria-label={action} title={action} disabled={!inside || full}
            data-testid="audio-gain-toggle-key" onClick={() => {
              if (index < 0) change(value);
              else writeKeys(id, keys.filter((_, i) => i !== index));
            }}>
            <Diamond size={ICON.sm} weight={index < 0 ? 'regular' : 'fill'} />
          </Button>
          <Button size="icon-xs" variant="ghost" aria-label={t('audioEdit.curve.next')} title={t('audioEdit.curve.next')}
            disabled={!next} onClick={() => next && seek(clip.at + next.t)} data-testid="audio-gain-next"><CaretRight size={ICON.sm} /></Button>
          <span className="min-w-0 truncate text-xs text-fg-muted num">{inside ? format(at) : '—'}</span>
        </div>
      </Row>
      <Row label={t('audioEdit.curve.level')}>
        <ScrubNumberField value={percent(value)} min={0} max={200} step={1} decimals={1} unit="%" fill disabled={!inside || full}
          label={t('audioEdit.curve.level')} testId="audio-gain-value" commitOnBlur
          onEditStart={() => useTransportStore.getState().setPlaying(false)} onChange={(v) => change(v / 100)} />
      </Row>
      <Row label={t('audioEdit.curve.keyTime')}>
        <TimeField value={at} min={0} max={length} step={0.001} decimals={5} minDecimals={2} disabled={!inside || index < 0}
          label={t('audioEdit.curve.keyTime')} testId="audio-gain-key-time" onChange={(t) => {
            if (index < 0) return;
            const edited = setGainKey(keys, t, keys[index]!.v, index);
            if (edited && writeKeys(id, edited)) seek(clip.at + edited[index]!.t);
          }} />
      </Row>
      <div className="flex flex-wrap items-center gap-1 py-1">
        <Button variant="secondary" size="xs" disabled={length <= 0} data-testid="audio-gain-start" onClick={() => seek(clip.at)}>
          {t('audioEdit.curve.start')}
        </Button>
        <Button variant="ghost" size="xs" disabled={!keys.length} data-testid="audio-gain-clear" onClick={() => writeKeys(id, [])}>
          <Trash size={ICON.xs} />{t('audioEdit.curve.clear')}
        </Button>
      </div>
      <p className="text-xs leading-snug text-fg-subtle">{t(!inside ? 'audioEdit.curve.outside' : full ? 'audioEdit.curve.limit' : 'audioEdit.curve.hint')}</p>
      {keys.length > visible.length && <p className="text-xs text-fg-muted">{t('audioEdit.curve.hidden', { n: keys.length - visible.length })}</p>}
    </Group>
  );
}

interface LaneProps extends GainProps {
  start: number;
  span: number;
  fps: number;
  nameWidth: number;
  markers: readonly { t: number }[];
}

/** 时间轴上的这行和波形共用水平比例；可见区两端的补点只用于画线，不是文档里的键。 */
export function AudioGainLane({ clip, id, length, start, span, fps, nameWidth, markers }: LaneProps) {
  const { t } = useTranslation();
  const { format } = useTimeUnits();
  const area = useRef<HTMLDivElement>(null);
  const elapsed = useTransportStore((s) => s.time) - clip.at;
  const keys = clip.gainKeys ?? [];
  const active = gainKeyIndex(keys, elapsed);
  const left = Math.max(0, start - clip.at);
  const right = Math.min(length, start + span - clip.at);
  const xOf = (local: number) => (local + clip.at - start) / span;
  const line = gainWindow(keys, left, right).map((p) => `${xOf(p.t) * 1000},${yOf(p.v)}`).join(' ');
  const drag = (e: ReactPointerEvent, index = -1) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    const rect = area.current?.getBoundingClientRect();
    const current = currentAnimation();
    if (!current || current.issues.length || !rect?.width || useAnimationUi.getState().sound !== id) return;
    const base = current.doc;
    const previous = keys[index];
    const down = { x: e.clientX, y: e.clientY };
    const before = useTransportStore.getState().time;
    const targets = [clip.at, clip.at + length, before, ...markers.map((m) => m.t)];
    useTransportStore.getState().setPlaying(false);
    let revision = projectRevision();
    let moving = false;
    const valid = () => projectRevision() === revision && useAnimationUi.getState().sound === id && !useAnimationUi.getState().inside;
    const setPoint = (ev: PointerEvent) => {
      if (!valid()) return;
      const dx = ev.clientX - down.x;
      const dy = ev.clientY - down.y;
      const absolute = previous ? clip.at + previous.t + dx / rect.width * span : start + (ev.clientX - rect.left) / rect.width * span;
      const snapped = useAnimationUi.getState().snap && !ev.altKey ? snapTime(absolute, targets, SNAP_PX * span / rect.width) : absolute;
      const frame = targets.includes(snapped) || ev.altKey ? snapped : Math.round(absolute * fps) / fps;
      const at = previous && Math.abs(dx) < 2 ? previous.t : limit(frame - clip.at, length);
      const gain = previous ? previous.v - dy / (HEIGHT / 2 - PAD) : 1 - (ev.clientY - rect.top - HEIGHT / 2) / (HEIGHT / 2 - PAD);
      const v = previous && Math.abs(dy) < 2 ? previous.v : Math.round(gain * 100) / 100;
      const edited = setGainKey(keys, at, v, previous ? index : gainKeyIndex(keys, at));
      if (!edited || !writeKeys(id, edited, base)) return;
      revision = projectRevision();
      seek(clip.at + (previous ? edited[index]!.t : at));
    };
    trackPointer(e, {
      move(ev) {
        if (!valid() || (!moving && Math.hypot(ev.clientX - down.x, ev.clientY - down.y) < 3)) return;
        if (!moving) beginGesture();
        moving = true;
        setPoint(ev);
      },
      up(ev) {
        if (moving) {
          if (ev.type === 'pointercancel' && valid()) { replaceDoc(base); seek(before); }
          endGesture();
        } else if (ev.type === 'pointerup' && valid()) {
          if (previous) seek(clip.at + previous.t);
          else setPoint(ev);
        }
      },
    });
  };
  return (
    <div className="flex items-center" style={{ height: HEIGHT }} data-testid="audio-gain-lane">
      <div style={{ width: nameWidth }} className="flex shrink-0 flex-col gap-0.5 pr-2 pl-2 text-xs text-fg-muted">
        <span className="truncate">{t('audioEdit.curve.level')} · {percent(gainAt(keys, limit(elapsed, length)))}%</span>
        <span className="text-2xs leading-tight text-fg-subtle">{t('audioEdit.curve.laneHelp')}</span>
      </div>
      <div ref={area} className="relative h-full min-w-0 flex-1 overflow-hidden rounded-sm bg-well" onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          // 用空白处添加键后，焦点仍在绘制区。此时 Delete 只删当前键，决不交给全局快捷键删除整段声音。
          if (e.key === 'Delete' || e.key === 'Backspace') {
            e.preventDefault();
            e.stopPropagation();
            if (!e.repeat && active >= 0) writeKeys(id, keys.filter((_, i) => i !== active));
          }
        }}>
        {right > left && <>
          <button type="button" className="absolute inset-y-0 cursor-crosshair bg-control/50 hover:bg-control" data-testid="audio-gain-draw"
            aria-label={t('audioEdit.curve.draw')} title={t('audioEdit.curve.draw')}
            style={{ left: `${xOf(left) * 100}%`, width: `${(right - left) / span * 100}%` }}
            onPointerDown={(e) => drag(e)} onClick={(e) => {
              if (e.detail) return;
              const at = Math.max(left, Math.min(right, elapsed));
              const edited = setGainKey(keys, at, gainAt(keys, at));
              if (edited && writeKeys(id, edited)) seek(clip.at + at);
            }} />
          <svg viewBox={`0 0 1000 ${HEIGHT}`} preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
            <line x1={0} x2={1000} y1={HEIGHT / 2} y2={HEIGHT / 2} stroke="var(--fg-faint)" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
            <polyline points={line} fill="none" stroke="var(--cue)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
          </svg>
        </>}
        {keys.map((key, i) => {
          if (key.t < left || key.t > right) return null;
          const label = t('audioEdit.curve.point', { at: format(clip.at + key.t), gain: percent(key.v) });
          return (
            <button type="button" key={i} data-testid="audio-gain-point" data-key-time={key.t} aria-pressed={i === active} title={label} aria-label={label}
              className="absolute z-[1] grid size-4 -translate-x-1/2 -translate-y-1/2 cursor-grab place-items-center rounded-sm text-cue focus-visible:ring-1 focus-visible:ring-ring aria-pressed:text-primary-text"
              style={{ top: yOf(key.v), left: `${xOf(key.t) * 100}%` }}
              onPointerDown={(e) => drag(e, i)}
              onClick={(e) => { if (!e.detail) seek(clip.at + key.t); }}
              onKeyDown={(e) => {
                if (!['Delete', 'Backspace', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
                e.stopPropagation();
                e.preventDefault();
                if (e.key === 'Delete' || e.key === 'Backspace') {
                  if (!e.repeat) writeKeys(id, keys.filter((_, j) => i !== j));
                  return;
                }
                const step = e.shiftKey ? 10 : 1;
                const dt = (e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0) * step / fps;
                const dv = (e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0) * step / 100;
                const edited = setGainKey(keys, limit(key.t + dt, length), key.v + dv, i);
                if (edited && writeKeys(id, edited)) seek(clip.at + edited[i]!.t);
              }}><Diamond size={ICON.sm} weight="fill" /></button>
          );
        })}
      </div>
    </div>
  );
}
