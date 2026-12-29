// 点卡片、套用预设和拖动共用一个入口。异步读完模板后重新确认工程，避免把结果加到后来打开的文档里。
import { applyPreset, defaultParams, LayerTemplateRefSchema, sanitizeParams, type ParamValues, type TemplateRef } from '@allay/template-sdk';
import i18next from 'i18next';
import type { PresetEntry, TemplateEntry } from '../../../shared/templates';
import { isParamRef, LayerSchema } from '../../../shared/animation/schema';
import type { TemplateLayer } from '../../../shared/animation/template-layer';
import { isScene } from '../../../shared/animation/scene3d';
import { notify } from '../../stores/noticeStore';
import { useProjectStore, withOrigin } from '../../stores/projectStore';
import { useTemplateStore } from '../../stores/templateStore';
import { useTransportStore } from '../../stores/transportStore';
import { useUiStore } from '../../stores/uiStore';
import { localized, readTemplate, type TemplateSource } from '../../templates/catalog';
import { EngineHost } from '../../engine-host/EngineHost';
import { createResolver, loadStamp } from '../../engine-host/resource-client';
import { clampStillSize } from '../../engine-host/still';
import { focusTemplateSearch } from '../commands/commands';
import { rememberTemplate } from '../gallery/collections';
import { formatTimecode } from '../transport/TransportBar';
import { showTab, useAreas } from './areas';
import { templatePlacement } from './templatePlacement';
import { editDuration, editTime, seekEditTime } from './composition';
import { currentAnimation, editDoc, nextLayerId } from './source';
import { useAnimationUi } from './uiState';

const msg = (name: string, info?: Record<string, unknown>) => i18next.t(`layersFlow.${name}`, info ?? {});
export const refKey = ({ id, version }: TemplateRef) => `${id}@${version}`;

/** 和动画时间轴共用时间码、帧数单位。 */
export const templateStamp = (seconds: number, fps: number, frames: boolean) =>
  frames ? i18next.t('anim.quick.frame', { n: Math.round(seconds * fps) }) : formatTimecode(seconds, fps);

export function browseLayerTemplates(): void {
  useAreas.setState({ max: null });
  focusTemplateSearch();
}

/** 不携带子模板脚本和附件。完整保留按插入语言取值的文本，之后切换语言不改工程。 */
export function templateFields(source: TemplateSource, locale: string, preset?: PresetEntry, before?: TemplateLayer) {
  const defs = source.params.filter((p) => !source.hidden.includes(p.key));
  const paramTypes = Object.fromEntries(defs.map((p) => [p.key, p.type]));
  const values = preset ? applyPreset(defs, preset, { locale }) : defaultParams(defs, { locale });
  if (before) {
    const clean = sanitizeParams(defs, before.params, { locale });
    for (const def of defs) {
      const old = before.params[def.key];
      if (old === undefined || before.paramTypes[def.key] !== def.type) continue;
      // 包里的图片归原模板。换成另一个模板时不能把同名相对路径带过去。
      if (def.type === 'texture' && typeof old === 'string' && old.startsWith('asset:') && !old.startsWith('asset:layer-image-') && source.ref.id !== before.template.id) continue;
      values[def.key] = isParamRef(old) ? old : clean[def.key]!;
    }
  }
  return { template: source.ref, paramTypes, params: values };
}

/** manifest 标出了全部段时不启动额外的 Worker。任意脚本的时长只能由隔离的引擎求出。 */
export async function templateDuration(source: TemplateSource, params: ParamValues, locale: string): Promise<number> {
  const segments = source.manifest.timeline?.segments;
  if (segments?.length) {
    const total = segments.reduce((s, { param }) => s + Number(params[param]), 0);
    if (Number.isFinite(total) && total > 0) return total;
  }
  const { width, height, fps } = useProjectStore.getState().output;
  const host = await EngineHost.create({ mode: 'utility', resolveResource: createResolver(() => source.assets) });
  try {
    const result = await host.load({ code: source.code, manifest: source.manifest, params, locale, output: { ...clampStillSize(width, height, 320), fps }, resourceStamp: loadStamp(source.assets) });
    return result.duration;
  } finally {
    host.dispose();
  }
}

export async function installedLayerTemplate(ref: TemplateRef): Promise<TemplateSource | null> {
  const source = await readTemplate(ref.id, ref.version).catch(() => null);
  if (!source || refKey(source.ref) !== refKey(ref)) {
    notify('error', msg('missing', { ref: refKey(ref) }));
    return null;
  }
  if (source.manifest.templateLayers?.length) {
    notify('error', msg('nested'));
    return null;
  }
  return source;
}

export async function insertTemplateLayer(ref: TemplateRef, locale: string, options: { at?: number; preset?: PresetEntry | undefined } = {}): Promise<boolean> {
  const project = useProjectStore.getState();
  const current = currentAnimation();
  if (!current || current.doc.cover) return false;
  const { inside } = useAnimationUi.getState();
  const group = current.doc.layers.find((l) => l.id === inside);
  if (isScene(group) || group?.locked || current.issues.length) {
    notify('error', msg(current.issues.length ? 'invalidDoc' : group?.locked ? 'locked' : 'scene'));
    return false;
  }
  const at = options.at ?? editTime();
  const duration = editDuration(current.doc, inside);
  const source = await installedLayerTemplate(ref);
  if (!source) return false;
  try {
    const fields = templateFields(source, locale, options.preset);
    const length = await templateDuration(source, fields.params, locale);
    const now = useProjectStore.getState();
    if (project.epoch !== now.epoch || project.revision !== now.revision || inside !== useAnimationUi.getState().inside) {
      notify('info', msg('changed'));
      return false;
    }
    const placement = templatePlacement(at, duration, length);
    if (!placement) throw new Error('invalid template interval');
    const { from, to } = placement;
    const name = (options.preset?.name || localized(source.manifest.name, locale) || ref.id).trim().slice(0, 60);
    const id = nextLayerId(current.doc, 'template');
    const layer = LayerSchema.parse({ id, name, type: 'template', from, to, ...(inside && { parent: inside }), props: {}, ...fields });
    const ok = withOrigin({ labelKey: 'layersFlow.insert', source: 'ui' }, () => editDoc((doc) => doc.layers.push(layer)));
    if (!ok) return false;
    rememberTemplate(ref);
    useAnimationUi.getState().select({ layer: id, key: null });
    showTab('content');
    useTransportStore.getState().setPlaying(false);
    // 很多模板的首末帧全透明。插入后停在中间，图层和参数能马上对照着看。
    seekEditTime((from + to) / 2);
    const frames = useUiStore.getState().settings.editor.showFrames;
    const range = { name, from: templateStamp(from, project.output.fps, frames), to: templateStamp(to, project.output.fps, frames) };
    notify('info', msg(placement.shortened ? 'fitRange' : placement.shifted ? 'endRange' : 'addedRange', range));
    return true;
  } catch {
    notify('error', msg('failed', { ref: refKey(ref) }));
    return false;
  }
}

/** 拖放只接受本窗口刚拖起的卡片。外部文件和文本照原来的方式处理。 */
const TYPE = 'application/x-allay-template-layer';
let drag: { ref: TemplateRef; epoch: number } | null = null;

export function beginTemplateDrag(transfer: DataTransfer, entry: TemplateEntry): void {
  drag = { ref: { id: entry.id, version: entry.version }, epoch: useProjectStore.getState().epoch };
  transfer.setData(TYPE, JSON.stringify(drag.ref));
  transfer.effectAllowed = 'copy';
}

export function endTemplateDrag(): void {
  drag = null;
}

export function templateDragOver(e: DragEvent) {
  if (!drag || !e.dataTransfer?.types.includes(TYPE)) return;
  e.preventDefault();
  e.stopPropagation();
  e.dataTransfer.dropEffect = 'copy';
}

export function dropTemplate(e: DragEvent, at?: number) {
  if (!drag || !e.dataTransfer?.types.includes(TYPE)) return;
  e.preventDefault();
  e.stopPropagation();
  const start = drag;
  drag = null;
  const payload = e.dataTransfer.getData(TYPE);
  if (payload.length > 512 || start.epoch !== useProjectStore.getState().epoch) return;
  try {
    const ref = LayerTemplateRefSchema.parse(JSON.parse(payload));
    if (refKey(ref) === refKey(start.ref)) void insertTemplateLayer(ref, i18next.language, at === undefined ? {} : { at });
  } catch {
    return;
  }
}

export function templateDropTarget(element: HTMLElement) {
  element.addEventListener('dragover', templateDragOver);
  element.addEventListener('drop', dropTemplate);
  return () => {
    element.removeEventListener('dragover', templateDragOver);
    element.removeEventListener('drop', dropTemplate);
  };
}

/** 卸载、重装或编辑同一版本后刷新引用它的工程。其他模板的变动不打断预览。 */
export function watchTemplateLayers(refresh: (refs: TemplateRef[]) => void) {
  return useTemplateStore.subscribe((now, before) => {
    const refs = useProjectStore.getState().template?.manifest.templateLayers;
    if (!refs?.length || now.entries === before.entries) return;
    const signature = (entries: TemplateEntry[], ref: TemplateRef) => {
      const e = entries.find((item) => item.id === ref.id && item.version === ref.version);
      return e && !e.baseMissing ? e.contentHash : null;
    };
    const changed = refs.filter((ref) => signature(now.entries, ref) !== signature(before.entries, ref));
    if (changed.length) refresh(changed);
  });
}
