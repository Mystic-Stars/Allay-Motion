// 检查分片执行。让出界面只改变等待时间，不改变取哪些帧。授权取帧不扫描本机素材库。
import { blockGroundKey, groundBlocks, type GroundStructure } from '../../../shared/animation/ground';
import { inspectAnimation, type QualityOptions, type QualityOutput, type QualityReport } from '../../../shared/animation/quality';
import { frameQualityNotes } from '../../../shared/animation/quality-notes';
import type { QualityIssue, QualityRange } from '../../../shared/animation/quality-timeline';
import { resolveShared } from '../../../shared/animation/resolve';
import { sceneOf } from '../../../shared/animation/scene3d';
import type { AnimationDoc } from '../../../shared/animation/schema';
import { selectForUser, userBusy } from '../../app/localEditor';
import { dispatch } from '../../app/registry';
import { loadStructureForEngine } from '../../engine-host/structure-client';
import { useProjectStore } from '../../stores/projectStore';
import { currentStamp } from '../../stores/resourceStore';
import { inspectProjectMedia, type ProjectMediaItem } from '../project/media';
import { useAreas } from './areas';
import { easeEval } from './easeEval';
import { loadGroundBlocks } from './groundBlocks';
import { setView } from './stageTools';
import { useAnimationUi } from './uiState';

export interface ReviewSource { doc: AnimationDoc; output: QualityOutput; revision: number; stamp: string }
export interface Review extends ReviewSource {
  report: QualityReport;
  media: ProjectMediaItem[];
  partialMedia: boolean;
  partialGround: boolean;
}
type Alive = () => boolean;
const yieldUi = () => new Promise<void>((next) => setTimeout(next, 0));

async function scan(doc: AnimationDoc, output: QualityOutput, options: QualityOptions, alive: Alive, progress?: (p: number) => void) {
  const checks = inspectAnimation(doc, output, easeEval, options);
  let start = performance.now();
  while (alive()) {
    const result = checks.next();
    if (result.done) return result.value;
    if (performance.now() - start > 8) {
      progress?.(result.value);
      await yieldUi();
      start = performance.now();
    }
  }
  return null;
}

export function currentReview(review: ReviewSource): boolean {
  const project = useProjectStore.getState();
  return project.revision === review.revision && project.template?.animation?.doc === review.doc && project.output === review.output && currentStamp() === review.stamp;
}

export async function runReview(source: ReviewSource, range: QualityRange, alive: Alive, progress: (p: number) => void): Promise<Review | null> {
  const { doc, output } = source;
  const active = () => alive() && currentReview(source);
  if (!active()) return null;
  const structures = new Map<string, GroundStructure>();
  let partialMedia = false, partialGround = false;
  const media = await inspectProjectMedia().catch(() => { partialMedia = true; return []; });
  if (!active()) return null;
  if (media.some((m) => !m.previewOnly && m.status === 'unverified')) partialMedia = true;
  const resolved = resolveShared(doc);
  if (!doc.script?.code.trim()) {
    const roles = resolved.layers.filter((l) => (l.type === 'player' || l.type === 'entity') && !l.hidden);
    const parents = new Set(roles.map((l) => l.parent));
    const scenes = new Set<string>();
    const blocks = [];
    for (const role of roles) {
      const scene = sceneOf(doc, role.id);
      if (!scene || scenes.has(scene)) continue;
      scenes.add(scene);
      blocks.push(...groundBlocks(resolved, role.id));
    }
    if (blocks.length) {
      const baked = new Map<string, GroundStructure>();
      await loadGroundBlocks(blocks.map((b) => b.state), baked).catch(() => { partialGround = true; });
      if (!active()) return null;
      for (const { state, layer } of blocks) {
        const surface = baked.get(blockGroundKey(state));
        if (surface) structures.set(layer, surface);
        else partialGround = true;
      }
    }
    let checked = 0;
    for (const l of resolved.layers) {
      if (l.type !== 'structure' || !l.structure || l.hidden || !parents.has(l.parent) || !sceneOf(doc, l.id)) continue;
      if (++checked > 16) { partialGround = true; break; }
      const loaded = await loadStructureForEngine(l.structure);
      if (!active()) return null;
      if (loaded) structures.set(l.id, loaded);
      else partialGround = true;
    }
  }
  const report = await scan(doc, output, { range, media, structures }, active, progress);
  if (!report || !active()) return null;
  return { ...source, report, media, partialGround, partialMedia };
}

/** 只消费已经通过授权的取帧快照，在用户指定时刻附近抽查。任何诊断异常都不能丢掉已经画好的帧。 */
export async function renderQualityNotes(doc: AnimationDoc, output: QualityOutput, times: readonly number[], limit: number, alive: Alive): Promise<string[]> {
  if (!alive() || limit <= 0 || doc.cover) return [];
  try {
    const result = await scan(doc, output, { times }, alive);
    return result && alive() ? frameQualityNotes(doc, result.issues, times, limit) : [];
  } catch {
    return [];
  }
}

/** 从任意组回到主时间轴，展开上级，定位并暂停。不改工程。 */
export function locateIssue(review: Review, issue: QualityIssue, side = false): boolean {
  if (!currentReview(review) || userBusy() || !review.report.issues.includes(issue)) return false;
  const ids = [issue.other, issue.layer].filter((id): id is string => id !== undefined);
  const ui = useAnimationUi.getState();
  if (ui.inside) ui.setInside(null);
  const selected = selectForUser(review.doc, { ids, t: issue.at });
  if ('error' in selected) return false;
  if (issue.sound) ui.selectSound(issue.sound);
  useAnimationUi.setState({ zoom: null, view: 'keys' });
  useAreas.setState({ query: '' });
  setView(side ? 'right' : null, side);
  return true;
}

/** 只执行当前检查生成的操作，不接受工程或剪贴板提供的修改。所有写入经编辑器的现有命令，可一步撤销。 */
export async function repairIssue(review: Review, issue: QualityIssue): Promise<boolean> {
  const { layer, repair } = issue;
  if (!layer || !repair || !currentReview(review) || userBusy() || !review.report.issues.includes(issue)) return false;
  if (useProjectStore.getState().template?.animation?.issues.length || review.doc.layers.find((l) => l.id === layer)?.locked) return false;
  if (repair.type === 'sound') return await dispatch('animUpdateSound', { id: issue.sound, patch: { at: repair.at } }) === true;
  if (repair.type === 'plant') return await dispatch('animPlantFeet', { layer }) === true;
  if (review.partialGround) return false;
  return await dispatch('animSetPropValues', { layer, values: { y: repair.y }, t: issue.at, record: false }) === true;
}
