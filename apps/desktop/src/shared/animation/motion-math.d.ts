import type { AnimProp, ClipKey, MotionClip, MotionPart, Overlay } from './schema';
export function motionCycleTime(o: Pick<Overlay, 'at' | 'speed' | 'length' | 'repeat'>, t: number): number;
export function motionPartOf(p: string): MotionPart;
export function motionMirrorName(p: string): string;
export function motionMirrorSign(p: string): number;
export function motionClipEnd(o: MotionClip): number;
export interface MotionTarget {
  type?: string | undefined;
  motionClips?: readonly MotionClip[] | undefined;
  size?: unknown;
  links?: Partial<Record<AnimProp, unknown>> | undefined;
}
export type MotionChannel = readonly { o: MotionClip; keys: readonly ClipKey[]; read(t: number): number; root: boolean; travel: boolean; delta: number; neutral: number; factor: number; end: number }[];
export function motionChannels(layer: MotionTarget, compile: (keys: ClipKey[]) => (t: number) => number): Map<AnimProp, MotionChannel>;
export function mixMotionValue(list: MotionChannel, base: number, t: number): number;
