import { CAMERA_KEY, ScriptMark } from './ScriptMark';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@allay/ui/components/select';
import { Switch } from '@allay/ui/components/switch';
import { Button } from '@allay/ui/components/button';
import { EnumField, ScrubNumberField } from '@allay/ui/editor';
import { ICON } from '@allay/ui/lib/icons';
import { CaretLeft, CaretRight, Diamond } from '@phosphor-icons/react';
import { useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { cameraKeyAt, lensAt, moveCameraKey, setCameraFollow, setCameraTarget, removeCameraKey, setCameraPose } from '../../../shared/animation/camera-edit';
import { cameraPoseAt } from '../../../shared/animation/camera-math';
import { KEY_EPSILON } from '../../../shared/animation/edit';
import { compositionPath, outerForInside } from '../../../shared/animation/composition-time';
import { docDuration, timeShifts } from '../../../shared/animation/resolve';
import { focusTargets } from '../../../shared/animation/scene3d';
import { cloneJson } from '../../../shared/animation/share';
import { CAMERA_CURVES, CameraDriftSchema, isPartLayer, MAX_KEYS, type AnimationDoc, type CameraDrift, type CameraMotion, type Layer, type Perspective } from '../../../shared/animation/schema';
import { trigger } from '../../app/registry';
import { useProjectStore } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { layerTree } from '../../../shared/animation/layers';
import { currentAnimation } from './source';
import { cameraInspector, useAnimationUi } from './uiState';
import { editDuration, editTime, seekEditTime, useEditTime } from './composition';
import { Group, patchLayer, Row } from './InspectorFields';
import { easeEval } from './easeEval';
import { TimeField, useTimeUnits } from './TimeField';
import { cameraPatch } from '../../../shared/animation/shots';
import { useShotSelection } from './shotTools';
import { ShotEditor } from './ShotEditor';

const saveMain = (camera: AnimationDoc['camera']) => trigger('animUpdateDoc', { camera });
const pause = () => useTransportStore.getState().setPlaying(false);

/** 场景自己镜头的关键帧时刻（编辑器看到的）换成主时间轴的时刻：算跟踪目标的位置时用 */
function sceneClock(scene: string): (t: number) => number {
  const { template, output } = useProjectStore.getState();
  const raw = template!.animation!.doc;
  const path = compositionPath(raw, raw.layers.find((l) => l.id === scene)?.parent ?? null);
  const shift = timeShifts(raw, useAnimationUi.getState().inside).get(scene) ?? 0;
  return (t) => outerForInside(path, t - shift, docDuration(raw), output.fps, easeEval, t);
}

/** 三维场景自己的镜头。打开时沿用全片镜头的样子，画面不跳 */
export function SceneCameraFields({ doc, layer }: { doc: AnimationDoc; layer: Extract<Layer, { type: 'group' }> }) {
  const { t } = useTranslation();
  const inside = useAnimationUi((s) => s.inside);
  const { id, camera } = useShotSelection(layer, docDuration(doc));
  const save = (next: Perspective) => {
    const live = currentAnimation()?.doc.layers.find((l) => l.id === layer.id);
    if (live?.type === 'group') patchLayer(layer.id, cameraPatch(live, id, next));
  };
  const start = (): Perspective => {
    if (doc.camera.type !== 'perspective') return { type: 'perspective', fov: 30 };
    // 在子合成里两条时间轴对不上，只带走视角
    return inside ? { type: 'perspective', fov: doc.camera.fov } : cloneJson(doc.camera);
  };
  return (
    <>
      <Row label={t('anim.scene3d.camera')} bind={<ScriptMark target={`${layer.id}.camera`} />}>
        <Switch checked={!!camera} title={t(layer.shots ? 'shotsFlow.keepCamera' : 'anim.scene3d.cameraHint')} disabled={!!layer.shots} aria-label={t('anim.scene3d.camera')} data-testid="anim-scene-camera" onCheckedChange={(on) => { pause(); patchLayer(layer.id, { camera: on ? start() : null }); }} />
      </Row>
      {camera && (
        <div className="border-l border-border pl-2.5" data-testid="anim-scene-camera-fields">
          {!doc.cover && <ShotEditor key={layer.id} doc={doc} scene={layer} />}
          <PerspectiveFields key={id} doc={doc} camera={camera} scene={layer.id} cameraId={id} save={save} />
        </div>
      )}
    </>
  );
}

export function CameraFields({ doc }: { doc: AnimationDoc }) {
  const { t } = useTranslation();
  const camera = doc.camera;
    return (
    <Group id="camera" title={t('anim.props.camera')}>
      <Row label={t('anim.lens.projection')} bind={<ScriptMark target={CAMERA_KEY} />}>
        <EnumField value={camera.type} label={t('anim.lens.projection')} testId="anim-camera-type"
          options={(['ortho', 'perspective'] as const).map((value) => ({ value, label: t(`anim.props.cameras.${value}`) }))}
          onChange={(v) => {
            if (v === camera.type) return;
            pause();
            if (camera.type === 'ortho') saveMain(camera.saved ?? { type: 'perspective', fov: 30 });
            else saveMain({ type: 'ortho', saved: camera });
          }} />
      </Row>
      {camera.type === 'perspective' && <PerspectiveFields doc={doc} camera={camera} scene={null} save={saveMain} />}
    </Group>
  );
}

interface LensProps {
  doc: AnimationDoc;
  camera: Perspective;
  /** 哪个三维场景自己的镜头；null 是全片的 */
  scene: string | null;
  cameraId?: string;
  save(camera: Perspective): void;
}

function PerspectiveFields(props: LensProps) {
  const { camera, scene, save } = props;
  const { t } = useTranslation();
  return (
    <>
        <Row label={t(camera.motion ? 'anim.lens.base' : 'anim.props.fov')}>
          <ScrubNumberField value={camera.fov} min={5} max={120} step={1} unit="°" testId="anim-camera-base"
            label={t(camera.motion ? 'anim.lens.base' : 'anim.props.fov')} commitOnBlur onEditStart={pause} onChange={(fov) => save({ ...camera, fov })} />
        </Row>
        {camera.motion ? <MotionFields {...props} motion={camera.motion} /> : (
          <Button variant="secondary" size="sm" data-testid="anim-camera-start" onClick={() => {
            pause();
            save(setCameraPose(camera, scene ? editTime() : useTransportStore.getState().time));
          }}><Diamond size={ICON.sm} />{t('anim.lens.start')}</Button>
        )}
    </>
  );
}

/** 慢速手持漂移（docs/animation-editor.md 6.20）：开关、幅度、快慢、起止和淡入淡出；强度打在镜头关键帧上 */
function DriftFields({ drift, duration, strength, full, onStart, onStrength, onChange }: {
  drift: CameraDrift | undefined; duration: number; strength: number; full: boolean; onStart(): void; onStrength(v: number): void; onChange(drift: CameraDrift | undefined): void;
}) {
  const { t } = useTranslation();
  const field = (key: string, value: number, min: number, max: number, step: number, set: (v: number) => void, unit?: string) => (
    <Row label={t(`anim.lens.drift.${key}`)}>
      <ScrubNumberField value={value} min={min} max={max} step={step} decimals={3} label={t(`anim.lens.drift.${key}`)} testId={`anim-camera-drift-${key}`}
        disabled={key === 'strength' && full} {...(unit && { unit })} commitOnBlur onEditStart={onStart} onChange={set} />
    </Row>
  );
  const end = Math.max(duration, 0.1);
  return (
    <>
      <Row label={t('anim.lens.drift.title')}>
        <Switch aria-label={t('anim.lens.drift.title')} data-testid="anim-camera-drift" checked={drift !== undefined} onCheckedChange={(on) => onChange(on ? CameraDriftSchema.parse({}) : undefined)} />
      </Row>
      {drift && <>
        {field('amount', drift.amount, 0, 500, 0.5, (amount) => onChange({ ...drift, amount }))}
        {field('angle', drift.angle, 0, 45, 0.05, (angle) => onChange({ ...drift, angle }), '°')}
        {field('speed', drift.speed, 0.05, 2, 0.01, (speed) => onChange({ ...drift, speed }), 'Hz')}
        {field('strength', strength, 0, 1, 0.01, onStrength)}
        {field('from', drift.from ?? 0, 0, Math.max(0, (drift.to ?? end) - 0.01), 0.05, (from) => {
          const { from: _, ...rest } = drift;
          onChange(from > 0 ? { ...rest, from } : rest);
        }, 's')}
        {field('to', drift.to ?? end, (drift.from ?? 0) + 0.01, Math.max(end, drift.to ?? 0), 0.05, (to) => onChange({ ...drift, to }), 's')}
        {field('fadeIn', drift.fadeIn, 0, end, 0.05, (fadeIn) => onChange({ ...drift, fadeIn }), 's')}
        {/* 淡出要有结束的时刻：没设过时就是片尾 */}
        {field('fadeOut', drift.fadeOut, 0, end, 0.05, (fadeOut) => onChange({ ...drift, fadeOut, ...(fadeOut > 0 && drift.to === undefined && { to: end }) }), 's')}
        {field('seed', drift.seed, 0, 2 ** 31 - 1, 1, (seed) => onChange({ ...drift, seed: Math.round(seed) }))}
      </>}
    </>
  );
}

function MotionFields({ doc, camera, motion, scene, cameraId, save }: LensProps & { motion: CameraMotion }) {
  const { t } = useTranslation();
  const mainTime = useTransportStore((s) => s.time);
  const ownTime = useEditTime();
  const time = scene ? ownTime : mainTime;
  const now = () => (scene ? editTime() : useTransportStore.getState().time);
  const seek = (at: number) => {
    pause();
    if (scene) seekEditTime(at);
    else useTransportStore.getState().setTime(at);
  };
  /** 换跟踪目标、开关跟随要知道目标在哪：场景的镜头把它当成这份文档的镜头来算 */
  const lensDoc = (): AnimationDoc => (scene ? { ...useProjectStore.getState().template!.animation!.doc, camera } : doc);
  const clock = scene ? sceneClock(scene) : undefined;
  const fps = useProjectStore((s) => s.output.fps);
  const { format } = useTimeUnits();
  const cameraPath = useAnimationUi((s) => s.cameraPath);
  const at = useRef(time);
  const keyTime = useRef(time);
  const targets = useMemo(() => {
    const own = scene && new Set([...focusTargets(doc, scene).map((l) => l.id), motion.target]);
    const items = layerTree(doc).filter(({ layer }) => layer.type !== 'adjust' && !isPartLayer(layer.type) && (!own || own.has(layer.id)));
    const counts = new Map<string, number>();
    for (const { layer } of items) counts.set(layer.name, (counts.get(layer.name) ?? 0) + 1);
    return items.map(({ layer, depth }) => ({
      id: layer.id,
      depth,
      label: counts.get(layer.name)! > 1 ? `${layer.name} · ${layer.id}` : layer.name,
    }));
  }, [doc, scene, motion.target]);
  const duration = scene ? editDuration(doc) : docDuration(doc);
  const index = cameraKeyAt(motion, time);
  const current = motion.keys[index];
  const pose = current ?? cameraPoseAt(motion, time, {});
  const prev = current ? motion.keys[index - 1] : motion.keys.findLast((k) => k.t < time - KEY_EPSILON);
  const next = motion.keys.find((k) => k.t > (current?.t ?? time + KEY_EPSILON) && k.t <= duration);
  const full = !current && motion.keys.length >= MAX_KEYS;
  const update = (patch: Partial<CameraMotion>) => save({ ...camera, motion: { ...motion, ...patch } });
  return (
    <div ref={cameraInspector} data-testid="anim-camera-motion" data-scene={scene ?? undefined} className="space-y-1">
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="icon" disabled={!prev} aria-label={t('anim.lens.prev')} onClick={() => prev && seek(prev.t)}><CaretLeft size={ICON.sm} /></Button>
        <Button variant="secondary" size="sm" className="h-auto min-h-control min-w-0 flex-1 whitespace-normal" disabled={full} data-testid="anim-camera-key" onClick={() => {
          pause();
          save(current ? removeCameraKey(camera, index) : setCameraPose(camera, time));
        }}><Diamond size={ICON.sm} weight={current ? 'fill' : 'regular'} />{t(current ? motion.keys.length === 1 ? 'anim.lens.stop' : 'anim.lens.remove' : 'anim.lens.add')}</Button>
        <Button variant="ghost" size="icon" disabled={!next} aria-label={t('anim.lens.next')} onClick={() => next && seek(next.t)}><CaretRight size={ICON.sm} /></Button>
      </div>
      <p className="text-xs text-fg-subtle">{t(full ? 'anim.lens.full' : scene ? 'anim.lens.hintScene' : 'anim.lens.hint', { time: format(time) })}</p>
      {current && motion.keys.length === 1 && <p className="text-xs text-fg-subtle">{t('anim.lens.stopHint')}</p>}
      {current && <Row label={t('anim.props.keyTime')}>
        <TimeField value={current.t} step={1 / fps} decimals={4} label={t('anim.lens.keyTime')} testId="anim-camera-time"
          onEditStart={() => { keyTime.current = current.t; }}
          onChange={(v) => {
            const live = currentAnimation()?.doc;
            const lens = live && lensAt(live, scene, cameraId);
            if (!live || !lens?.motion) return;
            const i = lens.motion.keys.findIndex((key) => key.t === keyTime.current);
            if (i < 0) return;
            const changed = moveCameraKey(lens, i, v, scene ? editDuration(live) : docDuration(live), fps);
            if (changed === lens) return;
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
            testId={`anim-camera-${name}`} commitOnBlur onEditStart={() => { pause(); at.current = now(); }}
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
        <Select value={motion.target ?? '_'} onValueChange={(v) => save(setCameraTarget(lensDoc(), v === '_' ? undefined : String(v), easeEval, clock) ?? camera)}>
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
            save(setCameraFollow(lensDoc(), on, easeEval, clock) ?? camera);
          }} />
        </Row>
        <Row label={t('anim.lens.aim')}>
          <ScrubNumberField value={pose.aim ?? 1} min={0} max={1} step={0.01} label={t('anim.lens.aim')} disabled={full} testId="anim-camera-aim"
            commitOnBlur onEditStart={() => { pause(); at.current = now(); }} onChange={(aim) => save(setCameraPose(camera, at.current, { aim }))} />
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
      <DriftFields drift={motion.drift} duration={duration} strength={pose.drift ?? 1} full={full} onStart={() => { pause(); at.current = now(); }}
        onStrength={(drift) => save(setCameraPose(camera, at.current, { drift }))} onChange={(drift) => {
          pause();
          const { drift: _, ...rest } = motion;
          // 关掉时键上的强度一起去掉，免得再打开时还留着看不见的旧值
          save({ ...camera, motion: drift ? { ...rest, drift } : { ...rest, keys: rest.keys.map(({ drift: _old, ...key }) => key) } });
        }} />
      {!scene && <Row label={t('anim.lens.path')}>
        <Switch aria-label={t('anim.lens.showPath')} data-testid="anim-camera-show-path" checked={cameraPath} onCheckedChange={(on) => useAnimationUi.setState({ cameraPath: on })} />
      </Row>}
    </div>
  );
}
