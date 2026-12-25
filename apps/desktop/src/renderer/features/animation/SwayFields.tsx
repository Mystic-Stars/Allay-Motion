// 延迟跟随和披风（docs/animation-editor.md 6.30）。
import { BooleanField, ColorField, ScrubNumberField, TextureField } from '@allay/ui/editor';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { ResolvedLayer } from '../../../shared/animation/resolve';
import { SwaySchema, type Sway } from '../../../shared/animation/schema';
import { useProjectStore } from '../../stores/projectStore';
import { patchLayer, Row } from './InspectorFields';

const SWAY = [
  { key: 'amount', min: 0, max: 3, step: 0.05, unit: '×' },
  { key: 'lag', min: 0.02, max: 1, step: 0.01, unit: 's' },
  { key: 'bounce', min: 0, max: 1, step: 0.01 },
  { key: 'hang', min: 0, max: 1, step: 0.01 },
  { key: 'limit', min: 1, max: 120, step: 1, unit: '°' },
] as const;

/** 一个部件或一块骨骼的延迟跟随；onChange(undefined) 是关掉 */
export function SwayFields({ sway, lead, onChange }: { sway: Sway | undefined; lead?: ReactNode; onChange(sway: Sway | undefined): void }) {
  const { t } = useTranslation();
  return (
    <>
      <Row label={t('anim.sway.on')} lead={lead}>
        <span title={t('anim.sway.hint')}><BooleanField value={!!sway} label={t('anim.sway.on')} testId="anim-sway-on" onChange={(on) => onChange(on ? SwaySchema.parse({}) : undefined)} /></span>
      </Row>
      {sway && SWAY.map(({ key, ...field }) => (
        <Row key={key} label={t(`anim.sway.${key}`)} lead={lead}>
          <ScrubNumberField {...field} value={sway[key]} label={t(`anim.sway.${key}`)} testId={`anim-sway-${key}`} onChange={(v) => onChange({ ...sway, [key]: v })} />
        </Row>
      ))}
    </>
  );
}

export function CapeFields({ layer }: { layer: Extract<ResolvedLayer, { type: 'player' }> }) {
  const { t } = useTranslation();
  const fileNames = useProjectStore((s) => s.fileNames);
  const { cape } = layer;
  const set = (patch: Partial<NonNullable<typeof cape>>) => patchLayer(layer.id, { cape: { ...cape, ...patch } });
  return (
    <>
      <Row label={t('anim.cape.on')}>
        <BooleanField value={!!cape} label={t('anim.cape.on')} testId="anim-cape-on" onChange={(on) => patchLayer(layer.id, { cape: on ? {} : undefined })} />
      </Row>
      {cape && <>
        <Row label={t('anim.cape.texture')}>
          <TextureField value={cape.texture} onChange={(texture) => set({ texture })} allowFile fileNames={fileNames} label={t('anim.cape.texture')} testId="anim-cape-texture" />
        </Row>
        {cape.texture === '' && <Row label={t('anim.cape.color')}>
          <ColorField value={cape.color} onChange={(color) => set({ color })} label={t('anim.cape.color')} testId="anim-cape-color" />
        </Row>}
        <Row label={t('anim.cape.amount')}>
          <ScrubNumberField value={cape.amount} min={0} max={3} step={0.05} unit="×" label={t('anim.cape.amount')} testId="anim-cape-amount" onChange={(amount) => set({ amount })} />
        </Row>
      </>}
    </>
  );
}
