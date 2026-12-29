// 三维场景的分镜。切点只决定取哪个机位，机位轨、表演和声音始终使用原来的时刻。
import { cameraCutIndex } from './camera-math';
import { docDuration } from './resolve';
import { MAIN_CAMERA, MAX_KEYS, MAX_SHOT_CAMERAS, type AnimationDoc, type Layer, type Perspective, type ShotBoard } from './schema';

export type ShotScene = Extract<Layer, { type: 'group' }>;
type SceneLens = Pick<ShotScene, 'camera' | 'shots'>;

/** 场景本身的关键帧，不含固定在主时间轴上的切点。按机位 id 对齐，增删机位不会串轨。 */
export function groupTimeTracks(layer: ShotScene): Map<string, { t: number }[]> {
  const tracks = new Map<string, { t: number }[]>();
  if (layer.remap) tracks.set('$remap', layer.remap.keys);
  if (layer.camera?.motion) tracks.set(MAIN_CAMERA, layer.camera.motion.keys);
  if (layer.shots) for (const { id, camera } of layer.shots.cameras) if (camera.motion) tracks.set(id, camera.motion.keys);
  return tracks;
}

export function groupKeys(layer: ShotScene): { t: number }[] {
  return [...groupTimeTracks(layer).values()].flat();
}

/** 切点上的帧属于新镜头。缩短片长时，片尾及以后的切点保留，恢复片长时重新出现。 */
export function shotIndex(board: ShotBoard, time: number, duration: number): number {
  return cameraCutIndex(board.cuts, time, duration);
}

export function cameraIdAt(scene: SceneLens, time: number, duration: number): string {
  return scene.shots ? scene.shots.cuts[shotIndex(scene.shots, time, duration)]!.camera : MAIN_CAMERA;
}

export function shotCamera(scene: SceneLens, id: string): Perspective | undefined {
  return id === MAIN_CAMERA ? scene.camera : scene.shots?.cameras.find((c) => c.id === id)?.camera;
}

export function cameraName(board: ShotBoard, id: string): string {
  return id === MAIN_CAMERA ? board.main : board.cameras.find((c) => c.id === id)?.name ?? id;
}

/** 返回检查器和时间轴可以直接交给更新图层命令的字段。 */
export function cameraPatch(scene: SceneLens, id: string, camera: Perspective): SceneLens {
  if (id === MAIN_CAMERA) return { camera };
  const board = scene.shots;
  return board ? { shots: { ...board, cameras: board.cameras.map((c) => c.id === id ? { ...c, camera } : c) } } : {};
}

/** 新机位尚未切入，预览它时导出仍按原分镜走。 */
export function addShotCamera(scene: SceneLens, camera: Perspective, name: string, main: string): { id: string; board: ShotBoard } | null {
  if (!scene.camera) return null;
  const board = scene.shots ?? { main, cameras: [], cuts: [{ t: 0, camera: MAIN_CAMERA }] };
  if (board.cameras.length >= MAX_SHOT_CAMERAS - 1) return null;
  const used = new Set(board.cameras.map((c) => c.id));
  let n = 2;
  while (used.has(`cam-${n}`)) n++;
  const id = `cam-${n}`;
  return { id, board: { ...board, cameras: [...board.cameras, { id, name, camera }] } };
}

/** 在播放头所在的整帧切换机位，已有切点时只改它的机位。 */
export function canCutToCamera(board: ShotBoard, camera: string, time: number, duration: number, fps: number): boolean {
  if (camera !== MAIN_CAMERA && !board.cameras.some((c) => c.id === camera)) return false;
  const t = Math.round(time * fps) / fps;
  if (!Number.isFinite(t) || time < 0 || t >= duration || time >= duration) return false;
  const current = board.cuts[shotIndex(board, t, duration)]!;
  return current.camera !== camera && (current.t === t || board.cuts.length < MAX_KEYS);
}

export function cutToCamera(board: ShotBoard, camera: string, time: number, duration: number, fps: number): ShotBoard {
  if (!canCutToCamera(board, camera, time, duration, fps)) return board;
  const t = Math.round(time * fps) / fps;
  const i = shotIndex(board, t, duration);
  const current = board.cuts[i]!;
  const replace = current.t === t;
  const cuts = board.cuts.slice();
  cuts.splice(replace ? i : i + 1, replace ? 1 : 0, { t, camera });
  return { ...board, cuts };
}

/** 和运行时直接按帧时刻比较，保留手工输入的细微子帧偏移。 */
function firstFrameAt(time: number, fps: number): number {
  const frame = Math.floor(time * fps);
  return frame / fps >= time ? frame : frame + 1;
}

/** 移动边界，不交换顺序，左右镜头都至少保留一个可用整帧。 */
export function moveShotCut(board: ShotBoard, index: number, time: number, duration: number, fps: number): ShotBoard {
  const current = board.cuts[index];
  if (!current || index < 1 || !Number.isFinite(time) || !(fps > 0 && Number.isFinite(fps)) || current.t >= duration) return board;
  const first = firstFrameAt(board.cuts[index - 1]!.t, fps) + 1;
  const last = firstFrameAt(Math.min(duration, board.cuts[index + 1]?.t ?? duration), fps) - 1;
  if (first > last) return board;
  const t = Math.min(last, Math.max(first, Math.round(time * fps))) / fps;
  if (t === current.t) return board;
  const cuts = board.cuts.slice();
  cuts[index] = { ...current, t };
  return { ...board, cuts };
}

export function dropShotCut(board: ShotBoard, index: number): ShotBoard {
  if (index < 1 || !board.cuts[index]) return board;
  return { ...board, cuts: board.cuts.filter((_, i) => i !== index) };
}

/** 最后一个副机位移除时会一并退出分镜模式，不能丢下尚在使用的切点。 */
export function removeShotCamera(board: ShotBoard, id: string): ShotBoard | undefined {
  if (id === MAIN_CAMERA || !board.cameras.some((c) => c.id === id) || board.cuts.some((cut) => cut.camera === id)) return board;
  if (board.cameras.length === 1) return board.cuts.length === 1 ? undefined : board;
  return { ...board, cameras: board.cameras.filter((c) => c.id !== id) };
}

/** 只给预览用的临时文档。保留原相机和脚本关系，关闭单机位预览只需丢弃它。 */
export function previewCamera(doc: AnimationDoc, scene: string, camera: string): AnimationDoc {
  const group = doc.layers.find((l) => l.id === scene);
  if (group?.type !== 'group' || !group.shots || !shotCamera(group, camera)) return doc;
  const shots = { ...group.shots, cuts: [{ t: 0, camera }] };
  return { ...doc, layers: doc.layers.map((l) => l === group ? { ...group, shots } : l) };
}

/** 多场景按切点并集切成连续区间。区间左闭右开，最后一段还包含整片的末帧。 */
export function exportShotRanges(doc: AnimationDoc): { from: number; to: number; name: string }[] {
  const duration = docDuration(doc);
  const byId = new Map(doc.layers.map((l) => [l.id, l]));
  const scenes: { name: string; board: ShotBoard }[] = [];
  const times = new Set<number>();
  for (const l of doc.layers) {
    if (l.type !== 'group' || !l.shots || l.hidden) continue;
    let parent = byId.get(l.parent ?? '');
    while (parent && !parent.hidden) parent = byId.get(parent.parent ?? '');
    if (parent?.hidden) continue;
    scenes.push({ name: l.name, board: l.shots });
    for (const { t } of l.shots.cuts) if (t < duration) times.add(t);
  }
  const labelled = scenes.slice(0, 3);
  return [...times].sort((a, b) => a - b).map((from, i, all) => {
    const labels = labelled.map(({ board, name }) => {
      const camera = cameraName(board, board.cuts[shotIndex(board, from, duration)]!.camera);
      return scenes.length === 1 ? camera : `${name} · ${camera}`;
    });
    if (scenes.length > labelled.length) labels.push(`…${scenes.length - labelled.length}`);
    return { from, to: all[i + 1] ?? duration, name: labels.join(' + ') };
  });
}
