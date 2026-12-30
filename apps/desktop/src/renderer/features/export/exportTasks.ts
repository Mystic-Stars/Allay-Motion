// 导出任务（docs/code-editing-and-mcp-plan.md H7）：导出是一个有编号、状态、进度、可以取消的任务，
// 由带类型的命令启动、查询、取消（exportCommands，经注册表的 dispatch 执行）。导出对话框只是任务的一个观察者，
// 单个任务和批量导出共用执行器，一次只跑一个任务（导出是模态的，5.1）。
import { RenderModeSchema, RenderPassRequestSchema, sanitizeParams, shaderIssueSchema } from '@allay/template-sdk';
import i18next from 'i18next';
import { z } from 'zod';
import { create } from 'zustand';
import {
  EXPORT_ERROR_CODES,
  ExportPresetSchema,
  exportBaseName,
  sanitizeFileName,
  type ExportPreset,
} from '../../../shared/export';
import { defineCommand, type AnyCommand } from '../../app/registry';
import { usePreviewStore } from '../../stores/previewStore';
import { useProjectStore } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { useUiStore } from '../../stores/uiStore';
import { localized } from '../../templates/catalog';
import { ExportRun, QUALITY_SUBFRAMES, renderMode, type ExportOutcome, type ExportProgress, type ExportRequest, type QualityLevel } from './exportRunner';
import { ExportRangeSchema } from './selection';
import { VISUAL_FALLBACKS } from './visualWarnings';
import { takeSoundApproval, type SoundApproval } from './soundApproval';
import { isPassAllowed, passSuffix } from './passOptions';
import { ExportOptionsSchema, MAX_BATCH, QueueCursorSchema, type ExportOptions, type QueueCursor } from '../../../shared/export-queue';
export { ExportOptionsSchema, MAX_BATCH, type ExportOptions };

export const EXPORT_TASK_STATUSES = ['preparing', 'rendering', 'muxing', 'done', 'failed', 'canceled'] as const;
export type ExportTaskStatus = (typeof EXPORT_TASK_STATUSES)[number];
const QUALITY_LEVELS = Object.keys(QUALITY_SUBFRAMES) as [QualityLevel, ...QualityLevel[]];

/** 启动参数：都可省略，省略的取当前工程的导出设置；输出位置不是参数（只来自主进程的文件夹对话框，1.6 第 6 条） */
export const ExportTaskStartInputSchema = ExportOptionsSchema.optional();
export type ExportTaskStartInput = z.infer<typeof ExportTaskStartInputSchema>;

export const ExportTaskIdInputSchema = z.strictObject({ taskId: z.uuid() });

export const ExportTaskSnapshotSchema = z.strictObject({
  id: z.uuid(),
  status: z.enum(EXPORT_TASK_STATUSES),
  preset: ExportPresetSchema,
  /** 已写入的帧数 / 总帧数（准备阶段总帧数为 0） */
  written: z.int().min(0),
  total: z.int().min(0),
  /** 0–1 */
  progress: z.number().min(0).max(1),
  etaSeconds: z.number().min(0).nullable(),
  paused: z.boolean(),
  reused: z.int().nonnegative(),
  resumeWarning: z.enum(['busy', 'disk', 'unavailable']).optional(),
  queueWriteFailed: z.boolean().optional(),
  queueStopped: z.boolean().optional(),
  settings: z.strictObject({
    width: z.int(),
    height: z.int(),
    fps: z.int(),
    quality: z.enum(QUALITY_LEVELS),
    shutterAngle: z.number(),
    render: RenderModeSchema,
    key: z.string(),
    fileName: z.string(),
    range: ExportRangeSchema.optional(),
    pass: RenderPassRequestSchema.optional(),
    resume: z.boolean(),
  }),
  result: z
    .strictObject({
      jobId: z.uuid(),
      path: z.string(),
      frames: z.int(),
      fps: z.int(),
      duration: z.number(),
      cutFrame: z.int().nullable(),
      cutMinAlpha: z.int().min(0).max(255).nullable(),
      encoder: z.string().nullable(),
      seconds: z.number(),
      /** 有音轨（M6b，5.5） */
      audio: z.boolean(),
      /** 混音峰值超过 0 dBFS，整体压到了 −1 dBFS */
      peakNormalized: z.boolean(),
      /** 有几个模型、结构不在库里，没有画出来 */
      missing: z.int().min(0),
      overBudget: z.int().nonnegative(),
      fallbacks: z.array(z.enum(VISUAL_FALLBACKS)),
      missingSounds: z.int().nonnegative(),
      undecodable: z.int().nonnegative(),
    })
    .nullable(),
  error: z.strictObject({ code: z.enum(EXPORT_ERROR_CODES), detail: z.string(), frame: z.int().nullable(), shaderIssue: shaderIssueSchema.optional() }).nullable(),
});
export type ExportTaskSnapshot = z.infer<typeof ExportTaskSnapshotSchema>;

/** 结束了的任务最多留几个（查询用） */
const KEEP_FINISHED = 10;
export interface BatchEntry {
  id: string;
  options: ExportOptions;
}

interface ExportTaskState {
  tasks: Record<string, ExportTaskSnapshot>;
  /** 进行中的任务；没有时为 null */
  activeId: string | null;
  /** 最近一次启动的任务属于哪个工程。仅窗口用于判断能否重试，不写入客户端快照。 */
  owner: { id: string; scope: string; templateId: string } | null;
  /** 仅当前这一轮；未轮到的条目没有任务记录。出错或取消时停在当项，余下项可以回到设置页重排。 */
  batch: { entries: BatchEntry[]; index: number } | null;
  variants: ExportOptions[] | null;
}

export const useExportTasks = create<ExportTaskState>(() => ({ tasks: {}, activeId: null, owner: null, batch: null, variants: null }));

export function exportScope(project = useProjectStore.getState()): string {
  return `${project.epoch}/${project.template?.ref.id}/${project.template?.ref.version}`;
}

const runs = new Map<string, { run: ExportRun; finished: Promise<void>; stopRemaining?: boolean }>();

function patch(id: string, next: Partial<ExportTaskSnapshot>): void {
  const s = useExportTasks.getState();
  const cur = s.tasks[id];
  if (!cur) return;
  useExportTasks.setState({ tasks: { ...s.tasks, [id]: { ...cur, ...next } } });
}

async function finishedOutcome(id: string, outcome: ExportOutcome, plans: Plan[], index: number, cursor?: QueueCursor): Promise<void> {
  if (outcome.kind === 'done') {
    if (cursor) {
      // 成品已原子改名，持久化该项完成状态后才开始下一项。写记录失败不丢已经完成的成品。
      const saved = await window.allay.export.queue({ kind: 'advance', ...cursor, next: cursor.next + index + 1 }).catch(() => null);
      if (!saved?.ok) patch(id, { queueWriteFailed: true });
    }
    const { kind: _kind, ...result } = outcome;
    patch(id, { status: 'done', progress: 1, etaSeconds: 0, result, paused: false });
  } else if (outcome.kind === 'failed') {
    patch(id, { status: 'failed', etaSeconds: null, paused: false, error: { code: outcome.error.code, detail: outcome.error.detail, frame: outcome.frame, ...(outcome.shaderIssue && { shaderIssue: outcome.shaderIssue }) } });
  } else {
    patch(id, { status: 'canceled', etaSeconds: null, paused: false });
  }
  const stop = !!runs.get(id)?.stopRemaining;
  if (stop && outcome.kind === 'done' && plans[index + 1]) patch(id, { queueStopped: true });
  runs.delete(id);
  // 在同一调用栈里接上下一项，关闭确认和外部连接不会观察到队列中途空闲。
  if (outcome.kind === 'done' && !stop && plans[index + 1] && useExportTasks.getState().activeId === id && !getExportTask(id)?.queueWriteFailed) {
    launch(plans, index + 1, cursor);
    return;
  }
  // 只留最近几个结束了的任务
  const s = useExportTasks.getState();
  const ids = Object.keys(s.tasks).filter((k) => k !== s.activeId && k !== id);
  const drop = ids.slice(0, Math.max(0, ids.length - (Math.max(KEEP_FINISHED, plans.length) - 1)));
  const tasks = { ...s.tasks };
  for (const k of drop) delete tasks[k];
  useExportTasks.setState({ tasks, activeId: s.activeId === id ? null : s.activeId });
  useUiStore.getState().setExporting(false);
}

/** 按 5.2 的规则生成的文件名（不含扩展名） */
export function defaultFileName(output = useProjectStore.getState().output): string {
  const { template, name } = useProjectStore.getState();
  const templateName = template ? localized(template.manifest.name, i18next.language) : 'template';
  return exportBaseName(name ?? i18next.t('project.untitled'), templateName, output.width, output.height, output.fps);
}

export function exportTaskActive(): boolean {
  return useExportTasks.getState().activeId !== null;
}

/** 从批量套用面板带一组模板参数过来，只打开设置页，用户检查后才写文件。 */
export function openExportVariants(variants: readonly { name: string; params: Record<string, unknown> }[]): boolean {
  const project = useProjectStore.getState();
  const { template, exportSettings, output } = project;
  if (!template || template.animation || exportTaskActive() || !ready() || !variants.length || variants.length > MAX_BATCH) return false;
  const entries: ExportOptions[] = [];
  for (const item of variants) {
    const params = sanitizeParams(template.params, item.params, { locale: i18next.language });
    const parsed = ExportOptionsSchema.safeParse({ ...exportSettings, output, fileName: sanitizeFileName(item.name), params });
    if (!parsed.success) return false;
    entries.push(parsed.data);
  }
  useExportTasks.setState({ variants: entries });
  useUiStore.getState().openExport();
  return true;
}

/** 启动一个导出任务，立即返回编号；任务在后台跑，状态在 useExportTasks 里 */
export function startExportTask(input: ExportTaskStartInput): string {
  return startBatch([input ?? {}], undefined, false);
}

interface Plan extends BatchEntry {
  request: ExportRequest;
  sounds: SoundApproval;
  scope: string;
  spatialAudio: boolean;
}

function startBatch(items: ExportOptions[], cursor?: QueueCursor, asBatch = true): string {
  if (exportTaskActive()) throw new Error('an export is already running');
  const sounds = takeSoundApproval();
  const plans = items.map((item) => planExport(item, sounds));
  useUiStore.getState().setExporting(true);
  useTransportStore.getState().setPlaying(false);
  launch(plans, 0, cursor, asBatch);
  return plans[0]!.id;
}

/** 一次冻结各项的工程、画布和导出设置。换规格不修改当前工程，不接受外部路径。 */
function planExport(input: ExportOptions, sounds: SoundApproval): Plan {
  const project = useProjectStore.getState();
  const { template } = project;
  const output = input.output ?? project.output;
  if (!template) throw new Error('no template');
  if (input.params && template.animation) throw new Error('template variants cannot replace an animation');
  const params = input.params ? sanitizeParams(template.params, input.params, { locale: i18next.language }) : project.params;
  const saved = project.exportSettings;
  const preset: ExportPreset = input?.preset ?? saved.preset;
  const quality = input?.quality ?? saved.quality;
  const shutterAngle = input?.shutterAngle ?? saved.shutterAngle;
  const pass = input.pass;
  if (pass && (preset !== 'png-sequence' || input.render === 'high' || !isPassAllowed(template.animation?.doc, pass, project.shader?.enabled))) {
    throw new Error(i18next.t('passesFlow.invalid'));
  }
  const render = renderMode(pass ? 'realtime' : input?.render ?? saved.render, project.shader, template);
  const key = (input?.key ?? saved.key).toUpperCase();
  const fileName = input.fileName ?? (pass ? sanitizeFileName(defaultFileName(output) + passSuffix(pass)) : defaultFileName(output));
  const { range, resume } = input;
  const request = { shader: project.shader, template, params, output, preset, quality, shutterAngle, render, key, suggestedName: fileName, range, resume, pass };
  return { id: crypto.randomUUID(), options: input, request, sounds, scope: exportScope(project), spatialAudio: useUiStore.getState().settings.editor.spatialAudio };
}

function launch(plans: Plan[], index: number, cursor?: QueueCursor, asBatch = true): void {
  const { id, request, scope, sounds, spatialAudio } = plans[index]!;
  const { preset, output, quality, shutterAngle, render, key, suggestedName: fileName, range, resume } = request;
  const snapshot: ExportTaskSnapshot = {
    id,
    status: 'preparing',
    preset,
    written: 0,
    total: 0,
    progress: 0,
    etaSeconds: null,
    paused: false,
    reused: 0,
    settings: { width: output.width, height: output.height, fps: output.fps, quality, shutterAngle, render, key, fileName, range, resume: !!resume, ...(request.pass && { pass: request.pass }) },
    result: null,
    error: null,
  };
  const batch = asBatch ? { entries: plans.map(({ id, options }) => ({ id, options })), index } : null;
  const owner = { id, scope, templateId: request.template.ref.id };
  useExportTasks.setState((s) => ({ tasks: { ...s.tasks, [id]: snapshot }, activeId: id, batch, owner }));
  const run = new ExportRun(request, (p: ExportProgress) => patch(id, {
    status: p.stage, written: p.written, total: p.total, progress: p.total > 0 ? p.written / p.total : 0, etaSeconds: p.etaSeconds,
    ...(p.reused !== undefined && { reused: p.reused }), ...(p.resumeWarning && { resumeWarning: p.resumeWarning }),
  }), plans, sounds, spatialAudio);
  const finished = run.run().then(
    (outcome) => finishedOutcome(id, outcome, plans, index, cursor),
    (error: unknown) => finishedOutcome(id, { kind: 'failed', error: { code: 'template-failed', detail: String(error) }, frame: null }, plans, index, cursor),
  );
  runs.set(id, { run, finished });
}

export function getExportTask(id: string): ExportTaskSnapshot | null {
  return useExportTasks.getState().tasks[id] ?? null;
}

/** 取消：进行中的任务终止并清理；已经结束的任务不受影响。返回取消后的状态 */
export async function cancelExportTask(id: string): Promise<ExportTaskStatus | null> {
  const entry = runs.get(id);
  if (entry) {
    // 用户按取消时本项可能已落盘、尚在记录进度。成品保留，下一项不能启动。
    entry.stopRemaining = true;
    await entry.run.cancel();
    await entry.finished;
  }
  return getExportTask(id)?.status ?? null;
}

const ready = () => usePreviewStore.getState().status.kind === 'ready';
const BatchItems = z.array(ExportOptionsSchema).min(1).max(MAX_BATCH);

/** 不在命令面板里列出：它们要参数，面板里的“导出”打开对话框。 */
export const EXPORT_TASK_COMMANDS: AnyCommand[] = [
  defineCommand({
    id: 'exportTask.batch',
    titleKey: 'delivery.queue.begin',
    effect: 'read',
    hideInPalette: true,
    input: z.union([BatchItems, z.strictObject({ items: BatchItems, cursor: QueueCursorSchema })]),
    output: z.strictObject({ taskId: z.uuid() }),
    enabled: () => ready() && !exportTaskActive(),
    run: (input) => ({ taskId: Array.isArray(input) ? startBatch(input) : startBatch(input.items, input.cursor) }),
  }),
  defineCommand({
    id: 'exportTask.pause',
    titleKey: 'delivery.queue.pause',
    effect: 'read',
    hideInPalette: true,
    input: ExportTaskIdInputSchema.extend({ paused: z.boolean() }),
    output: z.boolean(),
    run: ({ taskId, paused }) => {
      const entry = runs.get(taskId);
      if (!entry || getExportTask(taskId)?.status !== 'rendering') return false;
      entry.run.setPaused(paused);
      patch(taskId, { paused });
      return true;
    },
  }),
  defineCommand({
    id: 'exportTask.start',
    titleKey: 'command.items.exportTaskStart',
    effect: 'read',
    hideInPalette: true,
    input: ExportTaskStartInputSchema,
    output: z.strictObject({ taskId: z.uuid() }),
    enabled: () => ready() && !exportTaskActive(),
    run: (input) => ({ taskId: startExportTask(input) }),
  }),
  defineCommand({
    id: 'exportTask.get',
    titleKey: 'command.items.exportTaskGet',
    effect: 'read',
    hideInPalette: true,
    input: ExportTaskIdInputSchema,
    output: ExportTaskSnapshotSchema.nullable(),
    run: ({ taskId }) => getExportTask(taskId),
  }),
  defineCommand({
    id: 'exportTask.cancel',
    titleKey: 'command.items.exportTaskCancel',
    effect: 'read',
    hideInPalette: true,
    input: ExportTaskIdInputSchema,
    output: z.strictObject({ status: z.enum(EXPORT_TASK_STATUSES).nullable() }),
    run: async ({ taskId }) => ({ status: await cancelExportTask(taskId) }),
  }),
];
