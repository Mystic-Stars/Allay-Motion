import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogTitle } from '@allay/ui/components/dialog';
import { Input, ToggleGroup, ToggleGroupItem } from '@allay/ui/components/misc';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@allay/ui/components/select';
import { ScrubNumberField } from '@allay/ui/editor';
import { ICON } from '@allay/ui/lib/icons';
import { cn } from '@allay/ui/lib/utils';
import { CheckCircle, CircleNotch, FolderOpen, Warning } from '@phosphor-icons/react';
import { RENDER_MODES, type OutputSettings, type RenderPassRequest } from '@allay/template-sdk';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  EXPORT_FPS,
  EXPORT_PRESETS,
  KEY_COLOR_CHOICES,
  KeyColorSchema,
  PRESET_EXTENSION,
  evenDimension,
  sanitizeFileName,
  type ExportPreset,
} from '../../../shared/export';
import { spaceBudget } from '../../../shared/export-space';
import { exportShotRanges } from '../../../shared/animation/shots';
import { usePreviewStore } from '../../stores/previewStore';
import { useProjectStore } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { useUiStore } from '../../stores/uiStore';
import { activeMediaData, remapMediaVariants, type ProjectMediaRef } from '../project/media';
import { ProjectMediaDialog } from '../project/ProjectMediaDialog';
import { PRESET_KEY, PRESET_STATE_KEYS, presetState, useEnsureExportInfo, useExportInfo } from './exportInfo';
import { ExportAllay, ExportProgressPage, ExportResultPage, formatEta } from './ExportPages';
import { formatEstimate } from './labels';
import { ShaderIssue } from '../shaders/ShaderIssue';
import { QUALITY_SUBFRAMES, renderMode, traceable, type QualityLevel } from './exportRunner';
import { defaultFileName, exportScope, ExportOptionsSchema, MAX_BATCH, useExportTasks, type ExportOptions } from './exportTasks';
import { ExportRanges, resolveRange } from './ExportRanges';
import { editQueueItem, rangeSettings, updateQueueItem, type QueueEdit, type RangeSettings } from './queueEdit';
import { selectFrames, shotFrames } from './selection';
import { BatchProgress, QueueEditor } from './ExportQueue';
import { SavedQueue, useSavedQueue } from './SavedQueue';
import { DeliveryReport } from './DeliveryReport';
import { ResumeControls } from './ResumeControls';
import { PassControls, passSuffix } from './PassControls';
import { isPassAllowed } from './passOptions';
import { useDelivery } from './useDelivery';
import type { CutCheck } from './preflight';

// 导出对话框（docs/06-ui-design.md 6.4）：设置页、进度页、完成页。
// 对话框只是导出任务的观察者：“导出”经 dispatch('exportTask.start') 启动任务，进度页和完成页读任务的状态，
// “取消”经 dispatch('exportTask.cancel')（docs/code-editing-and-mcp-plan.md H7）。

const QUALITIES = Object.keys(QUALITY_SUBFRAMES) as QualityLevel[];

/** 分辨率预设（5.2）；“自定义”另有宽高输入 */
export const EXPORT_RESOLUTIONS = [
  { key: '1080p', width: 1920, height: 1080 },
  { key: '1440p', width: 2560, height: 1440 },
  { key: '2160p', width: 3840, height: 2160 },
  { key: 'vertical', width: 1080, height: 1920 },
  { key: 'square', width: 1080, height: 1080 },
] as const;

export function ExportDialog({ onClose }: { onClose(): void }) {
  // 重新关联素材会更新修订号，但仍是当前工程。换工程或切换模板时则丢弃整个临时会话。
  const scope = useProjectStore(exportScope);
  return <ExportSession key={scope} scope={scope} onClose={onClose} />;
}

function ExportSession({ scope, onClose }: { scope: string; onClose(): void }) {
  const { t } = useTranslation();
  // 对话框重新打开时，接上还在跑的任务
  const [taskId, setTaskId] = useState<string | null>(() => useExportTasks.getState().activeId);
  const batch = useExportTasks((s) => taskId && s.batch?.entries.some((item) => item.id === taskId) ? s.batch : null);
  const active = batch?.entries[batch.index]?.id ?? taskId;
  const task = useExportTasks((s) => (active ? (s.tasks[active] ?? null) : null));
  const owner = useExportTasks((s) => s.owner?.id === active ? s.owner : null);
  const [initialQueue, setInitialQueue] = useState<ExportOptions[]>(() => useExportTasks.getState().variants ?? []);
  // 绑定随当前工程的导出会话生效。重试余项时保留，关闭窗口或切换工程后需重新载入。
  const [queueKey, setQueueKey] = useState<string | null>(null);
  const [editing, setEditing] = useState<QueueEdit | null>(null);
  const [lastOptions, setLastOptions] = useState<ExportOptions | null>(null);
  // 改过的文件名在“再导出一个”之后保留；没改过时跟着默认规则（分辨率、帧率变了就跟着变）
  const [name, setName] = useState<string | null>(null);
  const running = task !== null && (task.status === 'preparing' || task.status === 'rendering' || task.status === 'muxing');

  useEffect(() => {
    // 导出是模态的：预览停下来
    useTransportStore.getState().setPlaying(false);
    useExportTasks.setState({ variants: null });
  }, []);

  const back = () => {
    // 关联文件会在任务运行中打开新工程。旧任务仍可取消和查看结果，不能把余项套到新工程。
    if (owner?.scope !== exportScope()) return onClose();
    const retry = task?.status === 'failed' || task?.status === 'canceled';
    const rest = batch && (retry || task?.queueWriteFailed || task?.queueStopped) ? batch.entries.slice(batch.index + Number(task?.status === 'done')) : [];
    if (!rest.length || task?.queueWriteFailed) setQueueKey(null);
    setInitialQueue(rest.map((entry) => entry.options));
    setLastOptions(task?.settings ?? null);
    setTaskId(null);
  };

  const page = task === null ? 'settings' : running ? 'progress' : 'result';

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        // 导出进行中不能点外面或按 Esc 关掉：要用“取消”
        if (!open && !running) {
          if (editing) setEditing(null);
          else onClose();
        }
      }}
    >
      <DialogContent
        showClose={!running}
        closeLabel={t(editing ? 'delivery.queue.cancelEdit' : 'common.close')}
        className="h-[612px] w-[808px] gap-0 p-0"
        data-testid="export-dialog"
        data-page={page}
      >
        <div className="flex h-12 shrink-0 items-center border-b border-divider px-5">
          <DialogTitle className="text-base">{page === 'result' && task?.status === 'done' ? t('export.doneTitle') : t('export.title')}</DialogTitle>
        </div>
        {page === 'settings' && <SettingsPage onClose={onClose} onStarted={setTaskId} name={name} setName={setName} initialQueue={initialQueue} lastOptions={lastOptions}
          editing={editing} setEditing={setEditing} queueKey={queueKey} setQueueKey={setQueueKey} />}
        {page !== 'settings' && task && (
          <div className="flex min-h-0 flex-1 flex-col">
            {/* 进度页和结果页共用同一个悦灵进度条（不重新挂载，7.6 B） */}
            <div className="shrink-0 px-12 pt-10">
              <ExportAllay task={task} />
            </div>
            {batch && <BatchProgress />}
            {page === 'progress' ? <ExportProgressPage task={task} /> : (
              <ExportResultPage task={task} templateId={owner?.templateId ?? null} onAgain={owner?.scope === scope ? back : undefined} onClose={onClose} />
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------- 设置页

const EMPTY_QUEUE: ExportOptions[] = [];

function SettingsPage({ onClose, onStarted, name: originalName, setName: setOriginalName, initialQueue, lastOptions, editing, setEditing, queueKey, setQueueKey }: {
  onClose(): void; onStarted(id: string): void; name: string | null; setName(v: string | null): void;
  initialQueue: ExportOptions[]; lastOptions: ExportOptions | null;
  queueKey: string | null; setQueueKey(key: string | null): void;
  editing: QueueEdit | null; setEditing: React.Dispatch<React.SetStateAction<QueueEdit | null>>;
}) {
  const { t } = useTranslation();
  const info = useEnsureExportInfo();
  const probing = useExportInfo((s) => s.probing);
  const projectSettings = useProjectStore((s) => s.exportSettings);
  const projectOutput = useProjectStore((s) => s.output);
  const saved = editing?.settings ?? projectSettings;
  const output = editing?.output ?? projectOutput;
  const name = editing ? editing.name : originalName;
  const template = useProjectStore((s) => s.template);
  const ready = usePreviewStore((s) => s.status.kind === 'ready');
  const timelineDuration = useTransportStore((s) => s.duration);
  const duration = ready && timelineDuration > 0 ? editing?.duration ?? timelineDuration : null;
  const [queue, setQueue] = useState(initialQueue);
  const editQueue = (items: React.SetStateAction<ExportOptions[]>) => {
    setQueueKey(null);
    setQueue(items);
  };
  const [media, setMedia] = useState<Pick<ProjectMediaRef, 'kind' | 'id'> | null>(null);
  const storage = useSavedQueue(queue, queueKey, setQueueKey);
  const [original, setOriginal] = useState(() => rangeSettings(lastOptions));
  const { resume, passChoice, selection } = editing ?? original;
  const area = useTransportStore((s) => s.range);
  const time = useTransportStore((s) => s.time);
  const settingsPanel = useRef<HTMLDivElement>(null);
  const editIndex = editing?.index;
  const previousIndex = useRef<number | undefined>(undefined);
  useEffect(() => {
    const panel = settingsPanel.current;
    if (editIndex !== undefined) {
      panel?.scrollTo({ top: 0 });
      panel?.querySelector<HTMLElement>('[data-testid="export-queue-editing"]')?.focus();
    } else if (previousIndex.current !== undefined) {
      panel?.querySelectorAll<HTMLElement>('[data-testid="export-queue-edit"]')[previousIndex.current]?.focus();
    }
    previousIndex.current = editIndex;
  }, [editIndex]);

  // 从“导出”分体按钮的下拉里选了格式时，预先选中它（并记进工程）
  useEffect(() => {
    const chosen = useUiStore.getState().exportPreset;
    if (chosen) useProjectStore.getState().setExportSettings({ preset: chosen });
    useUiStore.setState({ exportPreset: null });
  }, []);

  const preset = saved.preset;
  // 编辑队列行时所有控件都写入独立草稿。更新或取消后恢复进来之前的新规格，工程画布和撤销栈不动。
  const patchEdit = (patch: Partial<QueueEdit>) => setEditing((prev) => prev && { ...prev, ...patch });
  const setRange = (patch: Partial<RangeSettings>) => {
    if (editing) patchEdit(patch);
    else setOriginal((prev) => ({ ...prev, ...patch }));
  };
  const setPass = (passChoice: RenderPassRequest | undefined) => setRange({ passChoice });
  const setName = (value: string | null) => editing ? patchEdit({ name: value }) : setOriginalName(value);
  const setOutput = (value: OutputSettings) => editing ? patchEdit({ output: value }) : useProjectStore.getState().setOutput(value);
  const set = (patch: Partial<typeof saved>) => {
    if (patch.preset && patch.preset !== 'png-sequence') setPass(undefined);
    if (editing) setEditing((prev) => prev && { ...prev, settings: { ...prev.settings, ...patch } });
    else useProjectStore.getState().setExportSettings(patch);
  };
  const state = (p: ExportPreset) => presetState(info, probing, p);

  const shader = useProjectStore((s) => s.shader);
  const trace = traceable(template, shader);
  const doc = template?.animation?.doc;
  const pass = doc && preset === 'png-sequence' ? passChoice : undefined;
  const render = pass ? 'realtime' : renderMode(saved.render, shader, template);
  const shots = useMemo(() => doc && duration ? shotFrames(exportShotRanges(doc), duration, output.fps) : [], [doc, duration, output.fps]);
  const context = useMemo(() => ({ area: doc ? area : null, time, fps: output.fps, duration: duration ?? 0, shots }), [doc, area, time, output.fps, duration, shots]);
  const range = useMemo(() => resolveRange(selection, context), [selection, context]);
  const segment = duration !== null ? selectFrames(duration, output.fps, null, range) : null;
  const valid = !!segment && (!!range || selection.kind === 'all');
  const suffix = passSuffix(pass);
  const fileName = name ?? defaultFileName(output) + suffix + (range && valid ? '_' + range.first + '-' + range.last : '');
  const variant = editing ? queue[editing.index]?.params : undefined;
  // 文件名不影响预检，输入一串文字时不反复重建 Worker。
  const draft = useMemo<ExportOptions>(() => ({ ...saved, output: { ...output, fps: output.fps as (typeof EXPORT_FPS)[number] },
    render, range, resume, pass, ...(variant && { params: variant }) }), [saved, output, render, range, resume, pass, variant]);
  const canAdd = ready && valid && state(preset) === 'ok' && ExportOptionsSchema.safeParse(draft).success && isPassAllowed(doc, pass, shader?.enabled);
  // 编辑时只检查当前草稿，其他队列项的旧错误不能阻止修复这一项。
  const pending = editing ? EMPTY_QUEUE : queue;
  const queueValid = pending.every((q) => !!q.preset && state(q.preset) === 'ok' && isPassAllowed(doc, q.pass, shader?.enabled));
  const enabled = !!(!media && ready && template && info?.available && (pending.length ? queueValid : canAdd));
  const delivery = useDelivery(draft, pending, enabled);
  const { checks, requests, report, space, risk, canStart, needsReview, error } = delivery;
  const folder = space?.folder;
  const frames = requests.length ? requests.reduce((sum, r) => sum + r.totalFrames, 0) : segment?.total ?? null;
  const maxBytes = requests.length ? requests.reduce((sum, r) => sum + spaceBudget(r).estimate, 0)
    : frames === null ? null : spaceBudget({ ...output, preset, totalFrames: frames }).estimate;
  const timing = checks?.map((check) => {
    const cover = check.cover;
    return cover && cover.kind !== 'shader-failed' && cover.frameMs !== null ? check.space.totalFrames * cover.frameMs : 0;
  }).reduce((a, b) => a + b, 0);
  const addItems = (items: ExportOptions[]) => {
    editQueue((prev) => [...prev, ...items]);
    settingsPanel.current?.scrollTo({ top: 0 });
  };
  const edit = (index: number) => {
    const item = queue[index];
    if (item) setEditing(editQueueItem(index, item, item.params ? checks?.[index]?.duration : undefined));
  };
  const update = () => {
    if (!editing || !canAdd || delivery.locked || report.blocked) return;
    editQueue((items) => updateQueueItem(items, editing.index, draft, fileName));
    setEditing(null);
  };
  const addShots = (first: number, end: number) => {
    addItems(shots.slice(first, end).map((shot, i) => ({ ...draft, range: shot.range,
      fileName: sanitizeFileName(String(first + i + 1).padStart(Math.max(2, String(shots.length).length), '0') + '_' + shot.name + '_' + (name ?? defaultFileName()) + suffix) })));
  };
  const applyToVariants = () => {
    // 只更新数据变体的输出设置，普通队列中特意配置的范围和多种规格不变。
    editQueue((items) => items.map((item) => item.params ? { ...item, ...saved, output: draft.output, render, resume } : item));
    settingsPanel.current?.scrollTo({ top: 0 });
  };
  const restore = (options: ExportOptions) => {
    const { output, fileName, preset, quality, render, key, shutterAngle } = options;
    if (output) setOutput(output);
    if (preset && quality && key && shutterAngle !== undefined) set({ preset, quality, render, key, shutterAngle });
    setName(fileName ?? null);
    setRange({ ...rangeSettings(options), resume: true });
  };
  const review = () => settingsPanel.current?.querySelector('[data-testid="delivery-preflight"]')?.scrollIntoView({ block: 'nearest' });
  const returnFromMedia = (index?: number) => {
    setMedia(null);
    delivery.refreshChecks();
    requestAnimationFrame(() => {
      const panel = settingsPanel.current;
      if (!panel) return;
      const row = index === undefined ? undefined : panel.querySelectorAll<HTMLElement>('[data-testid="export-queue-item"]')[index];
      const target = row?.querySelector<HTMLElement>('button:not(:disabled)') ?? panel.querySelector<HTMLElement>('[data-testid="delivery-recheck"]');
      target?.focus({ preventScroll: true });
      (row ?? target)?.scrollIntoView({ block: 'nearest' });
    });
  };
  const buttonLabel = report.sounds.length ? (report.fallbacks.length ? t('delivery.check.withoutBoth') : t('delivery.check.without', { count: report.sounds.length }))
    : needsReview ? t('delivery.check.review')
    : report.fallbacks.length ? t('delivery.check.incompletePicture')
    : queue.length ? t('delivery.queue.begin') : t('export.start');
  const invalid = enabled && report.blocked;
  const failure = error || (delivery.state?.failed ? t('delivery.check.failed') : (queue.length && !queueValid) || invalid ? t('delivery.queue.invalid') : null);
  const progress = () => {
    if (editing || !canStart) return;
    void delivery.start(fileName, onStarted, storage.cursor);
  };

  return (
    <>
      <div className="flex min-h-0 flex-1" inert={delivery.busy || storage.writing}>
        {/* 左列：格式卡片 */}
        <fieldset className="flex w-[304px] shrink-0 flex-col gap-2 overflow-y-auto border-r border-divider p-4" data-testid="export-presets">
          <legend className="sr-only">{t('export.format')}</legend>
          {info && !info.available && (
            <p role="alert" className="text-xs text-danger">
              {t('export.errors.ffmpegMissing')}
            </p>
          )}
          {EXPORT_PRESETS.map((p) => {
            const st = state(p);
            const k = PRESET_KEY[p];
            return (
              <label
                key={p}
                data-testid={`export-preset-${p}`}
                data-state={st}
                className="flex cursor-pointer gap-2.5 rounded-lg bg-control p-2.5 hover:bg-control-hi has-checked:bg-primary-soft has-checked:shadow-[inset_0_0_0_1.5px_var(--primary)] has-disabled:cursor-default has-disabled:opacity-50 has-disabled:hover:bg-control"
              >
                <input
                  type="radio"
                  name="preset"
                  value={p}
                  checked={preset === p}
                  disabled={st !== 'ok'}
                  onChange={() => set({ preset: p })}
                  className="mt-0.5 size-3.5 shrink-0 accent-(--primary)"
                />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-sm font-semibold">{t(`export.presets.${k}`)}</span>
                  <span className="text-xs text-fg-muted">{t(`export.presetDesc.${k}`)}</span>
                  {p === preset && <span className="text-xs text-fg-subtle">{t('export.worksWith', { apps: t(`export.presetFor.${k}`) })}</span>}
                  {(p === 'prores4444' || p === 'webm-vp9') && (
                    <span className={p === 'webm-vp9' ? 'text-xs text-warning' : 'text-xs text-fg-muted'} data-testid={'delivery-tested-' + k}>
                      {t(`delivery.tested.${k}`)}
                    </span>
                  )}
                  {st !== 'ok' && (
                    <span className="flex items-center gap-1 text-xs text-warning" data-testid={`export-preset-${p}-reason`}>
                      {st === 'checking' ? <CircleNotch size={ICON.xs} className="animate-spin" /> : <Warning size={ICON.xs} />}
                      {t(PRESET_STATE_KEYS[st])}
                    </span>
                  )}
                </span>
              </label>
            );
          })}
          <p className="text-xs leading-relaxed text-fg-subtle" data-testid="export-compatibility">{t('delivery.compatibility')}</p>
        </fieldset>

        {/* 右列：输出设置 */}
        <div ref={settingsPanel} className="flex min-w-0 flex-1 flex-col gap-3 overflow-y-auto p-4" data-testid="export-settings">
          {editing ? (
            <section tabIndex={-1} className="shrink-0 rounded-lg bg-well p-2.5 outline-none" data-testid="export-queue-editing">
              <h3 className="truncate font-semibold">{t('delivery.queue.editItem', { n: editing.index + 1 })} · {queue[editing.index]?.fileName}</h3>
              <p className="mt-1 text-xs text-fg-muted">{t('delivery.queue.editHint')}</p>
            </section>
          ) : (
            <>
              <QueueEditor items={queue} onChange={editQueue} checks={checks} onEdit={edit} />
              {queue.some((entry) => !!entry.params) && <Button variant="secondary" disabled={!canAdd} data-testid="export-queue-apply-variants"
                onClick={applyToVariants}>{t('delivery.queue.applyVariants')}</Button>}
              <SavedQueue store={storage} items={queue} onChange={setQueue} />
            </>
          )}
          <ResolutionRow key={editIndex ?? 'draft'} output={output} onChange={setOutput} />
          <Row label={t('export.fps')}>
            <Select value={String(output.fps)} onValueChange={(v) => setOutput({ ...output, fps: Number(v) })}>
              <SelectTrigger className="w-full" aria-label={t('export.fps')} data-testid="export-fps">
                <SelectValue>{(v: unknown) => `${String(v)} fps`}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {EXPORT_FPS.map((f) => (
                  <SelectItem key={f} value={String(f)}>
                    {f} fps
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Row>
          {duration !== null && (
            <Row label={t('delivery.range.label')}>
              <ExportRanges context={context} value={selection} onChange={(selection) => setRange({ selection })} valid={valid} onShots={editing ? undefined : addShots}
                canAddShots={canAdd} remaining={MAX_BATCH - queue.length} />
            </Row>
          )}
          {doc && preset === 'png-sequence' && (
            <PassControls doc={doc} output={output} value={pass} onChange={setPass} shaderEnabled={shader?.enabled}
              capacity={MAX_BATCH - queue.length} disabled={!canAdd || delivery.locked}
              onSplit={editing ? undefined : (items) => addItems(items.map(({ pass, prefix }) => ({ ...draft, pass, fileName: sanitizeFileName(prefix + '_' + fileName) })))} />
          )}
          <Row label={t('export.quality')} hint={t(`export.qualities.${saved.quality}`)}>
            <ToggleGroup value={[saved.quality]} onValueChange={(v) => v[0] && set({ quality: v[0] as QualityLevel })} aria-label={t('export.quality')} className="w-full" data-testid="export-quality">
              {QUALITIES.map((q) => (
                <ToggleGroupItem key={q} value={q} data-testid={`export-quality-${q}`} title={t(`export.qualities.${q}`)} className="flex-1">
                  {t(`export.qualityShort.${q}`)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </Row>
          {!pass && (shader?.enabled || trace) && (
            <Row label={t('export.render')} hint={t(`export.renderHints.${trace && render === 'high' ? 'traced' : render}`)}>
              <ToggleGroup value={[render]} onValueChange={(v) => v[0] && set({ render: v[0] === 'high' ? 'high' : undefined })} aria-label={t('export.render')} className="w-full" data-testid="export-render">
                {RENDER_MODES.map((mode) => (
                  <ToggleGroupItem key={mode} value={mode} data-testid={`export-render-${mode}`} className="flex-1">
                    {t(`export.renderModes.${mode}`)}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </Row>
          )}
          <Row label={t('export.shutter')} hint={t('export.shutterHint')}>
            <ScrubNumberField value={saved.shutterAngle} onChange={(v) => set({ shutterAngle: Math.round(v) })} min={0} max={360} step={1} unit="°" fill label={t('export.shutter')} testId="export-shutter" />
          </Row>
          {preset === 'greenscreen-mp4' && <KeyColorRow value={saved.key} onChange={(key) => set({ key })} />}
          <Row label={t('export.location')}>
            <div className="flex min-w-0 items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-xs text-fg-muted" title={folder ?? undefined} data-testid="export-folder">
                {folder ?? t('export.folderUnset')}
              </span>
              {!editing && <Button
                variant="secondary"
                className="shrink-0 gap-1.5"
                data-testid="export-choose-folder"
                onClick={() => void delivery.choose()}
              >
                <FolderOpen size={ICON.sm} />
                {t('export.chooseFolder')}
              </Button>}
            </div>
          </Row>
          <Row label={t('export.fileName')}>
            <div className="flex items-center gap-1.5">
              <Input value={fileName} onChange={(e) => setName(e.target.value)} onBlur={() => setName(sanitizeFileName(fileName))} aria-label={t('export.fileName')} data-testid="export-filename" />
              <span className="num shrink-0 text-xs text-fg-subtle">{preset === 'png-sequence' ? '/' : `.${PRESET_EXTENSION[preset]}`}</span>
            </div>
          </Row>
          <ResumeControls enabled={resume} onChange={(resume) => setRange({ resume })} onRestore={restore} />
          <div className="flex shrink-0 flex-col gap-1.5 border-t border-divider pt-3">
            {!checks && enabled && !delivery.state?.failed && <CoverLine cover="checking" />}
            {checks?.map((check, i) => (
              <div key={i} className="flex gap-1.5">
                {checks.length > 1 && <span className="num text-xs text-fg-subtle">{i + 1}.</span>}
                <CoverLine cover={check.cover} />
              </div>
            ))}
            <DeliveryReport report={report} space={space} risk={risk} onRefresh={delivery.refreshChecks} onFetching={delivery.setFetching} onReviewMedia={setMedia} />
          </div>
        </div>
      </div>

      <div className="flex min-h-16 shrink-0 items-center gap-2 border-t border-divider px-4 py-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="num truncate text-xs text-fg-muted" data-testid="export-estimate">
            {maxBytes !== null && frames !== null ? t('export.estimate', { max: formatEstimate(maxBytes), frames }) : ''}
            {!checks && enabled && (shader?.enabled || (trace && render === 'high')) && <span data-testid="export-duration" data-state="checking"> · {t('export.durationChecking')}</span>}
            {!!timing && <span data-testid="export-duration" data-state="ready"> · {t('export.duration', { time: formatEta(timing / 1000) })}</span>}
          </span>
          {failure ? <button className="text-left text-xs text-danger" onClick={delivery.refreshChecks} data-testid="export-check-error">{failure}</button>
            : risk?.endsWith('full') ? <button className="text-left text-xs text-danger" onClick={review}>{t(`delivery.space.${risk}`)}</button>
            : enabled && !checks ? <span className="text-xs text-fg-subtle" data-testid="export-checking">{t('delivery.check.checking', { n: (delivery.state?.index ?? 0) + 1, total: pending.length || 1 })}</span>
            : needsReview || report.sounds.length || report.fallbacks.length ? <button className="text-left text-xs text-warning" data-testid="export-show-issues" onClick={review}>{t('delivery.check.details')}</button>
            : !!pending.length && <span className="text-xs text-fg-subtle" data-testid="export-queue-scope">{t('delivery.queue.listOnly', { n: pending.length })}</span>}
        </div>
        {editing ? (
          <>
            <Button variant="secondary" size="lg" onClick={() => setEditing(null)} data-testid="export-queue-cancel-edit">
              {t('delivery.queue.cancelEdit')}
            </Button>
            <Button size="lg" data-testid="export-queue-update" disabled={!canAdd || delivery.locked || report.blocked || storage.writing} onClick={update}>
              {t('delivery.queue.update', { n: editing.index + 1 })}
            </Button>
          </>
        ) : (
          <>
            <Button variant="secondary" size="lg" disabled={delivery.locked || storage.writing || !canAdd || queue.length >= MAX_BATCH}
              data-testid="export-queue-add" onClick={() => addItems([{ ...draft, fileName: sanitizeFileName(fileName) }])}>
              {t('delivery.queue.add')}
            </Button>
            <Button variant="secondary" size="lg" onClick={onClose} data-testid="export-dismiss">
              {t('export.cancel')}
            </Button>
            <Button size="lg" data-testid="export-start" disabled={!canStart || storage.writing || (!!queueKey && !storage.saved)} onClick={progress}>
              {buttonLabel}
            </Button>
          </>
        )}
      </div>
      {media && <ProjectMediaDialog fromExport={{
        focus: media,
        variants: queue,
        onRelink: (changes) => {
          const data = activeMediaData();
          if (data && template) setQueue((items) => remapMediaVariants(items, changes, data, template.params));
        },
        onReturn: returnFromMedia,
      }} />}
    </>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="grid shrink-0 grid-cols-[88px_minmax(0,1fr)] items-start gap-x-3 gap-y-1">
      <span className="pt-1.5 text-xs text-fg-muted">{label}</span>
      <div className="flex min-w-0 flex-col gap-1">
        {children}
        {hint && <span className="text-xs text-fg-subtle">{hint}</span>}
      </div>
    </div>
  );
}

function ResolutionRow({ output, onChange }: { output: OutputSettings; onChange(output: OutputSettings): void }) {
  const { t } = useTranslation();
  const match = EXPORT_RESOLUTIONS.find((r) => r.width === output.width && r.height === output.height);
  const [custom, setCustom] = useState(!match);
  const key = custom || !match ? 'custom' : match.key;
  const [w, setW] = useState(String(output.width));
  const [h, setH] = useState(String(output.height));
  useEffect(() => {
    setW(String(output.width));
    setH(String(output.height));
  }, [output.width, output.height]);

  // 自定义分辨率：宽高各限制在 64–4096 并取偶数（5.2），输入框里显示修正后的值
  const commit = () => {
    const width = evenDimension(Number(w));
    const height = evenDimension(Number(h));
    setW(String(width));
    setH(String(height));
    if (width !== output.width || height !== output.height) onChange({ ...output, width, height });
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') commit();
  };

  return (
    <Row label={t('export.resolution')} hint={key === 'custom' ? t('export.customHint') : undefined}>
      <Select
        value={key}
        onValueChange={(v) => {
          if (v === 'custom') {
            setCustom(true);
            return;
          }
          const r = EXPORT_RESOLUTIONS.find((x) => x.key === v);
          setCustom(false);
          if (r) onChange({ ...output, width: r.width, height: r.height });
        }}
      >
        <SelectTrigger className="w-full" aria-label={t('export.resolution')} data-testid="export-resolution">
          <SelectValue>{(v: unknown) => t(`export.resolutions.${String(v)}`)}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {[...EXPORT_RESOLUTIONS.map((r) => r.key), 'custom'].map((k) => (
            <SelectItem key={k} value={k}>
              {t(`export.resolutions.${k}`)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {key === 'custom' && (
        <div className="flex items-center gap-1.5">
          <Input inputMode="numeric" value={w} onChange={(e) => setW(e.target.value)} onBlur={commit} onKeyDown={onKey} aria-label={t('export.width')} data-testid="export-width" className="num" />
          <span className="text-xs text-fg-subtle">×</span>
          <Input inputMode="numeric" value={h} onChange={(e) => setH(e.target.value)} onBlur={commit} onKeyDown={onKey} aria-label={t('export.height')} data-testid="export-height" className="num" />
        </div>
      )}
    </Row>
  );
}

function KeyColorRow({ value, onChange }: { value: string; onChange(v: string): void }) {
  const { t } = useTranslation();
  const upper = value.toUpperCase();
  const preset = (KEY_COLOR_CHOICES as readonly string[]).includes(upper) ? upper : 'custom';
  const [draft, setDraft] = useState(upper);
  useEffect(() => setDraft(upper), [upper]);
  const names: Record<string, string> = { '#00FF00': 'green', '#0000FF': 'blue', '#000000': 'black', custom: 'custom' };
  return (
    <Row label={t('export.key')}>
      <ToggleGroup
        value={[preset]}
        onValueChange={(v) => {
          const next = v[0];
          if (next && next !== 'custom') onChange(next);
        }}
        aria-label={t('export.key')}
        className="w-full"
        data-testid="export-key"
      >
        {[...KEY_COLOR_CHOICES, 'custom'].map((c) => (
          <ToggleGroupItem key={c} value={c} className="flex-1 gap-1.5" data-testid={`export-key-${names[c]}`}>
            <span className="size-3 shrink-0 rounded-sm shadow-[inset_0_0_0_1px_var(--divider)]" style={{ background: c === 'custom' ? upper : c }} aria-hidden="true" />
            {t(`export.keyOptions.${names[c]}`)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <Input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          const v = draft.trim().startsWith('#') ? draft.trim() : `#${draft.trim()}`;
          if (KeyColorSchema.safeParse(v).success) onChange(v.toUpperCase());
          else setDraft(upper);
        }}
        aria-label={t('export.keyHex')}
        data-testid="export-key-hex"
        className={cn('num', preset !== 'custom' && 'text-fg-muted')}
      />
    </Row>
  );
}

function CoverLine({ cover }: { cover: CutCheck | 'checking' }) {
  const { t } = useTranslation();
  if (cover === null) return <span data-testid="export-cover" data-state="unknown" hidden />;
  if (cover === 'checking') {
    return (
      <span data-testid="export-cover" data-state="checking" className="flex items-center gap-1.5 text-xs text-fg-subtle">
        <CircleNotch size={ICON.xs} className="animate-spin" />
        {t('export.cover.checking')}
      </span>
    );
  }
  if (cover.kind === 'shader-failed') {
    return <div data-testid="export-cover" data-state="shader-failed"><ShaderIssue issue={cover.issue} /></div>;
  }
  if (cover.kind === 'outside' || cover.kind === 'pass' || cover.kind === 'opaque') {
    return <span data-testid="export-cover" data-state={cover.kind} className="text-xs text-fg-subtle">{t(`delivery.range.${cover.kind}`)}</span>;
  }
  if (cover.kind === 'overlay') {
    return (
      <span data-testid="export-cover" data-state="overlay" className="text-xs text-fg-subtle">
        {t('export.cover.overlay')}
      </span>
    );
  }
  if (cover.kind !== 'checked') return null;
  const ok = cover.minAlpha === 255;
  return (
    <span data-testid="export-cover" data-state={ok ? 'ok' : 'warn'} data-min-alpha={cover.minAlpha} role={ok ? undefined : 'alert'} className={cn('flex items-start gap-1.5 text-xs', ok ? 'text-fg-subtle' : 'text-warning')}>
      {ok ? <CheckCircle size={ICON.xs} className="mt-px shrink-0 text-success" /> : <Warning size={ICON.xs} className="mt-px shrink-0" />}
      {ok ? t('export.cover.ok', { frame: cover.cutFrame }) : t('export.cover.warn', { frame: cover.cutFrame })}
    </span>
  );
}
