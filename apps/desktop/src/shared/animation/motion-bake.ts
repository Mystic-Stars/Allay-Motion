// 烘焙当前角色已启用的动作。只写被片段影响的属性，采样和预览共用求值器；任何一轨超限整次回退。
import { loopKeyTimes, propValue, round, type EaseEval } from './edit';
import { motionChannels, motionClipEnd } from './motion-math';
import { takesMotions, type MotionResult } from './motion-clips';
import { resolveShared } from './resolve';
import { isFace, isGrip } from './roles';
import { isKeyed, isParamRef, MAX_ANIMATION_DURATION, MAX_KEYS, type AnimationDoc, type AnimEasing, type AnimProp, type ClipKey } from './schema';

const EPS = 1e-6;
const CHECKS = [1e-5, ...Array.from({ length: 15 }, (_, i) => (i + 1) / 16), 1 - 1e-5];

/** 原键、循环接缝和渐变两端把轨道分成平滑段。先尝试保持、直线，再用 1/3、2/3 两点拟合三次曲线。
 * 控制点横坐标固定为 1/3、2/3，纵坐标由两个采样值解出。检查点误差过大就把这段分开。 */
function fit(times: number[], read: (t: number) => number, error: number): ClipKey[] | null {
  const keys: ClipKey[] = [];
  const put = (t: number, value: number, ease?: AnimEasing) => {
    const v = round(value, 6);
    if (!Number.isFinite(v)) return false;
    const last = keys.at(-1);
    const prior = keys.at(-2);
    if (prior && last && prior.v === v && last.v === v && !prior.ease && !last.ease) keys.pop();
    keys.push(ease ? { t, v, ease } : { t, v });
    return keys.length <= MAX_KEYS;
  };
  const segment = (a: number, b: number, start: number, end: number, depth = 0): boolean => {
    const span = b - a;
    if (!Number.isFinite(start) || !Number.isFinite(end)) return false;
    if (span <= EPS * 1.01) return put(a, start);
    const sample = (x: number) => read(a + x * span);
    const probes = CHECKS.map(sample);
    const delta = end - start;
    if (probes.every((v, i) => Math.abs(v - start - delta * CHECKS[i]!) <= error)) return put(a, start);
    if (probes.every((v) => Math.abs(v - start) <= error)) return put(a, start, 'hold');
    if (Math.abs(delta) > error) {
      const f = (sample(1 / 3) - start) / delta - 1 / 27;
      const g = (sample(2 / 3) - start) / delta - 8 / 27;
      const y1 = 3 * f - 1.5 * g;
      const y2 = 3 * g - 1.5 * f;
      const cubic = (x: number) => 3 * (1 - x) * x * ((1 - x) * y1 + x * y2) + x ** 3;
      if (y1 >= -2 && y1 <= 3 && y2 >= -2 && y2 <= 3 && probes.every((v, i) => Math.abs(v - start - delta * cubic(CHECKS[i]!)) <= error)) {
        return put(a, start, [1 / 3, round(y1, 8), 2 / 3, round(y2, 8)]);
      }
    }
    // 起止处的跳变局限在 1 微秒内，其余部分继续拟合。
    const mid = depth < 3 && Math.abs(probes[0]! - start) > Math.abs(delta) * 0.9 + error ? a + EPS
      : depth < 3 && Math.abs(probes.at(-1)! - end) > Math.abs(delta) * 0.9 + error ? b - EPS : (a + b) / 2;
    const middle = read(mid);
    return segment(a, mid, start, middle, depth + 1) && segment(mid, b, middle, end, depth + 1);
  };
  for (let i = 1; i < times.length; i++) {
    const a = times[i - 1]!;
    const b = times[i]!;
    if (!segment(a, b, read(a), read(b))) return null;
  }
  return put(times.at(-1)!, read(times.at(-1)!)) ? keys : null;
}

function tolerance(prop: AnimProp): number {
  if (isFace(prop) || prop === 'stride') return 0.002;
  if (isGrip(prop) && !prop.includes('Rot')) return 0.001;
  return prop === 'x' || prop === 'y' || prop === 'z' ? 0.12 : 0.1;
}

export function bakeMotionClips(doc: AnimationDoc, layerId: string, solve: EaseEval): MotionResult {
  const raw = doc.layers.find((l) => l.id === layerId);
  if (!takesMotions(raw)) return { error: 'layer' };
  if (raw.locked) return { error: 'locked' };
  const view = resolveShared(doc);
  const role = view.layers.find((l) => l.id === layerId);
  if (!role || (role.type !== 'player' && role.type !== 'entity')) return { error: 'layer' };
  const layer = structuredClone(raw);
  const active = layer.motionClips?.filter((o) => !o.off && o.weight > 0) ?? [];
  if (!active.length) return { error: 'empty' };
  const enabled = { ...role, links: undefined };
  const channels = motionChannels(enabled, () => () => 0);
  for (const [p, channel] of channels) {
    if (layer.links?.[p]) return { error: 'linked' };
    const old = layer.props[p];
    if (isParamRef(old) || (isKeyed(old) && old.keys.some((k) => isParamRef(k.v)))) return { error: 'bound' };
    const time = new Set<number>([0]);
    let end = view.duration;
    const boundary = (t: number) => {
      if (t >= 0 && t <= MAX_ANIMATION_DURATION) time.add(t);
    };
    if (isKeyed(old)) for (const k of old.keys) {
      end = Math.max(end, k.t);
      boundary(k.t);
    }
    for (const { o, keys } of channel) {
      const stop = motionClipEnd(o);
      end = Math.max(end, stop);
      boundary(Math.min(o.at + o.fadeIn, stop - o.fadeOut));
      boundary(stop - o.fadeOut);
      boundary(stop);
      for (let i = 0; i <= o.repeat; i++) {
        const at = o.at + (i * o.length) / o.speed;
        if (at > MAX_ANIMATION_DURATION) break;
        boundary(at);
        if (i < o.repeat) for (const key of keys) boundary(o.at + (key.t + i * o.length) / o.speed);
      }
    }
    end = Math.min(MAX_ANIMATION_DURATION, end);
    boundary(end);
    if (isKeyed(old) && old.loop) {
      const loops = loopKeyTimes(old, 0, end, MAX_KEYS * 2);
      if (!loops) return { error: 'tooMany' };
      for (const t of loops) boundary(t);
    }
    const times = [...time].sort((a, b) => a - b).filter((t, i, all) => !i || t - all[i - 1]! > 1e-9);
    const keys = fit(times, (t) => propValue(role, p, t, solve), tolerance(p));
    if (!keys) return { error: 'tooMany' };
    layer.props[p] = keys.every((k) => k.v === keys[0]!.v) ? keys[0]!.v : { keys };
    if (isFace(p) && layer.type === 'player') layer.expression ??= { brows: false };
  }
  const rest = layer.motionClips!.filter((o) => o.off || !o.weight);
  if (rest.length) layer.motionClips = rest;
  else delete layer.motionClips;
  return { doc: { ...doc, layers: doc.layers.map((l) => l.id === layerId ? layer : l) }, id: layerId };
}
