// 检查器里的“移动时转身”一组（docs/animation-editor.md 6.21.1）：身体自动朝前进方向。程度是属性 facing，和“进度”一样列在变换里。
import { Switch } from '@allay/ui/components/switch';
import { ScrubNumberField } from '@allay/ui/editor';
import { useTranslation } from 'react-i18next';
import type { Layer } from '../../../shared/animation/schema';
import { trigger } from '../../app/registry';
import { Group, Row } from './InspectorFields';

export function FacingFields({ layer }: { layer: Extract<Layer, { type: 'player' | 'entity' | 'model' }> }) {
  const { t } = useTranslation();
  const { face } = layer;
  const set = (next: object | null) => trigger('animSetFacing', { layer: layer.id, face: next });
  const seconds = (key: 'smooth' | 'lead', max: number) => face && (
    <Row label={t(`anim.facing.${key}`)}>
      <ScrubNumberField value={face[key]} min={0} max={max} step={0.05} unit={t('anim.quick.secondsUnit')} label={t(`anim.facing.${key}`)} testId={`anim-facing-${key}`} onChange={(v) => set({ ...face, [key]: v })} />
    </Row>
  );
  return (
    <Group id="facing" title={t('anim.facing.title')}>
      <Row label={t('anim.facing.on')}>
        <Switch checked={!!face} onCheckedChange={(on) => set(on ? {} : null)} aria-label={t('anim.facing.on')} data-testid="anim-facing-on" />
      </Row>
      {seconds('smooth', 5)}
      {seconds('lead', 2)}
      {face && <p className="pt-1 text-xs leading-snug text-fg-subtle">{t('anim.facing.hint')}</p>}
    </Group>
  );
}
