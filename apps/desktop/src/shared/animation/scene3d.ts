// 三维场景的文档操作（docs/animation-editor.md 第 12 节）。纯函数，命令、检查器和测试共用。
// 场景就是打开了 scene3d 的整组合成；灯光是场景里的图层，用图层自己的位置、旋转和关键帧。
import { uniqueLayerId } from './layers';
import { isParamRef, LayerSchema, SCENE_LAYER_TYPES, type AnimationDoc, type Layer, type LayerType } from './schema';

type Layers = Pick<AnimationDoc, 'layers'>;

export function isScene(layer: Layer | undefined): boolean {
  return layer?.type === 'group' && layer.scene3d === true;
}

/** 图层所在的三维场景的 id：沿父级往上第一个整组合成是场景时才算；不在场景里时为 null */
export function sceneOf(doc: Layers, id: string): string | null {
  const byId = new Map(doc.layers.map((l) => [l.id, l]));
  for (let p = byId.get(id)?.parent, i = 0; p && i <= doc.layers.length; p = byId.get(p)?.parent, i++) {
    const parent = byId.get(p);
    if (parent?.type === 'group' && parent.composite) return isScene(parent) ? parent.id : null;
  }
  return null;
}

/**
 * 新图层该放进哪个场景：打开着的场景 → 选中的场景 → 选中的图层所在的场景；灯光只能放在场景里，
 * 没选时整份文档只有一个场景就用它。放不进场景的类型、找不到时为 null
 */
export function sceneForNew(doc: Layers, type: LayerType, inside: string | null, selected: string | null): string | null {
  if (!SCENE_LAYER_TYPES.includes(type)) return null;
  const at = (id: string | null) => (id === null ? null : isScene(doc.layers.find((l) => l.id === id)) ? id : sceneOf(doc, id));
  const found = at(inside) ?? at(selected);
  if (found || type !== 'light' || inside) return found;
  const scenes = doc.layers.filter(isScene);
  return scenes.length === 1 ? scenes[0]!.id : null;
}

/** 新建一个场景，放在最上面；lights 给了名字时带一盏环境光和一盏投影子的平行光 */
export function addScene(doc: AnimationDoc, name: string, lights: { ambient: string; sun: string } | null, parent: string | null = null): { doc: AnimationDoc; id: string } {
  const next = structuredClone(doc);
  const add = (type: 'group' | 'light', fields: Record<string, unknown>) => {
    const id = uniqueLayerId(next, type === 'group' ? 'scene' : 'light');
    next.layers.push(LayerSchema.parse({ id, type, ...fields }));
    return id;
  };
  const id = add('group', { name, composite: true, scene3d: true, props: {}, ...(parent !== null ? { parent } : {}) });
  if (lights) {
    add('light', { name: lights.ambient, kind: 'ambient', parent: id, props: { intensity: 0.4 } });
    // 从左上前方照过来：正面、顶面都受光，影子落在右后方
    add('light', { name: lights.sun, kind: 'directional', parent: id, castShadow: true, props: { rotX: 40, rotZ: 30 } });
  }
  return { doc: next, id };
}

/** 方块图层的状态在检查器里的写法：facing=north, half=top */
export function formatStateProps(state: Readonly<Record<string, string>> | undefined): string {
  return Object.keys(state ?? {}).sort().map((k) => `${k}=${state![k]}`).join(', ');
}

/** 检查器里换方块：原来那个方块的状态对新的方块没有意义，一起去掉（绑定到参数的不动） */
export function blockPatch(layer: Layer, block: string): Record<string, unknown> {
  return layer.type === 'block' && layer.state && !isParamRef(layer.block) && layer.block !== block ? { block, state: undefined } : { block };
}
