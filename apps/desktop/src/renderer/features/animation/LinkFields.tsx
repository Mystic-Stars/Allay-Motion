import { Button } from '@allay/ui/components/button';
import { Input } from '@allay/ui/components/misc';
import { EnumField, ScrubNumberField } from '@allay/ui/editor';
import { ICON } from '@allay/ui/lib/icons';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@allay/ui/components/select';
import { X } from '@phosphor-icons/react';
import { useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { PickWhip } from './PickWhip';
import { FORMULA_MAX, FORMULA_NAMES, isInputName, parseFormula } from '../../../shared/animation/formula';
import { type AnimationDoc, type AnimProp, type AnyLink, type FormulaLink, type Layer } from '../../../shared/animation/schema';
import { canLink, formulaProblems } from '../../../shared/animation/property-links';
import { resolveShared } from '../../../shared/animation/resolve';
import { sceneOf } from '../../../shared/animation/scene3d';
import { useProjectStore } from '../../stores/projectStore';
import { easeEval } from './easeEval';
import { propLabel, Row, patchLayer, shownProps } from './InspectorFields';

interface Source {
  source: string;
  prop: AnimProp;
}

/** 选来源：图层和它的哪个属性。suffix 区分同一条链接里的几个输入 */
function SourceFields({ doc, layer, prop, from, label, suffix = '', extra, onChange }: { doc: AnimationDoc; layer: Layer; prop: AnimProp; from: Source | undefined; label: string; suffix?: string; extra?: ReactNode; onChange(next: Source): void }) {
  const { t } = useTranslation();
  const sources = doc.layers;
  const available = (l: Layer) => shownProps(l, sceneOf(doc, l.id) !== null).filter((p) => canLink(doc.layers, layer.id, prop, l, p));
  const source = sources.find((l) => l.id === from?.source);
  const name = (l: Layer) => sources.some((other) => other.name === l.name && other.id !== l.id) ? `${l.name} · ${l.id}` : l.name;
  const pick = (id: string) => {
    const l = sources.find((item) => item.id === id);
    if (!l) return;
    const props = available(l);
    const desired = from?.prop ?? prop;
    if (props.length) onChange({ source: l.id, prop: props.includes(desired) ? desired : props[0]! });
  };
  return <>
    <Row label={label} lead={<PickWhip label={t('anim.links.pick')} testId={`anim-source-whip-${prop}${suffix}`} canPick={(id) => { const l = sources.find((item) => item.id === id); return !!l && available(l).length > 0; }} onPick={pick} />} bind={extra}>
      <Select value={from?.source ?? ''} onValueChange={(id) => pick(String(id))}>
        <SelectTrigger className="w-full" aria-label={t('anim.links.source')} data-testid={`anim-source-${prop}${suffix}`}><SelectValue>{source ? name(source) : t('anim.links.choose')}</SelectValue></SelectTrigger>
        <SelectContent>
          {sources.map((l) => <SelectItem key={l.id} value={l.id} disabled={!available(l).length} data-testid={`anim-source-option-${l.id}`}>{name(l)}</SelectItem>)}
        </SelectContent>
      </Select>
    </Row>
    {from && source && (
      <Row label={t('anim.links.property')}>
        <EnumField value={from.prop} options={available(source).map((p) => ({ value: p, label: propLabel(t, source, p) }))} label={t('anim.links.property')} testId={`anim-from-${prop}${suffix}`} onChange={(p) => onChange({ source: from.source, prop: p as AnimProp })} />
      </Row>
    )}
  </>;
}

const EXAMPLES = { limit: (a: string) => `clamp(${a}, 0, 100)`, map: (a: string) => `remap(${a}, 0, 100, 0, 1)`, follow: (a: string) => `delay(${a}, 0.2)`, wave: () => 'sin(t * 2 * pi) * 20' } as const;

function FormulaFields({ doc, layer, prop, link, onChange }: { doc: AnimationDoc; layer: Layer; prop: AnimProp; link: FormulaLink; onChange(next: FormulaLink): void }) {
  const { t } = useTranslation();
  // 写到一半的算式先留在这里，写对了、离开输入框时才存
  const [draft, setDraft] = useState<string | null>(null);
  const names = Object.keys(link.inputs);
  const text = draft ?? link.formula;
  const parsed = parseFormula(text, names);
  const fps = useProjectStore((s) => s.output.fps);
  const problem = useMemo(() => formulaProblems(resolveShared(doc), easeEval, fps, { layer: layer.id, prop })[0], [doc, fps, layer.id, prop]);
  const free = 'abcdefghijklmnopqrsuvwxyz'.split('').find((n) => isInputName(n) && !names.includes(n));
  const commit = (next: string) => {
    if (next !== link.formula && parseFormula(next, names).ok) onChange({ ...link, formula: next });
    if (next === link.formula || parseFormula(next, names).ok) setDraft(null);
  };
  const first = names[0];
  const error = parsed.ok ? null : t(`anim.links.errors.${parsed.code}`, { token: parsed.token, at: parsed.at + 1, names: ['t', 'pi', ...names].join(', '), functions: FORMULA_NAMES.join(', '), max: FORMULA_MAX.chars });
  const warning = !error && draft === null && problem ? t(`anim.links.problems.${problem.problem}`, { t: problem.t.toFixed(2) }) : null;
  return <>
    {names.map((name) => (
      <SourceFields key={name} doc={doc} layer={layer} prop={prop} from={link.inputs[name]} label={t('anim.links.input', { name })} suffix={`-${name}`}
        extra={
          <button type="button" className="grid size-5 shrink-0 place-items-center rounded-sm text-fg-subtle hover:bg-control disabled:opacity-40" title={t(parsed.ok && parsed.reads.has(name) ? 'anim.links.inputUsed' : 'anim.links.removeInput', { name })} aria-label={t('anim.links.removeInput', { name })} disabled={!parsed.ok || parsed.reads.has(name) || draft !== null} data-testid={`anim-input-remove-${prop}-${name}`}
            onClick={() => onChange({ ...link, inputs: Object.fromEntries(Object.entries(link.inputs).filter(([n]) => n !== name)) })}>
            <X size={ICON.xs} />
          </button>
        }
        onChange={(next) => onChange({ ...link, inputs: { ...link.inputs, [name]: next } })} />
    ))}
    {free && names.length < FORMULA_MAX.inputs && (
      <SourceFields key={`+${free}`} doc={doc} layer={layer} prop={prop} from={undefined} label={t('anim.links.addInput', { name: free })} suffix="-new" onChange={(next) => onChange({ ...link, inputs: { ...link.inputs, [free]: next } })} />
    )}
    <Row label={t('anim.links.formula')}>
      <Input className="num w-full" value={text} spellCheck={false} aria-label={t('anim.links.formula')} aria-invalid={!!error} data-testid={`anim-formula-${prop}`}
        onChange={(e) => setDraft(e.currentTarget.value)}
        onBlur={(e) => commit(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit(e.currentTarget.value);
          if (e.key === 'Escape') setDraft(null);
        }} />
    </Row>
    {(error ?? warning) && <p role="status" className={error ? 'text-xs text-danger' : 'text-xs text-warning'} data-testid={`anim-formula-status-${prop}`}>{error ?? warning}</p>}
    <div className="flex flex-wrap gap-1">
      {(Object.keys(EXAMPLES) as (keyof typeof EXAMPLES)[]).map((k) => (
        <Button key={k} size="sm" variant="secondary" disabled={k !== 'wave' && !first} title={EXAMPLES[k](first ?? 'a')} data-testid={`anim-formula-${k}-${prop}`} onClick={() => { setDraft(null); onChange({ ...link, formula: EXAMPLES[k](first ?? 'a') }); }}>{t(`anim.links.examples.${k}`)}</Button>
      ))}
    </div>
    <p className="text-xs text-fg-subtle">{t('anim.links.formulaHint', { functions: FORMULA_NAMES.join(', ') })}</p>
  </>;
}

export function LinkFields({ doc, layer, prop }: { doc: AnimationDoc; layer: Layer; prop: AnimProp }) {
  const { t } = useTranslation();
  const link = layer.links?.[prop];
  const formula = link && 'formula' in link ? link : null;
  const plain = link && !('formula' in link) ? link : null;
  const update = (next?: AnyLink) => {
    const links = { ...layer.links };
    if (next) links[prop] = next;
    else delete links[prop];
    patchLayer(layer.id, { links: Object.keys(links).length ? links : null });
  };
  const own = layer.props[prop];
  const setMode = (mode: string) => {
    if (mode === 'formula' && !formula) update(plain ? { formula: `a * ${plain.factor} + ${plain.offset}`, inputs: { a: { source: plain.source, prop: plain.prop } } } : { formula: String(typeof own === 'number' ? own : 0), inputs: {} });
    if (mode === 'scale' && formula) {
      const from = Object.values(formula.inputs)[0];
      update(from && { ...from, factor: 1, offset: 0 });
    }
  };
  return (
    <div className="grid gap-1 border-l border-primary/40 pl-2">
      <Row label={t('anim.links.mode')}>
        <EnumField value={formula ? 'formula' : 'scale'} options={(['scale', 'formula'] as const).map((value) => ({ value, label: t(`anim.links.modes.${value}`) }))} label={t('anim.links.mode')} testId={`anim-link-mode-${prop}`} onChange={setMode} />
      </Row>
      {formula ? <FormulaFields key={`${layer.id}.${prop}`} doc={doc} layer={layer} prop={prop} link={formula} onChange={update} /> : (
        <SourceFields doc={doc} layer={layer} prop={prop} from={plain ?? undefined} label={t('anim.links.source')} onChange={(next) => update({ factor: 1, offset: 0, ...plain, ...next })} />
      )}
      {plain && <>
        <Row label={t('anim.links.factor')}>
          <ScrubNumberField value={plain.factor} min={-10000} max={10000} step={0.01} decimals={4} label={t('anim.links.factor')} testId={`anim-factor-${prop}`} onChange={(factor) => update({ ...plain, factor })} />
        </Row>
        <Row label={t('anim.links.offset')}>
          <ScrubNumberField value={plain.offset} min={-1000000} max={1000000} step={0.1} decimals={4} label={t('anim.links.offset')} testId={`anim-offset-${prop}`} onChange={(offset) => update({ ...plain, offset })} />
        </Row>
      </>}
      {link && <Button size="sm" variant="ghost" data-testid={`anim-unlink-${prop}`} onClick={() => update()}>{t('anim.links.unlink')}</Button>}
    </div>
  );
}
