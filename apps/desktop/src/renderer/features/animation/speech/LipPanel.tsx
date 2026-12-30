import type { AudioCue } from '@allay/template-sdk';
import { Button } from '@allay/ui/components/button';
import { EnumField, ScrubNumberField } from '@allay/ui/editor';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { speakers, type Span } from '../../../../shared/animation/dialogue';
import { sampleTrack } from '../../../../shared/animation/edit';
import { fitSpeech, type LipRequest, type MouthFrame } from '../../../../shared/animation/lip-sync';
import { docDuration, resolveShared, timeShifts } from '../../../../shared/animation/resolve';
import type { AnimationDoc } from '../../../../shared/animation/schema';
import { dispatch } from '../../../app/registry';
import { resolvedCue } from '../../../audio/clip-source';
import { analyzeSpeech, speechRange } from '../../../audio/speech';
import { soundBank } from '../../../audio/sound-files';
import { useSoundLibraryStore } from '../../../audio/sound-library';
import { usePreviewStore } from '../../../stores/previewStore';
import { useProjectStore } from '../../../stores/projectStore';
import { useResourceStore } from '../../../stores/resourceStore';
import { easeEval } from '../easeEval';
import { importOnTrack } from '../importAudio';
import { useAnimationUi } from '../uiState';
import { useTimeUnits } from '../TimeField';
import type { SpeechProps } from './actions';
import { Field, SpanFields, SpeakerField, VoiceField } from './DialogueFields';
import type { VoiceSelection } from './voiceSelection';
import type { CaptionGuard } from './captionDraft';
import { PhonemeEditor, usePhonemeDraft, type PhonemeDraft } from './PhonemeEditor';

type Analysis = { frames: MouthFrame[]; span: Span } | { error: 'missing' | 'decode' | 'range' };

async function analyze(cue: AudioCue, span: Span, fps: number, gateDb: number, strength: number, signal: AbortSignal): Promise<Analysis> {
  if (!cue.variant) return { error: 'missing' };
  const audio = await soundBank.inspect(cue.variant.file);
  if (audio.kind !== 'ready') return { error: audio.kind === 'missing' ? 'missing' : 'decode' };
  const actual = speechRange(cue, audio.buffer, span);
  const frames = await analyzeSpeech(cue, audio.buffer, actual, { fps, gateDb, strength }, signal);
  return frames.length ? { frames, span: actual } : { error: 'range' };
}

/** 画即将写入的曲线，包含受保护的人工键。多角色时可逐个切换检查。 */
function LipPlot({ doc, span, ids }: { doc: AnimationDoc; span: Span; ids: string[] }) {
  const { t } = useTranslation();
  const { format } = useTimeUnits();
  const [active, setActive] = useState(ids[0]!);
  const id = ids.includes(active) ? active : ids[0]!;
  const actors = resolveShared(doc).layers.filter((l) => ids.includes(l.id));
  const actor = actors.find((l) => l.id === id)!;
  const shift = timeShifts(doc).get(id) ?? 0;
  const curve = (prop: 'mouthOpen' | 'mouthWide') => Array.from({ length: 361 }, (_, i) => {
    const at = span.from + (span.to - span.from) * i / 360 - shift;
    const value = sampleTrack(actor.props[prop], 0, at, easeEval);
    return i + ',' + (prop === 'mouthOpen' ? 48 - value * 44 : 80 - value * 23).toFixed(1);
  }).join(' ');
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-md bg-well p-3">
      {actors.length > 1 && <EnumField value={id} onChange={setActive} label={t('speechFlow.speaker')}
        options={actors.map((l) => ({ value: l.id, label: l.name + ' · ' + l.id }))} />}
      <div className="flex flex-wrap gap-3 text-xs">
        <span className="text-primary-text">{t('anim.propNames.mouthOpen')}</span>
        <span className="text-fg-muted">{t('anim.propNames.mouthWide')}</span>
      </div>
      <svg viewBox="0 0 360 110" className="w-full" role="img" aria-label={t('speechFlow.chart', { name: actor.name })} data-testid="dialogue-plot">
        <path d="M0,48H360 M0,80H360" stroke="var(--divider)" />
        <polyline points={curve('mouthOpen')} fill="none" stroke="var(--primary)" strokeWidth={1.5} />
        <polyline points={curve('mouthWide')} fill="none" stroke="var(--fg-muted)" strokeWidth={1.5} />
      </svg>
      <div className="num flex justify-between text-xs text-fg-muted"><span>{format(span.from)}</span><span>{format(span.to)}</span></div>
    </div>
  );
}

function LipPreview({ doc, apply, cue, request, span, strength, gateDb, draft }: SpeechProps & {
  cue: AudioCue; request: LipRequest; span: Span; strength: number; gateDb: number; draft: PhonemeDraft;
}) {
  const { t } = useTranslation();
  const fps = useProjectStore((s) => s.output.fps);
  const stamp = useResourceStore((s) => s.state?.stamp);
  const library = useSoundLibraryStore((s) => s.events);
  const [preview, show] = useState<{ token: object; data: Analysis } | null>(null);
  const token = useMemo(() => ({ cue, span, fps, strength, gateDb, stamp, library }), [cue, span, fps, strength, gateDb, stamp, library]);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void analyze(token.cue, token.span, token.fps, token.gateDb, token.strength, controller.signal)
        .catch((): Analysis => ({ error: 'decode' }))
        .then((data) => { if (!controller.signal.aborted) show({ token, data }); });
    }, 90);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [token]);
  const data = preview?.token === token ? preview.data : null;
  const result = useMemo(() => data && 'frames' in data ? fitSpeech(doc, data.frames, data.span, request, easeEval) : null, [data, doc, request]);
  if (!data) return <p aria-busy="true" role="status" className="text-fg-muted">{t('speechFlow.analyzing')}</p>;
  if ('error' in data) return <p role="alert" className="text-warning">{t(`speechFlow.errors.${data.error}`)}</p>;
  if (!result || 'error' in result) return <p role="alert" className="text-warning">{t(`speechFlow.errors.${result?.error ?? 'range'}`)}</p>;
  return (
    <>
      <LipPlot doc={result.doc} span={data.span} ids={result.ids} />
      <p role="status" className="text-xs text-fg-muted">{t('speechFlow.stats', { keys: result.generated, manual: result.protected, actors: result.ids.length })}</p>
      {result.hints !== undefined && <p className="text-xs text-fg-muted" data-testid="dialogue-phoneme-usage">
        {t('speechFlow.phones.used', { used: result.hints, total: draft.phonemes.length })}
      </p>}
      {data.frames.every((f) => !f.mouthOpen) && <p className="text-xs text-warning">{t('speechFlow.silent')}</p>}
      {result.reduced && <p className="text-xs text-warning">{t('speechFlow.reduced')}</p>}
      <div className="flex flex-wrap gap-2">
        {!draft.raw.trim() && <Button variant="secondary" data-testid="dialogue-phoneme-estimate" onClick={() => draft.estimate(data.frames, data.span)}>
          {t('speechFlow.phones.estimate')}
        </Button>}
        <Button className="flex-1" data-testid="dialogue-sync" onClick={() => apply('sync', result)}>{t('speechFlow.generate')}</Button>
      </div>
    </>
  );
}

export function LipPanel(props: SpeechProps & { voice: VoiceSelection; guard: CaptionGuard }) {
  const { doc, selected, voice } = props;
  const { t } = useTranslation();
  const duration = docDuration(doc);
  const actors = speakers(doc);
  const current = useAnimationUi.getState();
  const [target, assign] = useState(() => selected.length ? '_assigned' : actors.find((a) => a.id === current.layer)?.id ?? actors[0]?.id ?? '');
  const [gateDb, setGate] = useState(-42);
  const [strength, setStrength] = useState(1);
  const [importing, setImporting] = useState(false);
  const [span, setSpan] = useState<Span>(() => doc.workArea ?? { from: 0, to: duration });
  const cues = usePreviewStore((s) => s.audioCues);
  const ready = usePreviewStore((s) => s.status.kind === 'ready');
  const sound = resolveShared(doc).sounds[voice.index];
  const match = sound && ready && resolvedCue(sound, voice.index, cues);
  const track = doc.audioTracks?.[(sound?.track ?? 1) - 1];
  const muted = sound?.muted || track?.muted || (doc.audioTracks?.some((a) => a.solo) && !track?.solo);
  const cue = sound && match && match.gain === (muted ? 0 : sound.gain * (track?.gain ?? 1)) ? match : null;
  const draft = usePhonemeDraft(props.guard, voice.id, cue);
  const request = useMemo<LipRequest>(() => ({
    ...(target === '_assigned' ? { captions: selected } : { player: target }), phonemes: draft.phonemes,
  }), [target, selected, draft.phonemes]);
  const times = current.keys.map((k) => k.t);
  const first = Math.min(...times);
  const last = Math.max(...times);
  const addAudio = async () => {
    setImporting(true);
    try {
      const [id] = await importOnTrack();
      if (id) {
        const latest = useProjectStore.getState().template?.animation?.doc;
        if (latest) {
          voice.select(id, latest);
          setSpan({ from: 0, to: docDuration(latest) });
        }
      }
    } finally {
      setImporting(false);
    }
  };
  const importButton = (
    <Button size="sm" disabled={importing} aria-busy={importing} variant="secondary" data-testid="dialogue-add-audio" onClick={() => void addAudio()}>
      {t(importing ? 'speechFlow.analyzing' : 'speechFlow.addAudio')}
    </Button>
  );
  if (!actors.length || !doc.sounds.length) return (
    <div className="flex flex-col items-start gap-2 rounded-md bg-well p-4 text-fg-muted">
      {voice.stale && <VoiceField doc={doc} voice={voice} />}
      {!actors.length && <>
        <p>{t('speechFlow.needActor')}</p>
        <Button size="sm" disabled={importing} variant="secondary" data-testid="dialogue-add-actor" onClick={() => {
          void dispatch('animAddLayer', { type: 'player' }).then((id) => { if (typeof id === 'string') assign(id); });
        }}>{t('speechFlow.addActor')}</Button>
      </>}
      {!doc.sounds.length && <>
        <p>{t('speechFlow.needAudio')}</p>
        {importButton}
      </>}
      {!!draft.raw && <PhonemeEditor state={draft} enabled={false} />}
    </div>
  );
  return (
    <div className="grid grid-cols-2 gap-5">
      <div className="flex min-w-0 flex-col gap-2">
        <VoiceField doc={doc} voice={voice} />
        <div className="flex justify-end">{importButton}</div>
        <SpeakerField doc={doc} value={target} onChange={assign} extra={selected.length ? [{ value: '_assigned', label: t('speechFlow.assigned', { count: selected.length }) }] : []} />
        <div className="flex flex-wrap gap-1">
          <Button size="sm" variant="secondary" onClick={() => setSpan({ from: 0, to: duration })}>{t('speechFlow.entire')}</Button>
          {doc.workArea && <Button size="sm" variant="secondary" onClick={() => setSpan(doc.workArea!)}>{t('speechFlow.work')}</Button>}
          {!current.inside && first >= 0 && last > first && last <= duration &&
            <Button size="sm" variant="secondary" onClick={() => setSpan({ from: first, to: last })}>{t('speechFlow.selection')}</Button>}
        </div>
        <SpanFields value={span} onChange={setSpan} max={duration} />
        <Field label={t('speechFlow.gate')}>
          <ScrubNumberField value={gateDb} min={-70} max={-12} unit="dB" step={1} label={t('speechFlow.gate')} onChange={setGate} testId="dialogue-gate" />
        </Field>
        <Field label={t('speechFlow.strength')}>
          <ScrubNumberField value={strength} min={0.1} max={2} step={0.05} label={t('speechFlow.strength')} onChange={setStrength} testId="dialogue-strength" />
        </Field>
        <p className="text-xs leading-snug text-fg-subtle">{t(target === '_assigned' ? 'speechFlow.byCaption' : 'speechFlow.byPlayer')}</p>
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        {draft.blocked ? <p role="status" className="text-fg-muted">{t('speechFlow.phones.paused')}</p> :
          cue ? <LipPreview {...props} cue={cue} request={request} span={span} gateDb={gateDb} strength={strength} draft={draft} /> :
          <p role="status" className="text-fg-muted">{t(voice.id ? 'speechFlow.waitAudio' : 'speechFlow.pickAudio')}</p>}
        <p className="text-xs leading-snug text-fg-subtle">{t('speechFlow.analysisHint')}</p>
      </div>
      <PhonemeEditor state={draft} enabled={!!cue} />
    </div>
  );
}
