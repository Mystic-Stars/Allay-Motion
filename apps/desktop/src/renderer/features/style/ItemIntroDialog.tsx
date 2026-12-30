import { localize } from '@allay/template-sdk';
import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@allay/ui/components/dialog';
import { Textarea } from '@allay/ui/components/misc';
import { EditorProvider, entryName, ItemPicker, useEditor } from '@allay/ui/editor';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TemplateEntry } from '../../../shared/templates';
import { useProjectStore } from '../../stores/projectStore';
import { useTemplateStore } from '../../stores/templateStore';
import { useUiStore } from '../../stores/uiStore';
import { readTemplate, type TemplateSource } from '../../templates/catalog';
import { insertTemplateLayer } from '../animation/templateLayers';
import { createTemplateClip } from '../templates/pick';
import { StylePreview } from './StylePreview';
import { formatKeys, INTRO_FORMATS, introEntry, prepareIntro, suggestItem, type IntroFormat } from './item-intro';

// 从选择器中途去添加资源包时，仅为当前工程保留填写的内容，下一次打开后取走。
let interrupted: { epoch: number; item: string; format: IntroFormat; description: string } | null = null;

/** 只在确认时提交，切换样式、填字和拖动预览都不碰原稿。 */
export function ItemIntroDialog({ onClose }: { onClose(): void }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const editor = useEditor();
  const entries = useTemplateStore((s) => s.entries);
  const animation = useProjectStore((s) => s.template?.animation);
  const insertable = !!animation && !animation.doc.cover;
  const epoch = useProjectStore((s) => s.epoch);
  const [openedAt] = useState(epoch);
  const changed = epoch !== openedAt;
  const restored = interrupted?.epoch === epoch ? interrupted : null;
  const [format, setFormat] = useState<IntroFormat>(restored?.format ?? 'tooltip');
  const [chosen, setChosen] = useState<string | null>(restored?.item ?? null);
  const [description, setDescription] = useState(restored?.description ?? '');
  useEffect(() => { interrupted = null; }, []);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState<{ entry: TemplateEntry; source: TemplateSource | null } | null>(null);
  const entry = introEntry(entries, format);
  useEffect(() => {
    if (!entry) return;
    let active = true;
    void readTemplate(entry.id, entry.version).catch(() => null).then((source) => {
      if (active) setLoaded({ entry, source });
    });
    return () => { active = false; };
  }, [entry]);
  const source = entry && loaded?.entry === entry ? loaded.source : null;
  const loading = entry && loaded?.entry !== entry;
  const item = chosen ?? suggestItem(editor.items, editor.recent('item'), editor.hasAssets);
  const selected = editor.items.find((p) => p.id === item);
  const label = entryName(selected, item, locale);
  const noArt = !selected || (!editor.hasAssets && selected.origin !== 'builtin');
  const local = noArt ? suggestItem(editor.items, [], false) : '';
  const spec = INTRO_FORMATS[format];
  const result = useMemo(() => source && prepareIntro(source, { item, label, format, description }, locale, editor.hasAssets),
    [source, item, label, format, description, locale, editor.hasAssets]);
  const issue = changed ? 'changed' : loading ? '' : !result ? 'unavailable' : result.ok ? '' : result.reason;
  const openResources = () => {
    interrupted = { epoch: openedAt, format, item, description };
    onClose();
    editor.openResources?.();
  };
  const generate = async (action: 'insert' | 'edit' | 'export') => {
    if (busy || !result?.ok || !selected || useProjectStore.getState().epoch !== openedAt) return;
    setBusy(true);
    setFailed(false);
    try {
      const { preset } = result;
      const ok = action === 'insert'
        ? await insertTemplateLayer(preset.template, locale, { preset })
        : await createTemplateClip(preset, locale, action === 'edit');
      // 保存确认被取消时仍保留表单。插入失败由模板图层入口提示具体原因。
      if (!ok) return;
      if (useUiStore.getState().dialog !== 'itemIntro') return;
      if (action === 'export') useUiStore.getState().openExport();
      else onClose();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  const disabled = busy || changed || !result?.ok || !selected;
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="w-[790px]" closeLabel={t('common.close')} showClose={!busy} data-testid="item-intro-dialog"
        onKeyDown={(e) => { if (e.ctrlKey || e.metaKey) e.stopPropagation(); }}>
        <DialogTitle>{t('styleFlow.itemIntro.menu')}</DialogTitle>
        <DialogDescription>{t('styleFlow.itemIntro.hint')}</DialogDescription>
        <div className="grid min-h-0 grid-cols-[minmax(0,1fr)_minmax(0,1.12fr)] gap-5 overflow-y-auto" inert={busy}>
          <div className="flex min-w-0 flex-col gap-3">
            <div className="space-y-1.5">
              <h3 className="font-medium">{t('styleFlow.itemIntro.item')}</h3>
              <EditorProvider value={{ ...editor, openResources }}>
                <ItemPicker value={item} onChange={setChosen} label={t('styleFlow.itemIntro.item')} testId="item-intro-picker" />
              </EditorProvider>
            </div>
            <div className="space-y-1.5">
              <h3 className="font-medium">{t('styleFlow.itemIntro.format')}</h3>
              <div role="group" aria-label={t('styleFlow.itemIntro.format')} className="flex gap-1 rounded-lg bg-well p-0.5">
                {formatKeys.map((key) => (
                  <Button key={key} variant="ghost" className="min-w-0 flex-1 px-1" aria-pressed={key === format} data-testid={`item-intro-${key}`}
                    onClick={() => setFormat(key)}>{t(`styleFlow.itemIntro.formats.${key}`)}</Button>
                ))}
              </div>
            </div>
            <label className="flex flex-col gap-1.5">
              <span className="font-medium">{t('styleFlow.itemIntro.description')}</span>
              <Textarea rows={3} value={description} data-testid="item-intro-description" placeholder={t('styleFlow.itemIntro.placeholder')}
                className="resize-none" onChange={(e) => setDescription(e.currentTarget.value)} aria-invalid={!!issue} />
              <span className="text-xs text-fg-muted">{t(`styleFlow.itemIntro.hints.${format}`)}</span>
            </label>
          </div>
          <div className="flex min-w-0 flex-col gap-2">
            <h3 className="truncate font-medium">{entry && localize(entry.manifest.name, locale)}</h3>
            {source && result?.ok ? <StylePreview source={source} params={result.preset.params} /> :
              <div className="flex h-40 items-center justify-center rounded-lg bg-well p-3 text-sm text-fg-muted">
                {loading ? t('styleFlow.drawing') : t('styleFlow.itemIntro.check')}
              </div>}
            {noArt && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-fg-muted" data-testid="item-intro-no-art">
                <span>{t('styleFlow.itemIntro.noArt')}</span>
                {editor.items.some((p) => p.id === local && p.origin === 'builtin') &&
                  <Button size="xs" variant="secondary" onClick={() => setChosen(local)}>{t('styleFlow.itemIntro.tryLocal')}</Button>}
              </div>
            )}
            {result?.ok && result.shortened && <p className="text-xs text-fg-muted">{t('styleFlow.itemIntro.shortened')}</p>}
          </div>
        </div>
        <div className="text-xs" role="status" data-testid="item-intro-status">
          {issue ? <p className="text-danger">{t(`styleFlow.itemIntro.${issue}`, { lines: spec.lines, max: spec.limit })}</p>
            : failed ? <p className="text-danger">{t('styleFlow.itemIntro.failed')}</p>
            : <p className="text-fg-muted">{t(insertable ? 'styleFlow.itemIntro.insertHint' : 'styleFlow.itemIntro.projectHint')}</p>}
        </div>
        <DialogFooter>
          <Button variant="ghost" size="lg" className="mr-auto" disabled={busy} onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="secondary" size="lg" disabled={disabled} data-testid="item-intro-edit" onClick={() => void generate('edit')}>
            {t('styleFlow.itemIntro.create')}
          </Button>
          {insertable ?
            <Button size="lg" variant="secondary" disabled={disabled} data-testid="item-intro-insert" onClick={() => void generate('insert')}>{t('styleFlow.itemIntro.insert')}</Button> :
            <Button size="lg" disabled={disabled || noArt} data-testid="item-intro-export" onClick={() => void generate('export')}>{t('styleFlow.itemIntro.export')}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
