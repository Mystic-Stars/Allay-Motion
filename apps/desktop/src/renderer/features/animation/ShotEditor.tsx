import { Button } from '@allay/ui/components/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@allay/ui/components/select';
import { Input } from '@allay/ui/components/misc';
import { EnumField } from '@allay/ui/editor';
import { ICON } from '@allay/ui/lib/icons';
import { CaretDown, CaretRight, FilmSlate, MonitorPlay, Plus, Scissors, Trash } from '@phosphor-icons/react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { docDuration, resolveShared, timeShifts } from '../../../shared/animation/resolve';
import { focusTargets } from '../../../shared/animation/scene3d';
import { MAIN_CAMERA, MAX_KEYS, MAX_SHOT_CAMERAS, type AnimationDoc, type Perspective } from '../../../shared/animation/schema';
import { addShotCamera, cameraName, canCutToCamera, cutToCamera, dropShotCut, removeShotCamera, shotIndex, type ShotScene } from '../../../shared/animation/shots';
import { viewPose } from '../../../shared/animation/view-from';
import { usePreviewStore } from '../../stores/previewStore';
import { useProjectStore } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { editTime } from './composition';
import { easeEval } from './easeEval';
import { Row } from './InspectorFields';
import { ShotCards } from './ShotCards';
import { editShots, seekShot, useShotSelection } from './shotTools';
import { toggleMonitor, useShotMonitor } from './shotMonitorState';
import { setView, soloCamera } from './stageTools';
import { useAnimationUi } from './uiState';

const FRAMING = {
  wide: { yaw: 24, pitch: 14, zoom: 0.85 },
  close: { yaw: 0, pitch: 0, zoom: 1.35 },
  reverse: { yaw: 154, pitch: 6, zoom: 1 },
  overhead: { yaw: 0, pitch: 80, zoom: 0.95 },
  low: { yaw: -26, pitch: -18, zoom: 1 },
};
type Framing = keyof typeof FRAMING;
const pause = () => useTransportStore.getState().setPlaying(false);

/** 在当前画幅内框住场景或目标。新机位只写一个键，以后可以继续运镜。 */
function framedCamera(scene: ShotScene, preset: Framing, target: string): Perspective | undefined {
  const { template, output } = useProjectStore.getState();
  const raw = template?.animation?.doc;
  if (!raw) return undefined;
  const { yaw, pitch, zoom } = FRAMING[preset];
  const pose = viewPose(raw, resolveShared(raw), scene.id, { from: { yaw, pitch }, zoom, target }, [useTransportStore.getState().time], output, easeEval, usePreviewStore.getState().contentBounds);
  const shift = timeShifts(raw, useAnimationUi.getState().inside).get(scene.id) ?? 0;
  const t = Math.max(editTime(), shift);
  return { type: 'perspective', fov: pose.fov, motion: { keys: [{ ...pose, t }], curve: 'linear', shake: 0 } };
}

/** 相机面板只显示当前机位的参数，新增机位、预览和正式切入分开。 */
export function ShotEditor({ doc, scene }: { doc: AnimationDoc; scene: ShotScene }) {
  const { t } = useTranslation();
  const [opened, setOpened] = useState(!!scene.shots);
  const [preset, setPreset] = useState<Framing | 'copy'>('copy');
  const [target, setTarget] = useState(scene.id);
  const duration = docDuration(doc);
  const { camera, id, active, preview } = useShotSelection(scene, duration);
  const comparing = useShotMonitor((s) => s.target?.scene === scene.id);
  const board = scene.shots;
  const fps = useProjectStore((s) => s.output.fps);
  const index = useTransportStore((s) => board ? shotIndex(board, s.time, duration) : 0);
  const canCut = useTransportStore((s) => !!board && canCutToCamera(board, id, s.time, duration, fps));
  const targets = useMemo(() => opened && preset !== 'copy' ? focusTargets(doc, scene.id).filter((l) => l.type !== 'null' && l.type !== 'fx') : [], [doc, opened, preset, scene.id]);
  const subject = targets.some((l) => l.id === target) ? target : scene.id;
  const full = board && board.cameras.length >= MAX_SHOT_CAMERAS - 1;
  const add = () => {
    pause();
    const next = preset === 'copy' ? camera : framedCamera(scene, preset, subject);
    if (!next) return;
    const names = new Set([board?.main, ...(board?.cameras.map((c) => c.name) ?? [])]);
    let n = 2;
    while (n <= MAX_SHOT_CAMERAS && names.has(t('shotsFlow.number', { n }))) n++;
    let added: string | undefined;
    if (editShots(scene.id, (b, live) => {
      const addition = addShotCamera(live, next, t('shotsFlow.number', { n }), t('shotsFlow.number', { n: 1 }));
      added = addition?.id;
      return addition?.board ?? b;
    }) && added) soloCamera(scene.id, added);
  };
  const cut = () => {
    pause();
    const time = useTransportStore.getState().time;
    if (editShots(scene.id, (b) => b && cutToCamera(b, id, time, duration, fps))) seekShot(Math.round(time * fps) / fps);
  };
  const used = board && (board.cuts.some((c) => c.camera === id) || (board.cameras.length === 1 && board.cuts.length > 1));
  return (
    <div className="mb-2 space-y-1.5" data-row="" data-testid="anim-shot-editor">
      <Button size="sm" variant="ghost" className="w-full justify-start" aria-expanded={opened} onClick={() => setOpened(!opened)} data-testid="anim-shot-toggle">
        {opened ? <CaretDown size={ICON.xs} /> : <CaretRight size={ICON.xs} />}<FilmSlate size={ICON.sm} />
        <span className="min-w-0 truncate">{t('shotsFlow.title')}{board && ` · ${cameraName(board, id)}`}</span>
      </Button>
      {opened && <>
        {board && <>
          <ShotCards board={board} duration={duration} />
          <Button className="h-auto min-h-control w-full whitespace-normal" size="sm" variant="secondary" aria-pressed={comparing} title={t('shotsFlow.monitor.hint')} data-testid="anim-shot-monitor"
            onClick={() => toggleMonitor(scene.id, preview)}>
            <MonitorPlay size={ICON.sm} />{t(comparing ? 'shotsFlow.monitor.close' : 'shotsFlow.monitor.open')}
          </Button>
          <Row label={t('shotsFlow.shot', { n: index + 1 })}>
            <div className="flex items-center gap-1">
              <span className="min-w-0 flex-1 truncate" title={cameraName(board, active)}>{cameraName(board, active)}</span>
              <Button size="icon-xs" variant="ghost" disabled={index === 0} title={t('shotsFlow.drop')} aria-label={t('shotsFlow.drop')} data-testid="anim-shot-drop" onClick={() => {
                pause();
                if (editShots(scene.id, (b) => b && dropShotCut(b, index))) setView(null);
              }}><Trash size={ICON.xs} /></Button>
            </div>
          </Row>
          <Row label={t('shotsFlow.preview')}>
            <Select value={preview ?? '_'} onValueChange={(v) => {
              if (typeof v !== 'string') return;
              pause();
              if (v === '_') setView(null);
              else soloCamera(scene.id, v);
            }}>
              <SelectTrigger className="w-full" data-testid="anim-shot-preview" aria-label={t('shotsFlow.preview')}>
                <SelectValue>{preview ? cameraName(board, preview) : t('shotsFlow.follow')}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="_">{t('shotsFlow.follow')}</SelectItem>
                <SelectItem value={MAIN_CAMERA}>{board.main}</SelectItem>
                {board.cameras.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </Row>
          <Row label={t('shotsFlow.name')}>
            <div className="flex items-center gap-1">
              <Input key={`${id}/${cameraName(board, id)}`} defaultValue={cameraName(board, id)} aria-label={t('shotsFlow.name')} maxLength={60} data-testid="anim-shot-name"
                onFocus={pause} onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === 'Escape') e.currentTarget.value = cameraName(board, id);
                  if (e.key === 'Escape' || e.key === 'Enter') e.currentTarget.blur();
                }}
                onBlur={(e) => {
                  const name = e.currentTarget.value.trim() || cameraName(board, id);
                  e.currentTarget.value = name;
                  if (name === cameraName(board, id)) return;
                  editShots(scene.id, (b) => !b ? b : id === MAIN_CAMERA ? { ...b, main: name } : { ...b, cameras: b.cameras.map((c) => c.id === id ? { ...c, name } : c) });
                }} />
              {id !== MAIN_CAMERA && <Button size="icon-xs" variant="ghost" disabled={used} aria-label={t('shotsFlow.remove')} title={t(used ? 'shotsFlow.used' : 'shotsFlow.remove')}
                data-testid="anim-shot-remove" onClick={() => {
                  pause();
                  editShots(scene.id, (b) => b && removeShotCamera(b, id));
                }}><Trash size={ICON.xs} /></Button>}
            </div>
          </Row>
          <Button className="w-full" size="sm" variant="secondary" disabled={!canCut} data-testid="anim-shot-cut" onClick={cut}>
            <Scissors size={ICON.sm} /><span className="truncate">{t('shotsFlow.cut', { name: cameraName(board, id) })}</span>
          </Button>
          <p className="text-xs leading-snug text-fg-subtle">{t(board.cuts.length === MAX_KEYS ? 'shotsFlow.cutFull' : 'shotsFlow.hint')}</p>
        </>}
        {!full ? <>
          <Row label={t('shotsFlow.framing')}>
            <EnumField value={preset} label={t('shotsFlow.framing')} testId="anim-shot-framing"
              options={['copy', ...Object.keys(FRAMING)].map((value) => ({ value, label: t(`shotsFlow.presets.${value}`) }))}
              onChange={(v) => setPreset(v as Framing | 'copy')} />
          </Row>
          {preset !== 'copy' && targets.length > 0 && <Row label={t('shotsFlow.subject')}>
            <EnumField value={subject} label={t('shotsFlow.subject')} testId="anim-shot-target"
              options={[{ value: scene.id, label: t('shotsFlow.whole') }, ...targets.map((l) => ({ value: l.id, label: l.name }))]} onChange={setTarget} />
          </Row>}
          <Button size="sm" className="w-full" variant="secondary" data-testid="anim-shot-add" onClick={add}>
            <Plus size={ICON.sm} />{t('shotsFlow.add')}
          </Button>
        </> : <p className="text-xs text-fg-subtle">{t('shotsFlow.full', { n: MAX_SHOT_CAMERAS })}</p>}
        {board && <p className="truncate text-xs font-medium text-fg-muted">{t('shotsFlow.editing', { name: cameraName(board, id) })}</p>}
      </>}
    </div>
  );
}
