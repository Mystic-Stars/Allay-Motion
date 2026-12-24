// 带文字的缓动预设（docs/animation-editor.md 6.24）：曲线视图上面一条、“动画”工作区条上各用一次，不同时出现。
import { MiniCurve, type EasingValue } from '@allay/ui/editor';
import type { AnimEasing } from '../../../shared/animation/schema';

export const EASE_PRESETS = [
  ['linear', 'linear'], ['cubicInOut', 'smooth'], ['cubicOut', 'out'], ['cubicIn', 'in'], ['backOut', 'back'], ['elasticOut', 'elastic'], ['bounceOut', 'bounce'], ['hold', 'hold'],
] as const satisfies readonly (readonly [AnimEasing, string])[];

/** 一种缓动的小图；保持不是贝塞尔，单独画 */
export const EaseGlyph = ({ ease }: { ease: AnimEasing }) =>
  ease === 'hold' ? (
    <svg width="28" height="16" viewBox="0 0 28 16" aria-hidden="true" className="shrink-0 text-primary"><path d="M1 14H26V2" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
  ) : <MiniCurve value={ease as EasingValue} />;
