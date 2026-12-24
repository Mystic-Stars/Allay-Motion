// 外部客户端写的结构按内容存，改一次就多一份（旧的留给撤销）。没有别处用到的在这里清掉，不堆在结构库里。
// 主进程给这些结构记着“草稿”：存进过文件、模板或预设的、用户改过名的不再是草稿，删除时主进程再核对一遍。
import { useProjectStore } from '../../stores/projectStore';

type Snapshot = Pick<ReturnType<typeof useProjectStore.getState>, 'template' | 'params'>;
/** 值为 true：授权还在，客户端可能正准备用，先不清 */
const drafts = new Map<string, boolean>();
const cache = new WeakMap<object, readonly string[]>();
const find = (value: unknown) => JSON.stringify(value ?? null).match(/user:[0-9a-f]{32}/g) ?? [];

function idsOf({ template, params }: Snapshot): string[] {
  const animation = template?.animation;
  if (!animation) return find(params);
  let ids = cache.get(animation);
  // 代码视图里没改完的文本也可能提到
  if (!ids) cache.set(animation, (ids = [...new Set(find([animation.doc, animation.text]))]));
  return [...ids, ...find(params)];
}

/** 现在这份工程要存成文件、模板或预设：里面用到的以后都留着 */
export function keepStructures(): void {
  const ids = [...new Set(idsOf(useProjectStore.getState()))];
  for (const id of ids) drafts.delete(id);
  if (ids.length > 0) void window.allay.structures?.keep?.(ids).catch(() => undefined);
}

export function structureMade(id: string): void {
  drafts.set(id, true);
}

/** 换成了新的一份，或者授权没了（不写 id 时是全部）：没有别处用到就可以清 */
export function letGo(id?: string): void {
  for (const k of id === undefined ? [...drafts.keys()] : drafts.has(id) ? [id] : []) drafts.set(k, false);
  sweep();
}

/** 工程里、撤销和重做里都没有了的删掉。只剩撤销里还有的等换工程或退出时再删 */
function sweep(): void {
  const loose = [...drafts].filter(([, held]) => !held).map(([id]) => id);
  if (loose.length === 0) return;
  const { pastStates, futureStates } = useProjectStore.temporal.getState();
  const used = new Set([useProjectStore.getState(), ...pastStates, ...futureStates].flatMap((s) => idsOf({ template: s.template ?? null, params: s.params ?? {} })));
  const gone = loose.filter((id) => !used.has(id));
  for (const id of gone) drafts.delete(id);
  if (gone.length > 0) void window.allay.structures?.removeDrafts?.(gone).catch(() => undefined);
}

// 换了工程（撤销记录随后清空）：等这一串同步的改动做完再看
useProjectStore.subscribe((s, prev) => {
  if (drafts.size > 0 && s.epoch !== prev.epoch) queueMicrotask(sweep);
});
