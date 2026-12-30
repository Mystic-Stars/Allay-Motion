// 工程的新建、打开、保存、另存为（docs/01-product-architecture.md 1.9）。路径只在主进程：这里只有句柄。
import { compareVersionStrings, diffFromDefaults, type ParamDef, type ParamValue } from '@allay/template-sdk';
import i18next from 'i18next';
import { DOC_PARAM } from '../../../shared/animation/schema';
import type { ProjectData, ProjectOpenResult, ProjectRecoverResult } from '../../../shared/project';
import { withOfflineImages } from '../../../shared/project-media';
import { notify } from '../../stores/noticeStore';
import { clearHistory, hasOwnWork, useProjectStore } from '../../stores/projectStore';
import { useResourceStore } from '../../stores/resourceStore';
import { useTemplateStore } from '../../stores/templateStore';
import { useUiStore } from '../../stores/uiStore';
import { DEFAULT_TEMPLATE_ID, readTemplate, type TemplateSource } from '../../templates/catalog';
import { endCodeBurst, pendingCode } from '../animation/codeText';
import { confirmDropPaint, usePaintSession } from '../animation/paintSession';
import { leaveModelTool, useModelTool } from '../models/modelTool';
import { sourceFromDoc } from '../animation/source';
import { keepModels } from '../models/clientModels';
import { keepSkins } from '../skins/clientSkins';
import { keepStructures } from '../structure-editor/clientStructures';
import { previewEngine } from '../preview/previewEngine';
import { askChoice } from './confirm';
import { checkpointRecoveredProject } from './recovery';
import { selectCover } from '../cover/selection';
import { hasUnsavedWork } from './unsaved';
import { joinNotices, openedShaderNotices } from '../shaders/state';
import { keepTemplateValues, lockAtOpen, projectValues, watchProjectLock } from './dependencyLocks';

const t = (key: string, vars?: Record<string, unknown>) => i18next.t(key, vars ?? {});

/** 保存时启用了哪些层（只是记一笔，1.9） */
function resourceHint(): string[] {
  const st = useResourceStore.getState().state;
  if (!st) return [];
  return st.layers.filter((l) => l.enabled && !(l.kind === 'builtin' && l.empty) && l.source !== 'imported').map((l) => (l.kind === 'vanilla' ? 'vanilla' : l.kind === 'pack' ? `pack:${l.name}` : 'builtin'));
}

export function projectData(s = useProjectStore.getState()): ProjectData | null {
  if (!s.template) return null;
  const fps = s.output.fps as ProjectData['output']['fps'];
  const diff = Object.fromEntries(Object.entries(diffFromDefaults(s.template.params, s.params, { locale: i18next.language })).filter(([k]) => !(s.template!.animation && k === DOC_PARAM)));
  const mediaHints = new Map([...(s.savedMediaHints ?? []), ...(s.template.mediaHints ?? [])].map((h) => [h.kind + ':' + h.id, h]));
  return {
    name: s.name ?? t('project.untitled'),
    template: s.template.storedProject?.ref ?? s.template.ref,
    // 自建动画的文档参数不存（文档本身存在 animation 里）
    params: projectValues(s.template, s.params, diff),
    output: { width: s.output.width, height: s.output.height, fps },
    export: s.exportSettings,
    preview: { background: useUiStore.getState().settings.editor.background },
    audio: { spatial: useUiStore.getState().settings.editor.spatialAudio },
    resourceHint: s.dependencyLock?.stack
      ? [...resourceHint().filter((hint) => hint === 'builtin'), ...s.dependencyLock.stack.map((layer) => layer.kind === 'vanilla' ? 'vanilla' : ('pack:' + layer.name).slice(0, 200))].slice(0, 64)
      : resourceHint().map((hint) => hint.slice(0, 200)).slice(0, 64),
    ...(s.dependencyLock && { dependencyLock: s.dependencyLock }),
    // 自建动画：存最后一份合法的文档（代码视图里没改完的文本不进工程文件）
    ...(s.template.animation ? { animation: s.template.animation.doc } : {}),
    ...(s.template.animation && s.template.assets && 'id' in s.template.assets && { assetSource: s.template.assets }),
    ...(mediaHints.size > 0 && { mediaHints: [...mediaHints.values()].slice(-2048) }),
    // 光影（2026-12-15）：工程层级的设定，停用时也记下光影包和选项
    ...(s.shader ? { shader: s.shader } : {}),
  };
}

/**
 * 当前工程要被换掉、或窗口要关之前：有没保存的改动时问“保存 / 不保存 / 取消”。
 * 返回 false 就不能继续——用户取消了，或者没存成（写不进去、在保存对话框里点了取消、保存期间又改过）
 */
export async function confirmDiscard(): Promise<boolean> {
  // 没画完的先问：下面选了保存也只存动画，不含画到一半的东西
  if (!(await confirmDropPaint()) || !(await leaveModelTool())) return false;
  pendingCode()?.flush();
  if (pendingCode()) return false;
  const s = useProjectStore.getState();
  if (!hasUnsavedWork(s)) return true;
  const unchanged = projectGuard();
  // 无效文本只在编辑器里，写入最后合法的文档不能算作存好了。默认继续编辑。
  if (s.template?.animation?.issues.length) {
    const answer = await askChoice({
      title: t('project.unsaved.codeTitle'),
      body: t('project.unsaved.codeBody'),
      cancel: null,
      choices: [
        { id: 'discard', label: t('project.unsaved.discard'), variant: 'secondary', testId: 'confirm-discard', aside: true },
        { id: 'edit', label: t('project.unsaved.keepEditing'), testId: 'confirm-cancel' },
      ],
    });
    return answer === 'discard' && unchanged();
  }
  // 要丢的是换模板时替换掉的那份：保存只会存下眼前这份，所以不给“保存”，告诉用户怎么找回
  if (!hasOwnWork(s)) {
    return (
      (await askChoice({
        title: t('project.unsaved.leftTitle'),
        body: t('project.unsaved.leftBody'),
        choices: [{ id: 'discard', label: t('project.unsaved.leftDiscard'), variant: 'secondary', testId: 'confirm-discard', aside: true }],
      })) === 'discard' && unchanged()
    );
  }
  const answer = await askChoice({
    title: t('project.unsaved.title'),
    body: t('project.unsaved.body', { name: s.name ?? t('project.untitled') }),
    choices: [
      { id: 'discard', label: t('project.unsaved.discard'), variant: 'secondary', testId: 'confirm-discard', aside: true },
      { id: 'save', label: t('project.save'), testId: 'confirm-save' },
    ],
  });
  if (!unchanged()) return false;
  if (answer === 'discard') return true;
  if (answer !== 'save') return false;
  return !!(await saveProject())?.current && unchanged();
}

/** 读盘和切换模板期间界面仍可编辑。绘制和建模在完成前不会增加工程修订号，需要单独核对。 */
export function projectGuard(message?: string): () => boolean {
  const { epoch, revision } = useProjectStore.getState();
  const paint = usePaintSession.getState().session;
  const model = useModelTool.getState().session;
  return () => {
    const now = useProjectStore.getState();
    const drawing = usePaintSession.getState().session;
    const modeling = useModelTool.getState().session;
    if (now.epoch === epoch && now.revision === revision && !pendingCode() &&
      (!drawing || drawing === paint) && (!modeling || modeling === model)) return true;
    if (message) notify('error', t(message));
    return false;
  };
}

// 快捷键、菜单、文件关联可以同时发起请求。旧读盘即使先返回，也不能替后来的一次选择做决定。
let latestOpen = 0;
function openGuard(request: number, message: string): () => boolean {
  const unchanged = projectGuard(message);
  return () => request === latestOpen && unchanged();
}

async function confirmReplacement() {
  const request = ++latestOpen;
  if (!(await confirmDiscard()) || request !== latestOpen) return null;
  return openGuard(request, 'saveFlow.changed');
}

export async function newProject(): Promise<void> {
  const current = await confirmReplacement();
  if (!current?.()) return;
  const entries = await useTemplateStore.getState().refresh();
  const flagship = entries.filter((e) => e.id === DEFAULT_TEMPLATE_ID).at(-1) ?? entries.find((e) => !e.baseMissing);
  if (!flagship || !current()) return;
  const template = await readTemplate(flagship.id, flagship.version);
  if (!template || !current()) return;
  useProjectStore.getState().reset({ template, name: null, handle: null, locale: i18next.language });
  clearHistory();
  previewEngine.retry();
}

interface OpenOptions {
  recovered?: boolean;
  /** 历史版本和工程包必须精确匹配，普通文件仍能临时预览可用版本。 */
  exact?: boolean;
  current?: () => boolean;
  /** 恢复副本先检查文件和模板，再确认是否放弃当前工程。 */
  confirm?: boolean;
}

export async function applyOpened(result: ProjectOpenResult | ProjectRecoverResult, options: OpenOptions = {}): Promise<boolean> {
  const { recovered = false, exact = false, current = projectGuard(), confirm = false } = options;
  if (result.canceled || !current()) return false;
  if (!result.ok) {
    notify('error', t(`project.errors.${result.error}`));
    return false;
  }
  const data = withOfflineImages(result.data);
  let template: TemplateSource | null;
  let params: Record<string, ParamValue> = {};
  if (data.animation) {
    // 自建动画（docs/animation-editor.md 5.1）：模板从工程里的文档生成，不去模板库里找
    template = sourceFromDoc(data.template, data.animation);
    if (data.assetSource) template.assets = data.assetSource;
  } else {
    const entries = await useTemplateStore.getState().refresh();
    if (!current()) return false;
    // 同一个版本优先，没有就用同一个 id 的最高版本（模板升级后工程照常可用）
    const versions = entries.filter((e) => e.id === data.template.id && !e.baseMissing).map((e) => e.version).sort(compareVersionStrings);
    const version = versions.includes(data.template.version) ? data.template.version : exact ? undefined : versions.at(-1);
    template = version ? await readTemplate(data.template.id, version) : null;
    if (!current()) return false;
    if (!template) {
      notify('error', t('project.errors.templateMissing', { id: data.template.id, version: data.template.version }));
      return false;
    }
    // 保留原来的结构引用，用默认值临时预览，不能因修改字幕后保存而丢掉原来的结构。
    const offline = await missingStructures(template.params, data.params);
    params = { ...data.params };
    if (Object.keys(offline).length > 0) {
      template = { ...template, offlineStructures: offline };
      for (const key of Object.keys(offline)) delete params[key];
    }
  }
  if (data.mediaHints) template = { ...template, mediaHints: data.mediaHints };
  template = keepTemplateValues(template, data, params);
  if (!current() || (confirm && (!(await confirmDiscard()) || !current()))) return false;
  // 旧工程沿用全局设定，有光影设定时以工程的为准。
  useProjectStore.getState().reset({
    template,
    params,
    output: data.output,
    exportSettings: data.export,
    name: result.name,
    handle: result.handle,
    locale: i18next.language,
    shader: data.shader,
    dependencyLock: lockAtOpen(data, template.ref, resourceHint()),
    unsaved: recovered,
  });
  clearHistory();
  if (data.animation?.cover) selectCover(data.animation);
  useUiStore.getState().setEditor({ background: data.preview.background, ...(!data.animation ? { spatialAudio: data.audio?.spatial ?? false } : {}) });
  // 先启动扫描使旧包缓存失效，再让预览读取新工程引用的内容。
  const openedEpoch = useProjectStore.getState().epoch;
  const shaderNotices = openedShaderNotices(data.shader);
  previewEngine.retry();
  // 通知同一时刻只有一条（新的替换旧的）：几条提示合成一条，光影替换、缺光影包、素材不同同时可见；
  // 缺图片是错误，放在最前面、整条按错误显示
  const infos = await shaderNotices;
  if (useProjectStore.getState().epoch !== openedEpoch) return false;
  if (template.offlineStructures) infos.push(t('editor.structure.missing'));
  if (data.template.version !== template.ref.version) infos.push(t('mediaFlow.templateChanged', { from: data.template.version, to: template.ref.version }));
  if (result.missingSkins.length) infos.push(t('mediaFlow.missingSkin', { count: result.missingSkins.length }));
  if (result.missingVideos.length) infos.push(t('mediaFlow.missingVideo', { count: result.missingVideos.length }));
  if (result.unapprovedFiles) infos.push(t('mediaFlow.permission', { count: result.unapprovedFiles }));
  if (template.offlineStructures || result.missingFiles.length || result.missingSkins.length || result.missingVideos.length) infos.push(t('mediaFlow.openHint'));
  const now = resourceHint();
  const same = now.length === data.resourceHint.length && now.every((h, i) => h === data.resourceHint[i]);
  if (!same && data.resourceHint.length > 0) infos.push(t('project.resourceHint'));
  if (result.missingFiles.length > 0) infos.unshift(t(result.data.offlineImages ? 'mediaFlow.missingFiles' : 'project.missingFiles', { keys: result.missingFiles.slice(0, 4).join(', ') }));
  const show = (messages: string[]) => notify(result.missingFiles.length > 0 ? 'error' : 'info', joinNotices(messages));
  if (infos.length > 0) show(infos);
  watchProjectLock(projectData, true, (message) => show([...infos, message]));
  return true;
}

/** 只对引用了本机导入结构的模板查库。 */
async function missingStructures(defs: readonly ParamDef[], params: Readonly<Record<string, ParamValue>>): Promise<Record<string, string>> {
  const keys = defs.filter((d) => d.type === 'structure' && typeof params[d.key] === 'string' && (params[d.key] as string).startsWith('user:')).map((d) => d.key);
  if (keys.length === 0) return {};
  const user = await window.allay.structures.list().then((l) => new Set(l.user.map((s) => s.id))).catch(() => null);
  if (!user) return {};
  return Object.fromEntries(keys.filter((k) => !user.has(params[k] as string)).map((k) => [k, params[k] as string]));
}

async function replaceFromFile(read: () => Promise<ProjectOpenResult>): Promise<boolean> {
  const current = await confirmReplacement();
  if (!current?.()) return false;
  return applyOpened(await read(), { current });
}

export function openProject(): Promise<boolean> {
  return replaceFromFile(() => window.allay.project.open());
}

/** 双击关联的 .allay（M8）：主进程经命令通道发来一次性令牌，路径不经过界面 */
export function openAssociatedProject(token: string): Promise<boolean> {
  return replaceFromFile(() => window.allay.project.openRequested(token));
}

/** 按列表中选定的编号恢复。读取期间改了当前稿、写盘失败或切到其他工程都要保留原记录。 */
export async function restoreRecovery(id: string): Promise<boolean> {
  pendingCode()?.flush();
  const before = useProjectStore.getState();
  const current = openGuard(++latestOpen, 'saveFlow.stale');
  const result = await window.allay.project.restoreRecovery(id);
  if (!(await applyOpened(result, { recovered: true, current, confirm: true }))) return false;
  // reset 会让 epoch 和 revision 各加一。即使在启动光影扫描或写盘期间又换了工程也不能误清理。
  const restored = () => {
    const now = useProjectStore.getState();
    return now.epoch === before.epoch + 1 && now.revision === before.revision + 1 && !pendingCode();
  };
  if (restored() && await checkpointRecoveredProject() && restored()) {
    if (!await window.allay.project.discardRecovery(id)) notify('error', t('saveFlow.keepPending'));
  }
  return true;
}

export function openRecent(id: string): Promise<boolean> {
  return replaceFromFile(() => window.allay.project.openRecent(id));
}

/** 有可能先保存了当前稿，因此在确认前先把选中的历史版本读出来。 */
export async function openProjectVersion(handle: string, id: string): Promise<boolean> {
  if (handle !== useProjectStore.getState().handle) return false;
  pendingCode()?.flush();
  const current = openGuard(++latestOpen, 'saveFlow.stale');
  const result = await window.allay.project.openVersion(handle, id);
  return applyOpened(result, { recovered: true, exact: true, current, confirm: true });
}

/**
 * 写文件（选位置、写盘）期间工程可能又被改过，或者换成了别的工程。写进文件的是开始时的那一份：
 * 回来时不是同一个工程的同一个修订号，就不清“已修改”、不换文件句柄。
 * grant 是外部客户端的授权编号：主进程在写盘前再确认它还有效。返回 null 是没有写。
 */
export async function saveProject(as = false, grant?: string): Promise<{ handle: string; current: boolean } | null> {
  // 外部客户端不能代用户提交还在输入的代码。
  if (grant && pendingCode()) return null;
  pendingCode()?.flush();
  const state = useProjectStore.getState();
  if (state.template?.animation?.issues.length) {
    if (!grant) notify('error', t('project.errors.invalidAnimation'));
    return null;
  }
  const data = projectData(state);
  if (!data) return null;
  endCodeBurst();
  keepModels();
  keepStructures();
  keepSkins();
  const { handle, epoch, revision } = state;
  const r = as ? await window.allay.project.saveAs(data, grant) : await window.allay.project.save(handle, data, grant);
  if (r.canceled) return null;
  const now = useProjectStore.getState();
  if (now.epoch !== epoch) return r.ok ? { handle: r.handle, current: false } : null;
  if (!r.ok) {
    notify('error', t(r.error === 'backup-failed' ? 'saveFlow.protected' : `project.errors.${r.error}`));
    return null;
  }
  const current = now.revision === revision && !pendingCode();
  if (current) {
    now.markSaved(r.name, r.handle, r.mediaHints, r.dependencyLock);
    watchProjectLock(projectData, false);
  }
  notify('info', t(current ? 'project.saved' : 'project.savedEarlier', { name: r.name }));
  return { handle: r.handle, current };
}
