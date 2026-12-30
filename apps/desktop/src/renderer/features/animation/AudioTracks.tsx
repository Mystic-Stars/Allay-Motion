// 音频行和视频图层共用标尺、播放头、吸附点和手势撤销。重叠的声音在同一轨内上下排开。
import type { AudioCue } from '@allay/template-sdk';
import { Button } from '@allay/ui/components/button';
import { ICON } from '@allay/ui/lib/icons';
import { cn } from '@allay/ui/lib/utils';
import { Plus, SpeakerHigh, SpeakerSlash, Stop, Waveform as WaveformIcon } from '@phosphor-icons/react';
import { Fragment, memo, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { trackCount, trimSound } from '../../../shared/animation/audio-tracks';
import { KEY_EPSILON, SNAP_PX, snapTime, timelineSnapPoints } from '../../../shared/animation/edit';
import { updateSound } from '../../../shared/animation/params';
import type { ResolvedDoc } from '../../../shared/animation/resolve';
import { MAX_AUDIO_TRACKS, type AnimationDoc } from '../../../shared/animation/schema';
import { trigger } from '../../app/registry';
import { previewAudio, useLongAudition } from '../../audio/app-audio';
import { displayCue } from '../../audio/clip-source';
import { clipDuration, voiceParams } from '../../audio/schedule';
import { useSoundLibraryStore } from '../../audio/sound-library';
import { peakPath, type Waveform } from '../../audio/waveform';
import { usePreviewStore } from '../../stores/previewStore';
import { beginGesture, endGesture, projectRevision } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { useUiStore } from '../../stores/uiStore';
import { AudioTrackHeader } from './AudioTrackHeader';
import { AudioGainLane } from './AudioGain';
import { trackPointer } from './pointer';
import { currentAnimation, replaceDoc } from './source';
import { useTimeUnits } from './TimeField';
import { useAnimationUi } from './uiState';
import { useAudioSources } from './useAudioSources';

const HEIGHT = 33;
const MIN_WIDTH = 10;

interface Props {
  doc: AnimationDoc;
  resolved: ResolvedDoc;
  start: number;
  span: number;
  fps: number;
  nameWidth: number;
  listen: boolean;
  onListen(): void;
  onScrub(e: ReactPointerEvent): void;
}

interface Clip {
  id: string;
  at: number;
  track: number;
  end: number;
  name: string;
  error: string;
  cue: AudioCue | null;
  wave: Waveform | undefined;
  silent: boolean;
}

/** 拖动别的图层或片段不必重扫这条波形。 */
const WavePath = memo(function WavePath({ wave, cue, from, to, width }: { wave: Waveform; cue: AudioCue; from: number; to: number; width: number }) {
  const columns = Math.min(1200, Math.max(1, Math.round(width / 2)));
  return (
    <svg aria-hidden="true" data-testid="audio-waveform"
      className={cn('pointer-events-none absolute inset-x-0 bottom-0 w-full', width > 66 ? 'h-4' : 'h-full')}
      preserveAspectRatio="none" viewBox={`0 0 ${columns * 2} 20`}>
      <path d={peakPath(wave, cue, from, to, width)} stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}, (a, b) => a.wave === b.wave && a.width === b.width && a.from === b.from && a.to === b.to
  && a.cue.at === b.cue.at && a.cue.offset === b.cue.offset && a.cue.duration === b.cue.duration
  && a.cue.rate === b.cue.rate && a.cue.variant?.pitch === b.cue.variant?.pitch
  && a.cue.fadeIn === b.cue.fadeIn && a.cue.fadeOut === b.cue.fadeOut && a.cue.gainKeys === b.cue.gainKeys);

export function AudioTracks({ doc, resolved, start, span, fps, nameWidth, listen, onListen, onScrub }: Props) {
  const { t, i18n } = useTranslation();
  const selected = useAnimationUi((s) => s.sound);
  const editing = doc.sounds.find((s) => s.id === selected);
  const [gainPanel, setGainPanel] = useState<{ id: string; open: boolean } | null>(null);
  const gainOpen = !!selected && (gainPanel?.id === selected ? gainPanel.open : !!editing?.gainKeys?.length);
  const muted = useUiStore((s) => s.settings.editor.muted);
  const auditioning = useLongAudition((s) => s.id !== null);
  const cues = usePreviewStore((s) => s.audioCues);
  const library = useSoundLibraryStore((s) => s.events);
  const events = useMemo(() => new Map(library.map((event) => [event.id, event])), [library]);
  const files = cues.slice(0, resolved.sounds.length).flatMap((cue) => cue.variant ? [cue.variant.file] : []);
  const sources = useAudioSources(files);
  const { format } = useTimeUnits();
  const panel = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el) return;
    const measure = () => setWidth(Math.max(MIN_WIDTH, el.clientWidth - nameWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [nameWidth]);
  const n = trackCount(doc);
  const hasSolo = doc.audioTracks?.some((track) => track.solo);
  const lanes = Array.from({ length: n }, () => [] as Clip[]);
  const end = start + span;
  const duration = resolved.duration;
  for (const [i, s] of resolved.sounds.entries()) {
    const { id, at, track = 1 } = s;
    if (!id) continue;
    const lane = doc.audioTracks?.[track - 1];
    const sound = events.get(s.sound);
    const cue = displayCue(s, i, cues);
    const source = cue?.variant ? sources.get(cue.variant.file) : undefined;
    const wave = source?.kind === 'ready' ? source.wave : undefined;
    const length = wave && cue ? clipDuration(cue, wave.seconds) : s.duration ?? 0;
    const name = (i18n.language.startsWith('zh') ? sound?.names?.['zh-CN'] : sound?.names?.en) ?? sound?.names?.en ?? s.sound;
    const error = source?.kind === 'undecodable' ? t('audioEdit.badFile')
      : cue?.variant === null || source?.kind === 'missing' ? t(sound?.state === 'remote' ? 'audioEdit.remote' : 'audioEdit.missing')
      : wave && !length ? t('audioEdit.outside') : '';
    const silent = !!s.muted || s.gain === 0 || !!lane?.muted || lane?.gain === 0 || !!(hasSolo && !lane?.solo) || !!s.gainKeys?.every((k) => k.v === 0);
    lanes[track - 1]!.push({ id, at, track, end: at + length, name, error, cue, wave, silent });
  }

  const select = (clip: Clip, at: number) => {
    useAnimationUi.getState().selectSound(clip.id);
    useTransportStore.getState().setPlaying(false);
    useTransportStore.getState().setTime(at);
  };
  const drag = (e: ReactPointerEvent, clip: Clip, side: 'move' | 'in' | 'out') => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    const base = currentAnimation()?.doc;
    const sound = base?.sounds.find((s) => s.id === clip.id);
    if (!base || !sound) return;
    useAnimationUi.getState().selectSound(clip.id);
    useTransportStore.getState().setPlaying(false);
    const rows = Array.from(panel.current?.querySelectorAll<HTMLElement>('[data-audio-lane]') ?? []).map((el) => el.getBoundingClientRect());
    const targets = timelineSnapPoints(resolved, useTransportStore.getState().time, []).filter((p) =>
      Math.abs(p - clip.at) > KEY_EPSILON && Math.abs(p - clip.end) > KEY_EPSILON);
    for (const row of lanes) for (const other of row) if (other.id !== clip.id && other.end <= duration) targets.push(other.end);
    const { clientX, clientY } = e;
    const x = (panel.current?.getBoundingClientRect().left ?? 0) + nameWidth;
    let moving = false;
    let revision = projectRevision();
    trackPointer(e, {
      move(ev) {
        if (projectRevision() !== revision) return;
        const dx = ev.clientX - clientX;
        const dy = ev.clientY - clientY;
        if (!moving && Math.abs(dx) < 3 && (side !== 'move' || Math.abs(dy) < 5)) return;
        if (!moving) beginGesture();
        moving = true;
        // 长录音刚放入短合成时，右端手柄停在片尾。从可见位置开始裁，不需要先把合成拉长。
        const raw = (side === 'out' ? Math.min(clip.end, duration) : clip.at) + dx * span / width;
        let time = Math.min(duration, Math.max(0, Math.round(raw * fps) / fps));
        if (useAnimationUi.getState().snap && !ev.altKey) time = snapTime(time, targets, SNAP_PX * span / width);
        const row = rows.findIndex((r) => ev.clientY >= r.top && ev.clientY < r.bottom);
        const track = row < 0 || Math.abs(dy) < 5 ? clip.track : row + 1;
        const patch = side === 'move'
          ? { at: Math.abs(dx) < 3 ? clip.at : time, ...(track !== clip.track && { track }) }
          : clip.wave && clip.cue ? trimSound(sound, side, time, clip.wave.seconds, voiceParams(clip.cue).rate, duration) : null;
        const next = patch && updateSound(base, clip.id, patch);
        if (next && replaceDoc(next)) revision = projectRevision();
      },
      up(ev) {
        if (moving) {
          if (ev.type === 'pointercancel' && projectRevision() === revision) replaceDoc(base);
          endGesture();
        } else if (ev.type === 'pointerup' && projectRevision() === revision) {
          const cursor = Math.round((start + (clientX - x) / width * span) * fps) / fps;
          select(clip, side === 'out' ? clip.end : side === 'in' || clip.end - clip.at < 1 ? clip.at : Math.min(clip.end, Math.max(clip.at, cursor)));
        }
      },
    });
  };

  return (
    <div ref={panel} className="mt-1 border-t border-divider pt-1" data-testid="anim-sound-track">
      <div className="relative z-[3] flex min-w-0 flex-wrap items-center gap-x-1 bg-surface-1 text-xs text-fg-muted">
        <Button variant="ghost" size="xs" className="px-1" disabled={n >= MAX_AUDIO_TRACKS} data-testid="audio-track-add"
          onClick={() => trigger('animAudioTrack', { kind: 'add' })}><Plus size={ICON.xs} />{t('audioEdit.addTrack')}</Button>
        <Button variant="ghost" size="xs" aria-pressed={listen} title={t('audioEdit.listenHint')} data-testid="audio-scrub"
          onClick={onListen}><WaveformIcon size={ICON.sm} />{t('audioEdit.listen')}</Button>
        <Button variant="ghost" size="xs" aria-pressed={gainOpen} disabled={!editing} data-testid="audio-gain-open"
          title={t('audioEdit.curve.choose')} onClick={() => selected && setGainPanel({ id: selected, open: !gainOpen })}>
          {t('audioEdit.curve.title')}
        </Button>
        <Button variant="ghost" size="xs" aria-pressed={muted} title={t('audioEdit.previewHint')} data-testid="audio-preview-mute"
          onClick={() => useUiStore.getState().setEditor({ muted: !muted })}>
          {muted ? <SpeakerSlash size={ICON.sm} /> : <SpeakerHigh size={ICON.sm} />}{t('audioEdit.previewMute')}
        </Button>
        {auditioning && <Button variant="ghost" size="xs" onClick={() => previewAudio.stopPreview()} data-testid="audio-stop-audition">
          <Stop size={ICON.sm} weight="fill" />{t('audioEdit.stopPreview')}
        </Button>}
      </div>
      {lanes.map((clips, i) => {
        const rows: number[] = [];
        const focused = gainOpen && clips.find((clip) => clip.id === selected);
        const bars = [...clips].sort((a, b) => a.at - b.at).map((clip) => {
          if (clip.at > end || clip.end < start) return null;
          const from = Math.max(clip.at, start);
          const to = Math.min(clip.end, end);
          const left = Math.min(width - MIN_WIDTH, width * (from - start) / span);
          const w = Math.max(MIN_WIDTH, width * (to - from) / span);
          let row = rows.findIndex((last) => last <= left);
          if (row < 0) row = rows.length;
          rows[row] = left + w;
          const active = selected === clip.id;
          const canTrim = !!clip.wave && !!clip.cue && clip.end > clip.at && w >= 30;
          const label = [clip.name, t('anim.sounds.atLabel', { t: format(clip.at) }), clip.error].filter(Boolean).join(' · ');
          return (
            <button key={clip.id} type="button" aria-pressed={active} aria-label={label} title={label}
              data-testid="anim-sound" data-sound={clip.id}
              className={cn('absolute z-[1] flex h-[30px] cursor-grab items-center overflow-hidden rounded-[3px] border border-cue/60 bg-cue/20 text-cue hover:brightness-110 active:cursor-grabbing',
                active && 'border-primary bg-primary-soft text-primary-text', clip.error && 'border-danger/80 bg-danger/15 text-danger', clip.silent && 'opacity-50')}
              style={{ top: row * HEIGHT + 1, left, width: w }}
              onPointerDown={(e) => drag(e, clip, 'move')}
              onClick={(e) => { if (!e.detail) select(clip, clip.at); }}
              onKeyDown={(e) => {
                if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
                e.stopPropagation();
                e.preventDefault();
                const shift = (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 10 : 1);
                const at = Math.min(duration, Math.max(0, (Math.round(clip.at * fps) + shift) / fps));
                trigger('animUpdateSound', { id: clip.id, patch: { at } });
                select(clip, at);
              }}>
              {clip.wave && clip.cue && <WavePath wave={clip.wave} cue={clip.cue} from={from} to={to} width={w} />}
              {w > 66 && <span className={cn('pointer-events-none absolute inset-x-2 top-px truncate text-left text-2xs leading-3 text-foreground', clip.error && 'text-danger')}>
                {clip.error || clip.name}{!clip.error && w > 190 && clip.end > clip.at && <span className="pl-2 text-fg-muted num">{format(clip.end - clip.at)}</span>}
              </span>}
              {canTrim && from === clip.at && <span aria-hidden="true" data-testid="audio-trim-in" title={t('audioEdit.trimIn')}
                className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize border-r border-current/40 bg-current/15 hover:bg-current/40"
                onPointerDown={(e) => drag(e, clip, 'in')} />}
              {canTrim && (to === clip.end || Math.abs(to - duration) < 1e-6) && <span aria-hidden="true" data-testid="audio-trim-out" title={t('audioEdit.trimOut')}
                className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize border-l border-current/40 bg-current/15 hover:bg-current/40"
                onPointerDown={(e) => drag(e, clip, 'out')} />}
            </button>
          );
        });
        return (
          <Fragment key={i}>
          <div className="flex items-center" data-audio-lane={i + 1} style={{ height: Math.max(1, rows.length) * HEIGHT }}>
            <AudioTrackHeader doc={doc} track={i + 1} width={nameWidth} />
            <div className="relative h-full min-w-0 flex-1 overflow-hidden rounded-sm bg-well" onPointerDown={(e) => { e.stopPropagation(); onScrub(e); }}>
              <span className="pointer-events-none absolute top-1/2 h-px w-full bg-divider" />
              {bars}
              {clips.length === 0 && <span className="pointer-events-none absolute inset-y-0 left-2 flex items-center truncate bg-well px-1 text-xs text-fg-subtle">{t('audioEdit.empty')}</span>}
            </div>
          </div>
          {focused && editing && <AudioGainLane clip={editing} id={focused.id}
            length={Math.max(0, Math.min(duration, focused.wave || editing.duration ? focused.end : duration) - focused.at)}
            start={start} span={span} fps={fps} nameWidth={nameWidth} markers={resolved.markers ?? []} />}
          </Fragment>
        );
      })}
    </div>
  );
}
