// 检查器里手脚的目标（docs/animation-editor.md 6.23）：角色选中手臂或腿时、骨骼图层里都用这一份
import { Button } from '@allay/ui/components/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@allay/ui/components/select';
import { BooleanField } from '@allay/ui/editor';
import { useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { layerTree } from '../../../shared/animation/layers';
import { compositionOf } from '../../../shared/animation/limbs';
import { LIMB_NAMES, LIMBS, type Limb } from '../../../shared/animation/roles';
import { isPartLayer, type Layer } from '../../../shared/animation/schema';
import { trigger } from '../../app/registry';
import { boneTip } from './BoneOverlay';
import { useEditDoc } from './composition';
import { Row } from './InspectorFields';

const POINT = '_';
const NEW = '+';

interface AimProps {
  layer: Layer;
  /** 角色的哪只手脚；骨骼图层不给 */
  limb?: Limb;
  aim: { target?: string | undefined } | undefined;
  lead?: ReactNode;
  children?: ReactNode;
}

function AimFields({ layer, limb, aim, lead, children }: AimProps) {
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
    trigger('animSetLimb', { layer: layer.id, ...(limb && { limb }), ...(point && { point }), ...patch });
  };
  const nameOf = (id: string) => (id === POINT ? t('anim.limbs.point') : (targets.find((x) => x.layer.id === id)?.layer.name ?? id));
  return (
    <>
      <Row label={t('anim.limbs.on')} lead={lead}>
        <BooleanField value={!!aim} label={t('anim.limbs.on')} testId="anim-limb-on" onChange={(on) => void set({ on })} />
      </Row>
      {aim && <>
        <Row label={t('anim.limbs.target')} lead={lead}>
          <Select value={aim.target ?? POINT} onValueChange={(v) => void (v === NEW ? set({ create: true }) : typeof v === 'string' && set({ target: v === POINT ? null : v }))}>
            <SelectTrigger className="w-full" aria-label={t('anim.limbs.target')} data-testid="anim-limb-target">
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
    <Button size="sm" variant="secondary" className="min-w-0 flex-1" title={t(`anim.limbs.${id}Hint`)} data-testid={`anim-limb-${id}`} onClick={() => trigger(command, { layer: layer.id, ...args })}>{t(`anim.limbs.${id}`)}</Button>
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
          {foot && (layer.action === 'walk' || layer.action === 'run') && button('walk', 'animPlantFeet', {})}
        </div>
      </Row>
    </>
  );
}

export function BoneAimFields({ layer }: { layer: Extract<Layer, { type: 'bone' }> }) {
  return <AimFields layer={layer} aim={layer.ik} />;
}
