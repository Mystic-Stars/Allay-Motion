import { ColorField, ScrubNumberField } from '@allay/ui/editor';
import { useTranslation } from 'react-i18next';
import { ShadowStyleSchema, type ShadowStyle, type Layer } from '../../../shared/animation/schema';
import { Row, patchLayer } from './InspectorFields';

/** 效果的字段（整组合成与调整层）：发光半径、着色颜色、投影样式（颜色、距离、角度、模糊） */
export function EffectFields({ layer }: { layer: Extract<Layer, { type: 'group' | 'adjust' }> }) {
  const { t } = useTranslation();
  const s = ShadowStyleSchema.parse(layer.shadowStyle ?? {});
  const shadow = (patch: Partial<ShadowStyle>) => patchLayer(layer.id, { shadowStyle: { ...s, ...patch } });
  return (
    <>
      <Row label={t('anim.props.glowRadius')}>
        <ScrubNumberField value={layer.glowRadius ?? 24} min={0} max={512} step={1} label={t('anim.props.glowRadius')} testId="anim-glow-radius" onChange={(v) => patchLayer(layer.id, { glowRadius: v === 24 ? null : v })} />
      </Row>
      <Row label={t('anim.props.tintColor')}>
        <ColorField value={layer.tintColor ?? '#FFFFFF'} onChange={(v) => patchLayer(layer.id, { tintColor: v.toUpperCase() === '#FFFFFF' ? null : v })} label={t('anim.props.tintColor')} testId="anim-tint-color" />
      </Row>
      <Row label={t('anim.props.shadowStyle')}>
        <div className="grid grid-cols-[1fr_1fr] gap-[5px]" data-testid="anim-shadow-style">
          <ColorField value={s.color} onChange={(v) => shadow({ color: v })} label={t('anim.props.shadowColor')} testId="anim-shadow-color" />
          <ScrubNumberField value={s.distance} min={0} max={1000} step={1} lead={t('anim.props.shadowDistanceShort')} label={t('anim.props.shadowDistance')} testId="anim-shadow-distance" onChange={(v) => shadow({ distance: v })} />
          <ScrubNumberField value={s.angle} min={-360} max={360} step={1} unit="°" lead={t('anim.props.shadowAngleShort')} label={t('anim.props.shadowAngle')} testId="anim-shadow-angle" onChange={(v) => shadow({ angle: v })} />
          <ScrubNumberField value={s.radius} min={0} max={512} step={1} lead={t('anim.props.shadowRadiusShort')} label={t('anim.props.shadowRadius')} testId="anim-shadow-radius" onChange={(v) => shadow({ radius: v })} />
        </div>
      </Row>
    </>
  );
}
