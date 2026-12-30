// 用内嵌的建模组件编辑模型（docs/model-editor.md 第 6 节）：右键入口、状态、完成和取消
import i18next from 'i18next';
import { create } from 'zustand';
import type { ModelToolAction, ModelToolState } from '../../../shared/model-tool';
import { dispatch } from '../../app/registry';
import { notify } from '../../stores/noticeStore';
import { useUiStore } from '../../stores/uiStore';
import { currentAnimation } from '../animation/source';
import { askConfirm } from '../project/confirm';
import { madeByClient, sweepClientModels } from './clientModels';
import { refreshModels } from './modelLibrary';

interface Target {
  layer: string;
  model: string;
}
interface ModelTool {
  state: ModelToolState | null;
  /** 等着打开的图层：还没有下载时先弹对话框 */
  target: Target | null;
  /** 正在编辑：盖住工作区 */
  session: (Target & { phase: 'loading' | 'ready' | 'saving'; error: string | null }) | null;
}

export const useModelTool = create<ModelTool>(() => ({ state: null, target: null, session: null }));
export const modelToolOpen = (): boolean => useModelTool.getState().session !== null;
const nameOf = () => useModelTool.getState().state?.name ?? '';

export async function actModelTool(action: ModelToolAction): Promise<void> {
  const state = await window.allay.modelTool?.act(action);
  if (state) useModelTool.setState({ state });
}

export async function editInModelTool(layer: string, model: string): Promise<void> {
  const api = window.allay.modelTool;
  const state = await api?.state();
  if (!api || !state || modelToolOpen()) return;
  useModelTool.setState({ state, target: { layer, model } });
  if (state.status !== 'downloaded') return useUiStore.getState().openDialog('modelTool');
  const session = { layer, model, phase: 'loading' as const, error: null };
  useModelTool.setState({ session });
  const r = await api.open({ model, language: i18next.language === 'zh-CN' ? 'zh-CN' : 'en' }).catch(() => ({ ok: false as const, error: 'failed' as const }));
  // 装载时点了取消
  if (useModelTool.getState().session !== session) return;
  if (r.ok) useModelTool.setState({ session: { ...session, phase: 'ready' } });
  else {
    useModelTool.setState({ session: null });
    notify('error', i18next.t(`anim.modelTool.openErrors.${r.error}`, { name: state.name }));
  }
}

function close(): void {
  useModelTool.setState({ session: null });
  void window.allay.modelTool?.close().catch(() => undefined);
}

/** 取消编辑；改过东西时先问。没有在编辑时直接是 true */
export async function leaveModelTool(): Promise<boolean> {
  const { session } = useModelTool.getState();
  if (!session) return true;
  if (session.phase === 'saving') return false;
  if (session.phase === 'ready' && (await window.allay.modelTool?.dirty().catch(() => true))) {
    const name = nameOf();
    if (!(await askConfirm({ title: i18next.t('anim.modelTool.leaveTitle', { name }), body: i18next.t('anim.modelTool.leaveBody'), confirm: i18next.t('anim.modelTool.leaveConfirm') }))) return false;
  }
  if (modelToolOpen()) close();
  return true;
}

/** 存成一个新模型并换到图层上（一步撤销）。没存成时留在编辑里 */
export async function finishModelTool(): Promise<void> {
  const api = window.allay.modelTool;
  const { session } = useModelTool.getState();
  if (!api || session?.phase !== 'ready') return;
  const saving = { ...session, phase: 'saving' as const, error: null };
  useModelTool.setState({ session: saving });
  // 什么都没改：不存，也不留一步撤销
  if (!(await api.dirty().catch(() => true))) return close();
  const r = await api.finish().catch(() => ({ ok: false as const, error: 'no-answer' as const, detail: '' }));
  if (useModelTool.getState().session !== saving) return;
  if (!r.ok) {
    const reason = r.error === 'no-answer' ? i18next.t('anim.modelTool.noAnswer', { name: nameOf() }) : i18next.t(`anim.model.importError.${r.error}`);
    const text = r.detail ? i18next.t('anim.model.importDetail', { reason, detail: r.detail }) : reason;
    useModelTool.setState({ session: { ...session, error: i18next.t('anim.modelTool.failed', { reason: text }) } });
    return;
  }
  await refreshModels();
  const layer = currentAnimation()?.doc.layers.find((l) => l.id === session.layer);
  if (layer?.type === 'model' && !layer.locked && layer.model === session.model) {
    // 撤销之后没有动画再用到的版本，照外部客户端的规矩清掉
    madeByClient(r.model.id, r.created ? [] : [r.model.id]);
    await dispatch('animSetModel', { layers: [session.layer], model: r.model.id }).catch(() => false);
    sweepClientModels();
  } else notify('info', i18next.t('anim.modelTool.kept'));
  close();
}

/** 启动时调用一次；这次构建没有带建模组件时返回 false */
export async function startModelTool(): Promise<boolean> {
  const api = window.allay?.modelTool;
  const state = await api?.state();
  if (!api || !state) return false;
  useModelTool.setState({ state });
  api.onChanged((next) => useModelTool.setState({ state: next }));
  api.onCrashed(() => {
    if (!modelToolOpen()) return;
    useModelTool.setState({ session: null });
    notify('error', i18next.t('anim.modelTool.crashed', { name: nameOf() }));
    void window.allay.editorDrafts?.list().then((entries) => {
      if (entries.some((item) => item.kind === 'component')) notify('error', i18next.t('draftsFlow.componentCrash'));
    }).catch(() => undefined);
  });
  return true;
}
