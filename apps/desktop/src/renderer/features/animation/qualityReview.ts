// 检查分片执行。让出界面只改变等待时间，不改变取哪些帧。授权取帧不扫描本机素材库。
import { blockGroundKey, groundBlocks, type GroundStructure } from '../../../shared/animation/ground';
import { inspectAnimation, type QualityOptions, type QualityOutput, type QualityReport } from '../../../shared/animation/quality';
import { frameQualityNotes } from '../../../shared/animation/quality-notes';
import { observed, QUALITY_CODES, type QualityIssue, type QualityRange } from '../../../shared/animation/quality-timeline';
import { docDuration, resolveShared } from '../../../shared/animation/resolve';
import { sceneOf } from '../../../shared/animation/scene3d';
import { cameraIdAt } from '../../../shared/animation/shots';
import { LAYER_ID_RE, MAX_ANIMATION_DURATION, type AnimationDoc } from '../../../shared/animation/schema';
import { selectForUser, userBusy } from '../../app/localEditor';
import { dispatch } from '../../app/registry';
import { loadStructureForEngine } from '../../engine-host/structure-client';
import { useProjectStore } from '../../stores/projectStore';
import { currentStamp } from '../../stores/resourceStore';
import { inspectProjectMedia, type ProjectMediaItem } from '../project/media';
import { useAreas } from './areas';
import { easeEval } from './easeEval';
import { loadGroundBlocks } from './groundBlocks';
import { declined, keepDecisions } from './qualityDecisions';
import { selectMonitor } from './shotMonitorState';
import { setView } from './stageTools';
import { useAnimationUi } from './uiState';

export interface ReviewSource { doc: AnimationDoc; output: QualityOutput; revision: number; stamp: string }
export interface Review extends ReviewSource {
  epoch: number;
  range: QualityRange;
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
  if (!(range.from >= 0 && range.to > range.from && range.to <= docDuration(doc))) return null;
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
  for (const issue of report.issues) {
    if (issue.repair?.type === 'plant') Object.freeze(issue.repair.affected);
    if (issue.repair) Object.freeze(issue.repair);
    Object.freeze(issue);
  }
  Object.freeze(report.issues);
  return { ...source, epoch: useProjectStore.getState().epoch, range: { ...range }, report, media, partialGround, partialMedia };
}

/** 本地面板和只读报告共用能力判断。报告不包含实际的改动参数，写入仍需面板逐项确认。 */
export function proposalFor(review: Review, issue: QualityIssue) {
  const { doc } = review, { layer, repair } = issue;
  if (!layer || !repair || doc.script?.code.trim() || useProjectStore.getState().template?.animation?.issues.length) return;
  const source = doc.layers.find((l) => l.id === layer);
  if (!source || source.locked || source.hidden) return;
  if (repair.type === 'sound') {
    if (issue.code !== 'offset' || repair.at !== issue.at || !issue.sound || !doc.sounds.some((s) => s.id === issue.sound)) return;
  } else if (source.type !== 'player' || (repair.type === 'ground' ? review.partialGround || issue.code !== 'float' : issue.code !== 'slide')) return;
  return repair;
}

/** 此处只按固定白名单拣字段。不要展开 review、issue 或 media，不能外送工程文字、本机编号、错误和原始修改参数。 */
export function safeQualityResult(review: Review, limit = 100, offset = 0) {
  const { report, doc } = review;
  const start = Number.isSafeInteger(offset) ? Math.max(0, offset) : 0;
  const count = Number.isSafeInteger(limit) ? Math.max(1, Math.min(100, limit)) : 100;
  const layers = new Set(doc.layers.map((l) => l.id));
  const sounds = new Set(doc.sounds.map((s) => s.id));
  const issues = report.issues.slice(start, start + count).flatMap((issue, i) => {
    const { code, at, until, layer, other, sound, amount } = issue;
    if (!QUALITY_CODES.includes(code) || !Number.isFinite(at) || at < 0 || at > MAX_ANIMATION_DURATION) return [];
    const action = proposalFor(review, issue)?.type;
    return [{
      index: start + i, code, at, verified: observed(code),
      ...(until !== undefined && Number.isFinite(until) && until >= at && until <= MAX_ANIMATION_DURATION && { until }),
      ...(layer && layers.has(layer) && LAYER_ID_RE.test(layer) && { layer }),
      ...(other && layers.has(other) && LAYER_ID_RE.test(other) && { other }),
      ...(sound && sounds.has(sound) && LAYER_ID_RE.test(sound) && { sound }),
      ...((code === 'offset' || code === 'float') && amount !== undefined && Number.isFinite(amount) && { amount }),
      ...((action === 'sound' || action === 'plant' || action === 'ground') && { action }),
    }];
  });
  return {
    revision: review.revision, samples: report.samples, sparse: report.sparse, limited: report.limited || report.uncheckedFeet > 0, skippedScript: report.skippedScript,
    partialMedia: review.partialMedia, partialGround: review.partialGround, total: report.issues.length, issues,
  };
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
export function locateIssue(review: Review, issue: QualityIssue, side = false, point: 'start' | 'end' | 'sound' = 'start'): boolean {
  if (!currentReview(review) || userBusy() || !review.report.issues.includes(issue)) return false;
  const clip = issue.sound && review.doc.sounds.find((s) => s.id === issue.sound);
  const t = point === 'sound' && clip ? clip.at : point === 'end' ? issue.until ?? issue.at : issue.at;
  if (t < 0 || t > docDuration(review.doc)) return false;
  const ids = [issue.other, issue.layer].filter((id): id is string => id !== undefined);
  const ui = useAnimationUi.getState();
  if (ui.inside) ui.setInside(null);
  const selected = selectForUser(review.doc, { ids, t });
  if ('error' in selected) return false;
  if (issue.sound) ui.selectSound(issue.sound);
  useAnimationUi.setState({ zoom: null, view: 'keys' });
  useAreas.setState({ query: '', tab: issue.sound ? 'sound' : issue.code === 'jump' && !issue.layer ? 'camera' : null });
  setView(side ? 'right' : null, side);
  return true;
}

/** A → B → A 的闪切：主画布看短暂出现的 B，旁边固定同一时刻的 A，不改分镜。 */
export function compareCut(review: Review, issue: QualityIssue): boolean {
  if (issue.code !== 'flash' || issue.until === undefined) return false;
  const scene = review.doc.layers.find((l) => l.id === issue.layer);
  if (scene?.type !== 'group' || !scene.shots || !scene.camera || !locateIssue(review, issue)) return false;
  selectMonitor({ scene: scene.id, camera: cameraIdAt(scene, issue.until, docDuration(review.doc)) });
  return true;
}

/** 只执行当前检查生成的操作，不接受工程或剪贴板提供的修改。所有写入经编辑器的现有命令，可一步撤销。 */
export async function repairIssue(review: Review, issue: QualityIssue): Promise<boolean> {
  const { layer } = issue;
  const repair = proposalFor(review, issue);
  if (!layer || !repair || !currentReview(review) || userBusy() || !review.report.issues.includes(issue) || declined(review, issue)) return false;
  const ok = repair.type === 'sound' ? await dispatch('animUpdateSound', { id: issue.sound, patch: { at: repair.at } })
    : repair.type === 'plant' ? await dispatch('animPlantFeet', { layer, from: repair.from, to: repair.to, keep: true })
      : await dispatch('animSetPropValues', { layer, values: { y: repair.y }, t: issue.at, record: false });
  const next = useProjectStore.getState();
  if (ok !== true || !next.template?.animation || next.epoch !== review.epoch || next.revision !== review.revision + 1) return false;
  if (next.output === review.output && currentStamp() === review.stamp) keepDecisions(review, next.template.animation.doc);
  return true;
}
