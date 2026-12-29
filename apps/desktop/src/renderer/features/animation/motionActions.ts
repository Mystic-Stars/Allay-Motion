// 动作实例和时间条共用的类型化操作。一次提交是一条撤销记录，选择不进入工程。
import i18next from 'i18next';
import { create } from 'zustand';
import { z } from 'zod';
import { CLIP_GROUPS } from '../../../shared/animation/clip-library';
import { PlaceOptionsShape } from '../../../shared/animation/clips';
import { toOuterTime } from '../../../shared/animation/composition-time';
import { bakeMotionClips } from '../../../shared/animation/motion-bake';
import { editMotionClip, insertMotionClip, MotionPatchSchema, sequenceMotionClips, takesMotions, type MotionResult } from '../../../shared/animation/motion-clips';
import { LAYER_ID_RE, MAX_ANIMATION_DURATION, type AnimationDoc } from '../../../shared/animation/schema';
import { defineCommand, type AnyCommand } from '../../app/registry';
import { notify } from '../../stores/noticeStore';
import { currentAnimation, isAnimationActive, replaceDoc } from './source';
import { useAnimationUi } from './uiState';
import { editTime } from './composition';
import { motionOf } from './motionLibrary';
import { showTab } from './areas';
import { easeEval } from './easeEval';
import { useProjectStore } from '../../stores/projectStore';
import { applyCoordination, CoordinationCommandSchema, type CoordinationContext } from './motionCoordinationPlan';

const newIds = new Set<string>([...CLIP_GROUPS.face, ...CLIP_GROUPS.gesture]);
export const motionNameKey = (id: string) => newIds.has(id) ? `clipsFlow.names.${id}` : `anim.clips.names.${id}`;

export const useMotionSelection = create<{ layer: string; id: string }>(() => ({ layer: '', id: '' }));

export function coordinationContext(fps: number, inside: string | null): CoordinationContext {
  return { fps, inside, names: {
    offer: i18next.t('clipsFlow.names.offer'), receive: i18next.t('clipsFlow.names.receive'), marker: i18next.t('clipsFlow.coordinate.markerName'),
  } };
}

export const coordinationMessage = (error: string) => i18next.t([`clipsFlow.coordinate.errors.${error}`, `clipsFlow.errors.${error}`]);

/** 从时间条定位到检查器，同一角色有多段时按实例编号选中。 */
export function selectMotion(layer: string, id: string, reveal = false): void {
  const ui = useAnimationUi.getState();
  if (ui.layer !== layer || ui.keys.length || ui.sound) ui.selectLayers([layer]);
  useMotionSelection.setState({ layer, id });
  if (reveal) {
    showTab('action');
    requestAnimationFrame(() => document.querySelector('[data-motion-inspector]')?.scrollIntoView({ block: 'nearest' }));
  }
}

export function writeMotion(layer: string, change: (doc: AnimationDoc) => MotionResult, reveal = false): boolean {
  const cur = currentAnimation();
  if (!cur) return false;
  const r = change(cur.doc);
  if ('error' in r) {
    notify('error', i18next.t(`clipsFlow.errors.${r.error}`));
    return false;
  }
  if (!replaceDoc(r.doc)) return false;
  const target = r.doc.layers.find((l) => l.id === layer);
  if (takesMotions(target)) {
    const id = target.motionClips?.find((o) => o.id === r.id)?.id ?? target.motionClips?.at(-1)?.id;
    if (id) selectMotion(layer, id, reveal);
    else useMotionSelection.setState({ layer: '', id: '' });
  }
  return true;
}

const id = z.string().regex(LAYER_ID_RE);
const at = z.number().min(0).max(MAX_ANIMATION_DURATION);
const hidden = { effect: 'write', hideInPalette: true, enabled: isAnimationActive, output: z.boolean() } as const;
const action = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('edit'), patch: MotionPatchSchema }),
  z.strictObject({ kind: z.enum(['raise', 'lower', 'remove']) }),
  z.strictObject({ kind: z.enum(['copy', 'move']), target: id, at }),
]);
export const MOTION_CLIP_COMMANDS: AnyCommand[] = [
  defineCommand({
    ...hidden, id: 'animCoordinateMotions', titleKey: 'clipsFlow.coordinate.history',
    input: CoordinationCommandSchema,
    run: (command) => {
      const cur = currentAnimation();
      if (!cur || cur.issues.length) {
        notify('error', i18next.t('clipsFlow.coordinate.changed'));
        return false;
      }
      const ctx = coordinationContext(useProjectStore.getState().output.fps, useAnimationUi.getState().inside);
      const result = applyCoordination(cur.doc, command, ctx, easeEval);
      if ('error' in result) {
        notify('error', coordinationMessage(result.error));
        return false;
      }
      const done = writeMotion(command.request.layer, () => result, true);
      if (done) useAnimationUi.getState().setView('clips');
      return done;
    },
  }),
  defineCommand({
    ...hidden, id: 'animInsertMotionClip', titleKey: 'clipsFlow.insert',
    input: z.strictObject({ layer: id, clip: id, name: z.string().trim().min(1).max(60), at: at.optional(), ...PlaceOptionsShape }),
    run: ({ layer, clip, at = editTime(), ...options }) => {
      const ok = writeMotion(layer, (doc) => insertMotionClip(doc, layer, motionOf(clip) ?? clip, { ...options, at }, easeEval), true);
      if (ok) useAnimationUi.getState().setView('clips');
      return ok;
    },
  }),
  defineCommand({
    ...hidden, id: 'animEditMotionClip', titleKey: 'clipsFlow.edit',
    input: z.strictObject({ layer: id, id, action }),
    run: ({ layer, id, action }) => writeMotion('target' in action ? action.target : layer, (doc) => editMotionClip(doc, layer, id, action, easeEval)),
  }),
  defineCommand({
    ...hidden, id: 'animSequenceMotionClips', titleKey: 'clipsFlow.sequence',
    input: z.strictObject({ layer: id, at: at.optional() }),
    run: ({ layer, at = editTime() }) => writeMotion(layer, (doc) => sequenceMotionClips(doc, layer, at, easeEval)),
  }),
  defineCommand({
    ...hidden, id: 'animBakeMotionClips', titleKey: 'clipsFlow.bake',
    input: z.strictObject({ layer: id }),
    run: ({ layer }) => writeMotion(layer, (doc) => {
      // 烘焙要包含角色局部时间轴的 0 秒。外层视图里它可能是非零甚至负值。
      const stored = currentAnimation()?.source.animation?.doc ?? doc;
      const result = bakeMotionClips(stored, layer, easeEval);
      return 'error' in result ? result : { ...result, doc: toOuterTime(result.doc, useAnimationUi.getState().inside) };
    }),
  }),
];
