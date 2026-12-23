// 外部客户端做模型时，每改一次就存一个新的（旧的留给撤销）。没有别处再用到的旧版本在这里清掉，不堆在模型库里。
// 只管这次运行里由客户端新建的；用户导入的、自己做的、存进过文件或模板的一律不碰。
import { useProjectStore } from '../../stores/projectStore';

const made = new Set<string>();
const idsOf = (s: Pick<ReturnType<typeof useProjectStore.getState>, 'template'>) => s.template?.animation?.doc.layers.flatMap((l) => (l.type === 'model' && l.model ? [l.model] : [])) ?? [];

/** 现在这条动画存成了文件或模板：里面的模型以后都留着 */
export function keepModels(): void {
  for (const id of idsOf(useProjectStore.getState())) made.delete(id);
}

/** 客户端新做了一个。库里本来就有一模一样的时，存出来的是原来那个，不归这里管 */
export function madeByClient(id: string, before: readonly string[]): void {
  if (!before.includes(id)) made.add(id);
}

/** 动画里、撤销和重做里都没有了的删掉；只剩撤销里还有的告诉主进程，退出时再删 */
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
  for (const id of made) {
    if (current.has(id) || text.includes(id)) continue;
    if (history.has(id)) later.push(id);
    else {
      made.delete(id);
      void api.remove(id).catch(() => undefined);
    }
  }
  void api.removeOnQuit(later).catch(() => undefined);
}

// 换了工程（撤销记录随后清空）、撤销又重做之后再看一遍；等这一串同步的改动做完
useProjectStore.subscribe((s, prev) => {
  if (made.size > 0 && s.template !== prev.template) queueMicrotask(sweepClientModels);
});
