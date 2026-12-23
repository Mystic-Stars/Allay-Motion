import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@allay/ui/components/select';
import { Switch } from '@allay/ui/components/switch';
import { Button } from '@allay/ui/components/button';
import { EnumField, ScrubNumberField } from '@allay/ui/editor';
import { ICON } from '@allay/ui/lib/icons';
import { CaretLeft, CaretRight, Diamond } from '@phosphor-icons/react';
import { useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { cameraKeyAt, moveCameraKey, setCameraFollow, setCameraTarget, removeCameraKey, setCameraPose } from '../../../shared/animation/camera-edit';
import { cameraPoseAt } from '../../../shared/animation/camera-math';
import { KEY_EPSILON } from '../../../shared/animation/edit';
import { docDuration } from '../../../shared/animation/resolve';
import { CAMERA_CURVES, MAX_KEYS, type AnimationDoc, type CameraMotion, type Perspective } from '../../../shared/animation/schema';
import { trigger } from '../../app/registry';
import { useProjectStore } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { layerTree } from '../../../shared/animation/layers';
import { currentAnimation } from './source';
import { cameraInspector, useAnimationUi } from './uiState';
import { Group, Row } from './InspectorFields';
import { easeEval } from './easeEval';
import { TimeField, useTimeUnits } from './TimeField';

const save = (camera: AnimationDoc['camera']) => trigger('animUpdateDoc', { camera });
const pause = () => useTransportStore.getState().setPlaying(false);
const seek = (t: number) => {
  pause();
  useTransportStore.getState().setTime(t);
};

export function CameraFields({ doc }: { doc: AnimationDoc }) {
  const { t } = useTranslation();
  const camera = doc.camera;
  return (
    <Group id="camera" title={t('anim.props.camera')}>
      <Row label={t('anim.lens.projection')}>
        <EnumField value={camera.type} label={t('anim.lens.projection')} testId="anim-camera-type"
          options={(['ortho', 'perspective'] as const).map((value) => ({ value, label: t(`anim.props.cameras.${value}`) }))}
          onChange={(v) => {
            if (v === camera.type) return;
            pause();
            if (camera.type === 'ortho') save(camera.saved ?? { type: 'perspective', fov: 30 });
            else save({ type: 'ortho', saved: camera });
          }} />
      </Row>
      {camera.type === 'perspective' && <>
        <Row label={t(camera.motion ? 'anim.lens.base' : 'anim.props.fov')}>
          <ScrubNumberField value={camera.fov} min={5} max={120} step={1} unit="°" testId="anim-camera-base"
            label={t(camera.motion ? 'anim.lens.base' : 'anim.props.fov')} commitOnBlur onEditStart={pause} onChange={(fov) => save({ ...camera, fov })} />
        </Row>
        {camera.motion ? <MotionFields doc={doc} camera={camera} motion={camera.motion} /> : (
          <Button variant="secondary" size="sm" data-testid="anim-camera-start" onClick={() => {
            pause();
            save(setCameraPose(camera, useTransportStore.getState().time));
          }}><Diamond size={ICON.sm} />{t('anim.lens.start')}</Button>
        )}
      </>}
    </Group>
  );
}

function MotionFields({ doc, camera, motion }: { doc: AnimationDoc; camera: Perspective; motion: CameraMotion }) {
  const { t } = useTranslation();
  const time = useTransportStore((s) => s.time);
  const fps = useProjectStore((s) => s.output.fps);
  const { format } = useTimeUnits();
  const cameraPath = useAnimationUi((s) => s.cameraPath);
  const at = useRef(time);
  const keyTime = useRef(time);
  const targets = useMemo(() => {
    const items = layerTree(doc).filter(({ layer }) => layer.type !== 'adjust' && layer.type !== 'bone');
    const counts = new Map<string, number>();
    for (const { layer } of items) counts.set(layer.name, (counts.get(layer.name) ?? 0) + 1);
    return items.map(({ layer, depth }) => ({
      id: layer.id,
      depth,
      label: counts.get(layer.name)! > 1 ? `${layer.name} · ${layer.id}` : layer.name,
    }));
  }, [doc]);
  const duration = docDuration(doc);
  const index = cameraKeyAt(motion, time);
  const current = motion.keys[index];
  const pose = current ?? cameraPoseAt(motion, time, {});
  const prev = current ? motion.keys[index - 1] : motion.keys.findLast((k) => k.t < time - KEY_EPSILON);
  const next = motion.keys.find((k) => k.t > (current?.t ?? time + KEY_EPSILON) && k.t <= duration);
  const full = !current && motion.keys.length >= MAX_KEYS;
  const update = (patch: Partial<CameraMotion>) => save({ ...camera, motion: { ...motion, ...patch } });
  return (
    <div ref={cameraInspector} data-testid="anim-camera-motion" className="space-y-1">
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="icon" disabled={!prev} aria-label={t('anim.lens.prev')} onClick={() => prev && seek(prev.t)}><CaretLeft size={ICON.sm} /></Button>
        <Button variant="secondary" size="sm" className="h-auto min-h-control min-w-0 flex-1 whitespace-normal" disabled={full} data-testid="anim-camera-key" onClick={() => {
          pause();
          save(current ? removeCameraKey(camera, index) : setCameraPose(camera, time));
        }}><Diamond size={ICON.sm} weight={current ? 'fill' : 'regular'} />{t(current ? motion.keys.length === 1 ? 'anim.lens.stop' : 'anim.lens.remove' : 'anim.lens.add')}</Button>
        <Button variant="ghost" size="icon" disabled={!next} aria-label={t('anim.lens.next')} onClick={() => next && seek(next.t)}><CaretRight size={ICON.sm} /></Button>
      </div>
      <p className="text-xs text-fg-subtle">{t(full ? 'anim.lens.full' : 'anim.lens.hint', { time: format(time) })}</p>
      {current && motion.keys.length === 1 && <p className="text-xs text-fg-subtle">{t('anim.lens.stopHint')}</p>}
      {current && <Row label={t('anim.props.keyTime')}>
        <TimeField value={current.t} step={1 / fps} decimals={4} label={t('anim.lens.keyTime')} testId="anim-camera-time"
          onEditStart={() => { keyTime.current = current.t; }}
          onChange={(v) => {
            const live = currentAnimation()?.doc;
            if (!live || live.camera.type !== 'perspective' || !live.camera.motion) return;
            const i = live.camera.motion.keys.findIndex((key) => key.t === keyTime.current);
            if (i < 0) return;
            const changed = moveCameraKey(live.camera, i, v, docDuration(live), fps);
            if (changed === live.camera) return;
            // 数值框连续拖动时，下次提交要跟随刚移动的同一个键。
            keyTime.current = changed.motion!.keys[i]!.t;
            save(changed);
            seek(keyTime.current);
          }} />
      </Row>}
      {(['x', 'y', 'z', 'pitch', 'yaw', 'roll', 'orbit', 'fov'] as const).map((name) => {
        const position = name === 'x' || name === 'y' || name === 'z';
        const label = position ? t(`anim.propNames.${name}`) : name === 'fov' ? t('anim.props.fov') : t(`anim.lens.${name}`);
        const limit = position ? 100000 : 3600;
        return <Row key={name} label={label}>
          <ScrubNumberField value={pose[name]} label={label} step={position ? 1 : 0.5} decimals={3} disabled={full}
            testId={`anim-camera-${name}`} commitOnBlur onEditStart={() => { pause(); at.current = useTransportStore.getState().time; }}
            {...(!position && { unit: '°' })} onChange={(value) => {
              const v = name === 'fov' ? Math.max(5, Math.min(120, value)) : Math.max(-limit, Math.min(limit, value));
              save(setCameraPose(camera, at.current, { [name]: v }));
            }} />
        </Row>;
      })}
      <Row label={t('anim.lens.curve')}>
        <EnumField label={t('anim.lens.curve')} value={motion.curve} testId="anim-camera-curve"
          options={CAMERA_CURVES.map((value) => ({ value, label: t(`anim.lens.${value}`) }))} onChange={(v) => update({ curve: v as CameraMotion['curve'] })} />
      </Row>
      <Row label={t('anim.lens.target')}>
        <Select value={motion.target ?? '_'} onValueChange={(v) => save(setCameraTarget(doc, v === '_' ? undefined : String(v), easeEval) ?? camera)}>
          <SelectTrigger className="w-full" aria-label={t('anim.lens.target')} data-testid="anim-camera-target">
            <SelectValue>{(v: unknown) => targets.find((item) => item.id === v)?.label ?? t('anim.lens.none')}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="_">{t('anim.lens.none')}</SelectItem>
            {targets.map(({ id, depth, label }) => (
              <SelectItem key={id} value={id}>
                <span style={{ paddingLeft: Math.min(depth, 8) * 12 }}>{label}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Row>
      {motion.target && <>
        <Row label={t('anim.lens.follow')}>
          <Switch aria-label={t('anim.lens.follow')} data-testid="anim-camera-follow" checked={motion.follow === true} onCheckedChange={(on) => {
            pause();
            save(setCameraFollow(doc, on, easeEval) ?? camera);
          }} />
        </Row>
        <Row label={t('anim.lens.aim')}>
          <ScrubNumberField value={pose.aim ?? 1} min={0} max={1} step={0.01} label={t('anim.lens.aim')} disabled={full} testId="anim-camera-aim"
            commitOnBlur onEditStart={() => { pause(); at.current = useTransportStore.getState().time; }} onChange={(aim) => save(setCameraPose(camera, at.current, { aim }))} />
        </Row>
        {(['x', 'y', 'z'] as const).map((axis) => <Row key={axis} label={t('anim.lens.targetOffset', { axis: axis.toUpperCase() })}>
          <ScrubNumberField value={motion.targetOffset?.[axis] ?? 0} min={-100000} max={100000} step={1} label={t('anim.lens.targetOffset', { axis: axis.toUpperCase() })} testId={`anim-camera-target-${axis}`}
            commitOnBlur onEditStart={pause} onChange={(v) => update({ targetOffset: { x: 0, y: 0, z: 0, ...motion.targetOffset, [axis]: v } })} />
        </Row>)}
      </>}
      <Row label={t('anim.lens.shake')}>
        <ScrubNumberField value={motion.shake} min={0} max={200} step={0.5} label={t('anim.lens.shake')} testId="anim-camera-shake"
          commitOnBlur onEditStart={pause} onChange={(shake) => update({ shake })} />
      </Row>
      <Row label={t('anim.lens.path')}>
        <Switch aria-label={t('anim.lens.showPath')} data-testid="anim-camera-show-path" checked={cameraPath} onCheckedChange={(on) => useAnimationUi.setState({ cameraPath: on })} />
      </Row>
    </div>
  );
}
