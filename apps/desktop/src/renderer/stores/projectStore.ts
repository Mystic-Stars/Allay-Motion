import { diffFromDefaults, sanitizeParams, sameValue, sameShaderProgram, shaderSettingsSchema, type OutputSettings, type ParamValue, type ParamValues, type RenderMode, type ShaderSettings } from '@allay/template-sdk';
import { temporal } from 'zundo';
import { create } from 'zustand';
import type { ExportPreset } from '../../shared/export';
import type { TemplateSource } from '../templates/catalog';
import type { ProjectMediaHint } from '../../shared/project-media';
import type { ProjectLock } from '../../shared/project-lock';
import { DOC_PARAM } from '../../shared/animation/schema';
import { activeCoverDoc } from '../../shared/animation/cover-versions';

/**
 * 自建动画的预览模板从隐藏参数 DOC_PARAM 读文档（docs/animation-editor.md 第 8 节）：参数值总是由 template.animation.doc 决定，
 * 调用方传什么都以它为准，这样任何换模板、重置的地方都不会把文档弄丢
 */
function withDoc(template: TemplateSource, params: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  return template.animation ? { ...params, [DOC_PARAM]: JSON.stringify(activeCoverDoc(template.animation.doc)) } : params;
}

/** 两个模板来源在预览看来是不是同一份代码（同一份 manifest、代码、素材）：是的话撤销重做只是改参数 */
function sameStructure(a: TemplateSource | null, b: TemplateSource | null): boolean {
  if (a === b) return true;
  if (!a || !b || !a.animation || !b.animation) return false;
  return a.code === b.code && a.assets === b.assets && JSON.stringify(a.manifest) === JSON.stringify(b.manifest);
}

// projectStore（1.7）：当前模板、参数、输出设置、工程名、是否有未保存改动。
// 撤销用 zundo，记录模板、参数和动画工程的画布。一次连续操作（拖滑块、拖数字、拖时间轴上的分界线）只算一步：
// 指针按下时暂停记录（先记下按下前的状态），松开时恢复记录并补一条。
// 参数始终是完整的一组：换模板、改参数时都经 template-sdk 的校验函数清洗（4.4），text 的多语言默认值按界面语言取一次。

/**
 * 撤销记录的来源（docs/code-editing-and-mcp-plan.md H6）：哪一次改动产生了这个状态。
 * labelKey 是文案键（命令的 undoLabelKey 或 titleKey，界面上直接改参数时是 history.*）；
 * source 是谁改的：界面、命令（含快捷键、命令面板）、主进程经命令通道（H11）、可选模块（module:<id>）。
 */
export interface UndoOrigin {
  labelKey: string;
  source: 'ui' | 'command' | 'main' | `module:${string}`;
}

export const UI_ORIGIN: UndoOrigin = { labelKey: 'history.params', source: 'ui' };

/** 当前这次改动的来源（dispatch 执行 write 命令期间设置；没有设置时是界面上的直接修改） */
let ambientOrigin: UndoOrigin | null = null;

/** 在 fn 同步执行期间产生的改动都记成 origin（只覆盖同步部分：异步命令在 await 之后的改动按界面修改记） */
export function withOrigin<T>(origin: UndoOrigin, fn: () => T): T {
  const prev = ambientOrigin;
  ambientOrigin = origin;
  try {
    return fn();
  } finally {
    ambientOrigin = prev;
  }
}

function originFor(fallbackKey: string): UndoOrigin {
  return ambientOrigin ?? { ...UI_ORIGIN, labelKey: fallbackKey };
}

export type QualityLevel = 'draft' | 'standard' | 'high' | 'ultra';

export interface ExportSettings {
  preset: ExportPreset;
  quality: QualityLevel;
  /** 快门角 0–360（5.2） */
  shutterAngle: number;
  /** 绿幕 MP4 的底色 #RRGGBB */
  key: string;
  /** 渲染方式，缺省 realtime */
  render?: RenderMode | undefined;
}

interface ProjectState {
  /** 启动时模板列表还没取到，或者没有可用的模板 */
  template: TemplateSource | null;
  params: ParamValues;
  output: OutputSettings;
  exportSettings: ExportSettings;
  /** 工程名；null 是“未命名工程” */
  name: string | null;
  /** 主进程签发的工程句柄（打开或保存过）；null 表示还没有对应的文件 */
  handle: string | null;
  /** 每次新建或打开工程（reset）加一：异步操作回来时据此认出还是不是同一个工程 */
  epoch: number;
  /** 模板、参数或输出每变一次加一，预览据此重新装载或改参数 */
  revision: number;
  /** 模板或输出每变一次加一：这时预览要重新装载，只改参数时走 setParams */
  structureRevision: number;
  /** 上次保存（或打开、新建）时的 revision */
  savedRevision: number;
  /** 最近一次保存时由主进程补全的模型、声音摘要。不单独记进撤销历史。 */
  savedMediaHints?: ProjectMediaHint[] | undefined;
  /** 记录工程原来的依赖。普通保存只补齐新引用，用户采用本机版本才替换原记录。 */
  dependencyLock?: ProjectLock;
  /** 上次新建、打开、保存之后，有没保存的内容被换模板替换掉了（只能靠撤销找回） */
  leftWork: boolean;
  /** 最近一次转为模板、更新回原模板的那份动画文本：和它一样的动画已经存在模板库里，丢了不可惜 */
  keptText: string | null;
  /** file: 引用对应的文件名（只用于显示） */
  fileNames: Record<string, string>;
  /** 产生当前状态的那次改动（撤销时显示“撤销什么”，H6） */
  origin: UndoOrigin;
  /**
   * 光影（2026-12-15）：工程层级的全局设定，换模板时保持（“开着不关，切模板还在”）。undefined 是还没配置场景。
   * 不进撤销历史。只有换包、改编译选项才改变结构版本。
   */
  shader?: ShaderSettings;
  setTemplate(template: TemplateSource, params?: Readonly<Record<string, unknown>>, locale?: string): void;
  /**
   * 自建动画改了文档、但预览模板的 manifest 和代码没变（第 9 项）：换 template（文档在上面）和参数，
   * 不加 structureRevision，预览走 setParams。调用方保证 sameStructure
   */
  setAnimationSource(template: TemplateSource): void;
  /** 改一部分参数（多余的键丢弃，越界的钳制） */
  setParams(patch: Readonly<Record<string, unknown>>, locale?: string): void;
  setOutput(output: OutputSettings): void;
  setExportSettings(patch: Partial<ExportSettings>): void;
  setFileName(ref: string, name: string): void;
  /** 换掉整份光影设定（undefined 是不用光影）；过不了 schema 的不改，返回 false */
  setShader(next: ShaderSettings | undefined): boolean;
  /** 改光影设定的一部分（还没选包也可调场景）；值为 undefined 的键删掉（如去掉生效区间） */
  patchShader(patch: { [K in keyof ShaderSettings]?: ShaderSettings[K] | undefined }): boolean;
  /**
   * 新建或打开工程：重置名字、句柄，清空撤销历史。
   * 打开有光影设置的工程时按工程覆盖，旧工程和新建工程沿用应用设置。
   */
  reset(next: { template: TemplateSource; params?: Readonly<Record<string, unknown>>; output?: OutputSettings; exportSettings?: ExportSettings; name: string | null; handle: string | null; locale?: string; shader?: ShaderSettings | undefined; dependencyLock?: ProjectLock; /** 装进来就算没保存（从恢复文件找回的） */ unsaved?: boolean }): void;
  markSaved(name: string, handle: string, mediaHints?: ProjectMediaHint[], dependencyLock?: ProjectLock): void;
  /** 这份动画文本已经写进模板库 */
  markKept(text: string): void;
}

export const DEFAULT_OUTPUT: OutputSettings = { width: 1920, height: 1080, fps: 60 };
export const DEFAULT_EXPORT: ExportSettings = { preset: 'prores4444', quality: 'standard', shutterAngle: 180, key: '#00FF00' };

type Tracked = Pick<ProjectState, 'template' | 'params' | 'origin' | 'dependencyLock'> & { output?: OutputSettings };

// 普通模板不写入 output 字段，恢复快照时保留当前输出设置。
function snapshot(s: ProjectState): Tracked {
  return { template: s.template, params: s.params, origin: s.origin, ...(s.template?.animation && { output: s.output }),
    ...(s.dependencyLock && { dependencyLock: s.dependencyLock }) };
}

function sameSnapshot(a: Tracked, b: Tracked): boolean {
  return a.template === b.template && a.params === b.params && a.output === b.output;
}

export const useProjectStore = create<ProjectState>()(
  temporal(
    (set, get) => ({
      template: null,
      params: {},
      output: DEFAULT_OUTPUT,
      exportSettings: DEFAULT_EXPORT,
      name: null,
      handle: null,
      epoch: 0,
      revision: 0,
      structureRevision: 0,
      savedRevision: 0,
      leftWork: false,
      keptText: null,
      fileNames: {},
      origin: UI_ORIGIN,
      setTemplate: (template, params = {}, locale = 'en') =>
        set((s) => ({
          // 同一模板套预设不能顺手把暂时预览的新版记成原工程版本。
          template: !template.animation && s.template?.storedProject && template.ref.id === s.template.ref.id
            ? { ...template, storedProject: s.template.storedProject } : template,
          params: sanitizeParams(template.params, withDoc(template, params), { locale }),
          revision: s.revision + 1,
          structureRevision: s.structureRevision + 1,
          // 动画改名称、参数表也走这里，还是同一份动画，没有东西被换掉
          leftWork: s.leftWork || (!(template.animation && template.ref.id === s.template?.ref.id) && hasOwnWork(s)),
          origin: originFor('history.template'),
        })),
      setAnimationSource: (template) =>
        set((s) => ({
          template,
          params: { ...s.params, ...withDoc(template, {}) } as ParamValues,
          revision: s.revision + 1,
          origin: originFor('history.template'),
        })),
      setParams: (patch, locale = 'en') =>
        set((s) => {
          if (!s.template) return {};
          const params = sanitizeParams(s.template.params, { ...s.params, ...patch }, { locale });
          const offline = s.template.offlineStructures;
          const replace = offline && Object.keys(offline).some((key) => Object.hasOwn(patch, key));
          // 值没变就不产生新状态（不记撤销、不重画）
          if (!replace && Object.keys(params).every((k) => sameValue(params[k], s.params[k]))) return {};
          const template = replace ? { ...s.template, offlineStructures: Object.fromEntries(Object.entries(offline).filter(([key]) => !Object.hasOwn(patch, key))) } : s.template;
          return { template, params, revision: s.revision + 1, origin: originFor('history.params') };
        }),
      setOutput: (output) => set((s) => {
        if (s.output.width === output.width && s.output.height === output.height && s.output.fps === output.fps) return s;
        return { output, revision: s.revision + 1, structureRevision: s.structureRevision + 1, ...(s.template?.animation && { origin: originFor('anim.commands.canvas') }) };
      }),
      setExportSettings: (patch) => set((s) => ({ exportSettings: { ...s.exportSettings, ...patch } })),
      setFileName: (ref, name) => set((s) => ({ fileNames: { ...s.fileNames, [ref]: name } })),
      setShader: (next) => {
        const parsed = next === undefined ? undefined : shaderSettingsSchema.safeParse(next);
        if (parsed && !parsed.success) return false;
        set((s) => sameValue(s.shader, parsed?.data) ? {} : {
          shader: parsed?.data,
          revision: s.revision + 1,
          structureRevision: s.structureRevision + Number(!sameShaderProgram(s.shader, parsed?.data)),
        });
        return true;
      },
      patchShader: (patch): boolean => {
        const cur = get().shader;
        if (!cur && !patch.worldTime && !patch.interval && !patch.light && !patch.climate && !patch.dimension) return false;
        const merged: Record<string, unknown> = { ...(cur ?? { packId: '', name: '', enabled: false, options: {} }), ...patch };
        for (const k of Object.keys(merged)) if (merged[k] === undefined) delete merged[k];
        return get().setShader(merged as ShaderSettings);
      },
      reset: (next) =>
        set((s) => {
          const { template, params = {}, output = DEFAULT_OUTPUT, exportSettings = DEFAULT_EXPORT, name, handle, locale = 'en' } = next;
          const revision = s.revision + 1;
          const shader = next.shader ?? s.shader;
          return {
            shader,
            template,
            params: sanitizeParams(template.params, withDoc(template, params), { locale }),
            output,
            exportSettings,
            name,
            handle,
            epoch: s.epoch + 1,
            revision,
            structureRevision: s.structureRevision + 1,
            savedRevision: next.unsaved ? -1 : revision,
            savedMediaHints: undefined,
            dependencyLock: next.dependencyLock,
            leftWork: false,
            keptText: null,
            origin: UI_ORIGIN,
          };
        }),
      markSaved: (name, handle, savedMediaHints, dependencyLock) => set((s) => ({
        name, handle, savedRevision: s.revision, leftWork: false, savedMediaHints,
        dependencyLock: dependencyLock ?? s.dependencyLock,
      })),
      markKept: (keptText) => set({ keptText }),
    }),
    {
      partialize: snapshot,
      equality: sameSnapshot,
      limit: 200,
    },
  ),
);

export function isDirty(s: Pick<ProjectState, 'revision' | 'savedRevision'>): boolean {
  return s.revision !== s.savedRevision;
}

/** 眼前这份内容没保存、丢了可惜（不看之前换掉的，那部分见 leftWork） */
export function hasOwnWork(s: Pick<ProjectState, 'revision' | 'savedRevision' | 'handle' | 'template' | 'params' | 'output' | 'keptText'>): boolean {
  if (!isDirty(s) || !s.template) return false;
  if (s.handle || s.template.adoptedVersions || s.template.storedProject) return true;
  const { width, height, fps } = s.output;
  if (width !== DEFAULT_OUTPUT.width || height !== DEFAULT_OUTPUT.height || fps !== DEFAULT_OUTPUT.fps) return true;
  if (s.template.animation) return s.template.animation.text !== s.keptText;
  if (s.template.offlineStructures && Object.keys(s.template.offlineStructures).length) return true;
  return Object.keys(diffFromDefaults(s.template.params, s.params)).length > 0;
}

// ---- 撤销重做（记录模板、参数和动画工程的画布）----

let gestureDepth = 0;
let gestureBefore: Tracked | null = null;

/** 一次连续操作开始：按下前的状态记下来，期间的改动不进历史 */
export function beginGesture(): void {
  if (gestureDepth++ > 0) return;
  const s = useProjectStore.getState();
  gestureBefore = snapshot(s);
  useProjectStore.temporal.getState().pause();
}

/** 一次连续操作结束：有变化就补一条撤销记录（按下前的状态） */
export function endGesture(): void {
  if (gestureDepth === 0 || --gestureDepth > 0) return;
  const t = useProjectStore.temporal;
  t.getState().resume();
  const before = gestureBefore;
  gestureBefore = null;
  const s = useProjectStore.getState();
  if (!before || sameSnapshot(before, snapshot(s))) return;
  t.setState((ts) => ({ pastStates: [...ts.pastStates, before].slice(-200), futureStates: [] }));
}

function afterHistoryJump(prev: ProjectState): void {
  useProjectStore.setState((s) => ({
    revision: s.revision + 1,
    structureRevision: s.output === prev.output && sameStructure(s.template, prev.template) ? s.structureRevision : s.structureRevision + 1,
  }));
}

export function undo(): void {
  const t = useProjectStore.temporal.getState();
  if (gestureDepth > 0 || t.pastStates.length === 0) return;
  const prev = useProjectStore.getState();
  t.undo();
  afterHistoryJump(prev);
}

/**
 * 新建模型：加图层和编辑完成并成一步。before 是加图层之后的那份；它正好是最近一条历史时去掉它，
 * 中间改过别的就照旧是两步
 */
export function squashStep(before: TemplateSource): void {
  useProjectStore.temporal.setState((ts) => (ts.pastStates.length > 1 && ts.pastStates.at(-1)?.template === before ? { pastStates: ts.pastStates.slice(0, -1) } : ts));
}

/** 放弃刚加的东西：现在还停在 added 这一份时退回去，也不留在重做里。已经改过别的时返回 false */
export function dropStep(added: TemplateSource): boolean {
  if (useProjectStore.getState().template !== added) return false;
  undo();
  useProjectStore.temporal.setState({ futureStates: [] });
  return true;
}

export function redo(): void {
  const t = useProjectStore.temporal.getState();
  if (gestureDepth > 0 || t.futureStates.length === 0) return;
  const prev = useProjectStore.getState();
  t.redo();
  afterHistoryJump(prev);
}

/**
 * 撤销历史的列表（第三轮第 11 项）：每一步是产生那个状态的改动（最早的在前）。current 是现在所在的那一步在列表里的下标，
 * 列表最前面一项是历史开始时的状态（没有对应的改动，labelKey 为 null）
 */
export function historyList(): { entries: { labelKey: string | null; source: UndoOrigin['source'] | null }[]; current: number } {
  const t = useProjectStore.temporal.getState();
  const past = t.pastStates;
  const future = [...t.futureStates].reverse();
  const entries: { labelKey: string | null; source: UndoOrigin['source'] | null }[] = [];
  // 第 i 个状态是第 i 次改动的结果：它的 origin 记的是那次改动
  past.forEach((p, i) => entries.push(i === 0 ? { labelKey: null, source: null } : { labelKey: p.origin?.labelKey ?? null, source: p.origin?.source ?? null }));
  const cur = useProjectStore.getState().origin;
  entries.push(past.length === 0 ? { labelKey: null, source: null } : { labelKey: cur.labelKey, source: cur.source });
  for (const f of future) entries.push({ labelKey: f.origin?.labelKey ?? null, source: f.origin?.source ?? null });
  return { entries, current: past.length };
}

/** 跳到历史列表里的第 index 步（往前是连着撤销，往后是连着重做；拖动中不动） */
export function jumpHistory(index: number): void {
  const { current, entries } = historyList();
  const target = Math.max(0, Math.min(entries.length - 1, index));
  for (let i = current; i > target; i--) undo();
  for (let i = current; i < target; i++) redo();
}

/** 刚记下的那一步撤销如果正好回到 template 这个状态，就不单独留它：连续输入分几次提交，只算一步 */
export function mergeLastStep(template: TemplateSource): void {
  useProjectStore.temporal.setState((ts) => (ts.pastStates.length > 1 && ts.pastStates.at(-1)!.template === template ? { pastStates: ts.pastStates.slice(0, -1) } : ts));
}

export function clearHistory(): void {
  useProjectStore.temporal.getState().clear();
}

/** 单个参数（给属性面板用） */
export function setParam(key: string, value: ParamValue, locale: string): void {
  useProjectStore.getState().setParams({ [key]: value }, locale);
}

/** 撤销、重做各自会撤回或重做哪一次改动（H6）；没有可撤销的时为 null */
export function undoInfo(): { undo: UndoOrigin | null; redo: UndoOrigin | null } {
  const t = useProjectStore.temporal.getState();
  return {
    undo: t.pastStates.length > 0 ? useProjectStore.getState().origin : null,
    // zundo 的重做从 futureStates 的末尾取
    redo: t.futureStates.at(-1)?.origin ?? null,
  };
}

// ---- 工程修订号（docs/code-editing-and-mcp-plan.md H3）----

/** 工程状态的修订号：模板、参数或输出每变一次加一（就是 revision）。写命令可以带上读到的修订号做并发保护 */
export function projectRevision(): number {
  return useProjectStore.getState().revision;
}

export class RevisionConflictError extends Error {
  constructor(
    readonly expected: number,
    readonly actual: number,
  ) {
    super(`project revision is ${actual}, expected ${expected}`);
    this.name = 'RevisionConflictError';
  }
}

/** baseRevision 不是当前修订号时抛 RevisionConflictError，不改任何东西；是的话执行 fn */
export function ifRevision<T>(baseRevision: number | undefined, fn: () => T): T {
  const actual = projectRevision();
  if (baseRevision !== undefined && baseRevision !== actual) throw new RevisionConflictError(baseRevision, actual);
  return fn();
}

// ---- 模板开发模式的热重载（H9）----

/**
 * 同一个模板（id 和版本相同）的代码或 manifest 在磁盘上被改了，预览已经切到新代码：换掉工程里的模板，参数用 params。
 * 不进撤销历史（这不是用户在应用里的改动）；历史里引用旧模板的状态也换成新模板（参数用 remap 重新对上），
 * 免得撤销把已经不在磁盘上的旧代码带回来。
 */
export function hotSwapTemplate(next: TemplateSource, params: ParamValues, remap: (old: TemplateSource, values: ParamValues) => ParamValues): void {
  const same = (t: TemplateSource | null) => !!t && t.ref.id === next.ref.id && t.ref.version === next.ref.version;
  const lock = useProjectStore.getState().dependencyLock;
  // 热重载不等于接受新依赖。用旧版仍可识别的原始值加上用户真正改过的参数，保留在工程一侧。
  const versioned = (before: TemplateSource, values: ParamValues, shown: ParamValues): TemplateSource => {
    if (before.animation || (!before.storedProject && !lock?.templates.some((l) => l.id === before.ref.id))) return next;
    const original = before.storedProject;
    const raw = { ...original?.raw };
    for (const [key, value] of Object.entries(values)) {
      if (!original || !sameValue(value, original.shown[key])) raw[key] = value;
    }
    return { ...next, storedProject: { ref: original?.ref ?? before.ref, raw, shown },
      ...(before.offlineStructures && { offlineStructures: before.offlineStructures }),
      ...(before.mediaHints && { mediaHints: before.mediaHints }) };
  };
  const temporalApi = useProjectStore.temporal;
  const tracking = temporalApi.getState().isTracking;
  if (tracking) temporalApi.getState().pause();
  try {
    useProjectStore.setState((s) => ({ template: s.template ? versioned(s.template, s.params, params) : next,
      params, revision: s.revision + 1, structureRevision: s.structureRevision + 1 }));
  } finally {
    if (tracking) temporalApi.getState().resume();
  }
  const fix = <S extends Partial<Tracked>>(st: S): S => {
    if (!st.template || !same(st.template) || !st.params) return st;
    const values = remap(st.template, st.params);
    return { ...st, template: versioned(st.template, st.params, values), params: values };
  };
  temporalApi.setState((ts) => ({ pastStates: ts.pastStates.map(fix), futureStates: ts.futureStates.map(fix) }));
  if (gestureBefore && same(gestureBefore.template)) gestureBefore = fix(gestureBefore);
}
