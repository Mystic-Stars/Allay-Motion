// 外部客户端做模型时，每改一次就存一个新的（旧的留给撤销）。没有别处再用到的旧版本在这里清掉，不堆在模型库里；
// 它新建的没放进动画、或者图层删了，也留到退出：客户端手里还有编号，随时会再用。
// 只管这次运行里由客户端新建的；用户导入的、自己做的、存进过文件或模板的一律不碰。
import i18next from 'i18next';
import { notify } from '../../stores/noticeStore';
import { useProjectStore } from '../../stores/projectStore';

/** 编号 → 没有地方用到时是不是留到退出 */
const made = new Map<string, boolean>();
/** 没删掉的：不反复试，退出时再删 */
const stuck = new Set<string>();
const idsOf = (s: Pick<ReturnType<typeof useProjectStore.getState>, 'template'>) => s.template?.animation?.doc.layers.flatMap((l) => (l.type === 'model' && l.model ? [l.model] : [])) ?? [];

/** 现在这条动画存成了文件或模板：里面的模型以后都留着 */
export function keepModels(): void {
  for (const id of idsOf(useProjectStore.getState())) made.delete(id);
}

/** 客户端新做了一个，返回是不是新的。库里本来就有一模一样的时，存出来的是原来那个，不归这里管 */
export function madeByClient(id: string, before: readonly string[], keep = false): boolean {
  if (before.includes(id)) {
    if (keep && made.has(id)) made.set(id, true);
    return false;
  }
  made.set(id, keep);
  return true;
}

/** 换成了新版本，或者没交到客户端手里：没有地方用到时可以马上删 */
export function replacedByClient(id: string): void {
  if (made.has(id)) made.set(id, false);
}

/** 动画里、撤销和重做里都没有了的删掉；只剩撤销里还有的、要留着的告诉主进程，退出时再删 */
export function sweepClientModels(): void {
  const api = window.allay.models;
  if (!api || made.size === 0) return;
  const now = useProjectStore.getState();
  const current = new Set(idsOf(now));
  // 代码视图里没改完的文本可能提到它
  const text = now.template?.animation?.text ?? '';
  const { pastStates, futureStates } = useProjectStore.temporal.getState();
  const history = new Set([...pastStates, ...futureStates].flatMap((s) => (s.template ? idsOf({ template: s.template }) : [])));
  const later: string[] = [];
  for (const [id, keep] of made) {
    if (current.has(id) || text.includes(id)) continue;
    if (keep || stuck.has(id) || history.has(id)) later.push(id);
    else {
      made.delete(id);
      void api.remove(id).catch(() => {
        made.set(id, false);
        stuck.add(id);
        notify('error', i18next.t('anim.model.removeFailed'));
        sweepClientModels();
      });
    }
  }
  void api.removeOnQuit(later).catch(() => undefined);
}

// 换了工程（撤销记录随后清空）、撤销又重做之后再看一遍；等这一串同步的改动做完
useProjectStore.subscribe((s, prev) => {
  if (made.size > 0 && s.template !== prev.template) queueMicrotask(sweepClientModels);
});
