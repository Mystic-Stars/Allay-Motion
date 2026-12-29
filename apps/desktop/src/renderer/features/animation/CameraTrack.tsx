import { Button } from '@allay/ui/components/button';
import { ICON } from '@allay/ui/lib/icons';
import { VideoCamera } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import { cameraKeyAt, lensAt, moveCameraKey, removeCameraKey } from '../../../shared/animation/camera-edit';
import { SNAP_PX, snapTime } from '../../../shared/animation/edit';
import { MAIN_CAMERA, type CameraMotion, type Perspective } from '../../../shared/animation/schema';
import { cameraIdAt, cameraPatch } from '../../../shared/animation/shots';
import { docDuration } from '../../../shared/animation/resolve';
import { soloCamera } from './stageTools';
import { beginGesture, endGesture } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { trackPointer } from './pointer';
import { editTime, seekEditTime, useEditTime } from './composition';
import { currentAnimation, replaceDoc } from './source';
import { useTimeUnits } from './TimeField';
import { useEffect, useRef } from 'react';
import { Diamond } from './Diamond';
import { cameraInspector, useAnimationUi } from './uiState';

interface Props {
  /** 哪个三维场景自己的镜头；没有时是全片的 */
  scene?: { id: string; name: string } | undefined;
  cameraId?: string;
  camera: Perspective;
  motion: CameraMotion;
  nameWidth: number;
  duration: number;
  fps: number;
  fx(time: number): number;
  span: number;
  targets: number[];
}

export function CameraTrack({ scene, cameraId = MAIN_CAMERA, camera, motion, nameWidth, duration, fps, fx, span, targets }: Props) {
  const { t } = useTranslation();
  const { format } = useTimeUnits();
  const time = useEditTime();
  const active = cameraKeyAt(motion, time);
  const scroll = useRef<number | null>(null);
  useEffect(() => () => {
    if (scroll.current !== null) cancelAnimationFrame(scroll.current);
  }, []);
  const select = (at: number) => {
    useTransportStore.getState().setPlaying(false);
    useAnimationUi.getState().selectLayers(scene ? [scene.id] : []);
    if (scene) {
      seekEditTime(at);
      const doc = currentAnimation()?.doc;
      const layer = doc?.layers.find((l) => l.id === scene.id);
      if (doc && layer?.type === 'group' && layer.shots && cameraIdAt(layer, useTransportStore.getState().time, docDuration(doc)) !== cameraId) soloCamera(layer.id, cameraId);
    } else useTransportStore.getState().setTime(at);
    if (scroll.current !== null) cancelAnimationFrame(scroll.current);
    scroll.current = requestAnimationFrame(() => {
      scroll.current = null;
      cameraInspector.current?.scrollIntoView({ block: 'nearest' });
    });
  };
  const write = (next: Perspective) => {
    const doc = currentAnimation()?.doc;
    if (!doc) return false;
    if (!scene) return replaceDoc({ ...doc, camera: next });
    const group = doc.layers.find((l) => l.id === scene.id);
    if (group?.type !== 'group' || group.locked) return false;
    return replaceDoc({ ...doc, layers: doc.layers.map((l) => l === group ? { ...group, ...cameraPatch(group, cameraId, next) } : l) });
  };
  return (
    <div className="flex h-6 items-center" data-testid="anim-camera-track" data-scene={scene?.id} data-camera={cameraId}>
      <Button size="sm" variant="ghost" className="justify-start" style={{ width: nameWidth }} onClick={() => select(time)}>
        <VideoCamera size={ICON.sm} /><span className="truncate" title={scene?.name}>{scene ? t('anim.lens.sceneTrack', { name: scene.name }) : t('anim.props.camera')}</span>
      </Button>
      <div className="relative h-full flex-1">
        <span className="absolute top-1/2 h-px w-full bg-divider" />
        {motion.keys.map((key, i) => {
          // 按键中心筛选，首尾两枚菱形及其点击区域都保留完整。
          const x = fx(key.t);
          if (x < 0 || x > 1) return null;
          return (
            <Diamond key={i} x={x} current={i === active} testId="anim-camera-point"
              label={t('anim.lens.point', { time: format(key.t) })}
              onClick={(e) => { if (!e.detail) select(key.t); }}
              onKeyDown={(e) => {
                if (e.key === 'Delete' || e.key === 'Backspace') {
                  e.preventDefault();
                  e.stopPropagation();
                  if (write(removeCameraKey(camera, i))) select(key.t);
                } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                  e.preventDefault();
                  e.stopPropagation();
                  const right = e.key === 'ArrowRight';
                  const frame = right ? Math.floor(key.t * fps + 1e-9) : Math.ceil(key.t * fps - 1e-9);
                  const delta = (right ? 1 : -1) * (e.shiftKey ? 10 : 1);
                  const next = moveCameraKey(camera, i, (frame + delta) / fps, duration, fps);
                  if (next !== camera && write(next)) select(next.motion!.keys[i]!.t);
                }
              }}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.stopPropagation();
                if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
                useTransportStore.getState().setPlaying(false);
                const live = currentAnimation()?.doc;
                const base = live && lensAt(live, scene?.id ?? null, cameraId);
                if (!base?.motion) return;
                const index = cameraKeyAt(base.motion, key.t);
                if (index < 0) return;
                const width = e.currentTarget.parentElement!.getBoundingClientRect().width;
                let dragging = false;
                let at = key.t;
                trackPointer(e, {
                  move(ev) {
                    const dx = ev.clientX - e.clientX;
                    if (!dragging && Math.abs(dx) < 3) return;
                    if (!dragging) beginGesture();
                    dragging = true;
                    const raw = key.t + dx * span / width;
                    const points = useAnimationUi.getState().snap && !ev.altKey ? [editTime(), ...targets] : [];
                    const snapped = snapTime(raw, points, SNAP_PX * span / width);
                    const to = points.includes(snapped) ? snapped : Math.round(raw * fps) / fps;
                    const next = moveCameraKey(base, index, to, duration, fps);
                    const value = next.motion!.keys[index]!.t;
                    if (value !== at && write(next)) at = value;
                  },
                  up(ev) {
                    if (dragging) endGesture();
                    if (ev.type === 'pointerup') select(at);
                  },
                });
              }} />
          );
        })}
      </div>
    </div>
  );
}
