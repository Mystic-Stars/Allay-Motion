import { diffFromDefaults, localize, sanitizeValue, SkinValueSchema, type ParamDef, type ParamValue, type ParamValues } from '@allay/template-sdk';
import { Button } from '@allay/ui/components/button';
import { Input, Textarea } from '@allay/ui/components/misc';
import { Switch } from '@allay/ui/components/switch';
import { isVisible, ParamPanel, useEditor } from '@allay/ui/editor';
import { ArrowClockwise, ArrowCounterClockwise, Copy, Plus, Trash } from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState, type SetStateAction } from 'react';
import { useTranslation } from 'react-i18next';
import { sanitizeFileName } from '../../../shared/export';
import { MAX_BATCH } from '../../../shared/export-queue';
import { notify } from '../../stores/noticeStore';
import { usePreviewStore } from '../../stores/previewStore';
import { useProjectStore } from '../../stores/projectStore';
import { useUiStore } from '../../stores/uiStore';
import type { TemplateSource } from '../../templates/catalog';
import { openExportVariants } from '../export/exportTasks';
import { keepSkins } from '../skins/clientSkins';
import { keepStructures } from '../structure-editor/clientStructures';
import { StyleSelect } from './StyleFields';
import { StylePreview } from './StylePreview';
import { VariantMediaDialog } from './VariantMediaDialog';
import { distributeMedia, editVariant, pasteTextRows, variantSnapshots, writeTextRows, type BatchDraft } from './variants';

// 导出设置页返回时保留本次编辑。与模板对象同寿命；需长期保留的版本可显式另存为预设。
const drafts = new WeakMap<TemplateSource, { epoch: number; draft: BatchDraft; names: Record<string, string> }>();

// 整批修改、按行粘贴和移除不会进入主工程的撤销记录，在对话框内单独保留。
function useBatchDraft(initial: BatchDraft) {
  const [history, update] = useState<{ draft: BatchDraft; past: BatchDraft[]; future: BatchDraft[] }>({ draft: initial, past: [], future: [] });
  const setDraft = (action: SetStateAction<BatchDraft>) => update((s) => {
    const draft = typeof action === 'function' ? action(s.draft) : action;
    if (s.draft.rows === draft.rows && s.draft.styled === draft.styled) return { ...s, draft };
    return { draft, past: [...s.past.slice(-49), s.draft], future: [] };
  });
  const undo = () => update((s) => s.past.length ? { draft: s.past.at(-1)!, past: s.past.slice(0, -1), future: [...s.future, s.draft] } : s);
  const redo = () => update((s) => s.future.length ? { draft: s.future.at(-1)!, past: [...s.past, s.draft], future: s.future.slice(0, -1) } : s);
  return { ...history, setDraft, undo, redo };
}

export function VariantEditor({ source, original, styled, fileNames, needsSkin, onClose }: {
  source: TemplateSource; original: ParamValues; styled: ParamValues; fileNames: Record<string, string>;
  needsSkin: boolean; onClose(): void;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const editor = useEditor();
  const epoch = useProjectStore((s) => s.epoch);
  const ready = usePreviewStore((s) => s.status.kind === 'ready');
  const fileName = (id: number, title = localize(source.manifest.name, locale)) => sanitizeFileName(`${String(id).padStart(2, '0')}_${title}`);
  const savedDraft = drafts.get(source);
  const initial = savedDraft?.epoch === epoch ? savedDraft : undefined;
  const { draft, setDraft, past, future, undo, redo } = useBatchDraft(initial?.draft ?? {
    active: 1, rows: [{ id: 1, name: fileName(1), changes: {} }], next: 2, styled: false, fresh: true,
  });
  const [mediaNames, setMediaNames] = useState<Record<string, string>>(() => initial?.names ?? {});
  useEffect(() => { drafts.set(source, { draft, epoch, names: mediaNames }); }, [source, draft, epoch, mediaNames]);
  const [assigning, setAssigning] = useState(false);
  const [all, setAll] = useState(false);
  const [paste, setPaste] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [firstKey, setFirstKey] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const clipboard = useRef<{ def: ParamDef; value: ParamValue } | null>(null);
  const base = draft.styled ? styled : original;
  const snapshots = useMemo(() => variantSnapshots(source.params, base, draft.rows, locale), [source, base, draft.rows, locale]);
  const index = draft.rows.findIndex((row) => row.id === draft.active);
  const row = draft.rows[index]!;
  const selected = snapshots[index]!;
  const blocked = busy || (draft.styled && needsSkin);
  // 仅开放在这里独立编辑的字段。打开其他编辑器或改动应用级音效设置的控件不带进来。
  const editable = source.params.filter((def) => !['structure', 'cameraPath', 'sound', 'video'].includes(def.type) && !source.hidden.includes(def.key));
  const mediaFields = editable.filter((def) => (def.type === 'skin' || (def.type === 'texture' && def.allowFile)) && isVisible(def, base));
  const text = editable.filter((def) => def.type === 'text' && isVisible(def, base));
  const first = text.find((def) => def.key === firstKey) ?? text.find((def) => def.key === 'title') ?? text[0];
  const columns = first ? [first, ...text.filter((def) => def.key !== first.key)] : [];
  const legacySkins = editable.filter((def) => def.type === 'texture' && def.allowFile && /^skin([A-Z]|\d+)?$/.test(def.key) && isVisible(def, selected.params));
  const change = (key: string, value: ParamValue) => setDraft((d) => ({
    ...d, fresh: false, rows: d.rows.map((item) => all || item.id === row.id ? editVariant(item, base, key, value) : item),
  }));
  const append = (copy: boolean) => {
    const id = draft.next;
    const newRow = { id, name: fileName(id), changes: copy ? { ...row.changes } : {} };
    setDraft({ ...draft, fresh: false, rows: [...draft.rows, newRow], active: id, next: id + 1 });
  };
  const remove = () => {
    const rows = draft.rows.filter((v) => v.id !== row.id);
    setDraft({ ...draft, rows, fresh: false, active: rows[Math.min(index, rows.length - 1)]!.id });
  };
  const addText = (update: boolean) => {
    if (!first) return;
    const result = pasteTextRows(paste, columns, MAX_BATCH - (draft.fresh || update ? 0 : draft.rows.length));
    if ('issue' in result) {
      setError(t(`styleFlow.${result.issue}`, { line: result.line, max: MAX_BATCH }));
      return;
    }
    setDraft(writeTextRows(draft, result.rows, first.key, update));
    setPaste('');
    setError('');
  };
  const selectSkin = async (key: string, id: string) => {
    setBusy(true);
    const ref = await window.allay.channelStyles.skinTexture(id).catch(() => null);
    setBusy(false);
    if (ref) {
      setMediaNames((old) => ({ ...old, [ref]: editor.skins?.library.find((s) => s.id === id)?.name ?? t('styleFlow.slots.skin') }));
      change(key, ref);
      setError('');
    } else setError(t('styleFlow.skinMissing'));
  };
  const save = async () => {
    setBusy(true);
    const params = diffFromDefaults(source.params, selected.params, { locale });
    const saved = await window.allay.presets.save({ template: source.ref, name: selected.name.slice(0, 100), params }).catch(() => null);
    setBusy(false);
    if (!saved) {
      setError(t('params.presets.saveFailed'));
      return;
    }
    keepStructures();
    for (const def of source.params) {
      if (def.type !== 'skin') continue;
      const skin = SkinValueSchema.safeParse(params[def.key]);
      if (skin.success && skin.data.source === 'user') keepSkins([skin.data.id]);
    }
    useUiStore.getState().bumpPresets();
    setError('');
    notify('info', t('params.presets.saved', { name: saved.name }));
  };
  const submit = () => {
    const current = useProjectStore.getState();
    if (current.template !== source || current.params !== original || !openExportVariants(snapshots)) setError(t('styleFlow.queueFailed'));
  };
  const defsLabel = columns.map((def) => localize(def.label, locale)).join(' · ');
  return (
    <>
      <div className="grid min-h-0 flex-1 grid-cols-[230px_minmax(0,1fr)_288px] gap-4" data-testid="style-batch">
        <div className="flex min-h-0 flex-col gap-2">
          <div className="flex items-center justify-between">
            <h3 className="font-medium">{t('styleFlow.versions', { n: draft.rows.length, max: MAX_BATCH })}</h3>
            <div className="flex gap-1">
              <Button variant="ghost" size="icon-sm" disabled={draft.rows.length >= MAX_BATCH} aria-label={t('styleFlow.addRow')} title={t('styleFlow.addRow')} onClick={() => append(false)} data-testid="style-add-row"><Plus /></Button>
              <Button variant="ghost" size="icon-sm" disabled={draft.rows.length >= MAX_BATCH} aria-label={t('styleFlow.duplicate')} title={t('styleFlow.duplicate')} onClick={() => append(true)} data-testid="style-copy-row"><Copy /></Button>
              <Button variant="ghost" size="icon-sm" disabled={draft.rows.length <= 1} aria-label={t('styleFlow.removeRow')} title={t('styleFlow.removeRow')} onClick={remove} data-testid="style-remove-row"><Trash /></Button>
            </div>
          </div>
          <div className="min-h-20 flex-1 overflow-y-auto rounded-lg bg-well p-1">
            {draft.rows.map((item, n) => (
              <button key={item.id} type="button" aria-pressed={n === index} data-testid={`style-row-${n}`}
                className="flex h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left hover:bg-control aria-pressed:bg-primary-soft aria-pressed:text-primary-text"
                onClick={() => setDraft({ ...draft, active: item.id })}>
                <span className="num text-xs">{String(n + 1).padStart(2, '0')}</span>
                <span className="truncate" title={snapshots[n]!.name}>{snapshots[n]!.name}</span>
              </button>
            ))}
          </div>
          {mediaFields.length > 0 && (
            <Button variant="secondary" onClick={() => setAssigning(true)} data-testid="style-assign">{t('styleFlow.assign')}</Button>
          )}
          {first && (
            <>
              <h3 className="mt-1 font-medium">{t('styleFlow.paste')}</h3>
              <StyleSelect label={t('styleFlow.firstColumn')} testId="style-first-column" value={first.key}
                options={text.map((def) => ({ value: def.key, label: t('styleFlow.column', { label: localize(def.label, locale) }) }))} onChange={setFirstKey} />
              <p className="line-clamp-2 text-xs text-fg-muted" title={defsLabel}>{defsLabel}</p>
              <Textarea value={paste} className="h-20 shrink-0 resize-none" maxLength={200_000} data-testid="style-paste"
                aria-label={t('styleFlow.paste')} placeholder={t('styleFlow.pasteHint')} onChange={(e) => setPaste(e.currentTarget.value)} />
              <div className="flex gap-2">
                {!draft.fresh && <Button variant="secondary" className="flex-1" disabled={!paste.trim()} onClick={() => addText(true)} data-testid="style-update-text">{t('styleFlow.updateText')}</Button>}
                <Button variant="secondary" className="flex-1" disabled={!paste.trim() || draft.rows.length === MAX_BATCH} onClick={() => addText(false)} data-testid="style-add-text">{t(draft.fresh ? 'styleFlow.addText' : 'styleFlow.appendText')}</Button>
              </div>
            </>
          )}
        </div>
        <div className="flex min-h-0 flex-col gap-2">
          <label className="flex items-center justify-between gap-2">
            <span className={all ? 'font-medium text-mark' : 'text-fg-muted'}>{t('styleFlow.everyRow')}</span>
            <Switch checked={all} onCheckedChange={setAll} data-testid="style-edit-all" />
          </label>
          <div className="min-h-0 flex-1 overflow-y-auto rounded-lg bg-surface-1" data-testid="variant-params">
            {legacySkins.length > 0 && !!editor.skins?.library.length && (
              <div className="space-y-2 p-3">
                {legacySkins.map((def) => {
                  const label = t('styleFlow.librarySkin', { label: localize(def.label, locale) });
                  return <StyleSelect key={def.key} label={label} value="-" testId={`style-library-${def.key}`}
                    options={[{ value: '-', label }, ...editor.skins!.library.map((s) => ({ value: s.id, label: s.name }))]}
                    onChange={(id) => void selectSkin(def.key, id)} />;
                })}
              </div>
            )}
            <ParamPanel key={row.id} defs={editable} groups={source.manifest.groups ?? []} values={selected.params} defaults={base}
              fileNames={{ ...fileNames, ...mediaNames }} onChange={change} collapsed={collapsed} onToggleGroup={(k, v) => setCollapsed({ ...collapsed, [k]: v })}
              clipboard={{
                copy: (def, value) => { clipboard.current = { def, value }; },
                paste: (def) => clipboard.current?.def.type === def.type ? sanitizeValue(def, clipboard.current.value) : undefined,
              }} />
          </div>
        </div>
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto">
          <StylePreview source={source} params={selected.params} />
          <label className="flex flex-col gap-1 text-xs text-fg-muted">
            {t('styleFlow.fileName')}
            <Input maxLength={120} data-testid="style-file-name" value={row.name} onChange={(e) => {
              const name = e.currentTarget.value;
              setDraft({ ...draft, fresh: false, rows: draft.rows.map((v) => v === row ? { ...v, name } : v) });
            }} />
          </label>
          <label className="flex items-center justify-between gap-2">
            {t('styleFlow.useStyle')}
            <Switch checked={draft.styled} onCheckedChange={(value) => setDraft({ ...draft, styled: value })} data-testid="style-batch-use" />
          </label>
          <p className="text-xs text-fg-muted">{t('styleFlow.batchHint')}</p>
          <Button variant="secondary" onClick={() => void save()} disabled={blocked} data-testid="style-version-save">{t('styleFlow.saveVersion')}</Button>
        </div>
      </div>
      <div className="flex items-center justify-end gap-2">
        <Button variant="ghost" size="icon-sm" disabled={!past.length} title={t('styleFlow.undo')} aria-label={t('styleFlow.undo')} onClick={undo} data-testid="style-batch-undo"><ArrowCounterClockwise /></Button>
        <Button variant="ghost" size="icon-sm" disabled={!future.length} title={t('styleFlow.redo')} aria-label={t('styleFlow.redo')} onClick={redo} data-testid="style-batch-redo"><ArrowClockwise /></Button>
        <p className="mr-auto text-xs text-danger" role="alert">{draft.styled && needsSkin ? t('styleFlow.skinMissing') : error}</p>
        <Button variant="secondary" size="lg" onClick={onClose}>{t('common.close')}</Button>
        <Button size="lg" disabled={blocked || !ready} onClick={submit} data-testid="style-export">{t('styleFlow.export', { n: draft.rows.length })}</Button>
      </div>
      {assigning && mediaFields.length > 0 && (
        <VariantMediaDialog fields={mediaFields} targets={draft.fresh ? [] : snapshots.map((v) => v.name)} onClose={() => setAssigning(false)}
          onApply={(def, items) => {
            setDraft(distributeMedia(draft, base, def, items));
            setMediaNames((old) => ({ ...old, ...Object.fromEntries(items.map(({ name, value }) => [value, name])) }));
            setError('');
            setAssigning(false);
          }} />
      )}
    </>
  );
}
