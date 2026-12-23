// 时间轴刻度（docs/animation-editor.md 6.4）：间隔总是整数帧，同一把尺上只用一种写法。

/** 刻度的间隔（帧）：相邻两个至少隔 minGap 像素。span 是可见范围的长度（秒） */
export function tickFrames(span: number, width: number, fps: number, minGap = 56): number {
  const seconds = [1, 2, 5, 10, 15, 30, 60].map((s) => s * fps);
  const parts = [1, 2, 5, 10, 15, 30].filter((n) => n < fps && fps % n === 0);
  // 24、30 这样的帧率上，四分之一秒、半秒不一定在上面那几个里
  for (const d of [4, 2]) if (fps % d === 0) parts.push(fps / d);
  const steps = [...new Set([...parts, ...seconds])].sort((a, b) => a - b);
  return steps.find((n) => (n / fps / span) * width >= minGap) ?? 60 * fps;
}

/** 间隔是整秒时写“3s”；要细到帧时这一把尺全写“秒:帧”（0:00、0:15、1:00），不和小数秒混着写 */
export function tickText(frame: number, step: number, fps: number): string {
  if (step % fps === 0) return `${frame / fps}s`;
  return `${Math.floor(frame / fps)}:${String(frame % fps).padStart(2, '0')}`;
}
