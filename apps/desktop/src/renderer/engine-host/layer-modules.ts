// 和直接打开模板共用相同的读取与预检。只从本机模板库按精确版本取代码，不接受工程带入的代码。
import {
  LAYER_ASSET_PREFIX, LayerModuleSchema, LayerTemplateRefSchema, MAX_LAYER_TEMPLATES, isSafeAssetPath,
  type LayerModule, type LoadRequest, type TemplateDiagnostic,
} from '@allay/template-sdk';
import { z } from 'zod';
import { analyzeTemplateCode } from '../../shared/template-code';
import { readTemplate } from '../templates/catalog';

const dependencies = z.array(LayerTemplateRefSchema).max(MAX_LAYER_TEMPLATES);
type Ref = z.infer<typeof LayerTemplateRefSchema>;
const key = (ref: Ref) => `${ref.id}@${ref.version}`;

/** 装载前完成所有校验，非法子模块不会进入 Worker。缺失时仍让预览显示其余图层。 */
export async function prepareLayerModules(req: LoadRequest, rules: TemplateDiagnostic[], read = readTemplate): Promise<LoadRequest> {
  const { layerModules: _untrusted, ...base } = req;
  if (!req.manifest.templateLayers?.length) return base;
  const refs = new Map(dependencies.parse(req.manifest.templateLayers).map((ref) => [key(ref), ref]));
  const layerModules: LayerModule[] = [];
  for (const [k, ref] of refs) {
    const t = await read(ref.id, ref.version);
    if (!t || key(t.ref) !== k || key(t.manifest) !== k) continue;
    if (t.manifest.templateLayers?.length) throw new Error(`nested template layers are not supported: ${k}`);
    const child = LayerModuleSchema.parse({ manifest: t.manifest, code: t.code, hidden: t.hidden });
    const found = await analyzeTemplateCode(child.code);
    for (const rule of found) if (rules.length < 100) rules.push({ ...rule, message: `${k}: ${rule.message}`.slice(0, 2000) });
    layerModules.push(child);
  }
  return { ...base, layerModules };
}

/** Worker 发来的任何字符串都不直接当模板标识或相对路径。 */
export function templateLayerAsset(id: string, modules: readonly LayerModule[]) {
  if (!id.startsWith(LAYER_ASSET_PREFIX) || id.length > 512) return null;
  const sep = id.indexOf(':', LAYER_ASSET_PREFIX.length);
  if (sep < 0) return null;
  const path = id.slice(sep + 1);
  if (!isSafeAssetPath(path)) return null;
  const name = id.slice(LAYER_ASSET_PREFIX.length, sep);
  const ref = modules.find((t) => key(t.manifest) === name)?.manifest;
  return ref ? { assets: { id: ref.id, version: ref.version }, id: `asset:${path}` } : null;
}
