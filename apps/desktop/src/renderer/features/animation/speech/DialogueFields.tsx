import { EnumField } from '@allay/ui/editor';
import { useTranslation } from 'react-i18next';
import type { ReactNode } from 'react';
import { speakers, type Span } from '../../../../shared/animation/dialogue';
import { resolveShared } from '../../../../shared/animation/resolve';
import type { AnimationDoc } from '../../../../shared/animation/schema';
import { useProjectStore } from '../../../stores/projectStore';
import { useSoundLibraryStore } from '../../../audio/sound-library';
import { TimeField, useTimeUnits } from '../TimeField';

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-h-row min-w-0 grid-cols-[minmax(76px,28%)_minmax(0,1fr)] items-center gap-2">
      <span className="text-fg-muted">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function SpanFields({ value, onChange, max }: { value: Span; onChange(value: Span): void; max: number }) {
  const { t } = useTranslation();
  const fps = useProjectStore((s) => s.output.fps);
  return (
    <div className="grid grid-cols-2 gap-2">
      {(['from', 'to'] as const).map((key) => (
        <Field key={key} label={t(`speechFlow.${key}`)}>
          <TimeField label={t(`speechFlow.${key}`)} value={value[key]} min={0} max={max} step={1 / fps} decimals={4}
            testId={'dialogue-' + key} onChange={(time) => onChange({ ...value, [key]: time })} />
        </Field>
      ))}
    </div>
  );
}

interface Choice { doc: AnimationDoc; value: string; onChange(value: string): void }

export function SpeakerField({ doc, value, onChange, extra = [] }: Choice & { extra?: { value: string; label: string }[] }) {
  const { t } = useTranslation();
  const actors = speakers(doc);
  const label = t('speechFlow.speaker');
  return (
    <Field label={label}>
      <EnumField value={value} label={label} testId="dialogue-speaker" onChange={onChange}
        options={[...extra, ...actors.map((a) => ({ value: a.id, label: a.name + ' · ' + a.id }))]} />
    </Field>
  );
}

export function VoiceField({ doc, value, onChange }: Choice) {
  const { t, i18n } = useTranslation();
  const events = useSoundLibraryStore((s) => s.events);
  const { format } = useTimeUnits();
  const label = t('speechFlow.audio');
  return (
    <Field label={label}>
      <EnumField value={value} label={label} testId="dialogue-audio" onChange={onChange}
        options={resolveShared(doc).sounds.map((s, i) => {
          const names = events.find((event) => event.id === s.sound)?.names;
          const name = (i18n.language.startsWith('zh') ? names?.['zh-CN'] : names?.en) ?? names?.en ?? s.sound;
          return { value: String(i), label: (i + 1) + ' · ' + format(s.at) + ' · ' + name };
        })} />
    </Field>
  );
}
