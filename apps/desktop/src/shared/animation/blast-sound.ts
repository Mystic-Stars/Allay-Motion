// 只在用户点击烘焙时测量爆点。音量、声像直接写入普通音效，立体声录音也有效，不叠加第二次空间衰减。
import { isResourceId } from '@allay/template-sdk';
import { z } from 'zod';
import { basis, type Basis } from './camera-plane';
import { cameraViewAt } from './camera-math';
import { toOuterTime } from './composition-time';
import { round, type EaseEval } from './edit';
import { nextSoundId } from './params';
import { resolveShared } from './resolve';
import { fxTargets, sceneOf } from './scene3d';
import { LAYER_ID_RE, MAX_ANIMATION_DURATION, MAX_AUDIO_TRACKS, MAX_SOUNDS, type AnimationDoc, type AnimSound } from './schema';
import { cameraIdAt, shotCamera } from './shots';
import { cameraDistance, layerPlanes, stageSize } from './stage-geometry';

export const BlastSoundSchema = z.strictObject({
  layer: z.string().regex(LAYER_ID_RE),
  sound: z.string().max(256).refine(isResourceId),
  track: z.int().min(1).max(MAX_AUDIO_TRACKS),
  gain: z.number().min(0).max(2),
  range: z.number().min(1).max(1024),
  unit: z.number().min(1).max(4000),
  /** 省略时用镜头。正交视图没有唯一的观察距离，用舞台中心。 */
  listener: z.string().regex(LAYER_ID_RE).optional(),
  manual: z.strictObject({
    distance: z.number().min(0).max(4096),
    pan: z.number().min(-1).max(1),
    /** 变速合成可能多次经过爆点，允许手工指定主时间轴的时刻。 */
    at: z.number().min(0).max(MAX_ANIMATION_DURATION).optional(),
  }).optional(),
});
export type BlastSound = z.infer<typeof BlastSoundSchema>;
type Issue = 'layer' | 'remap' | 'outside' | 'attachment' | 'full' | 'duplicate' | 'silent';
type Position = Basis['origin'];
type Listener = { origin: Position; right: Position; perspective: boolean };
type Output = { width: number; height: number };

/** 正常合成的偏移可逆，时间重映射需要由用户指定是哪一次。 */
function blastAt(doc: AnimationDoc, id: string): number | Issue {
  const byId = new Map(doc.layers.map((l) => [l.id, l]));
  const source = byId.get(id);
  if (source?.type !== 'fx' || source.kind !== 'explosion' || source.hidden) return 'layer';
  let t = source.from ?? 0;
  for (let p = byId.get(source.parent ?? ''); p; p = byId.get(p.parent ?? '')) {
    if (p.type === 'group' && p.composite) {
      if (p.remap) return 'remap';
      if (t < 0 || t >= (p.length ?? Infinity)) return 'outside';
      t += p.offset ?? 0;
    }
    if (p.hidden || t < (p.from ?? 0) || t >= (p.to ?? Infinity)) return 'outside';
  }
  return t;
}

/** 有角色挂点时，只有渲染器知道该帧关节的姿态。不要把角色原点当作手的位置。 */
function unmeasured(doc: AnimationDoc, id: string, avoid?: string): boolean {
  const byId = new Map(doc.layers.map((l) => [l.id, l]));
  for (let p = byId.get(id); p; p = byId.get(p.parent ?? '')) {
    if (p.id === avoid || p.attach || (p.type === 'group' && p.remap)) return true;
  }
  return false;
}

function measure(doc: AnimationDoc, req: BlastSound, at: number, output: Output, solve: EaseEval): { distance: number; pan: number; perspective: boolean } | Issue {
  const outer = toOuterTime(doc);
  const resolved = resolveShared(outer);
  const index = resolved.layers.findIndex((l) => l.id === req.layer);
  const fx = resolved.layers[index];
  if (fx?.type !== 'fx') return 'layer';
  if (req.listener && !fxTargets(doc, req.layer).some((l) => l.id === req.listener)) return 'layer';
  if (unmeasured(doc, req.layer) || (fx.target && unmeasured(doc, fx.target, req.layer)) || (req.listener && unmeasured(doc, req.listener))) return 'attachment';

  const sceneId = sceneOf(doc, req.layer);
  const scene = outer.layers.find((l) => l.id === sceneId);
  const own = scene?.type === 'group' ? shotCamera(scene, cameraIdAt(scene, at, resolved.duration)) : undefined;
  const lens = own ?? resolved.camera;
  const { planes } = layerPlanes(resolved, at, solve);
  const origin = (id: string) => planes[resolved.layers.findIndex((l) => l.id === id)]?.origin;
  // 有发射目标时与 runtime.template.js 的 birth 一致，取目标的世界变换乘特效自身的局部变换。
  const point = fx.target
    ? layerPlanes({ ...resolved, layers: resolved.layers.map((l) => l === fx ? { ...fx, parent: fx.target } : l) }, at, solve).planes[index]!.origin
    : planes[index]!.origin;
  const { height } = stageSize(output);
  const listener: Listener = {
    origin: { x: 0, y: 0, z: cameraDistance({ camera: lens }, height) ?? 0 },
    right: { x: 1, y: 0, z: 0 },
    perspective: lens.type === 'perspective',
  };
  if (lens.type === 'perspective' && lens.motion) {
    const target = lens.motion.target && origin(lens.motion.target);
    if (lens.motion.target && unmeasured(doc, lens.motion.target)) return 'attachment';
    const view = cameraViewAt({ ...lens, motion: lens.motion }, at, height, target ? target.x : 0, target ? target.y : 0, target ? target.z : 0, {});
    listener.origin = view;
    listener.right = basis(undefined, view, view.pitch, view.yaw, view.roll, 1).right;
  }
  if (req.listener) listener.origin = origin(req.listener)!;
  const x = point.x - listener.origin.x;
  const y = point.y - listener.origin.y;
  const z = point.z - listener.origin.z;
  const d = Math.hypot(x, y, z);
  if (!Number.isFinite(d)) return 'attachment';
  const axis = listener.right;
  const pan = d > 1e-8 ? Math.max(-1, Math.min(1, (x * axis.x + y * axis.y + z * axis.z) / d)) : 0;
  return { distance: d / req.unit, pan, perspective: listener.perspective };
}

/** 从近处的原音量到听距尽头的静音，按格数线性衰减。 */
export function blastGain(distance: number, range: number, gain: number): number {
  return gain * Math.max(0, 1 - distance / range);
}

export function planBlastSound(doc: AnimationDoc, req: BlastSound, output: Output, solve: EaseEval) {
  const local = blastAt(doc, req.layer);
  const at = local === 'remap' && req.manual?.at !== undefined ? req.manual.at : local;
  if (typeof at !== 'number') return { error: at } as const;
  const resolved = resolveShared(doc);
  if (at < 0 || at >= resolved.duration) return { error: 'outside' } as const;
  const pos = req.manual ? { ...req.manual, perspective: false } : measure(doc, req, at, output, solve);
  if (typeof pos === 'string') return { error: pos } as const;
  const gain = round(blastGain(pos.distance, req.range, req.gain), 6);
  const duplicate = resolved.sounds.find((s) => s.sound === req.sound && (s.track ?? 1) === req.track && Math.abs(s.at - at) < 1e-5);
  const issue: Issue | null = duplicate ? 'duplicate' : doc.sounds.length >= MAX_SOUNDS ? 'full' : gain <= 0 ? 'silent' : null;
  const sound = { id: nextSoundId(doc), sound: req.sound, track: req.track, at, gain, pan: round(pos.pan, 6) } satisfies AnimSound;
  return { sound, distance: pos.distance, perspective: pos.perspective, issue } as const;
}
