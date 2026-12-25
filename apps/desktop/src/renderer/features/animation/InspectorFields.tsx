import { isRainfall } from '../../../shared/animation/fx';
import { isFace, isGaze, isGrip, isIk, isOverlay, isRoleProp, isRotation, jointsOf, LIMB_NAMES, rigOf } from '../../../shared/animation/roles';
import type { Joint } from '../../../shared/animation/creatures';
import { ParamGroup } from '@allay/ui/editor';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { ANIM_PROPS, BONE_IK_PROPS, BONE_PROPS, CELL_PROPS, EFFECT_PROPS, LIGHT_PROPS, LOOK_PROPS, placedLight, SCENE_LAYER_TYPES, type AnimProp, type Layer } from '../../../shared/animation/schema';
import { openingOfLayer } from '../../../shared/animation/cells';
import { trigger } from '../../app/registry';
import { lookProps } from '../../../shared/animation/scene3d';

// 同一条旋转轨随模型切换名称，轨道 ID 和已有关键帧保持不变。
export function jointName(layer: Layer, joint: string): string {
  if (layer.type === 'entity' && /front|hind/.test(rigOf(layer).parts[joint as Joint] ?? '')) return joint.replace('Arm', 'Front').replace('Leg', 'Hind');
  return joint;
}

/** 手持微调的一条在自己那组里的短名：X、旋转 X、缩放 */
export function gripLabel(t: (key: string) => string, prop: string): string {
  const part = prop.replace(/^(mainHand|offHand)/, '');
  return t(`anim.propNames.${part[0]!.toLowerCase()}${part.slice(1)}`);
}

/** 手脚目标的一条在自己那组里的短名：强度、目标 X、肘膝朝向 */
export function limbLabel(t: (key: string) => string, prop: string): string {
  return t(`anim.limbs.parts.${prop.replace(/^(right|left)(Hand|Foot)/, '')}`);
}

export function propLabel(t: (key: string) => string, layer: Layer, prop: AnimProp): string {
  if (isRotation(prop)) return `${t(`anim.role.${jointName(layer, prop.slice(0, -1))}`)} ${prop.slice(-1)}`;
  if (isGrip(prop)) return `${t(`anim.role.${prop.startsWith('mainHand') ? 'mainHand' : 'offHand'}`)} ${gripLabel(t, prop)}`;
  if (isIk(prop)) return `${t(`anim.limbs.names.${LIMB_NAMES.find((l) => prop.startsWith(l))!}`)} ${limbLabel(t, prop)}`;
  if (isOverlay(prop)) return `${t('anim.overlays.strength')} · ${('overlays' in layer ? layer.overlays?.find((o) => prop.endsWith(String(o.slot)))?.name : undefined) ?? prop.slice(-1)}`;
  return t(`anim.propNames.${prop}`);
}

/** 属性编辑器的搜索词（小写）；空串是没在搜。对不上的行不画，一行都不剩的分组整个收起来 */
export const InspectorQuery = createContext('');

export function Row({ label, children, testId, lead, bind }: { label: string; children: ReactNode; testId?: string; lead?: ReactNode; bind?: ReactNode }) {
  const query = useContext(InspectorQuery);
  if (query && !label.toLowerCase().includes(query)) return null;
  return (
    <div className="grid min-h-row grid-cols-[minmax(72px,30%)_1fr] items-center gap-2.5" data-testid={testId} data-row="">
      <div className="flex min-w-0 items-center gap-1 text-fg-muted">
        {lead}
        <span className="truncate">{label}</span>
      </div>
      <div className="flex min-w-0 items-center gap-1">
        <div className="min-w-0 flex-1">{children}</div>
        {bind}
      </div>
    </div>
  );
}

export function Group({ id, title, children, extra, startCollapsed = false }: { id: string; title: string; children: ReactNode; extra?: ReactNode; startCollapsed?: boolean }) {
  const [collapsed, setCollapsed] = useState(startCollapsed);
  const query = useContext(InspectorQuery);
  // 搜到的是组名：整组都列出来
  const whole = query !== '' && title.toLowerCase().includes(query);
  return (
    <div className={query && !whole ? '[&:not(:has([data-row]))]:hidden' : 'contents'}>
      <InspectorQuery.Provider value={whole ? '' : query}>
        <ParamGroup id={`anim-${id}`} title={title} collapsed={collapsed && !query} onToggle={setCollapsed} extra={extra}>
          {children}
        </ParamGroup>
      </InspectorQuery.Provider>
    </div>
  );
}

/** 改图层的内容字段：经 animUpdateLayer 命令（undefined 是去掉那个字段） */
export function patchLayer(id: string, patch: Record<string, unknown>): void {
  trigger('animUpdateLayer', { layer: id, fields: Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v === undefined ? null : v])) });
}

/** 描边绘制只对线和带描边的矩形、椭圆、自由形状有意义 */
function drawable(layer: Layer): boolean {
  return layer.type === 'line' || (layer.type === 'fx' && (layer.kind === 'beam' || layer.kind === 'rope')) || ((layer.type === 'rect' || layer.type === 'ellipse' || layer.type === 'shape') && layer.stroke !== undefined);
}

/** 方块图层的开合：能开合的方块，或已经写了的 */
const opens = (layer: Extract<Layer, { type: 'block' }>) => layer.props.open !== undefined || openingOfLayer(layer, null) !== null;

/** 检查器里列出的属性：效果只给整组合成和调整层；调整层没有变换，只有不透明度和效果。
 * 灯只列对它起作用的；自发光只给三维场景里画出来的东西（inScene） */
export function shownProps(layer: Layer, inScene = false): AnimProp[] {
  const effects = layer.type === 'adjust' || (layer.type === 'group' && layer.composite === true);
  if (layer.type === 'adjust') return ['opacity', ...EFFECT_PROPS];
  if (layer.type === 'bone') return layer.ik ? [...BONE_PROPS, ...BONE_IK_PROPS] : [...BONE_PROPS];
  if (layer.type === 'cell') return [...CELL_PROPS];
  if (layer.type === 'light') {
    const placed = placedLight(layer.kind);
    const place: AnimProp[] = [...(placed ? (['x', 'y', 'z'] as const) : []), ...(layer.kind !== 'ambient' && layer.kind !== 'point' ? (['rotX', 'rotY', 'rotZ'] as const) : [])];
    return [...place, ...(layer.path && placed ? ['progress' as const] : []), 'intensity', ...(layer.colorTo ? ['colorMix' as const] : [])];
  }
  const effect = new Set<AnimProp>(EFFECT_PROPS);
  const light = new Set<AnimProp>([...LIGHT_PROPS, ...LOOK_PROPS]);
  const glows = inScene && layer.type !== 'group' && layer.type !== 'null' && SCENE_LAYER_TYPES.includes(layer.type);
  const look = layer.type === 'group' && layer.scene3d ? lookProps(layer.look) : [];
  // 手脚目标的五条只在开了那只手脚时列出；角色没有的部件不列
  const role = layer.type === 'player' || layer.type === 'entity' ? layer : null;
  const aims = role ? LIMB_NAMES.filter((l) => role.ik?.[l]) : [];
  const joints = role ? jointsOf(role) : [];
  const base = ANIM_PROPS.filter((p) => (p !== 'open' || (layer.type === 'block' && opens(layer))) && (p !== 'crack' || layer.type === 'block') && (p !== 'amount' || (layer.type === 'fx' && isRainfall(layer.kind))) && (p !== 'slack' || (layer.type === 'fx' && layer.kind === 'rope')) && !BONE_IK_PROPS.some((b) => b === p) && (!isIk(p) || aims.some((l) => p.startsWith(l))) && (!isOverlay(p) || role?.overlays?.some((o) => p.endsWith(String(o.slot)))) && (!isGaze(p) || !!role?.gaze) && (!isFace(p) || (role?.type === 'player' && !!role.expression)) && (!isRoleProp(p) || (isRotation(p) ? joints.some((j) => j === p.slice(0, -1)) : role !== null)) && (p !== 'scaleZ' || SCENE_LAYER_TYPES.includes(layer.type)) && (p !== 'progress' || layer.path) && (p !== 'facing' || ('face' in layer && layer.face)) && (p !== 'draw' || drawable(layer)) && (!effect.has(p) || effects) && !light.has(p) && (p !== 'emission' || glows));
  return look.length > 0 ? [...base, ...look] : base;
}
