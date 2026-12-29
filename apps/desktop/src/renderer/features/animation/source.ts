// 自建动画与工程的衔接（docs/animation-editor.md 第 5 节）。
// 动画文档放在工程当前模板（TemplateSource.animation）上：每次修改都是换一个新的 TemplateSource，
// 所以撤销重做、“已修改”、保存、预览、导出全部沿用现有的机制（projectStore），不另起一套。
// 可视化编辑：改文档对象 → 序列化成文本；代码编辑：改文本 → 解析得过就换文档。两边改的是同一份文本。
import { useAnimationUi } from './uiState';
import { trustWritten } from './scriptTrust';
import { scriptCodeOf, scriptTrusted } from '../../engine-host/anim-script';
import i18next from 'i18next';
import type { z } from 'zod';
import { draftManifest, draftTemplateCode } from '../../../shared/animation/compile';
import { toLocalTime, toOuterTime } from '../../../shared/animation/composition-time';
import { AnimationDocSchema, compositionCapacity, compositionLimit, compositionLimitError, compositionPeak, DOC_PARAM, MAX_ANIMATION_CHARS, MAX_LIVE_COMPOSITIONS, parseAnimation, serializeAnimation, type AnimationDoc } from '../../../shared/animation/schema';
import { cloneJson, serializeShared, shareWith } from '../../../shared/animation/share';
import { notify } from '../../stores/noticeStore';
import { useProjectStore } from '../../stores/projectStore';
import type { AnimationPayload, TemplateSource } from '../../templates/catalog';

/** 动画在预览和导出时用的模板标识（不在模板库里；转为模板时换成新的 id） */
export const ANIMATION_VERSION = '0.0.0';

export function draftRef(): { id: string; version: string } {
  const hex = Array.from(crypto.getRandomValues(new Uint8Array(3)), (b) => b.toString(16).padStart(2, '0')).join('');
  return { id: `user.${hex}.animation`, version: ANIMATION_VERSION };
}

const DRAFT_CODE = draftTemplateCode();

/**
 * 从一份合法的文档建模板来源。编辑时的预览模板（第 9 项）：代码对每份文档都一样，文档在隐藏参数 DOC_PARAM 里
 * （projectStore 按 animation.doc 填）；manifest 只取决于文档的名称、分类和参数表
 */
export function sourceFromDoc(ref: { id: string; version: string }, doc: AnimationDoc, text = serializeAnimation(doc), issues: AnimationPayload['issues'] = [], origin?: AnimationPayload['origin']): TemplateSource {
  const manifest = draftManifest(doc, ref);
  const docParam = manifest.params!.find((p) => p.key === DOC_PARAM)!;
  return { ref, manifest, params: [docParam], hidden: [DOC_PARAM], code: DRAFT_CODE, assets: origin ?? null, animation: { text, doc, issues, ...(origin ? { origin } : {}) } };
}

/** 提交一份新的模板来源：manifest 没变时只改参数（预览走 setParams），变了才重新装载 */
function commitSource(cur: TemplateSource, next: TemplateSource): void {
  // 另存的工程只有图片的读取来源，不能据此误把编辑结果写回原模板。
  next = { ...next, assets: cur.assets, ...(cur.mediaHints && { mediaHints: cur.mediaHints }) };
  // 改过的脚本就是在这里写的。打开时还没同意的除外：先看过、同意了再改
  const before = scriptCodeOf(cur);
  const after = scriptCodeOf(next);
  if (after !== null && after !== before && (before === null || scriptTrusted(before))) trustWritten(after);
  const store = useProjectStore.getState();
  if (next.code === cur.code && JSON.stringify(next.manifest) === JSON.stringify(cur.manifest)) store.setAnimationSource(next);
  else store.setTemplate(next, store.params, i18next.language);
}

export function currentAnimation(): (AnimationPayload & { source: TemplateSource }) | null {
  const t = useProjectStore.getState().template;
  return t?.animation ? { ...t.animation, doc: toOuterTime(t.animation.doc, useAnimationUi.getState().inside), source: t } : null;
}

export function isAnimationActive(): boolean {
  return currentAnimation() !== null;
}

/**
 * 可视化编辑：在当前文档的副本上改，校验通过才提交（一次提交就是一步撤销）。
 * 不合法的修改（比如把剪辑点拖出时长）被拒绝并返回 false，文档不动。
 */
export function editDoc(mutate: (doc: AnimationDoc) => void, basis?: AnimationDoc): boolean {
  const cur = currentAnimation();
  if (!cur) return false;
  const draft = cloneJson(cur.doc);
  mutate(draft);
  return submitDoc(draft, basis);
}

/**
 * 改过以后同一刻的整幅合成超过这个画布放得下的份数时返回那个份数。改之前就超过、这次又没有变多的放行：
 * 画布后来改大了的动画还要能一步步减下来
 */
function overCompositionLimit(before: AnimationDoc, after: AnimationDoc): number | null {
  const limit = compositionLimit(useProjectStore.getState().output);
  const peak = compositionPeak(after.layers);
  return peak > limit && peak > compositionPeak(before.layers) ? limit : null;
}

/** 画布放不下现有的整幅合成时，同一刻最多有几份、放得下几份；放得下时为 null */
export function canvasOverload(): { peak: number; max: number } | null {
  const { template, output } = useProjectStore.getState();
  if (!template?.animation) return null;
  const peak = compositionPeak(template.animation.doc.layers);
  const max = compositionCapacity(output);
  return peak > max ? { peak, max } : null;
}

// 改画布的入口有好几处（画布设置、输出设置、导出对话框、外部客户端），在这里统一提醒，不等画到那一帧才报错
useProjectStore.subscribe((now, before) => {
  if (now.output === before.output || now.template?.ref.id !== before.template?.ref.id) return;
  if (now.output.width * now.output.height <= before.output.width * before.output.height) return;
  const over = canvasOverload();
  if (over) notify('error', i18next.t('anim.notices.canvasOverload', over));
});

/** 校验并提交一份改过的文档。校验会产生全新的对象，next 之后怎么改都不影响工程 */
function submitDoc(next: AnimationDoc, basis?: AnimationDoc): boolean {
  const cur = currentAnimation();
  if (!cur) return false;
  const stored = cur.source.animation!.doc;
  const parsed = AnimationDocSchema.safeParse(toLocalTime(next, basis ?? stored, useAnimationUi.getState().inside));
  if (!parsed.success) {
    const reason = parsed.error.issues[0]?.message ?? '';
    notify('error', reason === compositionLimitError(MAX_LIVE_COMPOSITIONS) ? i18next.t('anim.errors.compositionLimit', { max: MAX_LIVE_COMPOSITIONS }) : i18next.t('anim.errors.invalidEdit', { reason }));
    return false;
  }
  const limit = overCompositionLimit(stored, parsed.data);
  if (limit !== null) {
    notify('error', i18next.t('anim.errors.compositionLimit', { max: limit }));
    return false;
  }
  // 拆分会复制完整轨道。即使层数合法，也不能提交代码窗口和转模板读不回的文档。
  const doc = shareWith(stored, parsed.data);
  const text = serializeShared(doc);
  if (text.length > MAX_ANIMATION_CHARS) {
    notify('error', i18next.t('anim.errors.documentLimit'));
    return false;
  }
  if (text === cur.text) return true;
  commitSource(cur.source, sourceFromDoc(cur.source.ref, doc, text, undefined, cur.origin));
  return true;
}

/**
 * 外部客户端提交的整份文档（主时间轴的原始文档，不经“进入合成”的换算）：校验通过才提交，一次一步撤销；
 * 不通过时原样返回 zod 的错误，由调用方转成能定位到字段的问题。全程同步，撤销记录的来源才标得上。
 */
export function commitDocument(raw: unknown): z.ZodError | 'too-large' | { compositions: number } | null {
  const cur = useProjectStore.getState().template;
  if (!cur?.animation) throw new Error('no animation');
  const parsed = AnimationDocSchema.safeParse(raw);
  if (!parsed.success) return parsed.error;
  const limit = overCompositionLimit(cur.animation.doc, parsed.data);
  if (limit !== null) return { compositions: limit };
  // 没变的图层沿用原来的对象：界面只重画改了的，提示里也据此数出改了几个
  const doc = shareWith(cur.animation.doc, parsed.data);
  const text = serializeAnimation(doc);
  if (text.length > MAX_ANIMATION_CHARS) return 'too-large';
  if (text === cur.animation.text) return null;
  // 正在编辑的合成被删掉时退回主时间轴
  const { inside } = useAnimationUi.getState();
  if (inside && !parsed.data.layers.some((l) => l.id === inside)) useAnimationUi.setState({ inside: null });
  commitSource(cur, sourceFromDoc(cur.ref, doc, text, undefined, cur.animation.origin));
  return null;
}

/**
 * 整份换成另一份文档（多个关键帧、参数这类一次改好几处的操作用）：校验通过才提交，一次一步撤销。
 * basis 是 next 由哪份存储的文档改来的，缺省是当前这份。一次拖动里反复从按下时的文档重算、又会改到整组合成的
 * offset 时要给：子层的时刻按它换算，不能按拖动途中已经改过的 offset
 */
export function replaceDoc(next: AnimationDoc, basis?: AnimationDoc): boolean {
  return submitDoc(next, basis);
}

/**
 * 代码编辑：换整份文本。解析得过就换文档（预览随之更新）；解析不过时文本照样保存在工程里（不丢用户的输入），
 * 预览保持最后一份合法的文档，原因放进 issues。
 */
export function setAnimationText(text: string): AnimationPayload['issues'] {
  const cur = currentAnimation();
  if (!cur || text === cur.text) return cur?.issues ?? [];
  const parsed = parseAnimation(text);
  const next = parsed.ok ? sourceFromDoc(cur.source.ref, parsed.doc, text, [], cur.origin) : { ...cur.source, animation: { ...cur.source.animation!, text, issues: parsed.issues } };
  commitSource(cur.source, next);
  return parsed.ok ? [] : parsed.issues;
}

/** 新的唯一图层 id：类型名加序号 */
export function nextLayerId(doc: AnimationDoc, type: string): string {
  const used = new Set(doc.layers.map((l) => l.id));
  for (let i = 1; ; i++) {
    const id = `${type}-${i}`;
    if (!used.has(id)) return id;
  }
}
