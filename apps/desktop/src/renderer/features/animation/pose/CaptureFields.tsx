import { Button } from '@allay/ui/components/button';
import { EnumField, ScrubNumberField } from '@allay/ui/editor';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { MotionPreview } from '../MotionPreview';
import { PARTS, type CapturePart, type CapturePreview, type CaptureSettings, type CaptureSummary } from './protocol';

export function CaptureFigure({ clip }: { clip: CapturePreview }) {
  const { t } = useTranslation();
  const [playing, play] = useState(false);
  const [at, seek] = useState(0);
  const [time, tick] = useState(0);
  const tracks = Object.values(clip.tracks);
  const count = tracks.reduce((n, keys) => n + keys.length, 0);
  const update = (value: number) => { play(false); seek(value); tick(value); };
  return (
    <div className="flex flex-col gap-2" data-testid="pose-preview">
      <div className="flex justify-center rounded-md bg-well">
        <MotionPreview clip={clip} kind="human" playing={playing} at={at} onTick={tick} size={210} />
      </div>
      <div className="flex items-center gap-2">
        <Button variant="secondary" size="sm" data-testid="pose-play" onClick={() => {
          if (playing) update(time);
          else { seek(time >= clip.length ? 0 : time); play(true); }
        }}>{t(playing ? 'poseFlow.pause' : 'poseFlow.play')}</Button>
        <input type="range" className="h-6 min-w-0 flex-1 accent-primary" aria-label={t('poseFlow.scrub')} min={0} max={clip.length} step={0.0001}
          data-testid="pose-time" value={time} onChange={(event) => update(event.currentTarget.valueAsNumber)} />
      </div>
      <div className="num flex justify-between text-xs text-fg-muted">
        <span>{time.toFixed(3)} / {clip.length.toFixed(3)} {t('anim.quick.secondsUnit')}</span>
        <span>{t('poseFlow.keyCount', { count })}</span>
      </div>
      <p className="text-xs leading-snug text-fg-muted">{t('poseFlow.previewHint')}</p>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 grid-cols-[90px_minmax(0,1fr)] items-center gap-1 text-sm">
      <span className="leading-tight text-fg-muted">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

interface Props {
  summary: CaptureSummary;
  settings: CaptureSettings;
  update(settings: CaptureSettings): void;
  mode: 'keys' | 'instance';
  changeMode(mode: 'keys' | 'instance'): void;
}

export function CaptureFields({ summary, settings, update, mode, changeMode }: Props) {
  const { t } = useTranslation();
  const { mapping, first, last } = settings;
  const { names, frames } = summary;
  const patch = (edits: Partial<CaptureSettings>) => update({ ...settings, ...edits });
  const source = names.map((name, index) => ({ value: String(index), label: (index + 1) + ' · ' + name }));
  const optional = [{ value: '-', label: t('poseFlow.skip') }, ...source];
  const label = (part: CapturePart) => part === 'root' ? t('poseFlow.root')
    : part.endsWith('Elbow') || part.endsWith('Knee') ? t(`anim.propNames.${part}`) : t(`anim.role.${part}`);
  const mapped = Object.values(mapping).filter((v) => v !== undefined).length;
  const mapJoint = (part: CapturePart, value: string) => {
    const next = { ...mapping };
    if (value === '-' && part !== 'root') {
      delete next[part];
      if (part === 'rightArm') delete next.rightElbow;
      if (part === 'leftArm') delete next.leftElbow;
      if (part === 'rightLeg') delete next.rightKnee;
      if (part === 'leftLeg') delete next.leftKnee;
    } else next[part] = Number(value);
    patch({ mapping: next });
  };
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
        <Field label={t('poseFlow.first')}>
          <ScrubNumberField label={t('poseFlow.first')} testId="pose-first" value={first + 1} min={1} max={last + 1} decimals={0}
            onChange={(n) => patch({ first: Math.round(n) - 1 })} />
        </Field>
        <Field label={t('poseFlow.last')}>
          <ScrubNumberField label={t('poseFlow.last')} testId="pose-last" value={last + 1} min={first + 1} max={frames} decimals={0}
            onChange={(n) => patch({ last: Math.round(n) - 1 })} />
        </Field>
        <Field label={t('poseFlow.scale')}>
          <ScrubNumberField label={t('poseFlow.scale')} testId="pose-scale" value={settings.scale} min={0.000001} step={0.0001} decimals={6}
            onChange={(scale) => patch({ scale: Math.min(1000, scale) })} />
        </Field>
        <Field label={t('poseFlow.heading')}>
          <ScrubNumberField label={t('poseFlow.heading')} testId="pose-heading" value={settings.heading} min={-180} max={180} unit="°" onChange={(heading) => patch({ heading })} />
        </Field>
        <Field label={t('poseFlow.up')}>
          <EnumField label={t('poseFlow.up')} testId="pose-up" options={['Y', 'Z'].map((axis) => ({ value: axis, label: axis }))}
            value={settings.up} onChange={(up) => patch({ up: up === 'Z' ? 'Z' : 'Y' })} />
        </Field>
        <Field label={t('poseFlow.movement')}>
          <EnumField label={t('poseFlow.movement')} testId="pose-move" value={settings.movement}
            options={['all', 'vertical', 'none'].map((value) => ({ value, label: t(`poseFlow.${value}`) }))}
            onChange={(v) => patch({ movement: v === 'none' || v === 'vertical' ? v : 'all' })} />
        </Field>
        <Field label={t('poseFlow.tolerance')}>
          <ScrubNumberField label={t('poseFlow.tolerance')} testId="pose-tolerance" value={settings.tolerance} min={0} max={10} step={0.1} unit="°"
            onChange={(tolerance) => patch({ tolerance })} />
        </Field>
        <Field label={t('poseFlow.mode')}>
          <EnumField label={t('poseFlow.mode')} testId="pose-mode" value={mode}
            options={['keys', 'instance'].map((value) => ({ value, label: t(`poseFlow.${value}`) }))}
            onChange={(v) => changeMode(v === 'instance' ? 'instance' : 'keys')} />
        </Field>
      </div>
      <p className="text-xs leading-snug text-fg-subtle">{t('poseFlow.accuracy', { limit: Number((settings.tolerance / 400).toFixed(6)) })}</p>
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold">{t('poseFlow.mapping', { mapped, total: PARTS.length })}</span>
        <Button variant="ghost" size="sm" data-testid="pose-reset" onClick={() => patch({ mapping: summary.defaults.mapping, scale: summary.defaults.scale, up: summary.defaults.up })}>
          {t('poseFlow.reset')}
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
        {PARTS.map((part) => (
          <Field key={part} label={label(part)}>
            <EnumField label={label(part)} value={String(mapping[part] ?? '-')} testId={'pose-map-' + part}
              options={part === 'root' ? source : optional} onChange={(value) => mapJoint(part, value)} />
          </Field>
        ))}
      </div>
      <p className="text-xs leading-snug text-fg-muted">{t('poseFlow.mapHint')}</p>
    </div>
  );
}
