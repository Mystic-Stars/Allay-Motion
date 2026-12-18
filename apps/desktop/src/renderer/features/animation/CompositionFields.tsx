import { Switch } from '@allay/ui/components/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@allay/ui/components/select';
import { useTranslation } from 'react-i18next';
import { type AnimationDoc, type Layer } from '../../../shared/animation/schema';
import { Row, patchLayer } from './InspectorFields';
import { GroupClockFields } from './GroupClockFields';
import { EffectFields } from './EffectFields';

/** 轨道遮罩按合成内的图层 id 绑定。排除自己与会形成环的来源。 */
export function CompositionFields({ doc, layer }: { doc: AnimationDoc; layer: Layer }) {
  const { t } = useTranslation();
  if (layer.type === 'group') return (
    <>
      <Row label={t('anim.composition.composite')}>
        <Switch checked={!!layer.composite} aria-label={t('anim.composition.composite')} data-testid="anim-group-composite" onCheckedChange={(on) => patchLayer(layer.id, on ? { composite: true } : { composite: null, offset: null, length: null, remap: null })} />
      </Row>
      {layer.composite && <GroupClockFields doc={doc} layer={layer} />}
      {layer.composite && <EffectFields layer={layer} />}
    </>
  );
  if (layer.type === 'null') return null;
  if (layer.type === 'adjust') return <EffectFields layer={layer} />;
  const byId = new Map(doc.layers.map((l) => [l.id, l]));
  const container = (l: Layer) => {
    for (let p = l.parent; p; p = byId.get(p)?.parent) {
      const parent = byId.get(p);
      if (parent?.type === 'group' && parent.composite) return p;
    }
    return undefined;
  };
  const options = doc.layers.filter((l) => {
    if (l.type === 'group' || l.type === 'null' || l.type === 'adjust' || container(layer) !== container(l)) return false;
    for (let id: string | undefined = l.id; id; id = byId.get(id)?.matte?.source) if (id === layer.id) return false;
    return true;
  });
  if (!options.length) return null;
  const matte = layer.matte;
  return (
    <>
      <Row label={t('anim.mask.matte')}>
        <Select value={matte?.source ?? '__none__'} onValueChange={(v) => patchLayer(layer.id, { matte: v === '__none__' ? null : { source: v, mode: matte?.mode ?? 'alpha' } })}>
          <SelectTrigger className="w-full" aria-label={t('anim.mask.matte')} data-testid="anim-matte-source">
            <SelectValue>{(v: unknown) => byId.get(String(v))?.name ?? t('anim.mask.none')}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__none__">{t('anim.mask.none')}</SelectItem>
            {options.map((l) => <SelectItem key={l.id} value={l.id}>{l.name} · {l.id}</SelectItem>)}
          </SelectContent>
        </Select>
      </Row>
      {matte && <Row label={t('anim.mask.invertMatte')}>
        <Switch checked={matte.mode === 'alphaInverted'} aria-label={t('anim.mask.invertMatte')} data-testid="anim-matte-invert" onCheckedChange={(on) => patchLayer(layer.id, { matte: { ...matte, mode: on ? 'alphaInverted' : 'alpha' } })} />
      </Row>}
    </>
  );
}
