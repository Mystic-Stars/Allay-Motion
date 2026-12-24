// 在画面上摆骨骼（docs/model-editor.md“骨骼动作”）：关节是圆点，点一下选中；选中的有三个转环和三支移动箭头，中间的圆点随便拖。
// 一个环、一支箭头正好改一个属性。骨骼正在够目标时，姿势由目标决定：拖的是目标点，转环只留一个，改肘或膝的朝向；它上一层的骨骼也只留这个环。
// 拖一次是一步撤销，按图层的老规矩落关键帧；还没有骨骼图层时第一次拖动顺带加上。
import type { Rig } from '@allay/template-sdk';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { boneFrame, follow, ringPoints, slide, turner, type Point } from '../../../shared/animation/bone-pose';
import { propValue, round } from '../../../shared/animation/edit';
import { setPropValues } from '../../../shared/animation/params';
import { resolveShared } from '../../../shared/animation/resolve';
import type { AnimationDoc, BONE_IK_PROPS, BONE_PROPS } from '../../../shared/animation/schema';
import { notify } from '../../stores/noticeStore';
import { usePreviewStore } from '../../stores/previewStore';
import { beginGesture, endGesture, useProjectStore } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { previewEngine } from '../preview/previewEngine';
import { recordingContext } from './commands-edit';
import { withBoneLayer } from './commands';
import { editTime } from './composition';
import { easeEval } from './easeEval';
import { trackPointer } from './pointer';
import { currentAnimation, replaceDoc } from './source';
import { useAnimationUi } from './uiState';

export interface Pose {
  /** 模型图层 */
  model: string;
  bone: string | null;
  /** 选中的是哪个骨骼图层；还没有时为 null */
  layer: string | null;
}

/** 正在摆哪个模型的哪块骨骼：选中了骨骼图层，或在模型上点了“摆姿势” */
export function usePose(doc: AnimationDoc | undefined): Pose | null {
  const primary = useAnimationUi((s) => s.layer);
  const pose = useAnimationUi((s) => s.pose);
  const layer = doc?.layers.find((l) => l.id === primary);
  if (layer?.type === 'bone') return { model: layer.parent!, bone: layer.bone, layer: layer.id };
  return layer?.type === 'model' && pose?.layer === layer.id ? { model: layer.id, bone: pose.bone, layer: null } : null;
}

/** 选中一块骨骼：有骨骼图层就选中那一条，没有时只记着，拖动时才加 */
export function selectBone(model: string, bone: string): void {
  const ui = useAnimationUi.getState();
  const own = currentAnimation()?.doc.layers.find((l) => l.type === 'bone' && l.parent === model && l.bone === bone);
  ui.selectLayers([own?.id ?? model]);
  if (!own) useAnimationUi.setState({ pose: { layer: model, bone } });
}

/** 画面上这一点（0 到 1）是模型的哪块骨骼 */
export async function boneAt(model: string, point: [number, number]): Promise<{ bones: number; hit: string | null }> {
  const rig = await previewEngine.rig({ layer: model, t: useTransportStore.getState().time, point }).catch(() => null);
  return { bones: rig?.bones.length ?? 0, hit: rig?.hit || null };
}

/** 骨骼的末端现在在哪里，用模型图层父级的坐标；没有画面时为 null */
export async function boneTip(model: string, bone: string): Promise<[number, number, number] | null> {
  const rig = await previewEngine.rig({ layer: model, t: useTransportStore.getState().time }).catch(() => null);
  return rig?.bones.find((b) => b.name === bone)?.tip ?? null;
}

/** 骨骼现在在画面上的位置：时刻、文档变了重新问引擎，连着变时只问最新的 */
function useRig(model: string): Rig['bones'] {
  const time = useTransportStore((s) => s.time);
  const playing = useTransportStore((s) => s.playing);
  // 每次装载、换参数之后都是新的对象
  const status = usePreviewStore((s) => s.status);
  const [found, setFound] = useState<{ model: string; bones: Rig['bones'] }>({ model, bones: [] });
  const wanted = useRef<{ model: string; time: number } | null>(null);
  const busy = useRef(false);
  useEffect(() => {
    wanted.current = playing ? null : { model, time };
    if (busy.current) return;
    busy.current = true;
    void (async () => {
      for (let next = wanted.current; next; next = wanted.current) {
        wanted.current = null;
        const rig = await previewEngine.rig({ layer: next.model, t: next.time }).catch(() => null);
        if (rig) setFound({ model: next.model, bones: rig.bones });
      }
      busy.current = false;
    })();
  }, [model, time, playing, status]);
  useEffect(() => () => void (wanted.current = null), []);
  return found.model === model && !playing ? found.bones : [];
}

const AXES = [
  { axis: 0, color: 'var(--danger)', move: 'x', turn: 'rotX', goal: 'goalX' },
  { axis: 1, color: 'var(--success)', move: 'y', turn: 'rotY', goal: 'goalY' },
  { axis: 2, color: 'var(--primary)', move: 'z', turn: 'rotZ', goal: 'goalZ' },
] as const;
const ARROW = 44;
type BoneProp = (typeof BONE_PROPS | typeof BONE_IK_PROPS)[number];

export function BoneOverlay({ pose, width, height }: { pose: Pose; width: number; height: number }) {
  const { t } = useTranslation();
  const bones = useRig(pose.model);
  const svg = useRef<SVGSVGElement>(null);
  const at = (p: Point): Point => [p[0] * width, p[1] * height];
  const chosen = bones.find((b) => b.name === pose.bone);
  const goal = chosen?.goal;
  // 自己不够目标、下一层的在够：转它也会被目标盖过去，所以同样改朝向
  const bend = goal ?? (chosen && bones.find((b) => b.goal && bones[b.parent] === chosen)?.goal);
  const locked = useProjectStore((s) => s.template?.animation?.doc.layers.some((l) => l.locked && (l.id === pose.model || l.id === (goal?.layer ?? pose.layer) || l.id === bend?.layer)) === true);
  const frame = chosen ? boneFrame({ ...chosen, ...(goal && { at: goal.at, move: goal.move }), ...(bend && { turn: [bend.turn, bend.turn, bend.turn] }) }, width, height) : null;
  const rings: { axis: 0 | 1 | 2; color: string; turn: BoneProp }[] = bend ? [{ axis: 0, color: 'var(--cue)', turn: 'pole' }] : [...AXES];

  /** 从按下时的文档和位置算：一次拖动一步撤销。target 是改哪个图层，null 时先给这块骨骼加一个 */
  const drag = (e: ReactPointerEvent, target: string | null, prepare: (start: Point) => ((p: Point, snap: boolean) => Partial<Record<BoneProp, number>> | null) | null) => {
    e.stopPropagation();
    const cur = currentAnimation();
    if (e.button !== 0 || !cur || pose.bone === null) return;
    if (locked) {
      notify('info', t('anim.stage.boneLocked'));
      return;
    }
    const rect = svg.current!.getBoundingClientRect();
    const point = (ev: { clientX: number; clientY: number }): Point => [ev.clientX - rect.left, ev.clientY - rect.top];
    const start = point(e);
    const change = prepare(start);
    if (!change) return;
    useTransportStore.getState().setPlaying(false);
    const time = editTime();
    const made = target ? { doc: cur.doc, id: target } : withBoneLayer(cur.doc, pose.model, pose.bone);
    const own = resolveShared(made.doc).layers.find((l) => l.id === made.id);
    if (!own) return;
    let started = false;
    trackPointer(e, {
      move: (ev) => {
        const p = point(ev);
        if (!started) {
          if (Math.hypot(p[0] - start[0], p[1] - start[1]) < 3) return;
          beginGesture();
          started = true;
        }
        const add = change(p, ev.shiftKey);
        if (!add) return;
        const values: Partial<Record<BoneProp, number>> = {};
        for (const [k, v] of Object.entries(add) as [BoneProp, number][]) values[k] = round(propValue(own, k, time, easeEval) + v, 2);
        const next = setPropValues(made.doc, made.id, values, time, recordingContext());
        if (next && replaceDoc(next, cur.doc) && !target && useAnimationUi.getState().layer !== made.id) useAnimationUi.getState().select({ layer: made.id, key: null });
      },
      up: () => {
        if (started) endGesture();
      },
    });
  };

  return (
    <svg ref={svg} width={width} height={height} className="pointer-events-none absolute inset-0 overflow-visible" data-testid="anim-stage-bones">
      {bones.map((b, i) => {
        const from = b.parent >= 0 ? bones[b.parent]?.at : null;
        if (!b.at || !from) return null;
        const [p, q] = [at(from), at(b.at)];
        return <line key={i} x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} stroke="var(--mark)" strokeWidth={1.5} strokeOpacity={0.7} />;
      })}
      {chosen?.at && goal?.at && (
        <line x1={at(chosen.at)[0]} y1={at(chosen.at)[1]} x2={at(goal.at)[0]} y2={at(goal.at)[1]} stroke="var(--mark)" strokeWidth={1.5} strokeDasharray="4 4" strokeOpacity={0.7} />
      )}
      {frame && !locked && rings.map(({ axis, color, turn }) => (
        <g key={turn} fill="none" stroke={color}>
          <polyline points={ringPoints(frame.at, frame.turn[axis]).map((p) => p.join(',')).join(' ')} strokeWidth={1.5} />
          <polyline
            points={ringPoints(frame.at, frame.turn[axis]).map((p) => p.join(',')).join(' ')}
            stroke="transparent"
            strokeWidth={9}
            pointerEvents="stroke"
            className="cursor-grab"
            data-testid={`anim-bone-${turn}`}
            onPointerDown={(e) => drag(e, bend?.layer ?? pose.layer, (start) => {
              const turned = turner(frame, axis, start);
              return (p, snap) => {
                const v = turned(p);
                return { [turn]: snap ? Math.round(v / 15) * 15 : v };
              };
            })}
          >
            <title>{t(`anim.propNames.${turn}`)}</title>
          </polyline>
        </g>
      ))}
      {frame && !locked && AXES.map(({ axis, color, ...own }) => {
        const move: BoneProp = goal ? own.goal : own.move;
        const along = slide(frame, axis);
        if (!along) return null;
        const m = frame.move[axis];
        const n = Math.hypot(...m);
        const [dx, dy] = [m[0] / n, m[1] / n];
        const tip: Point = [frame.at[0] + dx * ARROW, frame.at[1] + dy * ARROW];
        return (
          <g key={move} stroke={color} fill={color}>
            <line x1={frame.at[0]} y1={frame.at[1]} x2={tip[0]} y2={tip[1]} strokeWidth={2} />
            <polygon
              points={[[tip[0] + dx * 9, tip[1] + dy * 9], [tip[0] - dy * 5, tip[1] + dx * 5], [tip[0] + dy * 5, tip[1] - dx * 5]].map((p) => p.join(',')).join(' ')}
              pointerEvents="all"
              strokeWidth={5}
              strokeOpacity={0.01}
              className="cursor-move"
              data-testid={`anim-bone-${move}`}
              onPointerDown={(e) => drag(e, goal?.layer ?? pose.layer, (start) => (p) => ({ [move]: along([p[0] - start[0], p[1] - start[1]]) }))}
            >
              <title>{t(`anim.propNames.${move}`)}</title>
            </polygon>
          </g>
        );
      })}
      {bones.map((b, i) => {
        if (!b.at || b.name === '') return null;
        const [x, y] = at(b.at);
        const on = b.name === pose.bone;
        return (
          <circle
            key={i}
            cx={x}
            cy={y}
            r={on ? 6 : 4.5}
            fill={on ? 'var(--mark)' : 'var(--surface-1)'}
            stroke="var(--mark)"
            strokeWidth={2}
            pointerEvents="all"
            className={on && !locked && !goal ? 'cursor-move' : 'cursor-pointer'}
            data-testid="anim-stage-bone"
            data-bone={b.name}
            data-selected={on}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              if (!on || !frame) {
                e.stopPropagation();
                selectBone(pose.model, b.name);
                return;
              }
              if (goal) {
                e.stopPropagation();
                return;
              }
              drag(e, pose.layer, (start) => (p) => {
                const d = follow(frame, [p[0] - start[0], p[1] - start[1]]);
                return d && { x: d[0], y: d[1], z: d[2] };
              });
            }}
          >
            <title>{b.name}</title>
          </circle>
        );
      })}
      {goal && frame && !locked && (
        <rect
          x={frame.at[0] - 6}
          y={frame.at[1] - 6}
          width={12}
          height={12}
          fill="var(--mark)"
          stroke="var(--surface-1)"
          strokeWidth={2}
          pointerEvents="all"
          className="cursor-move"
          data-testid="anim-bone-goal"
          onPointerDown={(e) => drag(e, goal.layer, (start) => (p) => {
            const d = follow(frame, [p[0] - start[0], p[1] - start[1]]);
            return d && { goalX: d[0], goalY: d[1], goalZ: d[2] };
          })}
        >
          <title>{t('anim.limbs.target')}</title>
        </rect>
      )}
    </svg>
  );
}
