// 检查器里手脚的目标（docs/animation-editor.md 6.23）：角色选中手臂或腿时、骨骼图层里都用这一份
import { Button } from '@allay/ui/components/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@allay/ui/components/select';
import { BooleanField, ScrubNumberField } from '@allay/ui/editor';
import { useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { layerTree } from '../../../shared/animation/layers';
import { compositionOf } from '../../../shared/animation/limbs';
import { GAZE_PROPS, LIMB_NAMES, LIMBS, type Limb } from '../../../shared/animation/roles';
import { isPartLayer, type Layer } from '../../../shared/animation/schema';
import { trigger } from '../../app/registry';
import { boneTip } from './BoneOverlay';
import { ContactFields } from './ContactFields';
import { useEditDoc } from './composition';
import { Row } from './InspectorFields';

const POINT = '_';
const NEW = '+';

interface AimProps {
  layer: Layer;
  /** 角色的哪只手脚；骨骼图层不给 */
  limb?: Limb;
  /** 头看着的目标 */
  gaze?: boolean;
  aim: { target?: string | undefined } | undefined;
  lead?: ReactNode;
  children?: ReactNode;
}

function AimFields({ layer, limb, gaze, aim, lead, children }: AimProps) {
  const { t } = useTranslation();
  const doc = useEditDoc();
  const own = layer.type === 'bone' ? layer.parent : layer.id;
  const targets = useMemo(() => {
    if (!doc) return [];
    const box = compositionOf(doc, own ?? layer.id);
    return layerTree(doc).filter(({ layer: l }) => l.id !== own && l.type !== 'adjust' && !isPartLayer(l.type) && compositionOf(doc, l.id) === box);
  }, [doc, own, layer.id]);
  const set = async (patch: Record<string, unknown>) => {
    const point = layer.type === 'bone' && patch.on !== false ? await boneTip(layer.parent!, layer.bone) : null;
    trigger(gaze ? 'animSetGaze' : 'animSetLimb', { layer: layer.id, ...(limb && { limb }), ...(point && { point }), ...patch });
  };
  const nameOf = (id: string) => (id === POINT ? t('anim.limbs.point') : (targets.find((x) => x.layer.id === id)?.layer.name ?? id));
  const title = t(gaze ? 'anim.gaze.on' : 'anim.limbs.on');
  const ids = gaze ? 'anim-gaze' : 'anim-limb';
  return (
    <>
      <Row label={title} lead={lead}>
        <BooleanField value={!!aim} label={title} testId={`${ids}-on`} onChange={(on) => void set({ on })} />
      </Row>
      {aim && <>
        <Row label={t('anim.limbs.target')} lead={lead}>
          <Select value={aim.target ?? POINT} onValueChange={(v) => void (v === NEW ? set({ create: true }) : typeof v === 'string' && set({ target: v === POINT ? null : v }))}>
            <SelectTrigger className="w-full" aria-label={t('anim.limbs.target')} data-testid={`${ids}-target`}>
              <SelectValue>{(v: unknown) => <span className="truncate">{nameOf(String(v))}</span>}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={POINT}>{t('anim.limbs.point')}</SelectItem>
              <SelectItem value={NEW}>{t('anim.limbs.create')}</SelectItem>
              {targets.map(({ layer: l, depth }) => (
                <SelectItem key={l.id} value={l.id}>
                  <span className="truncate" style={{ paddingLeft: depth * 12 }}>{l.name}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Row>
        {children}
      </>}
    </>
  );
}

type Role = Extract<Layer, { type: 'player' | 'entity' }>;

export function LimbFields({ layer, joint, lead, track }: { layer: Role; joint: string; lead: ReactNode; track(prop: `${Limb}${'Ik' | 'GoalX' | 'GoalY' | 'GoalZ' | 'Pole'}`): ReactNode }) {
  const { t } = useTranslation();
  const limb = LIMB_NAMES.find((name) => LIMBS[name] === joint);
  if (!limb) return null;
  const foot = limb === 'rightFoot' || limb === 'leftFoot';
  const aim = layer.ik?.[limb];
  const button = (id: string, command: string, args: Record<string, unknown>) => (
    <Button size="sm" variant="secondary" className="min-w-0 flex-1" title={t(id === 'walk' ? 'contactsFlow.walkHint' : `anim.limbs.${id}Hint`)} data-testid={`anim-limb-${id}`} onClick={() => trigger(command, { layer: layer.id, ...args })}>{t(`anim.limbs.${id}`)}</Button>
  );
  return (
    <>
      <AimFields layer={layer} limb={limb} aim={aim} lead={lead}>
        {(['Ik', 'GoalX', 'GoalY', 'GoalZ', 'Pole'] as const).map((part) => track(`${limb}${part}`))}
      </AimFields>
      <Row label={t(foot ? 'anim.limbs.plant' : 'anim.limbs.hold')} lead={lead}>
        <div className="flex gap-1">
          {button('hold', 'animHoldLimb', { limb })}
          {aim && button('release', 'animHoldLimb', { limb, release: true })}
          {foot && (layer.action === 'walk' || layer.action === 'run' || layer.motionClips?.some((c) => !c.off && c.contacts)) && button('walk', 'animPlantFeet', {})}
        </div>
      </Row>
      {!foot && <ContactFields key={limb} layer={layer.id} hand={limb} />}
    </>
  );
}

/** 选中头部时：看向目标（6.28） */
export function GazeFields({ layer, lead, track }: { layer: Role; lead: ReactNode; track(prop: typeof GAZE_PROPS[number]): ReactNode }) {
  const { t } = useTranslation();
  const set = (patch: Record<string, unknown>) => trigger('animSetGaze', { layer: layer.id, ...patch });
  const { gaze } = layer;
  return (
    <AimFields layer={layer} gaze aim={gaze} lead={lead}>
      {GAZE_PROPS.map(track)}
      {gaze && <>
        <Row label={t('anim.gaze.limit')} lead={lead}>
          <ScrubNumberField value={gaze.limit} min={0} max={180} step={1} unit="°" label={t('anim.gaze.limit')} testId="anim-gaze-limit" onChange={(limit) => set({ limit })} />
        </Row>
        <Row label={t('anim.gaze.body')} lead={lead}>
          <ScrubNumberField value={gaze.body} min={0} max={1} step={0.01} label={t('anim.gaze.body')} testId="anim-gaze-body" onChange={(body) => set({ body })} />
        </Row>
        <Row label={t('anim.gaze.delay')} lead={lead}>
          <ScrubNumberField value={gaze.delay} min={0} max={2} step={0.01} unit="s" label={t('anim.gaze.delay')} testId="anim-gaze-delay" onChange={(delay) => set({ delay })} />
        </Row>
      </>}
    </AimFields>
  );
}

export function BoneAimFields({ layer }: { layer: Extract<Layer, { type: 'bone' }> }) {
  return <AimFields layer={layer} aim={layer.ik} />;
}
