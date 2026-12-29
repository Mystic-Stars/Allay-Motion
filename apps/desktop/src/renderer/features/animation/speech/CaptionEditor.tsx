import { Button } from '@allay/ui/components/button';
import { Input, Textarea } from '@allay/ui/components/misc';
import { ColorField, EnumField, FontField, ScrubNumberField, type FontValue } from '@allay/ui/editor';
import { cn } from '@allay/ui/lib/utils';
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { editCaptions, hasRemap, type Viseme } from '../../../../shared/animation/dialogue';
import { splitLayers } from '../../../../shared/animation/layer-edit';
import { docDuration, resolveShared, timeShifts, type ResolvedLayer } from '../../../../shared/animation/resolve';
import { MAX_ANIMATION_DURATION, type AnimationDoc } from '../../../../shared/animation/schema';
import { useProjectStore } from '../../../stores/projectStore';
import { useTransportStore } from '../../../stores/transportStore';
import { useRowWindow } from '../rowWindow';
import { TimeField, useTimeUnits } from '../TimeField';
import type { SpeechProps } from './actions';
import { Field, SpanFields, SpeakerField } from './DialogueFields';

type Text = Extract<ResolvedLayer, { type: 'text' }>;
interface Line { layer: Text; shift: number; from: number; to: number; actor: string }

function captions(doc: AnimationDoc): Line[] {
  const shifts = timeShifts(doc);
  const resolved = resolveShared(doc);
  const names = new Map(doc.layers.map((l) => [l.id, l.name]));
  return resolved.layers.flatMap((layer) => {
    if (layer.type !== 'text') return [];
    const shift = shifts.get(layer.id) ?? 0;
    const from = (layer.from ?? 0) + shift;
    const to = layer.to === undefined ? resolved.duration : layer.to + shift;
    const actor = names.get(layer.dialogue?.speaker ?? '') ?? layer.dialogue?.voice ?? '';
    return [{ layer, shift, from, to, actor }];
  }).sort((a, b) => a.from - b.from);
}

export function CaptionEditor(props: SpeechProps & { select(ids: string[]): void }) {
  const { t } = useTranslation();
  const { doc, selected, select } = props;
  const { format } = useTimeUnits();
  const rows = useMemo(() => captions(doc), [doc]);
  const [keyword, setKeyword] = useState('');
  const [onlyCaptions, setOnlyCaptions] = useState(() => rows.some((r) => r.layer.dialogue) && !rows.some((r) => !r.layer.dialogue && selected.includes(r.layer.id)));
  const [style, showStyle] = useState(false);
  const filtered = useMemo(() => rows.filter(({ layer, actor }) => (!onlyCaptions || layer.dialogue) &&
    (layer.text + ' ' + actor + ' ' + (layer.dialogue?.voice ?? '')).toLowerCase().includes(keyword.trim().toLowerCase())), [rows, keyword, onlyCaptions]);
  const list = useRef<HTMLDivElement>(null);
  const offsets = useMemo(() => Array.from({ length: filtered.length + 1 }, (_, i) => i * 52), [filtered.length]);
  const view = useRowWindow(list, offsets);
  const active = new Set(selected);
  const picked = rows.filter((r) => active.has(r.layer.id));
  const first = picked[0];
  const click = (row: Line, add: boolean) => {
    const id = row.layer.id;
    select(add ? active.has(id) ? selected.filter((l) => l !== id) : [...selected, id] : [id]);
    if (!add && !hasRemap(doc, row.layer)) useTransportStore.getState().setTime(Math.max(0, row.from));
  };
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-5">
      <div className="flex min-w-0 flex-col gap-2">
        <Input value={keyword} onChange={(e) => setKeyword(e.currentTarget.value)} aria-label={t('speechFlow.search')} placeholder={t('speechFlow.search')} data-testid="dialogue-search" />
        <div className="flex flex-wrap items-center gap-1">
          <Button variant="secondary" size="sm" aria-pressed={onlyCaptions} onClick={() => { setOnlyCaptions(!onlyCaptions); select([]); }}>
            {t(onlyCaptions ? 'speechFlow.showText' : 'speechFlow.onlyCaptions')}
          </Button>
          <Button size="sm" variant="ghost" data-testid="dialogue-all" onClick={() => select(filtered.map((r) => r.layer.id))}>{t('speechFlow.all')}</Button>
          <Button size="sm" variant="ghost" disabled={!selected.length} onClick={() => select([])}>{t('speechFlow.clear')}</Button>
        </div>
        <div className="max-h-80 min-h-52 flex-1 overflow-y-auto rounded-md bg-well p-1">
          <div ref={list}>
            <div style={{ height: view.before }} />
            {filtered.slice(view.start, view.end).map((row) => (
              <div key={row.layer.id} className={cn('flex h-[52px] items-center gap-1 rounded-md px-1 hover:bg-control', active.has(row.layer.id) && 'bg-control-hi')}>
                <label className="flex size-6 shrink-0 items-center justify-center">
                  <input type="checkbox" className="accent-primary" aria-label={t('speechFlow.select', { name: row.layer.name })} checked={active.has(row.layer.id)} onChange={() => click(row, true)} />
                </label>
                <button type="button" className="min-w-0 flex-1 rounded-md text-left" aria-pressed={active.has(row.layer.id)}
                  data-testid={'dialogue-row-' + row.layer.id} title={row.layer.text} onClick={(e) => click(row, e.ctrlKey || e.metaKey)}>
                  <span className="flex items-center gap-2 text-xs text-fg-muted">
                    <span className="num shrink-0">{format(row.from)} – {format(row.to)}</span>
                    <span className="truncate text-primary-text">{row.actor}</span>
                  </span>
                  <span className="block truncate">{row.layer.text}</span>
                </button>
              </div>
            ))}
            <div style={{ height: view.after }} />
            {!filtered.length && <p className="p-2 text-fg-muted">{t('speechFlow.noRows')}</p>}
          </div>
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-1">
          <Button size="sm" variant={style ? 'ghost' : 'secondary'} aria-pressed={!style} onClick={() => showStyle(false)}>{t('speechFlow.line')}</Button>
          <Button size="sm" variant={style ? 'secondary' : 'ghost'} aria-pressed={style} data-testid="dialogue-style" onClick={() => showStyle(true)}>{t('speechFlow.style')}</Button>
          <span className="num ml-auto text-fg-muted">{t('speechFlow.selected', { count: picked.length })}</span>
        </div>
        {!first ? <p className="text-fg-muted">{t('speechFlow.pick')}</p> : picked.some((r) => r.layer.locked) ?
          <p role="alert" className="text-warning">{t('speechFlow.errors.locked')}</p> :
          <div key={selected.join(',')} className="flex min-w-0 flex-col gap-2">
            {style ? <CaptionStyle {...props} layer={first.layer} /> : <EditLines {...props} first={first} />}
          </div>}
      </div>
    </div>
  );
}

function EditLines({ doc, selected, apply, first }: SpeechProps & { first: Line }) {
  const { t } = useTranslation();
  const fps = useProjectStore((s) => s.output.fps);
  const duration = docDuration(doc);
  const single = selected.length === 1;
  const [span, setSpan] = useState({ from: first.from, to: first.to });
  const [body, change] = useState(first.layer.text);
  const [speaker, assign] = useState(single ? first.layer.dialogue?.speaker ?? '_none' : '_keep');
  const [hint, suggest] = useState(single ? first.layer.dialogue?.hint ?? '_auto' : '_keep');
  const [shift, move] = useState(0);
  const [cut, setCut] = useState((first.from + first.to) / 2);
  const changed = span.from !== first.from || span.to !== first.to;
  const mapped = single && hasRemap(doc, first.layer);
  const split = () => {
    const result = splitLayers(doc, selected, cut - first.shift, t('anim.layers.splitSuffix'), duration - first.shift);
    apply('split', 'error' in result ? { error: result.error === 'limit' ? 'limit' : 'selection' } : result);
  };
  return (
    <>
      {single ? (
        <>
          <Textarea value={body} onChange={(e) => change(e.currentTarget.value)} aria-label={t('speechFlow.text')} maxLength={500} data-testid="dialogue-text" className="min-h-16" />
          {mapped ? <p className="text-warning">{t('speechFlow.errors.remap')}</p> : <SpanFields value={span} max={duration} onChange={setSpan} />}
        </>
      ) : (
        <Field label={t('speechFlow.nudge')}>
          <TimeField value={shift} onChange={move} min={-MAX_ANIMATION_DURATION} max={MAX_ANIMATION_DURATION} step={1 / fps} decimals={4} label={t('speechFlow.nudge')} />
        </Field>
      )}
      <SpeakerField doc={doc} value={speaker} onChange={assign}
        extra={[...(!single ? [{ value: '_keep', label: t('speechFlow.keep') }] : []), { value: '_none', label: t('speechFlow.none') }]} />
      <Field label={t('speechFlow.hint')}>
        <EnumField value={hint} onChange={suggest} label={t('speechFlow.hint')} testId="dialogue-hint"
          options={[...(single ? [] : ['_keep']), '_auto', 'a', 'i', 'o', 'u', 'm'].map((value) => ({ value, label: t(`speechFlow.shapes.${value}`) }))} />
      </Field>
      <Button data-testid="dialogue-update" onClick={() => apply('captions', editCaptions(doc, selected, {
        ...(single && body !== first.layer.text && { text: body }),
        ...(single && changed && { span }),
        ...(!single && shift !== 0 && { shift }),
        ...(speaker !== '_keep' && { speaker: speaker === '_none' ? null : speaker }),
        ...(hint !== '_keep' && { hint: hint === '_auto' ? null : hint as Viseme }),
      }))}>{t('speechFlow.update', { count: selected.length })}</Button>
      {single && !mapped && !first.layer.repeat && !first.layer.chars && !doc.layers.some((l) => l.parent === first.layer.id) && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1">
            <TimeField value={cut} onChange={setCut} min={first.from} max={first.to} step={1 / fps} decimals={4} label={t('speechFlow.cut')} />
          </div>
          <Button size="sm" variant="secondary" data-testid="dialogue-split" onClick={split}
            disabled={cut <= first.from || cut >= first.to || changed || body !== first.layer.text || speaker !== (first.layer.dialogue?.speaker ?? '_none') || hint !== (first.layer.dialogue?.hint ?? '_auto')}>
            {t('speechFlow.cut')}
          </Button>
        </div>
      )}
    </>
  );
}

function CaptionStyle({ doc, selected, layer, apply }: SpeechProps & { layer: Text }) {
  const { t } = useTranslation();
  const [font, setFont] = useState<FontValue>({
    family: layer.font?.family ?? 'minecraft:default',
    bold: layer.font?.bold ?? false, italic: layer.font?.italic ?? false,
    underline: layer.font?.underline ?? false, strikethrough: layer.font?.strikethrough ?? false,
    shadow: layer.font?.shadow ?? layer.shadow,
    outline: layer.font?.outline === undefined ? layer.outline ?? null : layer.font.outline,
  });
  const [color, setColor] = useState(layer.color);
  const [size, setSize] = useState(layer.size);
  const [align, setAlign] = useState(layer.align);
  const save = () => {
    // 分离图层的阴影/描边，保留检查器原本的两个开关。
    const { shadow, outline, ...face } = font;
    apply('style', editCaptions(doc, selected, { style: { font: face, size, color, shadow, outline, align } }));
  };
  return (
    <>
      <p className="text-xs text-fg-muted">{t('speechFlow.styleHint', { name: layer.name })}</p>
      <Field label={t('anim.props.font')}>
        <FontField value={font} onChange={setFont} label={t('anim.props.font')} testId="dialogue-font" />
      </Field>
      <Field label={t('anim.props.fontSize')}>
        <ScrubNumberField value={size} min={0.5} max={100} step={0.5} label={t('anim.props.fontSize')} testId="dialogue-size" onChange={setSize} />
      </Field>
      <Field label={t('anim.props.color')}>
        <ColorField value={color} label={t('anim.props.color')} onChange={setColor} palette="chat" />
      </Field>
      <Field label={t('speechFlow.alignText')}>
        <EnumField value={align} onChange={(v) => setAlign(v as Text['align'])} label={t('speechFlow.alignText')}
          options={['left', 'center', 'right'].map((value) => ({ value, label: t(`speechFlow.alignment.${value}`) }))} />
      </Field>
      <Button onClick={save} data-testid="dialogue-apply-style">{t('speechFlow.applyStyle', { count: selected.length })}</Button>
    </>
  );
}
