// 镜头切点属于主时间轴，图层出入点属于所在合成。交集采用和预检相同的左闭右开可见窗口。
import { layerWindows, type AnimationDoc, type Layer } from '../../../shared/animation/schema';
import { docDuration } from '../../../shared/animation/resolve';
import { cameraName } from '../../../shared/animation/shots';
import type { ProjectMediaUse } from '../../../shared/project-media';

export interface MediaShot {
  at: number;
  until: number;
  scene: string;
  camera: string;
  index: number;
  approximate: boolean;
}

type Group = Extract<Layer, { type: 'group' }>;
type Span = readonly [number, number];
function overlap(a: Span, b: Span): Span | null {
  const left = Math.max(a[0], b[0]);
  const right = Math.min(a[1], b[1]);
  return left < right ? [left, right] : null;
}

/** 只在展开素材时计算。二维叠加层跨场景，三维图层只列所在场景。重映射、复制等不确定情形保守标记。 */
export function mediaShots(doc: AnimationDoc, uses: readonly ProjectMediaUse[]): MediaShot[][] {
  const duration = docDuration(doc);
  const visible = layerWindows(doc.layers);
  const layers = new Map(doc.layers.map((l) => [l.id, l]));
  const scenes = doc.layers.filter((l): l is Group => l.type === 'group' && !!l.shots && !l.hidden);
  const frames = new Map<string, MediaShot[]>();
  const sceneCuts = (scene: Group): MediaShot[] => {
    const known = frames.get(scene.id);
    if (known) return known;
    const board = scene.shots!;
    const windows = visible(scene.id);
    const shots = board.cuts.flatMap((cut, i) => {
      const range: Span = [cut.t, Math.min(duration, board.cuts[i + 1]?.t ?? duration)];
      return windows.flatMap((w) => {
        const part = overlap(range, w);
        return part ? [{ at: part[0], until: part[1], scene: scene.name, camera: cameraName(board, cut.camera), index: i + 1, approximate: false }] : [];
      });
    });
    frames.set(scene.id, shots);
    return shots;
  };
  return uses.map((use) => {
    if (use.coverVersion || doc.cover || !scenes.length) return [];
    const layer = use.layerId && layers.get(use.layerId);
    const audio = use.soundId && doc.sounds.find((s, i) => (s.id ?? 'sound-' + (i + 1)) === use.soundId);
    if (!layer && !audio) return [];
    const ranges: Span[] = layer ? visible(layer.id) : audio ? [[audio.at, audio.at + (audio.duration ?? 1e-6)]] : [];
    let owner: Group | undefined;
    let uncertain = !!layer && (!!layer.repeat || (layer.type === 'text' && !!layer.chars));
    for (let parent = layer && layer.parent; parent;) {
      const l = layers.get(parent);
      if (l?.type === 'group') {
        if (l.remap) uncertain = true;
        if (l.scene3d && !owner) owner = l;
      }
      parent = l?.parent;
    }
    const candidates = owner ? (owner.shots ? [owner] : []) : scenes;
    const found: MediaShot[] = [];
    for (const scene of candidates) {
      for (const shot of sceneCuts(scene)) {
        for (const range of ranges) {
          const part = overlap(range, [shot.at, shot.until]);
          if (!part) continue;
          found.push({ ...shot, at: part[0], until: part[1], approximate: uncertain });
          break;
        }
      }
    }
    return found.sort((a, b) => a.at - b.at);
  });
}
