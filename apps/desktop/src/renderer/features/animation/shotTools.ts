import { cameraIdAt, shotCamera, type ShotScene } from '../../../shared/animation/shots';
import type { ShotBoard } from '../../../shared/animation/schema';
import { withOrigin } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { currentAnimation, replaceDoc } from './source';
import { setView, useStage } from './stageTools';

/** 面板与相机轨编辑同一个机位。单机位预览时固定，否则跟着播放头切换。 */
export function useShotSelection(scene: ShotScene, duration: number) {
  const preview = useStage((s) => s.view?.side === null && s.view.scene === scene.id ? s.view.camera : null);
  const active = useTransportStore((s) => cameraIdAt(scene, s.time, duration));
  const id = preview && scene.shots && shotCamera(scene, preview) ? preview : active;
  return { id, active, preview, camera: shotCamera(scene, id) };
}

/** 用最新文档提交，避免连续拖动、失焦及其它面板修改时覆盖非分镜字段。 */
export function editShots(id: string, edit: (board: ShotBoard | undefined, scene: ShotScene) => ShotBoard | undefined): boolean {
  const doc = currentAnimation()?.doc;
  const scene = doc?.layers.find((l) => l.id === id);
  if (!doc || scene?.type !== 'group' || !scene.scene3d || !scene.camera || scene.locked) return false;
  const board = edit(scene.shots, scene);
  if (board === scene.shots) return false;
  const next: ShotScene = { ...scene };
  if (board) next.shots = board;
  else delete next.shots;
  return withOrigin({ labelKey: 'shotsFlow.history', source: 'ui' }, () =>
    replaceDoc({ ...doc, layers: doc.layers.map((l) => l === scene ? next : l) }));
}

export function seekShot(time: number): void {
  const tr = useTransportStore.getState();
  tr.setPlaying(false);
  setView(null);
  tr.setTime(time);
}
