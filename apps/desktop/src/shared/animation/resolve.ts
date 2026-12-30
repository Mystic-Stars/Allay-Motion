// 把文档里绑定到参数的值换成参数的取值（docs/animation-editor.md 3.4）。
// 编辑器里用参数的默认值求值（画曲线、显示当前值、实时预览）；Worker 里 runtime.template.js 的 resolveAnimation
// 用 ctx.params 做同样的事。两份写法不同、规则相同，T-ANIM-11 核对两者的结果一致。
//
// 规则：
// - {"$param": 键} 换成参数的值（模板用户在属性面板里取的值；没有就是参数的默认值）。
// - 整段时长绑定到 duration 参数时，所有时刻按“取值 ÷ 默认值”等比伸缩：关键帧的 t、图层的 from / to、音效的 at、剪辑点。
import { SkinValueSchema, VideoValueSchema } from '@allay/template-sdk';
import type { AnimationDoc, AnimParam, CameraMotion, Layer, ParamRef } from './schema';
import { isParamRef } from './schema';
import { activeCoverDoc } from './cover-versions';

/** 去掉类型里的参数引用：绑定的值换成它的取值之后的形状 */
// 映射类型作用在数组、元组上时保留它们的形状（贝塞尔缓动的四元组仍是四元组）
export type Unref<T> = T extends ParamRef ? never : T extends object ? { [K in keyof T]: Unref<T[K]> } : T;
export type ResolvedDoc = Unref<Omit<AnimationDoc, 'params'>> & { params: AnimationDoc['params'] };
export type ResolvedLayer = ResolvedDoc['layers'][number];

export type ParamValueMap = Readonly<Record<string, unknown>>;

/** 参数的默认值表 */
export function paramDefaults(doc: Pick<AnimationDoc, 'params'>): Record<string, unknown> {
  return Object.fromEntries(doc.params.map((p) => [p.key, p.default]));
}

/** 一个参数的取值：values 里有、类型大致对得上就用它，否则用默认值（类型由 manifest 的校验保证，这里只兜底） */
function valueOf(p: AnimParam, values: ParamValueMap): unknown {
  const v = values[p.key];
  if (p.type === 'video') return VideoValueSchema.safeParse(v).success ? v : p.default;
  if (v === undefined || v === null) return p.default;
  switch (p.type) {
    case 'number':
    case 'duration':
      return typeof v === 'number' && Number.isFinite(v) ? Math.min(p.max, Math.max(p.min, v)) : p.default;
    case 'font':
      return typeof v === 'object' && !Array.isArray(v) && typeof (v as { family?: unknown }).family === 'string' ? v : p.default;
    case 'skin':
      return SkinValueSchema.safeParse(v).success ? v : p.default;
    default:
      return typeof v === 'string' && v !== '' ? v : p.default;
  }
}

export function resolveDoc(doc: AnimationDoc, values: ParamValueMap = {}): ResolvedDoc {
  const params = new Map(doc.params.map((p) => [p.key, p]));
  const sub = (x: unknown): unknown => {
    if (isParamRef(x)) {
      const p = params.get(x.$param);
      return p ? valueOf(p, values) : undefined;
    }
    if (Array.isArray(x)) return x.map(sub);
    if (typeof x === 'object' && x !== null) return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, sub(v)]));
    return x;
  };
  // 保存的其他版本有自己的参数表，不能拿当前版的参数给它们求值。
  const { params: _p, ...rest } = activeCoverDoc(doc);
  const out = sub(rest) as Omit<ResolvedDoc, 'params'>;
  // 时长绑定到参数：所有时刻等比伸缩
  let scale = 1;
  if (isParamRef(doc.duration)) {
    const p = params.get(doc.duration.$param);
    if (p && p.type === 'duration' && p.default > 0) scale = (out.duration as number) / p.default;
  }
  if (scale !== 1) {
    const st = (t: number) => t * scale;
    out.cutTime = out.cutTime === null ? null : st(out.cutTime);
    for (const s of out.sounds) {
      s.at = st(s.at);
      // 音频原文件的入点和速度不随合成长度变化。
      for (const k of ['duration', 'fadeIn', 'fadeOut'] as const) if (s[k] !== undefined) s[k] = st(s[k]);
      if (s.gainKeys) for (const key of s.gainKeys) key.t = st(key.t);
    }
    const stretch = (motion: CameraMotion | undefined) => {
      if (!motion) return;
      for (const key of motion.keys) key.t = st(key.t);
      const d = motion.drift;
      if (d) for (const k of ['from', 'to', 'fadeIn', 'fadeOut'] as const) if (d[k] !== undefined) d[k] = st(d[k]);
    };
    if (out.camera.type === 'perspective') stretch(out.camera.motion);
    for (const l of out.layers) {
      if (l.from !== undefined) l.from = st(l.from);
      if (l.to !== undefined) l.to = st(l.to);
      if ('overlays' in l && l.overlays) for (const o of l.overlays) {
        [o.at, o.length] = [st(o.at), st(o.length)];
        for (const keys of Object.values(o.tracks)) for (const k of keys) k.t = st(k.t);
      }
      if ('motionClips' in l && l.motionClips) for (const o of l.motionClips) {
        for (const p of ['at', 'length', 'fadeIn', 'hold', 'fadeOut'] as const) o[p] = st(o[p]);
        for (const keys of Object.values(o.tracks)) for (const k of keys) k.t = st(k.t);
      }
      if ('shatter' in l && l.shatter) l.shatter.at = st(l.shatter.at);
      if (l.type === 'group') {
        if (l.offset !== undefined) l.offset = st(l.offset);
        if (l.length !== undefined) l.length = st(l.length);
        stretch(l.camera?.motion);
        if (l.shots) {
          for (const c of l.shots.cameras) stretch(c.camera.motion);
          for (const cut of l.shots.cuts) cut.t = st(cut.t);
        }
        if (l.remap) for (const k of l.remap.keys) [k.t, k.v] = [st(k.t), st(k.v)];
      }
      for (const track of Object.values(l.props)) if (track !== undefined && typeof track === 'object') for (const k of track.keys) k.t = st(k.t);
    }
  }
  return { ...out, params: doc.params };
}

const resolvedDocs = new WeakMap<AnimationDoc, ResolvedDoc>();
const resolvedLayers = new WeakMap<Layer, { params: AnimationDoc['params']; layer: ResolvedLayer }>();

/**
 * 界面用的 resolveDoc（参数取默认值）：结果按文档和图层记着，没变的图层返回同一个对象。几处共用，**不能改返回的东西**
 */
export function resolveShared(doc: AnimationDoc): ResolvedDoc {
  const hit = resolvedDocs.get(doc);
  if (hit) return hit;
  // 时长绑定到参数时所有时刻一起伸缩，各层不能分开算
  const known = isParamRef(doc.duration) ? [] : doc.layers.map((l) => { const c = resolvedLayers.get(l); return c?.params === doc.params ? c.layer : undefined; });
  const out = resolveDoc({ ...doc, layers: doc.layers.filter((_, i) => !known[i]) });
  let k = 0;
  out.layers = doc.layers.map((l, i) => {
    const old = known[i];
    if (old) return old;
    const layer = out.layers[k++]!;
    if (!isParamRef(doc.duration)) resolvedLayers.set(l, { params: doc.params, layer });
    return layer;
  });
  resolvedDocs.set(doc, out);
  return out;
}

/**
 * 每个图层自身时间轴相对外层的平移：沿父级累加整组合成的 offset（不含图层自己的）。
 * 图层的关键帧、出入点都按“外层时刻 − 平移”取值。没有平移的图层不进表。
 * 时间重映射不是平移：遇到有 remap 的组就停，组内的时刻从那里重新算起（编辑器在那一层按组内时刻显示）。
 */
export function timeShifts(doc: { layers: readonly { id: string; parent?: string | undefined; type: string; composite?: boolean | undefined; offset?: number | undefined; remap?: unknown }[] }, inside: string | null = null): Map<string, number> {
  const byId = new Map(doc.layers.map((l) => [l.id, l]));
  const out = new Map<string, number>();
  for (const l of doc.layers) {
    let shift = 0;
    for (let p = l.parent ? byId.get(l.parent) : undefined, i = 0; p && i < doc.layers.length; p = p.parent ? byId.get(p.parent) : undefined, i++) {
      if (p.id === inside || (p.type === 'group' && p.composite && p.remap)) break;
      if (p.type === 'group' && p.composite && p.offset) shift += p.offset;
    }
    if (shift) out.set(l.id, shift);
  }
  return out;
}

/** 整段时长（绑定时取参数的默认值） */
export function docDuration(doc: Pick<AnimationDoc, 'duration' | 'params'>): number {
  if (!isParamRef(doc.duration)) return doc.duration;
  const key = doc.duration.$param;
  const p = doc.params.find((x) => x.key === key);
  return p && p.type === 'duration' ? p.default : 1;
}
