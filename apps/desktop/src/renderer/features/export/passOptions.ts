import { RenderPassRequestSchema, type RenderPassRequest } from '@allay/template-sdk';
import type { AnimationDoc, Layer } from '../../../shared/animation/schema';

export interface PassScope {
  id: string | null;
  name: string;
  objects: Layer[];
  effects: Layer[];
}

const geometry = new Set(['block', 'item', 'player', 'entity', 'model', 'structure', 'text']);
const isScene = (l: Layer) => l.type === 'group' && l.scene3d === true;

/** 遵循解释器里的隐藏、独显和组层级，灯、骨骼、结构里的单格不当作独立物体。 */
export function passScopes(doc: AnimationDoc): PassScope[] {
  const byId = new Map(doc.layers.map((l) => [l.id, l]));
  const scopes = new Map<string | null, PassScope>();
  for (const layer of doc.layers) {
    if (isScene(layer)) scopes.set(layer.id, { id: layer.id, name: layer.name, objects: [], effects: [] });
  }
  scopes.set(null, { id: null, name: '', objects: [], effects: [] });
  const solo = doc.layers.some((l) => l.solo && l.type !== 'bone' && l.type !== 'cell' && !(l.type === 'image' && l.referenceOnly));
  const sources = new Set(doc.layers.map((l) => l.matte?.source));
  for (const layer of doc.layers) {
    if (!geometry.has(layer.type) && layer.type !== 'fx') continue;
    let scope: string | null = null;
    let shown = !solo || sources.has(layer.id);
    let hidden = false;
    for (let l: Layer | undefined = layer, i = 0; l && i <= doc.layers.length; l = l.parent ? byId.get(l.parent) : undefined, i++) {
      if (l.hidden) hidden = true;
      if (l.solo) shown = true;
      if (isScene(l)) scope = l.id;
    }
    if (!shown || hidden) continue;
    const target = scopes.get(scope);
    if (layer.type === 'fx') target?.effects.push(layer);
    else if (scope !== null) target?.objects.push(layer);
  }
  return [...scopes.values()].filter((s) => s.objects.length || s.effects.length);
}

/** 重新检查队列记录，场景被删除或图层改了组时不允许悄悄导出一份空的通道。 */
export function isPassAllowed(doc: AnimationDoc | undefined, pass: RenderPassRequest | undefined, shaderEnabled?: boolean): boolean {
  if (pass === undefined) return true;
  if (!doc || shaderEnabled || !RenderPassRequestSchema.safeParse(pass).success) return false;
  const scope = passScopes(doc).find((s) => s.id === pass.scene);
  if (!scope) return false;
  if (!('layers' in pass)) return scope.objects.length > 0;
  const available = new Set((pass.kind === 'fx' ? scope.effects : scope.objects).map((l) => l.id));
  return pass.layers.every((id) => available.has(id));
}

/** 以舞台 z=0 的初始物距为中心给出可编辑的深度范围，整个序列固定，避免逐帧归一化导致闪烁。 */
export function initialDepth(doc: AnimationDoc, scene: string, output: { width: number; height: number }) {
  const group = doc.layers.find((l) => l.id === scene);
  const camera = (group?.type === 'group' && group.camera) || doc.camera;
  const scale = 1080 / Math.min(output.width, output.height);
  const d = camera.type === 'perspective' ? output.height * scale / 2 / Math.tan(camera.fov * Math.PI / 360) : Math.max(output.width, output.height) * scale * 4;
  return { near: Math.max(0, Math.floor(d - 2160)), far: Math.min(1000000, Math.ceil(d + 2160)) };
}

export function passSuffix(pass?: RenderPassRequest): string {
  return pass ? '_' + pass.kind : '';
}

/** 逐层输出时保留同一份场景的其他物体参与遮挡。图层重名时仍可按 ID 区分。 */
export function splitPassLayers(pass: RenderPassRequest, scope: PassScope) {
  if (!('layers' in pass) || pass.scene === null || pass.scene !== scope.id) return [];
  const selected = new Set(pass.layers);
  const layers = (pass.kind === 'fx' ? scope.effects : scope.objects).filter((layer) => selected.has(layer.id));
  if (layers.length !== pass.layers.length) return [];
  return layers.map(({ id, name }) => ({ pass: { ...pass, layers: [id] }, prefix: id + '_' + name }));
}
