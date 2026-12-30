import type { AudioCue } from '@allay/template-sdk';
import { Button } from '@allay/ui/components/button';
import { Switch } from '@allay/ui/components/switch';
import { EnumField, ScrubNumberField } from '@allay/ui/editor';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { trackCount } from '../../../shared/animation/audio-tracks';
import type { SoundPatch } from '../../../shared/animation/params';
import type { ResolvedDoc } from '../../../shared/animation/resolve';
import { isParamRef, MAX_ANIMATION_DURATION, MAX_ANIMATION_MARKERS, type AnimationDoc } from '../../../shared/animation/schema';
import { trigger } from '../../app/registry';
import { displayCue } from '../../audio/clip-source';
import { clipDuration, voiceParams } from '../../audio/schedule';
import { beatTimes, detectAccents, type Waveform } from '../../audio/waveform';
import { usePreviewStore } from '../../stores/previewStore';
import { useProjectStore } from '../../stores/projectStore';
import { useResourceStore } from '../../stores/resourceStore';
import { useTransportStore } from '../../stores/transportStore';
import { shortcutLabel, useShortcutFor } from '../commands/shortcutState';
import { planSoundEdit, readClipSource, type ClipSource } from './audioSelection';
import { AudioGainFields } from './AudioGain';
import { Group, Row } from './InspectorFields';
import { TimeField, useTimeUnits } from './TimeField';
import { useAudioSources } from './useAudioSources';

/** 音源缺失时仍能改轨道、修剪或重置，找回原文件就能接着用。 */
export function AudioClipFields({ doc, resolved, id, index }: { doc: AnimationDoc; resolved: ResolvedDoc; id: string; index: number }) {
  const { t } = useTranslation();
  const { format } = useTimeUnits();
  const fps = useProjectStore((s) => s.output.fps);
  const sound = resolved.sounds[index]!;
  const cue = displayCue(sound, index, usePreviewStore((s) => s.audioCues));
  const file = cue?.variant?.file;
  const source = useAudioSources(file ? [file] : []).get(file ?? '');
  const wave = source?.kind === 'ready' ? source.wave : undefined;
  const rate = cue ? voiceParams(cue).rate : sound.rate ?? 1;
  const fullLength = wave ? Math.max(0, (wave.seconds - (sound.offset ?? 0)) / rate) : MAX_ANIMATION_DURATION;
  const length = Math.min(fullLength, sound.duration ?? fullLength);
  const end = sound.at + length;
  const patch = (values: SoundPatch) => trigger('animUpdateSound', { id, patch: values });
  const tracks = Array.from({ length: trackCount(doc) }, (_, i) => ({
    value: String(i + 1), label: doc.audioTracks?.[i]?.name ?? t('audioEdit.track', { n: i + 1 }),
  }));
  const extend = () => {
    const next = Math.min(MAX_ANIMATION_DURATION, Math.ceil(end * fps) / fps);
    if (isParamRef(doc.duration)) trigger('animUpdateParam', { key: doc.duration.$param, patch: { default: next } });
    else trigger('animUpdateDoc', { duration: next });
  };
  const resettable = !!(sound.offset || sound.duration || sound.fadeIn || sound.fadeOut);
  const maxDuration = Math.max(0.001, Math.min(MAX_ANIMATION_DURATION, fullLength));
  return (
    <>
      <Group id="audio-clip" title={t('audioEdit.clip')}>
        <AudioEditButtons doc={doc} index={index} />
        <Row label={t('audioEdit.onTrack')}>
          <EnumField value={String(sound.track ?? 1)} label={t('audioEdit.onTrack')} options={tracks} testId="audio-clip-track"
            onChange={(value) => patch({ track: Number(value) })} />
        </Row>
        <Row label={t('audioEdit.clipMute')}>
          <Switch checked={!!sound.muted} onCheckedChange={(on) => patch({ muted: on || null })} aria-label={t('audioEdit.clipMute')} data-testid="audio-clip-mute" />
        </Row>
        <Row label={t('audioEdit.pan')}>
          <ScrubNumberField value={sound.pan ?? 0} min={-1} max={1} step={0.01} label={t('audioEdit.pan')} testId="audio-clip-pan" onChange={(pan) => patch({ pan: pan || null })} />
        </Row>
        <Row label={t('audioEdit.offset')}>
          <TimeField value={sound.offset ?? 0} min={0} max={wave ? Math.max(0, wave.seconds - 0.001) : Math.max(MAX_ANIMATION_DURATION, sound.offset ?? 0)}
            step={0.001} decimals={4} label={t('audioEdit.offset')} testId="audio-clip-offset" onChange={(offset) => patch({ offset: offset || null })} />
        </Row>
        <Row label={t('audioEdit.duration')}>
          <TimeField value={sound.duration ?? (wave ? length : Math.max(0, resolved.duration - sound.at))}
            min={0.001} max={maxDuration} step={0.001} decimals={4} label={t('audioEdit.duration')} testId="audio-clip-duration"
            onChange={(duration) => patch({ duration: wave && duration >= fullLength ? null : duration })} />
        </Row>
        {(['fadeIn', 'fadeOut'] as const).map((side) => (
          <Row key={side} label={t(`audioEdit.${side}`)}>
            <TimeField value={sound[side] ?? 0} min={0} max={Math.min(length, MAX_ANIMATION_DURATION)} step={0.01} decimals={3}
              label={t(`audioEdit.${side}`)} testId={`audio-clip-${side}`} onChange={(v) => patch({ [side]: v || null })} />
          </Row>
        ))}
        {wave && <p className="text-xs leading-snug text-fg-muted">{t('audioEdit.lengths', { source: format(wave.seconds), play: format(length) })}</p>}
        {wave && length === 0 && <p className="text-xs text-danger">{t('audioEdit.outside')}</p>}
        {source?.kind === 'undecodable' && <p className="text-xs text-danger">{t('audioEdit.badFile')}</p>}
        {(source?.kind === 'missing' || cue?.variant === null) && <p className="text-xs text-danger">{t('audioEdit.missing')}</p>}
        <div className="flex flex-wrap gap-1 py-1">
          <Button variant="secondary" size="xs" disabled={!resettable} data-testid="audio-clip-reset"
            onClick={() => patch({ offset: null, duration: null, fadeIn: null, fadeOut: null })}>{t('audioEdit.reset')}</Button>
          {wave && length > 0 && sound.at < resolved.duration && (
            <Button variant="secondary" size="xs" data-testid="audio-clip-loop"
              onClick={() => trigger('animSetWorkArea', { from: sound.at, to: Math.min(resolved.duration, end) })}>{t('audioEdit.workArea')}</Button>
          )}
        </div>
        {wave && end > resolved.duration + 1e-6 && (
          <div className="flex flex-col items-start gap-1">
            <p className="text-xs text-fg-muted">{t('audioEdit.cropped', { end: format(resolved.duration) })}</p>
            {resolved.duration < MAX_ANIMATION_DURATION && <Button size="xs" variant="secondary" onClick={extend} data-testid="audio-clip-extend">
              {t('audioEdit.extend', { end: format(Math.min(MAX_ANIMATION_DURATION, Math.ceil(end * fps) / fps)) })}
            </Button>}
          </div>
        )}
        <p className="text-xs leading-snug text-fg-subtle">{t('audioEdit.trimHint')}</p>
      </Group>
      <AudioGainFields id={id} clip={sound} length={Math.max(0, Math.min(length, resolved.duration - sound.at))} />
      {wave && cue && length > 0 && <BeatFields resolved={resolved} cue={cue} wave={wave} />}
    </>
  );
}

function AudioEditButtons({ doc, index }: { doc: AnimationDoc; index: number }) {
  const { t } = useTranslation();
  const clip = doc.sounds[index]!;
  const event = clip.sound;
  const stamp = useResourceStore((s) => s.state?.stamp);
  const token = useMemo(() => ({ event, stamp }), [event, stamp]);
  const [result, setResult] = useState<{ token: object; source: ClipSource } | null>(null);
  useEffect(() => {
    if (isParamRef(token.event)) return;
    let active = true;
    void readClipSource(token.event).then((source) => { if (active) setResult({ token, source }); });
    return () => { active = false; };
  }, [token]);
  const source: ClipSource = result?.token === token ? result.source : { error: 'loading' };
  const plan = planSoundEdit(doc, clip, source, 'duplicate', 0);
  const duplicate = 'error' in plan ? plan.error : null;
  const split = useTransportStore((s) => {
    const cut = planSoundEdit(doc, clip, source, 'split', s.time);
    return 'error' in cut ? cut.error : null;
  });
  const copyKey = useShortcutFor('animDuplicateSelection');
  const splitKey = useShortcutFor('animSplitSelection');
  const issue = split ?? duplicate;
  return (
    <div className="flex flex-col gap-1 py-1">
      <div className="flex flex-wrap gap-1">
        <Button variant="secondary" size="xs" data-testid="audio-clip-duplicate" disabled={!!duplicate}
          title={duplicate ? t(`audioEdit.editErrors.${duplicate}`) : copyKey ? shortcutLabel(copyKey) : undefined}
          onClick={() => trigger('animDuplicateSelection')}>{t('audioEdit.duplicate')}</Button>
        <Button variant="secondary" size="xs" data-testid="audio-clip-split" disabled={!!split}
          title={split ? t(`audioEdit.editErrors.${split}`) : splitKey ? shortcutLabel(splitKey) : undefined}
          onClick={() => trigger('animSplitSelection')}>{t('audioEdit.split')}</Button>
      </div>
      {issue && <p className="text-xs leading-snug text-fg-muted">{t(`audioEdit.editErrors.${issue}`)}</p>}
    </div>
  );
}

function BeatFields({ resolved, cue, wave }: { resolved: ResolvedDoc; cue: AudioCue; wave: Waveform }) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<'accents' | 'grid'>('accents');
  const [bpm, setBpm] = useState(120);
  const [anchor, setAnchor] = useState<number | null>(null);
  const [every, setEvery] = useState(1);
  const accents = useMemo(() => detectAccents(wave), [wave]);
  const first = anchor ?? cue.at;
  const area = resolved.workArea;
  const range = { from: area?.from ?? 0, to: Math.min(resolved.duration, area?.to ?? resolved.duration) };
  const end = Math.min(range.to, cue.at + clipDuration(cue, wave.seconds));
  const candidates = beatTimes(cue, wave.seconds, range, mode === 'grid' ? { kind: mode, bpm, first } : { kind: mode, accents }, every);
  const times = candidates.filter((time) => !resolved.markers?.some((m) => Math.abs(m.t - time) < 1e-6));
  const space = MAX_ANIMATION_MARKERS - (resolved.markers?.length ?? 0);
  const tooMany = times.length > space;
  const label = mode === 'grid' ? t('audioEdit.beat') : t('audioEdit.accent');
  return (
    <Group id="audio-beats" title={t('audioEdit.beats')}>
      <Row label={t('audioEdit.method')}>
        <EnumField value={mode} label={t('audioEdit.method')} testId="audio-beat-method"
          options={[{ value: 'accents', label: t('audioEdit.accents') }, { value: 'grid', label: t('audioEdit.grid') }]}
          onChange={(v) => setMode(v === 'grid' ? 'grid' : 'accents')} />
      </Row>
      {mode === 'grid' && (
        <>
          <Row label={t('audioEdit.tempo')}>
            <ScrubNumberField value={bpm} min={20} max={400} step={1} decimals={2} label={t('audioEdit.tempo')} testId="audio-beat-bpm" onChange={setBpm} />
          </Row>
          <Row label={t('audioEdit.first')}>
            <TimeField value={first} min={0} max={resolved.duration} step={0.001} decimals={4} label={t('audioEdit.first')} testId="audio-beat-first" onChange={setAnchor} />
          </Row>
          <div className="flex flex-wrap gap-1">
            <Button variant="ghost" size="xs" onClick={() => setAnchor(useTransportStore.getState().time)}>{t('audioEdit.alignPlayhead')}</Button>
            <Button variant="ghost" size="xs" onClick={() => setAnchor(null)}>{t('audioEdit.alignClip')}</Button>
          </div>
        </>
      )}
      <Row label={t('audioEdit.interval')}>
        <EnumField value={String(every)} label={t('audioEdit.interval')} testId="audio-beat-every"
          options={[1, 2, 4, 8, 16, 32].map((n) => ({ value: String(n), label: t('audioEdit.every', { count: n }) }))}
          onChange={(v) => setEvery(Number(v))} />
      </Row>
      <p className="text-xs leading-snug text-fg-subtle">{t(area ? 'audioEdit.rangeArea' : 'audioEdit.rangeClip')}</p>
      <p role="status" className="text-xs leading-snug text-fg-muted" data-testid="audio-beat-count">
        {end <= Math.max(range.from, cue.at) ? t('audioEdit.noOverlap')
          : !candidates.length ? t('audioEdit.noBeats')
          : !times.length ? t('audioEdit.marked')
          : tooMany ? t('audioEdit.limit', { total: times.length, space })
          : t('audioEdit.markerCount', { total: times.length, space })}
      </p>
      <div className="flex flex-wrap gap-1 pt-1">
        <Button size="xs" variant="secondary" data-testid="audio-beat-add" disabled={tooMany || times.length === 0}
          onClick={() => trigger('animBeatMarkers', { times, label })}>{t('audioEdit.addMarkers')}</Button>
        <Button size="xs" variant="ghost" data-testid="audio-beat-manual" disabled={space <= 0}
          onClick={() => trigger('animAddMarker', { label })}>{t('audioEdit.manual')}</Button>
      </div>
    </Group>
  );
}
