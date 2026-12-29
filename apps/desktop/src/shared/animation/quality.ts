// 两个入口共用这套抽样。界面分批消费生成器；本地取帧只在请求的时刻附近做小范围检查。
// 从不运行文档中的脚本。时间、门限、抽样顺序、每个问题的定位都只取决于输入。
import type { ProjectMediaItem } from '../project-media';
import { compositionPath, insideClock } from './composition-time';
import type { EaseEval } from './edit';
import type { GroundStructure } from './ground';
import { floorAt, groundGap, inTorso, personAt, slideDistance, torsosOverlap, weaponAt, type Floor, type Person, type Weapon } from './quality-pose';
import { hasSolo, mediaIssues, timelineIssues, type QualityIssue, type QualityRange } from './quality-timeline';
import { resolveShared } from './resolve';
import type { AnimationDoc, Layer } from './schema';
import { cameraDistance, corners, layerFrames, stageSize, type LayerFrame } from './stage-geometry';

export interface QualityOptions {
  range?: QualityRange;
  /** 按需取帧的时刻。不给就扫描整段或工作区。 */
  times?: readonly number[];
  /** 按图层 ID 索引，只取文档已经引用的结构。 */
  structures?: ReadonlyMap<string, GroundStructure>;
  media?: readonly ProjectMediaItem[];
}
export interface QualityReport {
  issues: QualityIssue[];
  samples: number;
  sparse: boolean;
  skippedScript: boolean;
  limited: boolean;
}
export interface QualityOutput { width: number; height: number; fps: number }

const RATE = 12;
const MAX_PAIRS_PER_AXIS = 48;

/** 大工程等距抽几个完整的小窗口，窗口之间不比较位移。不能用两张相隔几秒的图判断脚滑。 */
function sampleTimes(range: QualityRange, layers: number, times?: readonly number[]) {
  const { from, to } = range;
  const samples = new Set<number>();
  const add = (t: number) => {
    if (t >= from && t < to) samples.add(Math.round(t * 1e6) / 1e6);
  };
  if (times) {
    for (const t of times) for (let i = -6; i <= 6; i++) add(Math.max(from, Math.min(to - 1e-6, t + i / RATE)));
    return { samples: [...samples].sort((a, b) => a - b), sparse: false };
  }
  const total = Math.ceil((to - from) * RATE);
  const max = Math.min(1440, Math.floor(48_000 / Math.max(1, layers)));
  if (total <= max) {
    for (let i = 0; i < total; i++) add(from + i / RATE);
  } else {
    const windows = Math.floor(max / RATE);
    for (let w = 0; w < windows; w++) {
      const start = from + (to - from - 1) * w / (windows - 1);
      for (let i = 0; i < RATE; i++) add(start + i / RATE);
    }
  }
  return { samples: [...samples], sparse: total > max };
}

function outside(f: LayerFrame, stage: ReturnType<typeof stageSize>): boolean {
  const p = corners(f);
  // 整个框越界才提示，留出画幅 3% 的估计余量。
  const x = stage.width * 0.53, y = stage.height * 0.53;
  return p.every((a) => a.x > x) || p.every((a) => a.x < -x) || p.every((a) => a.y > y) || p.every((a) => a.y < -y);
}

interface Space {
  players: Person[];
  weapons: Weapon[];
  floors: Floor[];
  scene: string | null;
}
type Mark = (issue: QualityIssue, minSeconds: number) => void;

/** 同一对对象只提一次。短暂的交错、挥击接触不提示。 */
function intersections({ players, weapons, scene }: Space, at: number, mark: Mark) {
  for (const [i, a] of players.entries()) {
    const layer = a.layer.id;
    if (a.grips.some((p) => inTorso(p, a))) mark({ code: 'weapon', at, layer }, 0.2);
    if (!scene) continue;
    for (const [j, b] of players.entries()) {
      if (i === j) continue;
      const other = b.layer.id;
      if (i < j && torsosOverlap(a, b)) mark({ code: 'body', at, layer, other }, 0.3);
      if (a.grips.some((p) => inTorso(p, b))) mark({ code: 'weapon', at, layer, other }, 0.2);
    }
    for (const w of weapons) if (inTorso(w.point, a)) mark({ code: 'weapon', at, layer: w.id, other: layer }, 0.2);
  }
}

const still = (l: Layer) => !l.links && !l.path && !l.attach && Object.values(l.props).every((v) => typeof v === 'number');

/** 不替换任何手填的脚部目标、Y 轨或参数。踩实只在平地且还没编辑过腿部时提供。 */
function footRepair(l: Layer, sceneHasGround: boolean, duration: number): boolean {
  if (l.type !== 'player' || l.locked || l.links || l.ik || l.contacts || l.overlays || l.motionClips || l.sway || l.speed <= 0 || sceneHasGround) return false;
  if (l.action !== 'walk' && l.action !== 'run') return false;
  if (Object.keys(l.props).some((p) => /^(?:(?:left|right)(?:Foot|Leg|Knee)|fall|rot[ZX]|scale[XYZ]|stretch)/.test(p))) return false;
  return (l.props.y === undefined || typeof l.props.y === 'number') && ((l.to ?? duration) - (l.from ?? 0)) * l.speed * (l.action === 'run' ? 1.65 : 1) < 65;
}

/** 聚合连续的抽样，取每个对象每类问题持续最久的一次。 */
function occurrences() {
  const current = new Map<string, { start: QualityIssue; last: number }>();
  const longest = new Map<string, QualityIssue>();
  const mark: Mark = (issue, minSeconds) => {
    const key = issue.code + '/' + issue.layer + '/' + (issue.other ?? '');
    let run = current.get(key);
    if (!run || issue.at - run.last > 1.25 / RATE) {
      run = { start: issue, last: issue.at };
      current.set(key, run);
    }
    run.last = issue.at;
    const span = issue.at - run.start.at;
    if (span + 1e-6 < minSeconds) return;
    const old = longest.get(key);
    if (!old || span > (old.until ?? old.at) - old.at) longest.set(key, { ...run.start, until: issue.at });
  };
  return { mark, longest };
}

export function* inspectAnimation(doc: AnimationDoc, output: QualityOutput, ease: EaseEval, options: QualityOptions = {}): Generator<number, QualityReport> {
  const resolved = resolveShared(doc);
  const duration = resolved.duration;
  const range = options.range ?? { from: 0, to: duration };
  const { samples, sparse } = sampleTimes(range, resolved.layers.length, options.times);
  const issues = [...mediaIssues(doc, output.fps, ease, options.media ?? []), ...timelineIssues(doc, output.fps, range)];
  const skippedScript = !!doc.script?.code.trim();
  const report = { issues, samples: 0, sparse: false, skippedScript, limited: false };
  if (!skippedScript) {
    const index = new Map(doc.layers.map((l, i) => [l.id, i]));
    const solo = hasSolo(doc);
    const matte = new Set(doc.layers.map((l) => l.matte?.source));
    const cell = new Set(doc.layers.filter((l) => l.type === 'cell').map((l) => l.parent));
    const candidates = resolved.layers.flatMap((l, i) => {
      if (!['player', 'entity', 'item', 'block', 'text', 'image', 'structure'].includes(l.type)) return [];
      if (l.repeat || l.matte || l.attach || l.hidden || matte.has(l.id) || ('shatter' in l && l.shatter) || (l.type === 'image' && (l.referenceOnly || (!l.image && !l.video)))) return [];
      const path = compositionPath(doc, l.parent ?? null);
      const scene = path.at(-1);
      const parents: number[] = [];
      for (let id = l.parent; id; ) {
        const parent = index.get(id);
        if (parent === undefined) break;
        const p = doc.layers[parent]!;
        if (p.attach || p.matte || matte.has(p.id) || p.hidden || p.repeat) return [];
        parents.push(parent);
        id = p.parent;
      }
      return [{ l, i, path, parents, scene: scene?.scene3d ? scene : null }];
    });
    const editable = new Set(candidates.filter((c) => !c.parents.some((i) => doc.layers[i]!.locked) && !c.path.some((p) => p.remap || p.offset)).map((c) => c.l.id));
    const bases = new Map<string, number>();
    for (const c of candidates) if (c.scene && (c.l.type === 'structure' || c.l.type === 'block')) bases.set(c.scene.id, (bases.get(c.scene.id) ?? 0) + 1);
    const stage = stageSize(output);
    const cameraZ = cameraDistance(resolved, stage.height);
    const { mark, longest } = occurrences();
    const history = new Map<string, { t: number; person: Person }>();
    report.sparse = candidates.length > 0 && sparse;
    if (candidates.length) for (const [n, at] of samples.entries()) {
      report.samples++;
      const frames = layerFrames(resolved, at, ease, stage.height, true);
      const spaces = new Map<string | undefined, Space>();
      for (const { l, i, path, scene, parents } of candidates) {
        const f = frames[i]!;
        if (!f.visible || f.opacity < 0.2 || (solo && !f.solo) || parents.some((p) => frames[p]!.opacity < 0.2)) continue;
        const behind = cameraZ !== null && !f.plane && f.z - Math.max(f.halfH, f.halfW) > cameraZ;
        const isOff = l.type !== 'structure' && (behind || outside(f, stage));
        if (isOff) {
          mark({ code: 'outside', at, layer: l.id }, 0.45);
          continue;
        }
        if (l.type !== 'structure' && l.type !== 'block' && l.type !== 'item' && l.type !== 'player' && l.type !== 'entity') continue;
        let space = spaces.get(l.parent);
        if (!space) {
          space = { players: [], weapons: [], floors: [], scene: scene?.id ?? null };
          spaces.set(l.parent, space);
        }
        const t = insideClock(path, at, ease);
        if (l.type === 'player' || l.type === 'entity') {
          if (space.players.length >= MAX_PAIRS_PER_AXIS) { report.limited = true; continue; }
          const p = personAt(l, f, t, ease);
          if (p) space.players.push(p);
        } else if ((l.type === 'structure' || l.type === 'block') && scene && !cell.has(l.id)) {
          const surface = options.structures?.get(l.id);
          if (!surface) continue;
          const floor = floorAt(l, f, t, ease, surface);
          if (floor) space.floors.push(floor);
        } else if (l.type === 'item' && scene) {
          const weapon = weaponAt(l, f, t, ease);
          if (!weapon) continue;
          if (space.weapons.length < MAX_PAIRS_PER_AXIS) space.weapons.push(weapon);
          else report.limited = true;
        }
      }
      for (const space of spaces.values()) {
        intersections(space, at, mark);
        for (const p of space.players) {
          const layer = p.layer.id;
          const i = index.get(layer)!;
          const source = doc.layers[i]!;
          const prev = history.get(layer);
          history.set(layer, { t: at, person: p });
          if (!prev || at - prev.t > 1.25 / RATE) continue;
          const gap = groundGap(p, space.floors);
          if (gap !== null && gap >= 0.2 && gap < 4 && Math.abs(p.center[1] - prev.person.center[1]) < 0.025 * p.unit) {
            const floor = space.floors[0]?.layer;
            const canLower = editable.has(layer) && !source.locked && source.type === 'player' && !source.ik && !source.contacts && !source.motionClips && !source.overlays && (source.action === 'idle' || source.action === 'still') &&
              still(source) && space.scene && bases.get(space.scene) === 1 && floor && still(floor) &&
              (floor.from ?? 0) <= (source.from ?? 0) && (floor.to ?? duration) >= (source.to ?? duration) &&
              !Object.keys(source.props).some((k) => /(?:Leg|Knee|Foot|^rot[ZX])/.test(k));
            mark({ code: 'float', at, layer, amount: gap, ...(canLower && { repair: { type: 'ground' as const, y: p.center[1] - gap * p.unit } }) }, 0.42);
          } else if ((gap === null || Math.abs(gap) < 0.12) && slideDistance(prev.person, p) >= 0.125) {
            const canPlant = editable.has(layer) && footRepair(source, !!space.scene && bases.has(space.scene), duration);
            mark({ code: 'slide', at, layer, ...(canPlant && { repair: { type: 'plant' as const } }) }, 0.08);
          }
        }
      }
      yield (n + 1) / samples.length;
    }
    issues.push(...longest.values());
  }
  issues.sort((a, b) => a.at - b.at);
  return report;
}
