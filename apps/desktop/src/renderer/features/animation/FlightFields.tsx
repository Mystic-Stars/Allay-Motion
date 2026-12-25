// 扔出去、坐进去（docs/animation-editor.md 12.14）：选一个图层，按一下就写好关键帧。
import { Button } from '@allay/ui/components/button';
import { EnumField, ScrubNumberField } from '@allay/ui/editor';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { isObject } from '../../../shared/animation/creatures';
import { hasSeat, pointed } from '../../../shared/animation/flight';
import type { ResolvedLayer } from '../../../shared/animation/resolve';
import { fxTargets } from '../../../shared/animation/scene3d';
import type { Layer } from '../../../shared/animation/schema';
import { trigger } from '../../app/registry';
import { useEditDoc } from './composition';
import { patchLayer, Row } from './InspectorFields';

const NONE = '-';

/** 物品的放法：平常的、掉在地上的、扔出去的 */
export function ItemModeFields({ layer }: { layer: Extract<ResolvedLayer, { type: 'item' }> }) {
  const { t } = useTranslation();
  if (layer.shatter) return null;
  return (
    <>
      <Row label={t('anim.flight.mode')}>
        <EnumField value={layer.mode ?? NONE} label={t('anim.flight.mode')} testId="anim-item-mode" options={[NONE, 'dropped', 'thrown'].map((value) => ({ value, label: t(`anim.flight.modes.${value === NONE ? 'plain' : value}`) }))}
          onChange={(v) => patchLayer(layer.id, { mode: v === NONE ? undefined : v, ...(v !== 'dropped' && { amount: undefined }) })} />
      </Row>
      {layer.mode === 'dropped' && <Row label={t('anim.flight.amount')}>
        <ScrubNumberField value={layer.amount ?? 1} min={1} max={64} step={1} label={t('anim.flight.amount')} testId="anim-item-amount" onChange={(v) => patchLayer(layer.id, { amount: v > 1 ? Math.round(v) : undefined })} />
      </Row>}
    </>
  );
}

/** 在播放头处扔向另一个图层：箭、三叉戟、扔出去的物品 */
export function ThrowField({ layer }: { layer: ResolvedLayer }) {
  const { t } = useTranslation();
  const doc = useEditDoc();
  const [picked, pick] = useState<string | null>(null);
  if (!doc || !(pointed(layer) || (layer.type === 'item' && layer.mode === 'thrown'))) return null;
  const targets = fxTargets(doc, layer.id).filter((l) => l.type !== 'light');
  if (targets.length === 0) return <p className="py-1.5 text-xs leading-snug text-fg-subtle">{t('anim.flight.noTarget')}</p>;
  const target = targets.find((l) => l.id === picked) ?? targets[0]!;
  return (
    <Row label={t('anim.flight.target')}>
      <div className="grid grid-cols-[1fr_auto] gap-[5px]">
        <EnumField value={target.id} label={t('anim.flight.target')} testId="anim-throw-target" options={targets.map((l) => ({ value: l.id, label: l.name }))} onChange={pick} />
        <Button size="sm" variant="secondary" title={t('anim.flight.throwHint')} data-testid="anim-throw" onClick={() => trigger('animThrowLayer', { layer: layer.id, target: target.id })}>{t('anim.flight.throw')}</Button>
      </div>
    </Row>
  );
}

/** 坐进船或矿车：没有能坐的图层时不显示 */
export function RideField({ layer, lead }: { layer: Extract<ResolvedLayer, { type: 'player' | 'entity' }>; lead?: React.ReactNode }) {
  const { t } = useTranslation();
  const doc = useEditDoc();
  if (!doc || (layer.type === 'entity' && isObject(layer.entity))) return null;
  const seats = fxTargets(doc, layer.id).filter((l: Layer) => hasSeat(l));
  if (seats.length === 0) return null;
  const current = seats.find((l) => l.id === layer.parent)?.id ?? NONE;
  return (
    <Row label={t('anim.flight.ride')} lead={lead}>
      <EnumField value={current} label={t('anim.flight.ride')} testId="anim-ride" options={[...(current === NONE ? [{ value: NONE, label: t('anim.flight.standing') }] : []), ...seats.map((l) => ({ value: l.id, label: l.name }))]}
        onChange={(v) => v !== NONE && v !== current && trigger('animRideLayer', { layer: layer.id, on: v })} />
    </Row>
  );
}
