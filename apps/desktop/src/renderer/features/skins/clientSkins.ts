// 外部客户端画的皮肤：只有这次运行里由它新建的才能由它改。改一次就存一张新的（旧的留给撤销），
// 被换下来、没有别处再用到的旧版本在这里清掉，不堆在皮肤库里。
// 用户导入的、自己画的一律不碰；客户端新建的留在库里，由用户决定删不删；存进过文件、用户改过名或选用过的旧版本也不删。
import type { SkinValue } from '@allay/template-sdk';
import i18next from 'i18next';
import { notify } from '../../stores/noticeStore';
import { useProjectStore } from '../../stores/projectStore';

type Snapshot = Pick<ReturnType<typeof useProjectStore.getState>, 'template' | 'params'>;
const made = new Map<string, SkinValue['model']>();
const kept = new Set<string>();
const loose = new Set<string>();
/** 没删掉的：不反复试，退出时再删 */
const stuck = new Set<string>();
const cache = new WeakMap<object, readonly string[]>();
const find = (value: unknown) => JSON.stringify(value ?? null).match(/[0-9a-f]{64}/g) ?? [];

function idsOf({ template, params }: Snapshot): string[] {
  const animation = template?.animation;
  if (!animation) return find(params);
  let ids = cache.get(animation);
  // 代码视图里没改完的文本也可能提到
  if (!ids) cache.set(animation, (ids = [...new Set(find([animation.doc, animation.text]))]));
  return [...ids, ...find(params)];
}

/** 客户端自己画的那张是哪种手臂；不是它画的为 undefined */
export const clientSkin = (id: string): SkinValue['model'] | undefined => made.get(id);

/** 客户端新画了一张。库里本来就有一模一样的时，存出来的是原来那张，不归客户端 */
export function skinMade(id: string, model: SkinValue['model'], before: readonly string[]): void {
  loose.delete(id);
  if (made.has(id) || !before.includes(id)) made.set(id, model);
}

/** 这些以后都留着；不写时是现在这份工程里用到的（要存成文件、模板或预设） */
export function keepSkins(ids: readonly string[] = idsOf(useProjectStore.getState())): void {
  for (const id of ids) {
    if (!made.has(id)) continue;
    kept.add(id);
    loose.delete(id);
  }
}

/** 换成了新的一张，或者没用成 */
export function dropSkin(id: string): void {
  if (!made.has(id) || kept.has(id)) return;
  loose.add(id);
  sweep();
}

/** 工程里、撤销和重做里都没有了的删掉；只剩撤销里还有的告诉主进程，退出时再删 */
function sweep(): void {
  const api = window.allay.skins;
  if (!api) return;
  const now = useProjectStore.getState();
  const current = new Set(idsOf(now));
  const { pastStates, futureStates } = useProjectStore.temporal.getState();
  const history = new Set([...pastStates, ...futureStates].flatMap((s) => idsOf({ template: s.template ?? null, params: s.params ?? {} })));
  const later: string[] = [];
  for (const id of loose) {
    if (current.has(id)) continue;
    if (stuck.has(id) || history.has(id)) later.push(id);
    else {
      const model = made.get(id);
      loose.delete(id);
      made.delete(id);
      void api.remove(id).catch(() => {
        if (model) made.set(id, model);
        loose.add(id);
        stuck.add(id);
        notify('error', i18next.t('editor.skin.sweepFailed'));
        sweep();
      });
    }
  }
  void api.removeOnQuit(later).catch(() => undefined);
}

// 换了工程（撤销记录随后清空）、撤销又重做之后再看一遍；等这一串同步的改动做完
useProjectStore.subscribe((s, prev) => {
  if (loose.size > 0 && s.template !== prev.template) queueMicrotask(sweep);
});
