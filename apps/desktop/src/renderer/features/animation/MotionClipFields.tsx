// 独立实例编辑。操作仅改变选中的片段，除非用户明确选择顺排或烘焙。
import { Button } from '@allay/ui/components/button';
import { Input } from '@allay/ui/components/misc';
import { Switch } from '@allay/ui/components/switch';
import { BooleanField, EnumField, ScrubNumberField } from '@allay/ui/editor';
import { cn } from '@allay/ui/lib/utils';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { availableMotionParts, motionFits, motionPartsOf, takesMotions, type MotionAction, type MotionPatch, type MotionRole } from '../../../shared/animation/motion-clips';
import { motionClipEnd } from '../../../shared/animation/motion-math';
import { round } from '../../../shared/animation/edit';
import { MAX_ANIMATION_DURATION, type AnimationDoc, type MotionClip, type MotionPart } from '../../../shared/animation/schema';
import { trigger } from '../../app/registry';
import { useProjectStore } from '../../stores/projectStore';
import { editTime } from './composition';
import { Group, jointName, Row } from './InspectorFields';
import { selectMotion, useMotionSelection } from './motionActions';
import { motionExtension } from './motionDuration';
import { MotionCoordination } from './MotionCoordination';
import { MotionPackFields } from './MotionPackFields';
import { currentAnimation } from './source';
import { useTimeUnits } from './TimeField';
import { useAnimationUi } from './uiState';

interface Props { doc: AnimationDoc; role: MotionRole }

export function MotionClipFields({ doc, role }: Props) {
  const { t } = useTranslation();
  const id = useMotionSelection((s) => s.layer === role.id ? s.id : '');
  const clips = role.motionClips ?? [];
  const selected = clips.find((o) => o.id === id) ?? clips.at(-1);
  return (
    <Group id="motion-clips" title={t('clipsFlow.title')}>
      {!doc.cover && <MotionCoordination doc={doc} role={role} selected={selected} />}
      {selected && <div data-motion-inspector="" data-testid="motion-inspector">
        <Row label={t('clipsFlow.clip')}>
          <EnumField testId="motion-current" label={t('clipsFlow.clip')} value={selected.id}
            options={clips.map((c, i) => ({ value: c.id, label: `${i + 1} · ${c.name}` })).reverse()}
            onChange={(id) => selectMotion(role.id, id)} />
        </Row>
        <MotionEditor key={selected.id} doc={doc} role={role} clip={selected} />
        <div className="grid grid-cols-2 gap-1.5 py-1">
          <Button variant="secondary" size="sm" disabled={clips.length < 2} title={t('clipsFlow.sequenceHint')} data-testid="motion-sequence" onClick={() => trigger('animSequenceMotionClips', { layer: role.id })}>{t('clipsFlow.sequence')}</Button>
          <Button variant="secondary" size="sm" disabled={!clips.some((o) => !o.off && o.weight > 0)} title={t('clipsFlow.bakeHint')} data-testid="motion-bake" onClick={() => trigger('animBakeMotionClips', { layer: role.id })}>{t('clipsFlow.bake')}</Button>
        </div>
      </div>}
      <MotionPackFields doc={doc} role={role} />
      <p className="pt-1 text-xs leading-snug text-fg-subtle">{t(selected ? 'clipsFlow.editHint' : 'clipsFlow.insertHint')}</p>
    </Group>
  );
}

function MotionEditor({ doc, role, clip: o }: Props & { clip: MotionClip }) {
  const { t } = useTranslation();
  const { format } = useTimeUnits();
  const fps = useProjectStore((s) => s.output.fps);
  const inside = useAnimationUi((s) => s.inside);
  const extension = motionExtension(doc, role, o, inside, fps);
  const [picked, pick] = useState(role.id);
  const choices = doc.layers.filter(takesMotions).filter((l) => !l.locked && motionFits(l, o));
  const target = choices.find((l) => l.id === picked)?.id ?? role.id;
  const clips = role.motionClips!;
  const parts = availableMotionParts(role, o);
  const mask = o.mask ?? parts;
  const i = clips.indexOf(o);
  const change = (action: MotionAction) => trigger('animEditMotionClip', { layer: role.id, id: o.id, action });
  const set = (patch: MotionPatch) => change({ kind: 'edit', patch });
  const label = (p: MotionPart) => ['face', 'stride', 'grip', 'root'].includes(p) ? t(`clipsFlow.parts.${p}`) : t(`anim.role.${jointName(role, p)}`);
  const seconds = (p: 'at' | 'fadeIn' | 'hold' | 'fadeOut') => {
    const title = t(p === 'at' ? 'anim.overlays.at' : `anim.clips.${p}`);
    return <Row label={title}>
      <ScrubNumberField testId={`motion-${p}`} label={title} min={0} max={p === 'hold' || p === 'at' ? MAX_ANIMATION_DURATION : 10} step={0.01} decimals={3}
        value={o[p]} unit={t('anim.quick.secondsUnit')} onChange={(v) => set({ [p]: v })} />
    </Row>;
  };
  return (
    <>
      <div className="flex min-h-row items-center gap-2">
        <Input key={o.name} defaultValue={o.name} maxLength={60} aria-label={t('anim.clips.name')} data-testid="motion-instance-name"
          onBlur={(e) => {
            const name = e.currentTarget.value.trim();
            if (name && name !== o.name) set({ name });
            else e.currentTarget.value = o.name;
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') e.currentTarget.value = o.name;
            if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
          }} />
        <Switch checked={!o.off} onCheckedChange={(on) => set({ off: !on })} aria-label={t('anim.overlays.on')} data-testid="motion-enabled" />
      </div>
      <p className={cn('py-1 text-xs leading-snug', extension ? 'text-warning' : 'text-fg-subtle')}>
        {t('clipsFlow.range', { from: round(o.at, 3), to: round(motionClipEnd(o), 3) })}
        {extension && t('clipsFlow.beyond')}
      </p>
      {extension && ('reason' in extension ? (
        <p className="pb-1 text-xs leading-snug text-fg-muted" data-testid="motion-extend-hint">{t(`clipsFlow.extendHint.${extension.reason}`)}</p>
      ) : (
        <Button size="xs" variant="secondary" data-testid="motion-extend-duration" onClick={() => {
          const current = currentAnimation();
          if (current?.doc !== doc || current.issues.length || useAnimationUi.getState().inside || useProjectStore.getState().output.fps !== fps) return;
          trigger('animUpdateDoc', { duration: extension.duration });
        }}>{t('clipsFlow.extend', { end: format(extension.duration) })}</Button>
      ))}
      {seconds('at')}
      <Row label={t('anim.role.speed')}>
        <ScrubNumberField testId="motion-speed" label={t('anim.role.speed')} min={0.1} max={10} step={0.05} decimals={3} unit="×" value={o.speed} onChange={(speed) => set({ speed })} />
      </Row>
      <Row label={t('anim.clips.repeat')}>
        <ScrubNumberField testId="motion-repeat" label={t('anim.clips.repeat')} min={1} max={100} decimals={0} step={1} value={o.repeat} onChange={(v) => set({ repeat: Math.round(v) })} />
      </Row>
      <Row label={t('anim.clips.mirror')}>
        <BooleanField testId="motion-mirror" label={t('anim.clips.mirror')} value={o.mirror} onChange={(mirror) => set({ mirror })} />
      </Row>
      {o.keep.length > 0 && <Row label={t('anim.clips.inPlace')}>
        <BooleanField testId="motion-in-place" label={t('anim.clips.inPlace')} value={o.inPlace} onChange={(inPlace) => set({ inPlace })} />
      </Row>}
      <Row label={t('anim.overlays.mode')}>
        <EnumField testId="motion-mode" label={t('anim.overlays.mode')} value={o.mode} options={['replace', 'add'].map((value) => ({ value, label: t(`anim.overlays.modes.${value}`) }))} onChange={(v) => set({ mode: v === 'add' ? 'add' : 'replace' })} />
      </Row>
      <Row label={t('anim.overlays.strength')}>
        <ScrubNumberField testId="motion-weight" fill label={t('anim.overlays.strength')} min={0} max={1} step={0.01} value={o.weight} onChange={(weight) => set({ weight })} />
      </Row>
      <Row label={t('anim.overlays.parts')}>
        <div className="flex flex-wrap gap-1" role="group" aria-label={t('anim.overlays.parts')}>
          {parts.map((p) => {
            const on = mask.includes(p);
            const next = on ? mask.filter((k) => k !== p) : [...mask, p];
            return <button type="button" key={p} data-testid={`motion-part-${p}`} aria-pressed={on} disabled={on && mask.length === 1}
              className="h-6 rounded-sm bg-control px-1.5 text-xs text-fg-muted hover:text-foreground aria-pressed:bg-control-hi aria-pressed:text-foreground"
              onClick={() => set({ mask: next.length === motionPartsOf(o).length ? null : next })}>{label(p)}</button>;
          })}
        </div>
      </Row>
      {seconds('fadeIn')}
      {seconds('hold')}
      {seconds('fadeOut')}
      <div className="grid grid-cols-2 gap-1.5 py-1">
        <Button variant="secondary" size="sm" data-testid="motion-raise" disabled={i === clips.length - 1} onClick={() => change({ kind: 'raise' })}>{t('clipsFlow.raise')}</Button>
        <Button variant="secondary" size="sm" data-testid="motion-lower" disabled={i === 0} onClick={() => change({ kind: 'lower' })}>{t('clipsFlow.lower')}</Button>
      </div>
      <Row label={t('clipsFlow.target')}>
        <EnumField label={t('clipsFlow.target')} testId="motion-target" value={target} options={choices.map((l) => ({ value: l.id, label: l.name }))} onChange={pick} />
      </Row>
      <div className="grid grid-cols-2 gap-1.5 py-1">
        <Button variant="secondary" size="sm" data-testid="motion-copy" onClick={() => change({ kind: 'copy', target, at: editTime() })}>{t('clipsFlow.copy')}</Button>
        <Button variant="secondary" size="sm" data-testid="motion-move" onClick={() => change({ kind: 'move', target, at: editTime() })}>{t('clipsFlow.move')}</Button>
      </div>
      <Button variant="ghost" size="sm" className="w-full text-danger" data-testid="motion-remove" onClick={() => change({ kind: 'remove' })}>{t('clipsFlow.remove')}</Button>
    </>
  );
}
