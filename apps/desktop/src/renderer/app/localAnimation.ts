import i18next from 'i18next';
import { AnimationResult, LocalAnimationRequest } from '../../shared/local-animation';
import { newAnimationDoc } from '../../shared/animation/schema';
import { clearHistory, isDirty, useProjectStore } from '../stores/projectStore';
import { useTransportStore } from '../stores/transportStore';
import { draftRef, sourceFromDoc } from '../features/animation/source';
import { useAnimationUi } from '../features/animation/uiState';
import { exportTaskActive, type getExportTask } from '../features/export/exportTasks';
import { previewEngine } from '../features/preview/previewEngine';
import { defineCommand, dispatch } from './registry';

type Access = {
  connection: string;
  project: ReturnType<typeof useProjectStore.getState>;
  duration?: number;
  taskId?: string;
  unsubscribe?: () => void;
};
let access: Access | undefined;

function release(owner: Access) {
  if (access !== owner) return;
  access = undefined;
  owner.unsubscribe?.();
  if (owner.taskId) void dispatch('exportTask.cancel', { taskId: owner.taskId }, { source: 'main' }).catch(() => undefined);
}

// 每次用同一个不可变状态对象比对，连手动修改后撤销、保存为新文件也不能恢复旧授权。
function watch(owner: Access) {
  owner.project = useProjectStore.getState();
  owner.unsubscribe = useProjectStore.subscribe((state) => {
    if (state !== owner.project) release(owner);
  });
}

async function run({ connection, action }: LocalAnimationRequest): Promise<AnimationResult> {
  const project = useProjectStore.getState();
  if (action === 'grant') {
    if (access || isDirty(project) || project.handle || project.template?.animation || exportTaskActive()) return { error: 'inactive' };
    access = { connection, project };
    watch(access);
    return { ok: true };
  }
  const owner = access;
  if (!owner || owner.connection !== connection) return { error: 'inactive' };
  if (action === 'revoke') {
    release(owner);
    return { ok: true };
  }
  if (owner.project !== project) {
    release(owner);
    return { error: 'inactive' };
  }
  const invoke = (id: string, input?: unknown) => dispatch(id, input, { source: 'main' });
  try {
    if (action.name === 'create_animation') {
      if (owner.duration !== undefined || exportTaskActive() || isDirty(project)) return { error: 'invalid' };
      // 不走 animNew：它先 await 放弃修改对话框，间隔里撤权或换工程时仍会覆盖工程，且自带示例图层。
      // 这里从校验到 reset 全程同步，中间没有让出事件循环；文档只来自固定的空白模板，不接受外部文档或代码。
      const doc = newAnimationDoc(i18next.t('anim.defaultName'), undefined, { blank: true, duration: action.args.duration });
      if (access !== owner || useProjectStore.getState() !== owner.project) throw new Error('Project changed');
      owner.unsubscribe?.();
      useProjectStore.getState().reset({ template: sourceFromDoc(draftRef(), doc), name: null, handle: null, locale: i18next.language });
      clearHistory();
      // 与 features/animation/commands.ts 的 newAnimation 相同的界面复位：不留在旧合成里、不处于录制状态。
      useTransportStore.getState().setPlaying(false);
      useTransportStore.getState().setTime(0);
      useAnimationUi.setState({ zoom: null, view: 'keys', expanded: {}, inside: null, recording: false });
      useAnimationUi.getState().select({ layer: null, key: null });
      owner.duration = action.args.duration;
      watch(owner);
      previewEngine.retry();
      return { ok: true };
    }
    if (owner.duration === undefined || !project.template?.animation) return { error: 'inactive' };
    if (action.name === 'get_export' || action.name === 'cancel_export') {
      if (!owner.taskId) return { error: 'unavailable' };
      const input = { taskId: owner.taskId };
      if (action.name === 'cancel_export') await invoke('exportTask.cancel', input);
      const task = await invoke('exportTask.get', input) as ReturnType<typeof getExportTask>;
      // 不能转发任务快照。它包含路径、文件名和详细错误。
      return task ? { status: task.status, progress: task.progress } : { error: 'unavailable' };
    }
    if (exportTaskActive()) return { error: 'busy' };
    if (action.name === 'seek_preview' || action.name === 'start_export') {
      if (previewEngine.loadedProjectRevision !== project.revision) return { error: 'busy' };
      if (action.name === 'seek_preview') {
        if (action.args.t > owner.duration) return { error: 'invalid' };
        const transport = useTransportStore.getState();
        transport.setPlaying(false);
        transport.setTime(action.args.t);
        previewEngine.requestRender(action.args.t);
        return { time: useTransportStore.getState().time };
      }
      const task = await invoke('exportTask.start') as { taskId: string };
      if (access !== owner) {
        await invoke('exportTask.cancel', task);
        return { error: 'inactive' };
      }
      owner.taskId = task.taskId;
      return { ok: true };
    }
    const doc = project.template.animation.doc;
    const args = action.args;
    if ('layer' in args && !doc.layers.some((l) => l.id === args.layer)) return { error: 'invalid' };
    if (action.name === 'set_keyframe') {
      const { t, prop, v } = action.args;
      if (t > owner.duration || (prop === 'opacity' && (v < 0 || v > 1)) || (prop === 'scale' && (v < 0 || v > 20))) return { error: 'invalid' };
    }
    // 图层命令在 dispatch 首次 await 前同步提交。只在此次同步调用中暂停对工程变动的监听。
    owner.unsubscribe?.();
    let result: Promise<unknown>;
    if (action.name === 'add_shape') result = invoke('animAddLayer', action.args);
    else if (action.name === 'edit_shape') {
      const { layer, ...fields } = action.args;
      result = invoke('animUpdateLayer', { layer, fields });
    } else result = invoke('animSetKeyframe', action.args);
    watch(owner);
    const output = await result;
    if (access !== owner) return { error: 'inactive' };
    if (typeof output === 'string') return { layer: output };
    return output === true ? { ok: true } : { error: 'invalid' };
  } catch {
    release(owner);
    return { error: 'inactive' };
  }
}

export const localAnimationCommand = defineCommand({
  id: 'local.animation', titleKey: 'command.items.localAnimation', effect: 'write', hideInPalette: true,
  input: LocalAnimationRequest, output: AnimationResult, run,
});
