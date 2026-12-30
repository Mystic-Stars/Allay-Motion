// 本地连接看和动编辑器界面的两个操作（docs/animation-editor.md 6.26）：读界面停在哪、选中图层给用户看。
// 只有当前动画里的编号和时刻；不改动画，不进撤销历史。
import { docDuration, resolveShared } from '../../shared/animation/resolve';
import { AnimationDocSchema, type AnimationDoc } from '../../shared/animation/schema';
import { sameJson } from '../../shared/animation/share';
import { MAX_SELECTION, type AnimationAction, type AnimationResult } from '../../shared/local-animation';
import { currentAreas, switchWorkspace, useAreas } from '../features/animation/areas';
import { flashLayers, lastClientStep } from '../features/animation/clientEdits';
import { pendingCode } from '../features/animation/codeText';
import { editTime } from '../features/animation/composition';
import { usePaintSession } from '../features/animation/paintSession';
import { useStage } from '../features/animation/stageTools';
import { useAnimationUi } from '../features/animation/uiState';
import { useModelTool } from '../features/models/modelTool';
import { useProjectStore } from '../stores/projectStore';
import { useTransportStore } from '../stores/transportStore';
import { useUiStore } from '../stores/uiStore';

/**
 * 代码输入还没交给工程、正在拖动，或者刚开始变换（按下 G / R / S 或用工具按住画面）。
 * 这些操作都基于开始时的整份动画，这时插入客户端的改动会丢掉其中一方的编辑。
 */
export const userEditing = () => !!pendingCode() || useStage.getState().active !== null || !useProjectStore.temporal.getState().isTracking;

/** 画皮肤、改模型只占用自己的图层，但也不能切走用户眼前的工作区。 */
export const userBusy = () => userEditing() || usePaintSession.getState().session !== null || useModelTool.getState().session !== null;

/** 用户尚未点完成时，笔画不在动画里，单看修订号发现不了冲突。看整批编辑的最终结果，连同绑定参数一起比对。 */
export function changesEditingLayer(before: AnimationDoc, proposed: unknown): boolean {
  const paint = usePaintSession.getState().session;
  const model = useModelTool.getState().session;
  if (!paint && !model) return false;
  const protectedIds = new Set<string>();
  if (model) protectedIds.add(model.layer);
  if (paint) {
    protectedIds.add(paint.layer);
    if (paint.all) for (const id of paint.sharers) protectedIds.add(id);
  }
  const parsed = AnimationDocSchema.safeParse(proposed);
  if (!parsed.success) return false; // 交给原提交入口返回具体的字段错误。
  const changed = (a: AnimationDoc, b: AnimationDoc) => {
    const next = new Map(b.layers.map((layer) => [layer.id, layer]));
    return a.layers.some((layer) => protectedIds.has(layer.id) && !sameJson(layer, next.get(layer.id)));
  };
  const after = parsed.data;
  return changed(before, after) || (!sameJson(before.params, after.params) && changed(resolveShared(before), resolveShared(after)));
}

export function editorState(connection: string): AnimationResult {
  const project = useProjectStore.getState();
  const ui = useAnimationUi.getState();
  const known = new Set(project.template?.animation?.doc.layers.map((l) => l.id));
  const selected = ui.layers.filter((id) => known.has(id));
  const transport = useTransportStore.getState();
  return {
    revision: project.revision,
    time: transport.time,
    playing: transport.playing,
    workspace: useUiStore.getState().settings.layout.anim.workspace,
    timeline: currentAreas().tracks ? ui.view : 'closed',
    composition: ui.inside && known.has(ui.inside) ? { id: ui.inside, time: editTime() } : null,
    selected: selected.slice(0, MAX_SELECTION),
    selectedCount: selected.length,
    keys: ui.keys.filter((k) => known.has(k.layer)).slice(0, MAX_SELECTION).map(({ layer, prop, t }) => ({ id: layer, prop, t })),
    busy: userBusy(),
    canUndo: lastClientStep()?.by === connection,
  };
}

/** 选中图层：在别的合成里就先进去，折起来的上级打开。给了时刻就跳过去（整段动画的秒数） */
export function selectForUser(doc: AnimationDoc, { ids, workspace, t }: Extract<AnimationAction, { name: 'select_layers' }>['args']): AnimationResult {
  const byId = new Map(doc.layers.map((l) => [l.id, l]));
  const missing = ids.findIndex((id) => !byId.has(id));
  if (missing >= 0) return { error: 'invalid', issues: [{ path: `ids.${missing}`, message: 'unknown layer' }] };
  if (t !== undefined && t > docDuration(doc)) return { error: 'invalid', issues: [{ path: 't', message: 'must not be after the end' }] };
  if (userBusy()) return { error: 'busy' };
  const ui = useAnimationUi.getState();
  const parents = (id: string) => {
    const out: string[] = [];
    for (let p = byId.get(id)?.parent; p !== undefined && out.length < doc.layers.length; p = byId.get(p)?.parent) out.push(p);
    return out;
  };
  // 不在现在打开的合成里：退回最外层，那里列得出全部图层
  if (ui.inside && ids.some((id) => !parents(id).includes(ui.inside!))) ui.setInside(null);
  const open = new Set(ids.flatMap(parents));
  useAnimationUi.setState((s) => ({ folded: Object.fromEntries(Object.entries(s.folded).filter(([id]) => !open.has(id))) }));
  useAnimationUi.getState().selectLayers(ids);
  useAreas.setState({ max: null });
  if (workspace) switchWorkspace(workspace);
  const transport = useTransportStore.getState();
  if (t !== undefined) {
    transport.setPlaying(false);
    transport.setTime(t);
  }
  flashLayers(ids);
  return { selectedCount: ids.length, time: useTransportStore.getState().time };
}
