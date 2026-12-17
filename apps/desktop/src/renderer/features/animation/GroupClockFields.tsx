import { TimeField, useTimeUnits } from './TimeField';
import { Button } from '@allay/ui/components/button';
import { freezeAt, moveRemapKey, retimeSegment, segmentAt } from '../../../shared/animation/remap';
import { timeShifts } from '../../../shared/animation/resolve';
import { useTransportStore } from '../../stores/transportStore';
import { useAnimationUi } from './uiState';
import { Switch } from '@allay/ui/components/switch';
import { ScrubNumberField } from '@allay/ui/editor';
import { ICON } from '@allay/ui/lib/icons';
import { Diamond } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import { KEY_EPSILON, keyIndexAt, sampleTrack } from '../../../shared/animation/edit';
import { MAX_ANIMATION_DURATION, type AnimationDoc, type Layer } from '../../../shared/animation/schema';
import { easeEval } from './easeEval';
import { useEditTime, editDuration } from './composition';
import { Row, patchLayer } from './InspectorFields';

/** 重映射键的横坐标在父时间轴上，纵坐标是要采样的组内秒数。 */
export function GroupClockFields({ doc, layer }: { doc: AnimationDoc; layer: Extract<Layer, { type: 'group' }> }) {
  const { t } = useTranslation();
  const time = useEditTime();
  const { format } = useTimeUnits();
  const duration = editDuration(doc);
  const offset = layer.offset ?? 0;
  const keys = layer.remap?.keys ?? [];
  const inside = useAnimationUi((s) => s.inside);
  const segment = layer.remap ? segmentAt(layer.remap, time) : -1;
  const a = keys[segment];
  const b = keys[segment + 1];
  const end = layer.remap ? Math.min(duration, (timeShifts(doc, inside).get(layer.id) ?? 0) + MAX_ANIMATION_DURATION) : duration;
  const maxEnd = Math.min(end, keys[segment + 2] ? keys[segment + 2]!.t - KEY_EPSILON : end);
  const index = keyIndexAt(layer.remap, time);
  const local = Math.max(0, Math.min(MAX_ANIMATION_DURATION, sampleTrack(layer.remap, time - offset, time, easeEval)));
  const patch = (fields: Record<string, unknown>) => patchLayer(layer.id, fields);
  const write = (v: number) => {
    const next = [...keys];
    if (index < 0) next.push({ t: time, v });
    else next[index] = { ...next[index]!, v };
    patch({ remap: { keys: next.sort((a, b) => a.t - b.t) } });
  };
  const frozen = layer.remap && !layer.locked ? freezeAt(layer.remap, time, easeEval) : null;
  const setSpeed = (v: number) => {
    if (!layer.remap || !a || !b) return;
    const span = b.t - a.t;
    const speed = Math.max(-a.v / span, Math.min((MAX_ANIMATION_DURATION - a.v) / span, v));
    const next = retimeSegment(layer.remap, segment, speed);
    if (next) patch({ remap: next });
  };
  const setSpan = (seconds: number) => {
    if (!a || !layer.remap) return;
    const next = moveRemapKey(layer.remap, segment + 1, a.t + seconds, a.t, end);
    if (next) patch({ remap: next });
  };
  const toggle = () => {
    if (index < 0) write(local);
    else patch({ remap: keys.length > 1 ? { keys: keys.filter((_, i) => i !== index) } : null });
  };
  const remap = (on: boolean) => {
    if (!on) return patch({ remap: null });
    const start = Math.max(0, Math.min(duration, offset));
    const end = Math.max(start, Math.min(duration, MAX_ANIMATION_DURATION + offset));
    const times = end > start ? [start, end] : [start];
    patch({ offset: null, remap: { keys: times.map((t) => ({ t, v: Math.min(MAX_ANIMATION_DURATION, Math.max(0, t - offset)) })) } });
  };
  return (
    <>
      <Row label={t('anim.composition.length')}>
        <div className="flex items-center gap-2">
          <Switch checked={layer.length !== undefined} aria-label={t('anim.composition.length')} data-testid="anim-group-limit" onCheckedChange={(on) => patch({ length: on ? duration : null })} />
          {layer.length !== undefined && <TimeField value={layer.length} min={1 / 240} max={MAX_ANIMATION_DURATION} step={0.01} decimals={5} minDecimals={2} label={t('anim.composition.length')} testId="anim-group-length" onChange={(length) => patch({ length })} />}
        </div>
      </Row>
      {!layer.remap && (
        <Row label={t('anim.composition.offset')}>
          <TimeField value={offset} min={-MAX_ANIMATION_DURATION} max={MAX_ANIMATION_DURATION} step={0.01} minDecimals={2} label={t('anim.composition.offset')} testId="anim-group-offset" onChange={(v) => patch({ offset: v || null })} />
        </Row>
      )}
      <Row label={t('anim.composition.remap')}>
        <Switch checked={!!layer.remap} aria-label={t('anim.composition.remap')} data-testid="anim-group-remap" onCheckedChange={remap} />
      </Row>
      {layer.remap && (
        <>
          <Row label={t('anim.composition.local')} lead={
            <button type="button" aria-pressed={index >= 0} aria-label={t(index >= 0 ? 'anim.props.removeKey' : 'anim.props.addKey', { prop: t('anim.composition.local') })} className="grid size-5 shrink-0 place-items-center rounded-sm hover:bg-control aria-pressed:text-primary" data-testid="anim-remap-key" onClick={toggle}>
              <Diamond size={ICON.xs} weight={index >= 0 ? 'fill' : 'regular'} />
            </button>
          }>
            <TimeField value={local} min={0} max={MAX_ANIMATION_DURATION} step={0.01} decimals={5} minDecimals={2} label={t('anim.composition.local')} testId="anim-remap-value" onChange={write} />
          </Row>
          {a && b && !layer.locked && (
            <>
              <Row label={t('anim.quick.speed')}>
                <div className="flex min-w-0 items-center gap-1">
                  <ScrubNumberField value={(b.v - a.v) / (b.t - a.t)} commitOnBlur onEditStart={() => useTransportStore.getState().setPlaying(false)} step={0.05} decimals={4} minDecimals={2} unit="×" label={t('anim.quick.speed')} testId="anim-remap-speed" onChange={setSpeed} />
                  <Button variant="secondary" size="sm" data-testid="anim-remap-freeze" disabled={!frozen} onClick={() => frozen && patch({ remap: frozen })}>{t('anim.quick.freeze')}</Button>
                </div>
              </Row>
              {maxEnd >= a.t + KEY_EPSILON && (
                <Row label={t('anim.quick.span')}>
                  <TimeField value={b.t - a.t} min={KEY_EPSILON} max={maxEnd - a.t} step={0.01} decimals={5} minDecimals={2} label={t('anim.quick.span')} testId="anim-remap-span" onChange={setSpan} />
                </Row>
              )}
              <p className="text-xs text-fg-subtle">{t('anim.quick.segment', { start: format(a.t), end: format(b.t) })}</p>
            </>
          )}
          {(!a || !b) && <p className="text-xs text-fg-subtle">{t('anim.composition.remapHint')}</p>}
        </>
      )}
    </>
  );
}
