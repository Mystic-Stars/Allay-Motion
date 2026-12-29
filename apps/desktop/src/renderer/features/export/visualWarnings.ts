/** 引擎已有的运行时警告只映射为固定分类。模板能写日志，原文不能作为界面提示或套入路径。 */
export const VISUAL_FALLBACKS = ['texture', 'font', 'text', 'video', 'skin'] as const;
export type VisualFallback = (typeof VISUAL_FALLBACKS)[number];

export function visualFallbacks(warnings: readonly string[]): VisualFallback[] {
  const reasons = new Set<VisualFallback>();
  for (const message of warnings) {
    if (/^(?:texture|item|block) .+; (?:a placeholder is used|.+ keeps its original texture)$/.test(message)
      || /^(?:entity layer|armor|head item) texture missing: /.test(message)
      || /^(?:head|held) item not found: /.test(message)
      || /^structure \S+: 缺少方块模型/.test(message)) reasons.add('texture');
    if (/^text: font ".+" is not available; using /.test(message)) reasons.add('font');
    if (/^text: \d+ character\(s\) have no glyph|; text is not drawn$/.test(message)) reasons.add('text');
    if (/^missing video /.test(message)) reasons.add('video');
    if (/^skin \S+ is missing; the default skin is used$/.test(message)) reasons.add('skin');
  }
  return [...reasons];
}
