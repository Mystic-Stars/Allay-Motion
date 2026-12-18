import { Switch } from '@allay/ui/components/switch';
import { EnumField, ScrubNumberField } from '@allay/ui/editor';
import { useTranslation } from 'react-i18next';
import { type Layer } from '../../../shared/animation/schema';
import { Row, Group, patchLayer } from './InspectorFields';

/** 局部遮罩以图层宽高为基准，和舞台上的手柄共用百分比。 */
export function MaskSection({ layer }: { layer: Extract<Layer, { type: 'image' | 'rect' | 'ellipse' | 'line' | 'shape' }> }) {
  const { t } = useTranslation();
  const { mask } = layer;
  const update = (patch: Partial<NonNullable<typeof mask>>) => patchLayer(layer.id, { mask: { ...mask, ...patch } });
  return (
    <Group id="mask" title={t('anim.mask.title')} extra={
      <Switch checked={!!mask} aria-label={t('anim.mask.title')} data-testid="anim-mask" onCheckedChange={(on) => patchLayer(layer.id, { mask: on ? { shape: 'ellipse' } : null })} />
    }>
      {mask && (
        <>
          <p className="text-xs text-fg-subtle">{t('anim.mask.move')}</p>
          <Row label={t('anim.mask.shape')}>
            <EnumField value={mask.shape} label={t('anim.mask.shape')} options={['rect', 'ellipse'].map((value) => ({ value, label: t(`anim.layerTypes.${value}`) }))} onChange={(v) => update({ shape: v === 'rect' ? 'rect' : 'ellipse' })} />
          </Row>
          {(['width', 'height', 'x', 'y', 'feather'] as const).map((field) => {
            const position = field === 'x' || field === 'y';
            const label = t(position ? `anim.propNames.${field}` : field === 'feather' ? 'anim.mask.feather' : `anim.props.${field}`);
            return (
              <Row key={field} label={label}>
                <ScrubNumberField label={label} value={mask[field]} unit="%" min={position ? -200 : field === 'feather' ? 0 : 1} max={position ? 200 : field === 'feather' ? 100 : 400} step={1} testId={`anim-mask-${field}`} onChange={(v) => update({ [field]: v })} />
              </Row>
            );
          })}
          <Row label={t('anim.mask.invert')}>
            <Switch checked={mask.invert} aria-label={t('anim.mask.invert')} data-testid="anim-mask-invert" onCheckedChange={(invert) => update({ invert })} />
          </Row>
        </>
      )}
    </Group>
  );
}
