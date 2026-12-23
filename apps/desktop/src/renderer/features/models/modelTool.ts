// 用外部建模软件编辑模型（docs/model-editor.md 第 6 节）：右键入口、状态，和它保存之后换掉图层的模型
import i18next from 'i18next';
import { create } from 'zustand';
import type { ModelToolAction, ModelToolEdit, ModelToolState } from '../../../shared/model-tool';
import { trigger } from '../../app/registry';
import { notify } from '../../stores/noticeStore';
import { useUiStore } from '../../stores/uiStore';
import { currentAnimation } from '../animation/source';
import { madeByClient, sweepClientModels } from './clientModels';
import { refreshModels } from './modelLibrary';

/** target 是等着打开的图层：还没有软件时先弹对话框 */
export const useModelTool = create<{ state: ModelToolState | null; target: { layer: string; model: string } | null }>(() => ({ state: null, target: null }));

export async function actModelTool(action: ModelToolAction): Promise<void> {
  const state = await window.allay.modelTool?.act(action);
  if (state) useModelTool.setState({ state });
}

export async function editInModelTool(layer: string, model: string): Promise<void> {
  const api = window.allay.modelTool;
  const state = await api?.state();
  if (!api || !state) return;
  useModelTool.setState({ state, target: { layer, model } });
  if (!state.own && state.status !== 'downloaded') return useUiStore.getState().openDialog('modelTool');
  const r = await api.open({ layer, model }).catch(() => ({ ok: false as const, error: 'launch' as const }));
  notify(r.ok ? 'info' : 'error', i18next.t(r.ok ? 'anim.modelTool.opened' : `anim.modelTool.openErrors.${r.error}`, { name: state.name }));
}

function edited({ layer, known, created, result }: ModelToolEdit): void {
  const name = useModelTool.getState().state?.name ?? '';
  if (!('ok' in result)) return;
  if (!result.ok) {
    const reason = i18next.t(`anim.model.importError.${result.error}`);
    notify('error', i18next.t('anim.modelTool.failed', { name, reason: result.detail ? i18next.t('anim.model.importDetail', { reason, detail: result.detail }) : reason }));
    return;
  }
  const { id } = result.model;
  void refreshModels();
  const target = currentAnimation()?.doc.layers.find((l) => l.id === layer);
  // 换了工程、图层删了、换成了别的模型：不动动画，内容留在模型库里
  if (target?.type !== 'model' || target.locked || ![...known, id].includes(target.model)) {
    if (created) notify('info', i18next.t('anim.modelTool.kept', { name }));
    return;
  }
  if (target.model === id) return;
  // 每存一次是一个新模型：没有动画和撤销记录再用到的旧版本照外部客户端的规矩清掉
  madeByClient(id, created ? [] : [id]);
  trigger('animSetModel', { layers: [layer], model: id });
  sweepClientModels();
  notify('info', i18next.t('anim.modelTool.updated', { name }));
}

/** 启动时调用一次；这次构建没有带外部建模软件时返回 false */
export async function startModelTool(): Promise<boolean> {
  const api = window.allay?.modelTool;
  const state = await api?.state();
  if (!api || !state) return false;
  useModelTool.setState({ state });
  api.onChanged((next) => useModelTool.setState({ state: next }));
  api.onEdited(edited);
  return true;
}
