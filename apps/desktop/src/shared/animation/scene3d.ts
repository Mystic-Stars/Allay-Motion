// 三维场景的文档操作（docs/animation-editor.md 第 12 节）。纯函数，命令、检查器和测试共用。
// 场景就是打开了 scene3d 的整组合成；灯光是场景里的图层，用图层自己的位置、旋转和关键帧。
import type { z } from 'zod';
import { removeLayer, uniqueLayerId } from './layers';
import { cameraIdAt, shotCamera } from './shots';
import { isParamRef, isPartLayer, LayerSchema, LOOK_PROPS, MAX_LAYERS, SCENE_LAYER_TYPES, SceneLookSchema, type AnimationDoc, type AnimProp, type Layer, type LayerType, type SceneLook } from './schema';

type Layers = Pick<AnimationDoc, 'layers'>;

export function isScene(layer: Layer | undefined): boolean {
  return layer?.type === 'group' && layer.scene3d === true;
}

/** 路径追踪检查的是每个带灯光的合成实际使用的镜头。场景有自己的机位时，全片可以保持正交。 */
export function hasLitScene(doc: Pick<AnimationDoc, 'layers' | 'camera'>): boolean {
  const byId = new Map(doc.layers.map((l) => [l.id, l]));
  let lit = false;
  for (const l of doc.layers) {
    if (l.type !== 'light') continue;
    let scene = byId.get(l.parent ?? '');
    let visible = !l.hidden;
    while (scene && !(scene.type === 'group' && scene.composite)) {
      if (scene.hidden) visible = false;
      scene = byId.get(scene.parent ?? '');
    }
    if (scene?.type !== 'group' || !scene.scene3d) continue;
    let p: Layer | undefined = scene;
    while (p && !p.hidden) p = byId.get(p.parent ?? '');
    if (p) continue;
    // TraceSession 会捕获每个带灯光的场景，不能混进一个仍用正交镜头的场景。
    if (!scene.camera && doc.camera.type !== 'perspective') return false;
    if (visible) lit = true;
  }
  return lit;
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

/** 现在起作用的镜头跟踪着的图层：全片的镜头和各个场景自己的镜头。拖动、对齐它们会连镜头一起带走 */
export function cameraTargets(doc: Pick<AnimationDoc, 'layers' | 'camera'>, time = 0, duration = Infinity): string[] {
  const lenses = [doc.camera, ...doc.layers.map((l) => (l.type === 'group' ? shotCamera(l, cameraIdAt(l, time, duration)) : undefined))];
  return lenses.flatMap((c) => (c?.type === 'perspective' && c.motion?.target ? [c.motion.target] : []));
}

/** 固定在画面上的图层：自己或上层打开了 pinned。三维场景里的跟着场景走，自己打开不算 */
export function pinnedLayers(doc: { layers: readonly { id: string; parent?: string | undefined; pinned?: boolean | undefined }[] } & Layers): ReadonlySet<string> {
  const byId = new Map(doc.layers.map((l) => [l.id, l]));
  const out = new Set<string>();
  if (!doc.layers.some((l) => l.pinned)) return out;
  for (const l of doc.layers) {
    const scene = sceneOf(doc, l.id);
    for (let p: string | undefined = scene ?? l.id, i = 0; p && i <= doc.layers.length; p = byId.get(p)?.parent, i++) {
      if (byId.get(p)?.pinned) {
        out.add(l.id);
        break;
      }
    }
  }
  return out;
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

// ---- 灯光预设（12.8）----

export const SCENE_PRESETS = ['sunset', 'day', 'night'] as const;
export type ScenePreset = (typeof SCENE_PRESETS)[number];
/** 预设里的四盏灯：主光（太阳或月亮，投影子）、天光、暖色反光、轮廓逆光 */
export const PRESET_LIGHTS = ['key', 'sky', 'bounce', 'rim'] as const;
export type PresetLight = (typeof PRESET_LIGHTS)[number];

interface Lamp { color: string; intensity: number; rotX?: number; rotY?: number }
interface Preset {
  lights: Record<PresetLight, Lamp>;
  look: z.input<typeof SceneLookSchema>;
  props: Partial<Record<AnimProp, number>>;
}

// 平行光照向自己的 −Y：rotX 往负转是从镜头对面照过来（逆光），rotY 左右转
const PRESETS: Record<ScenePreset, Preset> = {
  sunset: {
    lights: {
      key: { color: '#FFCB98', intensity: 5.5, rotX: -79, rotY: -20 },
      sky: { color: '#8C90C8', intensity: 0.36 },
      bounce: { color: '#FFD8B4', intensity: 0.24, rotX: 108, rotY: 28 },
      rim: { color: '#A080FF', intensity: 0.9, rotX: -58, rotY: 82 },
    },
    look: {
      sky: { top: '#50568C', horizon: '#A2909A', ground: '#6E5C54', sunSize: 0.7, sunGlow: 0.45, glowColor: '#DCC09C', glowSize: 0.36, curve: 0.42, cloudColor: '#DCC4B4' },
      fog: { near: 700, far: 8500, height: 1800, base: -300, scatter: 0.35 },
      focus: {},
      bloom: { threshold: 0.95, radius: 0.75 },
      motes: { count: 260, size: 1.3, spread: 1700, color: '#FFD9A0' },
      ao: {}, edge: {}, shine: {},
    },
    props: { clouds: 0.65, fog: 0.8, aperture: 7, bloom: 0.5, motes: 4, ao: 1.2, edge: 1, shine: 1, exposure: 0, warmth: 0.02, vignette: 0.25 },
  },
  day: {
    lights: {
      key: { color: '#FFF2D8', intensity: 1.05, rotX: 38, rotY: 35 },
      sky: { color: '#B8D0FF', intensity: 0.5 },
      bounce: { color: '#D8C8A0', intensity: 0.12, rotX: 150, rotY: 0 },
      rim: { color: '#FFFFFF', intensity: 0.2, rotX: -60, rotY: 40 },
    },
    look: {
      sky: { top: '#4C86E8', horizon: '#C4DCFF', ground: '#8FA08C', sunSize: 1.6, sunGlow: 0.35, cloudStyle: 'blocky' },
      fog: { near: 2500, far: 16000, scatter: 0.15 },
      bloom: { threshold: 1.1, radius: 0.5 },
      ao: {}, edge: {}, shine: {},
    },
    props: { ao: 1, edge: 0.6, shine: 0.8, clouds: 0.4, fog: 0.75, bloom: 0.2, vignette: 0.1 },
  },
  night: {
    lights: {
      key: { color: '#9AB4FF', intensity: 0.4, rotX: -50, rotY: 30 },
      sky: { color: '#4A5CA8', intensity: 0.2 },
      bounce: { color: '#FFB070', intensity: 0.05, rotX: 140, rotY: 0 },
      rim: { color: '#B8C8FF', intensity: 0.25, rotX: -70, rotY: -50 },
    },
    look: {
      sky: { top: '#070B1E', horizon: '#26345E', ground: '#0A0E1C', sunSize: 1.1, sunGlow: 0.35, cloudColor: '#3A4670' },
      fog: { near: 800, far: 9000, scatter: 0.15 },
      bloom: { threshold: 0.7, radius: 0.8 },
      motes: { count: 120, size: 2.4, color: '#FFE08A' },
      ao: {}, edge: {}, shine: {},
    },
    props: { ao: 1, edge: 1.5, shine: 1, clouds: 0.35, fog: 0.85, bloom: 0.8, motes: 3, warmth: -0.05, vignette: 0.35 },
  },
};

/**
 * 给场景放上一套灯和画面处理。场景里原来的环境光和平行光换成预设的四盏，点光源（灯笼、火把）留着；
 * look 为 false 时只换灯。画面处理原来的关键帧换成预设的值；选过对焦目标的留着景深和目标。图层放不下时返回 null
 */
export function applyScenePreset(doc: AnimationDoc, scene: string, preset: ScenePreset, names: Record<PresetLight, string>, look = true): AnimationDoc | null {
  if (!isScene(doc.layers.find((l) => l.id === scene))) return null;
  let next = structuredClone(doc);
  for (const l of doc.layers) if (l.type === 'light' && (l.kind === 'ambient' || l.kind === 'directional') && sceneOf(doc, l.id) === scene) next = removeLayer(next, l.id) ?? next;
  if (next.layers.length + PRESET_LIGHTS.length > MAX_LAYERS) return null;
  const p = PRESETS[preset];
  for (const role of PRESET_LIGHTS) {
    const { color, ...props } = p.lights[role];
    next.layers.push(LayerSchema.parse({ id: uniqueLayerId(next, 'light'), type: 'light', name: names[role], parent: scene, kind: role === 'sky' ? 'ambient' : 'directional', color, castShadow: role === 'key', props }));
  }
  const group = next.layers.find((l) => l.id === scene);
  if (look && group?.type === 'group') {
    const target = group.look?.focus?.target;
    group.look = SceneLookSchema.parse(p.look);
    if (target) group.look.focus = { target };
    for (const prop of LOOK_PROPS) {
      delete group.props[prop];
      if (group.links) delete group.links[prop];
    }
    if (group.links && Object.keys(group.links).length === 0) delete group.links;
    Object.assign(group.props, p.props);
  }
  return next;
}

/** 能对焦的图层：场景里除了灯以外的东西（空对象可以当对焦点用） */
export function focusTargets(doc: AnimationDoc, scene: string): Layer[] {
  return doc.layers.filter((l) => l.type !== 'light' && sceneOf(doc, l.id) === scene);
}

/** 特效能跟着（光束能指向）的图层：同一合成里除了调整层、骨骼和它自己以外的 */
export function fxTargets(doc: Pick<AnimationDoc, 'layers'>, id: string): Layer[] {
  const byId = new Map(doc.layers.map((l) => [l.id, l]));
  const boxOf = (l: Layer | undefined) => {
    for (let p = byId.get(l?.parent ?? ''), i = 0; p && i <= doc.layers.length; p = byId.get(p.parent ?? ''), i++) if (p.type === 'group' && p.composite) return p.id;
    return null;
  };
  const box = boxOf(byId.get(id));
  return doc.layers.filter((l) => l.id !== id && l.type !== 'adjust' && !isPartLayer(l.type) && boxOf(l) === box);
}

/** 画面处理里现在起作用的属性：只列开着的部分的 */
export function lookProps(look: SceneLook | undefined): AnimProp[] {
  if (!look) return [];
  const mix = [look.sky?.topTo, look.sky?.horizonTo, look.sky?.groundTo, look.fog?.layers ? undefined : look.fog?.colorTo].some((c) => c !== undefined);
  return [
    ...(look.sky ? (['sky', 'clouds', 'cloudShift'] as const) : []),
    ...(mix ? (['skyMix'] as const) : []),
    ...(look.sky && look.sky.sunGlow > 0 ? (['halo'] as const) : []),
    ...(look.sky?.glowColor !== undefined && look.sky.glowColorTo !== undefined ? (['haloMix'] as const) : []),
    ...(look.fog ? (['fog'] as const) : []),
    ...(look.focus ? (['focus', 'aperture'] as const) : []),
    ...(look.bloom ? (['bloom'] as const) : []),
    ...(look.motes ? (['motes'] as const) : []),
    ...(look.ao ? (['ao'] as const) : []),
    ...(look.edge ? (['edge'] as const) : []),
    ...(look.shine ? (['shine'] as const) : []),
    ...(look.reflect ? (['reflect'] as const) : []),
    ...(look.lines ? (['lines'] as const) : []),
    ...(look.bevel ? (['bevel'] as const) : []),
    ...(look.shafts ? (['shafts'] as const) : []),
    'exposure', 'warmth', 'vignette',
  ];
}

/** 方块图层的状态在检查器里的写法：facing=north, half=top */
export function formatStateProps(state: Readonly<Record<string, string>> | undefined): string {
  return Object.keys(state ?? {}).sort().map((k) => `${k}=${state![k]}`).join(', ');
}

/** 检查器里换方块：原来那个方块的状态对新的方块没有意义，一起去掉（绑定到参数的不动） */
export function blockPatch(layer: Layer, block: string): Record<string, unknown> {
  return layer.type === 'block' && layer.state && !isParamRef(layer.block) && layer.block !== block ? { block, state: undefined } : { block };
}
