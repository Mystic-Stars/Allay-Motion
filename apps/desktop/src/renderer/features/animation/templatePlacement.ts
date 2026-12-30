/** 默认在落点开始，尾部放不下时向前摆放。合成比模板更短才变速，不改变合成或其他图层。 */
export function templatePlacement(at: number, duration: number, length: number) {
  if (!Number.isFinite(at) || !Number.isFinite(duration) || !Number.isFinite(length) || duration <= 0 || length <= 0) return null;
  const head = Math.min(duration, Math.max(0, at));
  const span = Math.min(duration, length);
  // 临界处优先保留用户指定的准确帧时刻，避免 1.9 - 0.9 这样的浮点误差改变入点。
  const shifted = head + span > duration + 1e-9;
  const from = shifted ? duration - span : head;
  const to = shifted ? duration : Math.min(duration, from + span);
  return { from, to, shifted, shortened: length > duration + 1e-9 };
}
