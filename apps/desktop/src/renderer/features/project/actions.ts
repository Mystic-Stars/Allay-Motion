// 工程的新建、打开、保存、另存为（docs/01-product-architecture.md 1.9）。路径只在主进程：这里只有句柄。
import { compareVersionStrings, diffFromDefaults, type ParamDef, type ParamValue } from '@allay/template-sdk';
import i18next from 'i18next';
import { DOC_PARAM } from '../../../shared/animation/schema';
import type { ProjectData, ProjectOpenResult, ProjectRecoverResult } from '../../../shared/project';
import { notify } from '../../stores/noticeStore';
import { clearHistory, hasOwnWork, useProjectStore } from '../../stores/projectStore';
import { useResourceStore } from '../../stores/resourceStore';
import { useTemplateStore } from '../../stores/templateStore';
import { useUiStore } from '../../stores/uiStore';
import { DEFAULT_TEMPLATE_ID, readTemplate, type TemplateSource } from '../../templates/catalog';
import { confirmDropPaint } from '../animation/paintSession';
import { leaveModelTool } from '../models/modelTool';
import { sourceFromDoc } from '../animation/source';
import { keepModels } from '../models/clientModels';
import { keepSkins } from '../skins/clientSkins';
import { keepStructures } from '../structure-editor/clientStructures';
import { previewEngine } from '../preview/previewEngine';
import { askChoice } from './confirm';
import { flushRecovery } from './recovery';
import { selectCover } from '../cover/selection';
import { hasUnsavedWork } from './unsaved';
import { joinNotices, openedShaderNotices } from '../shaders/state';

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
  return {
    name: s.name ?? t('project.untitled'),
    template: s.template.ref,
    // 自建动画的文档参数不存（文档本身存在 animation 里）
    params: Object.fromEntries(Object.entries(diffFromDefaults(s.template.params, s.params, { locale: i18next.language })).filter(([k]) => !(s.template!.animation && k === DOC_PARAM))),
    output: { width: s.output.width, height: s.output.height, fps },
    export: s.exportSettings,
    preview: { background: useUiStore.getState().settings.editor.background },
    audio: { spatial: useUiStore.getState().settings.editor.spatialAudio },
    resourceHint: resourceHint(),
    // 自建动画：存最后一份合法的文档（代码视图里没改完的文本不进工程文件）
    ...(s.template.animation ? { animation: s.template.animation.doc } : {}),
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
  const s = useProjectStore.getState();
  if (!hasUnsavedWork(s)) return true;
  // 要丢的是换模板时替换掉的那份：保存只会存下眼前这份，所以不给“保存”，告诉用户怎么找回
  if (!hasOwnWork(s)) {
    return (
      (await askChoice({
        title: t('project.unsaved.leftTitle'),
        body: t('project.unsaved.leftBody'),
        choices: [{ id: 'discard', label: t('project.unsaved.leftDiscard'), variant: 'secondary', testId: 'confirm-discard', aside: true }],
      })) === 'discard'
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
  if (answer === 'discard') return true;
  if (answer !== 'save') return false;
  return (await saveProject())?.current ?? false;
}

export async function newProject(): Promise<void> {
  if (!(await confirmDiscard())) return;
  const entries = await useTemplateStore.getState().refresh();
  const flagship = entries.filter((e) => e.id === DEFAULT_TEMPLATE_ID).at(-1) ?? entries.find((e) => !e.baseMissing);
  if (!flagship) return;
  const template = await readTemplate(flagship.id, flagship.version);
  if (!template) return;
  useProjectStore.getState().reset({ template, name: null, handle: null, locale: i18next.language });
  clearHistory();
  previewEngine.retry();
}

async function applyOpened(result: ProjectOpenResult | ProjectRecoverResult, recovered = false): Promise<boolean> {
  if (result.canceled) return false;
  if (!result.ok) {
    notify('error', t(`project.errors.${result.error}`));
    return false;
  }
  const { data } = result;
  let template: TemplateSource | null;
  let params: Record<string, ParamValue> = {};
  if (data.animation) {
    // 自建动画（docs/animation-editor.md 5.1）：模板从工程里的文档生成，不去模板库里找
    template = sourceFromDoc(data.template, data.animation);
  } else {
    const entries = await useTemplateStore.getState().refresh();
    // 同一个版本优先，没有就用同一个 id 的最高版本（模板升级后工程照常可用）
    const versions = entries.filter((e) => e.id === data.template.id && !e.baseMissing).map((e) => e.version).sort(compareVersionStrings);
    const version = versions.includes(data.template.version) ? data.template.version : versions.at(-1);
    template = version ? await readTemplate(data.template.id, version) : null;
    if (!template) {
      notify('error', t('project.errors.templateMissing', { id: data.template.id, version: data.template.version }));
      return false;
    }
    // 用户导入的结构按哈希存在本机，不随工程走，缺少时回到默认值（docs/structures.md 6.1）
    params = await dropMissingStructures(template.params, data.params);
  }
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
    unsaved: recovered,
  });
  clearHistory();
  if (data.animation?.cover) selectCover(data.animation);
  useUiStore.getState().setEditor({ background: data.preview.background, ...(!data.animation ? { spatialAudio: data.audio?.spatial ?? false } : {}) });
  // 先启动扫描使旧包缓存失效，再让预览读取新工程引用的内容。
  const shaderNotices = openedShaderNotices(data.shader);
  previewEngine.retry();
  // 通知同一时刻只有一条（新的替换旧的）：几条提示合成一条，光影替换、缺光影包、素材不同同时可见；
  // 缺图片是错误，放在最前面、整条按错误显示
  const infos = await shaderNotices;
  if (!data.animation && Object.keys(params).length < Object.keys(data.params).length) infos.push(t('editor.structure.missing'));
  const now = resourceHint();
  const same = now.length === data.resourceHint.length && now.every((h, i) => h === data.resourceHint[i]);
  if (!same && data.resourceHint.length > 0) infos.push(t('project.resourceHint'));
  if (result.missingFiles.length > 0) notify('error', joinNotices([t('project.missingFiles', { keys: result.missingFiles.join(', ') }), ...infos]));
  else if (infos.length > 0) notify('info', joinNotices(infos));
  return true;
}

/** 结构参数里引用了这台电脑上没有的导入结构（user:）：去掉这一项（回到默认值）并提示一次 */
async function dropMissingStructures(defs: readonly ParamDef[], params: Readonly<Record<string, ParamValue>>): Promise<Record<string, ParamValue>> {
  const keys = defs.filter((d) => d.type === 'structure' && typeof params[d.key] === 'string' && (params[d.key] as string).startsWith('user:')).map((d) => d.key);
  if (keys.length === 0) return { ...params };
  const user = await window.allay.structures.list().then((l) => new Set(l.user.map((s) => s.id))).catch(() => null);
  if (!user) return { ...params };
  const out = { ...params };
  for (const k of keys) if (!user.has(out[k] as string)) delete out[k];
  return out;
}

export async function openProject(): Promise<boolean> {
  if (!(await confirmDiscard())) return false;
  return applyOpened(await window.allay.project.open());
}

/** 双击关联的 .allay（M8）：主进程经命令通道发来一次性令牌，路径不经过界面 */
export async function openAssociatedProject(token: string): Promise<boolean> {
  if (!(await confirmDiscard())) return false;
  return applyOpened(await window.allay.project.openRequested(token));
}

/** 上次没有正常退出时留下的工程：读出来当成没保存的工程装上；成功之后才删那份副本 */
export async function restoreRecovery(): Promise<boolean> {
  if (!(await applyOpened(await window.allay.project.restoreRecovery(), true))) return false;
  await flushRecovery();
  await window.allay.project.discardRecovery();
  return true;
}

export async function openRecent(id: string): Promise<boolean> {
  if (!(await confirmDiscard())) return false;
  return applyOpened(await window.allay.project.openRecent(id));
}

/**
 * 写文件（选位置、写盘）期间工程可能又被改过，或者换成了别的工程。写进文件的是开始时的那一份：
 * 回来时不是同一个工程的同一个修订号，就不清“已修改”、不换文件句柄。
 * grant 是外部客户端的授权编号：主进程在写盘前再确认它还有效。返回 null 是没有写。
 */
export async function saveProject(as = false, grant?: string): Promise<{ handle: string; current: boolean } | null> {
  const data = projectData();
  if (!data) return null;
  keepModels();
  keepStructures();
  keepSkins();
  const { handle, epoch, revision } = useProjectStore.getState();
  const r = as ? await window.allay.project.saveAs(data, grant) : await window.allay.project.save(handle, data, grant);
  if (r.canceled) return null;
  if (!r.ok) {
    notify('error', t(`project.errors.${r.error}`));
    return null;
  }
  const now = useProjectStore.getState();
  const current = now.epoch === epoch && now.revision === revision;
  if (current) now.markSaved(r.name, r.handle);
  notify('info', t('project.saved', { name: r.name }));
  return { handle: r.handle, current };
}
