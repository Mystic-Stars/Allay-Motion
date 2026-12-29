// 模型库（主进程的 models IPC，docs/model-editor.md）在渲染进程里的一份：列表、导入、换内容
import i18next from 'i18next';
import { create } from 'zustand';
import type { ImportModelResult, UserModelInfo } from '../../../shared/models';
import { notify } from '../../stores/noticeStore';

export const useModelLibrary = create<{ list: UserModelInfo[]; loaded: boolean }>(() => ({ list: [], loaded: false }));

let subscribed = false;

/** 重新取列表（第一次调用时顺便订阅变更事件） */
export async function refreshModels(): Promise<void> {
  const api = window.allay.models;
  if (!api) {
    useModelLibrary.setState({ list: [], loaded: true });
    return;
  }
  if (!subscribed) {
    subscribed = true;
    api.onChanged(() => void refreshModels());
  }
  const list = await api.list().catch(() => null);
  useModelLibrary.setState({ list: list ?? useModelLibrary.getState().list, loaded: true });
}

/** 只导入一份模型。共用模型换文件必须先查看差异并确认范围。 */
export async function importModel(): Promise<string | null> {
  const api = window.allay.models;
  if (!api) return null;
  const r = await api.import().catch((): ImportModelResult => ({ ok: false, error: 'unreadable', detail: '' }));
  if ('canceled' in r) return null;
  if (!r.ok) {
    const reason = i18next.t(`anim.model.importError.${r.error}`);
    notify('error', r.detail ? i18next.t('anim.model.importDetail', { reason, detail: r.detail }) : reason);
    return null;
  }
  await refreshModels();
  notify('info', i18next.t('anim.model.imported', { name: r.model.name }));
  return r.model.id;
}

/** 把编辑器里做好的模型存进库，返回它的 ID；没存成（已提示原因）为 null */
export async function saveModel(name: string, file: string): Promise<string | null> {
  const r = await window.allay.models?.save(name, new TextEncoder().encode(file)).catch((): ImportModelResult => ({ ok: false, error: 'write-failed', detail: '' }));
  if (!r || 'canceled' in r) return null;
  if (!r.ok) {
    const reason = i18next.t(`anim.model.importError.${r.error}`);
    notify('error', r.detail ? i18next.t('anim.model.importDetail', { reason, detail: r.detail }) : reason);
    return null;
  }
  await refreshModels();
  return r.model.id;
}
