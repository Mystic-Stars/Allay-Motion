import type { ContactRange } from './contact-tracks';
import { KEY_EPSILON, propValue, round, type EaseEval } from './edit';
import { poseValue } from './overlays';
import type { ResolvedLayer } from './resolve';
import { isKeyed, MAX_KEYS, type ClipKey } from './schema';

export type Foot = 'leftFoot' | 'rightFoot';
type Role = Extract<ResolvedLayer, { type: 'player' | 'entity' }>;
interface Stance extends ContactRange { foot: Foot }
export interface FootTiming { steps: Stance[]; windows: ContactRange[] }

/** 片段写的相位就是动作生成器自己落脚的时刻。镜像对调两脚，停留和淡出期间不再迈步。 */
function clipStances(l: Role, { from, to }: ContactRange): FootTiming | null {
  const steps: Stance[] = [];
  const windows: ContactRange[] = [];
  for (const c of l.motionClips ?? []) {
    if (!c.contacts || c.off || c.weight <= 0 || (c.mask && !(c.mask.includes('leftLeg') && c.mask.includes('rightLeg')))) continue;
    const period = c.length / c.speed;
    const end = c.at + period * c.repeat;
    if (period < 4 * KEY_EPSILON || end <= from || c.at >= to) continue;
    // 同时有两段步态，后叠的那一段决定接触时刻。
    for (let i = steps.length - 1; i >= 0; i--) if (steps[i]!.from >= c.at && steps[i]!.from < end) steps.splice(i, 1);
    windows.push({ from: c.at, to: end });
    for (let i = 0; i < c.repeat; i++) for (const right of [false, true]) {
      const at = c.at + (i + (right ? c.contacts.offset : 0)) * period;
      const off = Math.min(end, at + (right ? c.contacts.right : c.contacts.left) * period);
      if (off < from - period || at > to + period || off <= at) continue;
      steps.push({ from: at, to: off, foot: right !== c.mirror ? 'rightFoot' : 'leftFoot' });
    }
  }
  if (!steps.length) return null;
  steps.sort((a, b) => a.from - b.from);
  const merged: ContactRange[] = [];
  for (const w of windows.sort((a, b) => a.from - b.from)) {
    const last = merged.at(-1);
    if (last && w.from <= last.to + KEY_EPSILON) last.to = Math.max(last.to, w.to);
    else merged.push(w);
  }
  return { steps, windows: merged };
}

/** 旧工程里放下的片段、导入动作只有关节轨。两腿交替由前向后经过胯下，取交点为支撑相中心。 */
function keyedStances(l: Role, { from, to }: ContactRange, solve: EaseEval): FootTiming | null {
  const keyed = [l.props.leftLegX, l.props.rightLegX].every((v) => isKeyed(v) && v.keys.length > 1);
  if (!keyed && !l.motionClips?.some((c) => !c.off && c.weight && c.tracks.leftLegX && c.tracks.rightLegX)) return null;
  const start = Math.max(0, from - 1);
  const end = to + 1;
  const n = Math.min(7200, Math.ceil((end - start) * 60));
  const centers: { t: number; foot: Foot }[] = [];
  for (const side of ['left', 'right'] as const) {
    const angle = (t: number) => -poseValue(l, `${side}LegX`, t, solve) - 0.5 * poseValue(l, `${side}Knee`, t, solve) - propValue(l, 'rotX', t, solve);
    let previous = angle(start);
    let ahead = previous > 3;
    for (let i = 1; i <= n; i++) {
      const t = start + (end - start) * i / n;
      const value = angle(t);
      if (value > 3) ahead = true;
      if (ahead && previous > 0 && value <= 0) {
        centers.push({ t: t - (end - start) / n * value / (value - previous), foot: `${side}Foot` });
        ahead = false;
      }
      previous = value;
    }
  }
  centers.sort((a, b) => a.t - b.t);
  const steps: Stance[] = [];
  for (const [i, center] of centers.entries()) {
    const gaps = [centers[i - 1], centers[i + 1]].flatMap((other) => other && other.foot !== center.foot ? [Math.abs(center.t - other.t)] : []);
    const gap = Math.min(...gaps);
    if (!(gap > 0.04 && gap < 1.5)) continue;
    steps.push({ foot: center.foot, from: center.t - gap / 2, to: center.t + gap / 2 });
  }
  if (!steps.some((s) => s.from < to && s.to > from)) return null;
  const windows: ContactRange[] = [];
  for (const s of steps) {
    const last = windows.at(-1);
    if (last && s.from < last.to + Math.max(0.16, s.to - s.from)) last.to = Math.max(last.to, s.to);
    else windows.push({ from: s.from, to: s.to });
  }
  return { steps, windows };
}

export function footTiming(l: Role, range: ContactRange, solve: EaseEval): FootTiming | null {
  return clipStances(l, range) ?? keyedStances(l, range, solve);
}

/** 只在步态片段内启用目标。两段走路之间如果在做别的动作，交还原来的关节轨。 */
export function footStrength(windows: ContactRange[], { from, to }: ContactRange, start: number, end: number, stances?: ContactRange[]): ClipKey[] | null {
  const keys: ClipKey[] = [];
  const put = (t: number, v: number) => {
    const time = round(t);
    while (keys.length && time <= keys.at(-1)!.t) keys.pop();
    keys.push({ t: time, v, ease: 'quadInOut' });
  };
  // 平地上只在支撑相锁脚，迈步时仍能看到片段原有的抬腿，特别是原地走的动作。
  const active = stances ?? windows;
  for (const [i, w] of active.entries()) {
    const a = Math.max(from, w.from);
    const b = Math.min(to, w.to);
    if (b <= a) continue;
    const fade = Math.min(0.08, (b - a) / 3);
    const front = a > start + KEY_EPSILON;
    const tail = b < end - KEY_EPSILON;
    const clip = stances && windows.find((item) => item.from < b && item.to > a);
    const before = clip ? Math.max(clip.from, from, a - fade, ((active[i - 1]?.to ?? -Infinity) + a) / 2) : a;
    const after = clip ? Math.min(clip.to, to, b + fade, ((active[i + 1]?.from ?? Infinity) + b) / 2) : b;
    if (front) put(before, 0);
    put(front ? Math.max(a, before + fade) : a, 1);
    put(tail ? Math.min(b, after - fade) : b, 1);
    if (tail) put(after, 0);
  }
  if (!keys.length) put(from, 0);
  return keys.length <= MAX_KEYS ? keys : null;
}
