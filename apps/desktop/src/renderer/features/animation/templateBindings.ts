// 从动画中的图层直接选择参数来源。使用原有 $param，编辑器、脚本和导出不必另学一种字段。
import { bindTo, exposeAsParam, type BindTarget } from '../../../shared/animation/params';
import { isParamRef, MAX_PARAMS, type AnimationDoc } from '../../../shared/animation/schema';

export type TemplateTarget = Extract<BindTarget, { kind: 'template' }>;

interface Source {
  id: string;
  name: string;
  target: BindTarget;
  shared: string | null;
}

/** 玩家皮肤、文字取普通图层。血量等数值只列同模板同字段，避免把量纲不同的数值混在一起。 */
export function templateBindingSources(doc: AnimationDoc, target: TemplateTarget): Source[] {
  if (!['skin', 'text', 'number', 'integer'].includes(target.type)) return [];
  const instance = doc.layers.find((l) => l.id === target.layer);
  if (instance?.type !== 'template' || instance.locked || instance.paramTypes[target.key] !== target.type || !Object.hasOwn(instance.params, target.key)) return [];
  const current = instance.params[target.key];
  const sources: Source[] = [];
  for (const layer of doc.layers) {
    if (layer.id === instance.id || layer.locked) continue;
    let field: BindTarget;
    let value: unknown;
    if (target.type === 'skin' && layer.type === 'player') {
      field = { kind: 'field', layer: layer.id, field: 'skin' };
      value = layer.skin;
    } else if (target.type === 'text' && layer.type === 'text') {
      field = { kind: 'field', layer: layer.id, field: 'text' };
      value = layer.text;
    } else if ((target.type === 'number' || target.type === 'integer') && layer.type === 'template' &&
      layer.template.id === instance.template.id && layer.template.version === instance.template.version && layer.paramTypes[target.key] === target.type) {
      field = { ...target, layer: layer.id };
      value = layer.params[target.key];
      if (typeof value !== 'number' && !isParamRef(value)) continue;
    } else continue;
    const shared = isParamRef(value) ? value.$param : null;
    if (shared && isParamRef(current) && current.$param === shared) continue;
    sources.push({ id: layer.id, name: layer.name, target: field, shared });
  }
  return sources;
}

/** 来源未暴露时先创建参数，两次绑定一起提交。已经暴露的值沿用原键，未提交前不改变文档。 */
export function linkTemplateSource(doc: AnimationDoc, target: TemplateTarget, sourceId: string, label: string): AnimationDoc | null {
  const source = templateBindingSources(doc, target).find((s) => s.id === sourceId);
  if (!source) return null;
  if (source.shared) return bindTo(doc, target, source.shared);
  if (doc.params.length >= MAX_PARAMS) return null;
  const base = target.key.slice(0, 56);
  const exposed = exposeAsParam(doc, source.target, label.trim().slice(0, 60) || source.name, base);
  if (!exposed) return null;
  const param = exposed.doc.params.find((p) => p.key === exposed.key);
  if (param?.type === 'text' && param.default.includes('\n')) param.multiline = true;
  return bindTo(exposed.doc, target, exposed.key);
}
