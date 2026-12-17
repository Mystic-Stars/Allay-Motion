import { isHumanoid, isRoleProp } from '../../../shared/animation/roles';
import { ParamGroup } from '@allay/ui/editor';
import { useState, type ReactNode } from 'react';
import { ANIM_PROPS, EFFECT_PROPS, type AnimProp, type Layer } from '../../../shared/animation/schema';
import { trigger } from '../../app/registry';

// 同一条旋转轨随模型切换名称，轨道 ID 和已有关键帧保持不变。
export function jointName(layer: Layer, joint: string): string {
  if (layer.type === 'entity' && !isHumanoid(layer.entity)) return joint.replace('Arm', 'Front').replace('Leg', 'Hind');
  return joint;
}

export function propLabel(t: (key: string) => string, layer: Layer, prop: AnimProp): string {
  if (isRoleProp(prop) && prop !== 'stride') return `${t(`anim.role.${jointName(layer, prop.slice(0, -1))}`)} ${prop.slice(-1)}`;
  return t(`anim.propNames.${prop}`);
}

export function Row({ label, children, testId, lead, bind }: { label: string; children: ReactNode; testId?: string; lead?: ReactNode; bind?: ReactNode }) {
  return (
    <div className="grid min-h-row grid-cols-[minmax(72px,30%)_1fr] items-center gap-2.5" data-testid={testId}>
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

export function Group({ id, title, children, extra }: { id: string; title: string; children: ReactNode; extra?: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  return (
    <ParamGroup id={`anim-${id}`} title={title} collapsed={collapsed} onToggle={setCollapsed} extra={extra}>
      {children}
    </ParamGroup>
  );
}

/** 改图层的内容字段：经 animUpdateLayer 命令（undefined 是去掉那个字段） */
export function patchLayer(id: string, patch: Record<string, unknown>): void {
  trigger('animUpdateLayer', { layer: id, fields: Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v === undefined ? null : v])) });
}

/** 描边绘制只对线和带描边的矩形、椭圆、自由形状有意义 */
function drawable(layer: Layer): boolean {
  return layer.type === 'line' || ((layer.type === 'rect' || layer.type === 'ellipse' || layer.type === 'shape') && layer.stroke !== undefined);
}

/** 检查器里列出的属性：效果只给整组合成和调整层；调整层没有变换，只有不透明度和效果 */
export function shownProps(layer: Layer): AnimProp[] {
  const effects = layer.type === 'adjust' || (layer.type === 'group' && layer.composite === true);
  if (layer.type === 'adjust') return ['opacity', ...EFFECT_PROPS];
  const effect = new Set<AnimProp>(EFFECT_PROPS);
  return ANIM_PROPS.filter((p) => (!isRoleProp(p) || layer.type === 'player' || layer.type === 'entity') && (p !== 'progress' || layer.path) && (p !== 'draw' || drawable(layer)) && (!effect.has(p) || effects));
}
