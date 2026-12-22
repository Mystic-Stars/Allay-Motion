import { Button } from '@allay/ui/components/button';
import { EnumField, ScrubNumberField } from '@allay/ui/editor';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@allay/ui/components/select';
import { useTranslation } from 'react-i18next';
import { PickWhip } from './PickWhip';
import { type AnimationDoc, type AnimProp, type Layer } from '../../../shared/animation/schema';
import { canLink } from '../../../shared/animation/property-links';
import { sceneOf } from '../../../shared/animation/scene3d';
import { propLabel, Row, patchLayer, shownProps } from './InspectorFields';

export function LinkFields({ doc, layer, prop }: { doc: AnimationDoc; layer: Layer; prop: AnimProp }) {
  const { t } = useTranslation();
  const link = layer.links?.[prop];
  const sources = doc.layers;
  const available = (l: Layer) => shownProps(l, sceneOf(doc, l.id) !== null).filter((p) => canLink(doc.layers, layer.id, prop, l, p));
  const source = sources.find((l) => l.id === link?.source);
  const name = (l: Layer) => sources.some((other) => other.name === l.name && other.id !== l.id) ? `${l.name} · ${l.id}` : l.name;
  const update = (next?: typeof link) => {
    const links = { ...layer.links };
    if (next) links[prop] = next;
    else delete links[prop];
    patchLayer(layer.id, { links: Object.keys(links).length ? links : null });
  };
  const pick = (id: string) => {
    const l = sources.find((item) => item.id === id);
    if (!l) return;
    const props = available(l);
    const desired = link?.prop ?? prop;
    if (props.length) update({ source: l.id, prop: props.includes(desired) ? desired : props[0]!, factor: link?.factor ?? 1, offset: link?.offset ?? 0 });
  };
  return (
    <div className="grid gap-1 border-l border-primary/40 pl-2">
      <Row label={t('anim.links.source')} lead={<PickWhip label={t('anim.links.pick')} testId={`anim-source-whip-${prop}`} canPick={(id) => { const l = sources.find((item) => item.id === id); return !!l && available(l).length > 0; }} onPick={pick} />}>
        <Select value={link?.source ?? ''} onValueChange={(id) => pick(String(id))}>
          <SelectTrigger className="w-full" aria-label={t('anim.links.source')} data-testid={`anim-source-${prop}`}><SelectValue>{source ? name(source) : t('anim.links.choose')}</SelectValue></SelectTrigger>
          <SelectContent>
            {sources.map((l) => <SelectItem key={l.id} value={l.id} disabled={!available(l).length} data-testid={`anim-source-option-${l.id}`}>{name(l)}</SelectItem>)}
          </SelectContent>
        </Select>
      </Row>
      {link && source && <>
        <Row label={t('anim.links.property')}>
          <EnumField value={link.prop} options={available(source).map((p) => ({ value: p, label: propLabel(t, source, p) }))} label={t('anim.links.property')} testId={`anim-from-${prop}`} onChange={(p) => update({ ...link, prop: p as AnimProp })} />
        </Row>
        <Row label={t('anim.links.factor')}>
          <ScrubNumberField value={link.factor} min={-10000} max={10000} step={0.01} decimals={4} label={t('anim.links.factor')} testId={`anim-factor-${prop}`} onChange={(factor) => update({ ...link, factor })} />
        </Row>
        <Row label={t('anim.links.offset')}>
          <ScrubNumberField value={link.offset} min={-1000000} max={1000000} step={0.1} decimals={4} label={t('anim.links.offset')} testId={`anim-offset-${prop}`} onChange={(offset) => update({ ...link, offset })} />
        </Row>
        <Button size="sm" variant="ghost" data-testid={`anim-unlink-${prop}`} onClick={() => update()}>{t('anim.links.unlink')}</Button>
      </>}
    </div>
  );
}
