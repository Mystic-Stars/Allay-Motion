// 单行样式与多行排版。样张交给引擎的静帧队列，预览和实际文字共享字形、描边和厚度。
import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogTitle } from '@allay/ui/components/dialog';
import { Input } from '@allay/ui/components/misc';
import { Switch } from '@allay/ui/components/switch';
import { ColorField, EnumField, ScrubNumberField, useEditor } from '@allay/ui/editor';
import { ICON } from '@allay/ui/lib/icons';
import { TextT } from '@phosphor-icons/react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DEFAULT_COVER_ID } from '../../../shared/animation/cover-layouts';
import { addType, lettering, LETTERING_IDS, matchLettering, STACK_IDS, type LetteringId, type StackId, type TextLayer } from '../../../shared/animation/cover-type';
import { LayerSchema, newAnimationDoc } from '../../../shared/animation/schema';
import { stageSize } from '../../../shared/animation/stage-geometry';
import { useProjectStore, withOrigin } from '../../stores/projectStore';
import { patchLayer } from '../animation/InspectorFields';
import { editDoc } from '../animation/source';
import { useAnimationUi } from '../animation/uiState';
import { LayoutImage } from './CoverTemplates';

// 样张底色只用于观察文字在亮暗背景上的可读性，不随文字写进工程。
const BACKDROPS = [
  ['#941B12', '#240D19'], ['#1C758F', '#0A1B3D'], ['#323856', '#0F1122'],
  ['#392064', '#171032'], ['#526A73', '#14222C'], ['#704426', '#23135C'],
  ['#7743AC', '#120D31'], ['#215445', '#0D141B'], ['#39112E', '#16091B'],
] as const;

function TypeSample({ design, index, text }: { design: LetteringId | StackId; index: number; text: string }) {
  const { t } = useTranslation();
  const doc = useMemo(() => {
    const sample = newAnimationDoc('Sample', '', { blank: true, duration: 1 });
    sample.cover = { t: 0 };
    const [from, to] = BACKDROPS[index % BACKDROPS.length]!;
    sample.layers.push(LayerSchema.parse({ id: 'backdrop', name: 'Sample', type: 'rect', width: 1920, height: 1080,
      color: from, gradient: { type: 'linear', from, to, angle: 124 }, props: {} }));
    addType(sample, 1920, design, t, text);
    return sample;
  }, [design, index, t, text]);
  return (
    <div className="aspect-video overflow-hidden rounded-lg bg-well">
      <LayoutImage id={DEFAULT_COVER_ID} width={640} height={360} doc={doc} keyId={text ? undefined : `lettering-${design}`} />
    </div>
  );
}

function TypePicker({ target, close }: { target?: TextLayer; close(): void }) {
  const { t } = useTranslation();
  const [stack, setStack] = useState(false);
  const [value, setValue] = useState(typeof target?.text === 'string' ? target.text : '');
  const [preview, setPreview] = useState(value);
  const [revision] = useState(() => useProjectStore.getState().revision);
  const stale = useProjectStore((s) => s.revision !== revision || !!s.template?.animation?.issues.length);
  useEffect(() => {
    const timer = setTimeout(() => setPreview(value), 220);
    return () => clearTimeout(timer);
  }, [value]);
  const selected = target && matchLettering(target);
  const choose = (design: StackId | LetteringId) => {
    if (stale) return;
    if (!stack && target) {
      const changed = typeof target.text === 'string' && value.trim() && value !== target.text;
      patchLayer(target.id, { ...lettering(design as LetteringId, target.titleStyle?.fit), hidden: false, ...(changed && { text: value.trim() }) });
      useAnimationUi.getState().select({ layer: target.id, key: null });
    } else {
      let first = '';
      const { width } = stageSize(useProjectStore.getState().output);
      const ok = withOrigin({ source: 'ui', labelKey: 'cover.type.title' }, () =>
        editDoc((doc) => { first = addType(doc, Math.min(width, 1920), design, t, value); }));
      if (!ok) return;
      useAnimationUi.getState().select({ layer: first, key: null });
    }
    close();
  };
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="w-[850px]" closeLabel={t('anim.menu.cancel')} data-testid="cover-type-gallery"
        onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation(); }}>
        <DialogTitle>{t('cover.type.title')}</DialogTitle>
        <div className="flex items-center gap-2">
          {[false, true].map((multi) => <Button key={String(multi)} size="sm" variant={stack === multi ? 'secondary' : 'ghost'} aria-pressed={stack === multi}
            data-testid={multi ? 'cover-type-stacks' : 'cover-type-single'} onClick={() => setStack(multi)}>
            {t(multi ? 'cover.type.layouts' : 'cover.type.single')}<span className="num text-xs text-fg-subtle">{multi ? STACK_IDS.length : LETTERING_IDS.length}</span>
          </Button>)}
          <span className="min-w-0 flex-1 truncate text-right text-xs text-fg-muted">
            {target && !stack ? t('cover.type.restyle', { name: target.name }) : t('cover.type.insert')}
          </span>
        </div>
        {!stack && (!target || typeof target.text === 'string') && <Input className="shrink-0" data-testid="cover-try-type" aria-label={t('cover.type.try')}
          placeholder={t('cover.type.try')} maxLength={500} value={value} onChange={(e) => setValue(e.currentTarget.value)} />}
        {stale && <p role="alert" className="text-xs text-warning">{t('cover.library.blocked')}</p>}
        <div key={String(stack)} className="grid min-h-0 grid-cols-3 gap-x-3 gap-y-4 overflow-y-auto px-1 py-1">
          {(stack ? STACK_IDS : LETTERING_IDS).map((id, index) =>
            <button key={id} type="button" disabled={stale} data-testid={`cover-style-${id}`}
              className="flex min-w-0 flex-col gap-1.5 rounded-lg text-sm text-fg-muted hover:text-foreground hover:ring-2 hover:ring-fg-subtle focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none aria-pressed:text-primary-text aria-pressed:ring-2 aria-pressed:ring-primary"
              aria-pressed={id === selected} onClick={() => choose(id)}>
              <div className="w-full"><TypeSample design={id} index={index} text={stack ? '' : preview.trim()} /></div>
              <span className="w-full truncate pb-1 font-medium">{t(`cover.type.names.${id}`)}</span>
            </button>)}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** 只给普通平面字套字效。已绑定的字体和颜色不解绑。 */
function editable(layer: TextLayer) {
  return !layer.locked && typeof layer.color === 'string' && (!layer.font || 'family' in layer.font);
}

export function CoverTypeButton({ layer }: { layer?: TextLayer }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const selected = useAnimationUi((s) => s.layer);
  const doc = useProjectStore((s) => s.template?.animation?.doc);
  const active = layer ?? doc?.layers.find((l) => l.id === selected);
  const target = active?.type === 'text' && editable(active) && !doc?.layers.some((p) => p.id === active.parent && p.type === 'group' && p.scene3d) ? active : undefined;
  const match = target && matchLettering(target);
  return (
    <>
      <Button size="sm" variant={layer ? 'secondary' : 'ghost'} className={layer ? 'w-full justify-start' : 'shrink-0 text-fg-muted'} disabled={!!layer && !target}
        data-testid={layer ? `cover-type-${layer.id}` : 'cover-type-open'} onClick={() => setOpen(true)}>
        <TextT size={ICON.sm} />{t(layer && match ? `cover.type.names.${match}` : 'cover.type.title')}
      </Button>
      {open && <TypePicker target={target} close={() => setOpen(false)} />}
    </>
  );
}

const CONTROLS = [
  ['depth', 0, 3, 0.05], ['bevel', 0, 1, 0.02], ['weight', 0, 0.5, 0.01],
  ['gloss', 0, 1, 0.05], ['shade', 0, 1, 0.05], ['slant', -25, 25, 1],
] as const;

export function CoverTypeFields({ layer }: { layer: TextLayer }) {
  const { t } = useTranslation();
  const fonts = useEditor().fonts?.families;
  const font = layer.font && 'family' in layer.font ? layer.font : null;
  const style = layer.titleStyle;
  return <>
    <CoverTypeButton layer={layer} />
    {style && <details className="text-xs">
      <summary className="cursor-pointer text-fg-muted hover:text-foreground">{t('cover.type.fine')}</summary>
      <div className="mt-2 grid grid-cols-2 gap-1.5">
        {fonts && font && <div className="col-span-2">
          <EnumField label={t('anim.props.font')} value={font.family} options={fonts.map((f) => ({ value: f.id, label: f.label }))}
            testId={`cover-type-${layer.id}-font`} onChange={(family) => patchLayer(layer.id, { font: { ...font, family } })} />
        </div>}
        {(['bottom', 'side'] as const).map((key) => <label key={key} className="flex flex-col gap-1 text-fg-muted">
          {t(`cover.type.${key}`)}
          <ColorField label={t(`cover.type.${key}`)} value={style[key]} onChange={(color) => patchLayer(layer.id, { titleStyle: { ...style, [key]: color } })} />
        </label>)}
        <label className="flex flex-col gap-1 text-fg-muted">{t('anim.props.outlineColor')}
          <ColorField label={t('anim.props.outlineColor')} value={layer.outline ?? '#000000'} onChange={(outline) => patchLayer(layer.id, { outline })} />
        </label>
        <label className="flex flex-col gap-1 text-fg-muted">{t('anim.props.outlineWidth')}
          <ScrubNumberField label={t('anim.props.outlineWidth')} value={layer.outline ? layer.outlineWidth ?? 1 : 0} min={0} max={16} step={0.05}
            onChange={(n) => patchLayer(layer.id, n ? { outlineWidth: Math.max(0.25, n), outline: layer.outline ?? '#000000' } : { outline: undefined, outlineWidth: undefined })} />
        </label>
        {CONTROLS.map(([key, min, max, step]) => {
          const label = t(`cover.type.${key}`);
          return <ScrubNumberField key={key} value={style[key]} label={label} lead={label} min={min} max={max} step={step}
            testId={`cover-type-${layer.id}-${key}`} onChange={(n) => patchLayer(layer.id, { titleStyle: { ...style, [key]: n } })} />;
        })}
        <ScrubNumberField value={style.fit ?? 8000} label={t('cover.type.fit')} lead={t('cover.type.fit')} min={1} max={8000} step={1}
          testId={`cover-type-${layer.id}-fit`} onChange={(fit) => patchLayer(layer.id, { titleStyle: { ...style, fit } })} />
        <label className="flex items-center justify-between gap-1 text-fg-muted">
          {t('cover.type.square')}<Switch checked={style.square} onCheckedChange={(square) => patchLayer(layer.id, { titleStyle: { ...style, square } })} />
        </label>
        <Button variant="ghost" size="sm" className="col-span-2" onClick={() => patchLayer(layer.id, { titleStyle: undefined })}>{t('cover.type.clear')}</Button>
      </div>
    </details>}
  </>;
}
