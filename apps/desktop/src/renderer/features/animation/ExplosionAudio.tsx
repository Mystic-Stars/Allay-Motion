// 爆炸特效只在主动请求后生成音效，避免添加特效或读入旧工程时改变原来的声音。
import { Button } from '@allay/ui/components/button';
import { Popover, PopoverContent, PopoverTrigger } from '@allay/ui/components/popover';
import { EnumField, ScrubNumberField, SoundField } from '@allay/ui/editor';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { trackCount } from '../../../shared/animation/audio-tracks';
import { planBlastSound, type BlastSound } from '../../../shared/animation/blast-sound';
import { compositionPath } from '../../../shared/animation/composition-time';
import { resolveShared } from '../../../shared/animation/resolve';
import { fxTargets, sceneOf } from '../../../shared/animation/scene3d';
import type { AnimationDoc } from '../../../shared/animation/schema';
import { trigger } from '../../app/registry';
import { useSoundLibraryStore } from '../../audio/sound-library';
import { useProjectStore } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { easeEval } from './easeEval';
import { InspectorQuery, Row } from './InspectorFields';
import { TimeField, useTimeUnits } from './TimeField';

const VIEW = '_view';
const MANUAL = '_manual';
const BLAST = 'minecraft:entity.generic.explode';

export function ExplosionAudio({ layer }: { layer: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const doc = useProjectStore((s) => s.template?.animation?.doc);
  return (
    <Row label={t('audioEdit.blast.sound')}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger render={<Button variant="secondary" className="w-full" data-testid="audio-blast-open" />}>
          {t('audioEdit.blast.title')}
        </PopoverTrigger>
        <PopoverContent side="left" align="start" className="max-h-[min(82vh,620px)] w-80 overflow-y-auto p-3 text-sm" aria-label={t('audioEdit.blast.title')}>
          {open && doc && <InspectorQuery.Provider value=""><BlastPanel doc={doc} layer={layer} /></InspectorQuery.Provider>}
        </PopoverContent>
      </Popover>
    </Row>
  );
}

function BlastPanel({ doc, layer }: { doc: AnimationDoc; layer: string }) {
  const { t } = useTranslation();
  const { format } = useTimeUnits();
  const output = useProjectStore((s) => s.output);
  const resolved = resolveShared(doc);
  const path = compositionPath(doc, layer);
  const remapped = path.some((group) => group.remap);
  const sceneId = sceneOf(doc, layer);
  const scene = doc.layers.find((l) => l.id === sceneId);
  const perspective = (scene?.type === 'group' && scene.camera) || doc.camera.type === 'perspective';
  const targets = fxTargets(doc, layer).filter((l) => ['null', 'player', 'entity', 'model', 'block', 'structure'].includes(l.type));
  const [listener, setListener] = useState<string>(remapped ? MANUAL : VIEW);
  const [sound, setSound] = useState<string>(BLAST);
  const [unit, setUnit] = useState(() => {
    const ids = new Set(targets.map((l) => l.id));
    const reference = resolved.layers.find((l) => ids.has(l.id) && 'size' in l && typeof l.size === 'number');
    return reference && 'size' in reference && typeof reference.size === 'number' ? Math.min(4000, Math.max(1, reference.size)) : 160;
  });
  const [distance, setDistance] = useState(8);
  const [pan, setPan] = useState(0);
  const [at, setAt] = useState(() => useTransportStore.getState().time);
  const [range, setRange] = useState(64);
  const [gain, setGain] = useState(1);
  const [track, setTrack] = useState(1);
  const state = useSoundLibraryStore((s) => s.events.find((item) => item.id === sound)?.state);
  const manual = listener === MANUAL || remapped;
  const options = useMemo<BlastSound>(() => ({
    sound, layer, track, range, gain, unit,
    ...(manual ? { manual: { distance, pan, ...(remapped && { at }) } } : listener !== VIEW ? { listener } : {}),
  }), [sound, layer, track, range, gain, unit, manual, distance, pan, remapped, at, listener]);
  const plan = useMemo(() => planBlastSound(doc, options, output, easeEval), [doc, options, output]);
  const issue = 'error' in plan ? plan.error : plan.issue;
  const tracks = Array.from({ length: trackCount(doc) }, (_, i) => ({
    value: String(i + 1), label: doc.audioTracks?.[i]?.name ?? t('audioEdit.track', { n: i + 1 }),
  }));
  return (
    <div className="flex flex-col gap-1" data-testid="audio-blast-panel">
      <p className="mb-1 font-medium">{t('audioEdit.blast.title')}</p>
      <Row label={t('audioEdit.blast.sound')}>
        <SoundField value={sound} onChange={(v) => v && setSound(v)} label={t('audioEdit.blast.sound')} testId="audio-blast-source" />
      </Row>
      {state !== 'local' && <p className="text-xs leading-snug text-warning">{t(state === 'remote' ? 'audioEdit.remote' : 'audioEdit.blast.sourceHint')}</p>}
      <Row label={t('audioEdit.onTrack')}>
        <EnumField label={t('audioEdit.onTrack')} options={tracks} value={String(track)} testId="audio-blast-track" onChange={(v) => setTrack(Number(v))} />
      </Row>
      {remapped ? (
        <>
          <p className="text-xs text-fg-muted">{t('audioEdit.blast.errors.remap')}</p>
          <Row label={t('anim.sounds.at')}>
            <TimeField min={0} max={resolved.duration} step={1 / output.fps} decimals={4} label={t('anim.sounds.at')} value={at} onChange={setAt} testId="audio-blast-at" />
          </Row>
        </>
      ) : (
        <Row label={t('audioEdit.blast.listener')}>
          <EnumField label={t('audioEdit.blast.listener')} testId="audio-blast-listener" value={listener} onChange={setListener}
            options={[{ value: VIEW, label: t(perspective ? 'audioEdit.blast.camera' : 'audioEdit.blast.center') },
              { value: MANUAL, label: t('audioEdit.blast.manual') }, ...targets.map((l) => ({ value: l.id, label: l.name }))]} />
        </Row>
      )}
      {manual ? (
        <>
          <Row label={t('audioEdit.blast.distance')}>
            <ScrubNumberField label={t('audioEdit.blast.distance')} testId="audio-blast-distance" min={0} max={4096} step={0.1} value={distance} onChange={setDistance} />
          </Row>
          <Row label={t('audioEdit.pan')}>
            <ScrubNumberField label={t('audioEdit.pan')} testId="audio-blast-pan" min={-1} max={1} step={0.01} value={pan} onChange={setPan} />
          </Row>
        </>
      ) : (
        <Row label={t('audioEdit.blast.unit')}>
          <ScrubNumberField label={t('audioEdit.blast.unit')} testId="audio-blast-unit" min={1} max={4000} step={1} value={unit} onChange={setUnit} />
        </Row>
      )}
      <Row label={t('audioEdit.blast.range')}>
        <ScrubNumberField label={t('audioEdit.blast.range')} testId="audio-blast-range" min={1} max={1024} step={1} value={range} onChange={setRange} />
      </Row>
      <Row label={t('audioEdit.blast.gain')}>
        <ScrubNumberField label={t('audioEdit.blast.gain')} testId="audio-blast-gain" min={0} max={2} step={0.01} value={gain} onChange={setGain} />
      </Row>
      {!('error' in plan) && <p className="rounded-sm bg-well p-2 text-xs leading-snug num" data-testid="audio-blast-result">
        {t('audioEdit.blast.result', { at: format(plan.sound.at), distance: plan.distance.toFixed(2), gain: plan.sound.gain.toFixed(3), pan: plan.sound.pan.toFixed(2) })}
      </p>}
      <p className="text-xs leading-snug text-fg-subtle">{t('audioEdit.blast.hint')}</p>
      {issue && <p className="text-xs text-warning" role="status">{t(`audioEdit.blast.errors.${issue}`)}</p>}
      <Button variant="secondary" className="mt-1" data-testid="audio-blast-bake" disabled={!!issue || state !== 'local'} onClick={() => trigger('animBakeExplosionSound', options)}>
        {t('audioEdit.blast.bake')}
      </Button>
    </div>
  );
}
