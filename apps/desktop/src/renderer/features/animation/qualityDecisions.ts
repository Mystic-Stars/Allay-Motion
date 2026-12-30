// 拒绝是本机检查的界面状态，既不写入工程，也不向客户端透露。文档换了只在本面板接受其他项时延续。
import { staleContacts } from '../../../shared/animation/contact-tracks';
import type { QualityIssue } from '../../../shared/animation/quality-timeline';
import { isKeyed, type AnimationDoc } from '../../../shared/animation/schema';
import type { Review } from './qualityReview';

type Decisions = Pick<Review, 'epoch' | 'output' | 'stamp'> & { skipped: ReadonlySet<string> };
const decisions = new WeakMap<AnimationDoc, Decisions>();

function signature(review: Review, issue: QualityIssue): string {
  const item = issue.media === undefined ? undefined : review.media[issue.media];
  return JSON.stringify([issue.code, issue.layer, issue.other, issue.sound, issue.at, issue.until, issue.amount, issue.repair, item?.kind, item?.id]);
}

function skippedFor(review: Review): ReadonlySet<string> | undefined {
  const saved = decisions.get(review.doc);
  if (saved?.epoch === review.epoch && saved.output === review.output && saved.stamp === review.stamp) return saved.skipped;
}

export function declined(review: Review, issue: QualityIssue): boolean {
  return skippedFor(review)?.has(signature(review, issue)) ?? false;
}

export function changeDecision(review: Review, issue: QualityIssue, decline: boolean) {
  if (!review.report.issues.includes(issue)) return;
  const skipped = new Set(skippedFor(review));
  if (decline) skipped.add(signature(review, issue));
  else skipped.delete(signature(review, issue));
  decisions.set(review.doc, { epoch: review.epoch, output: review.output, stamp: review.stamp, skipped });
}

/** 不按列表行号传递拒绝状态，防止改一条音效导致排序变化、下次检查把另一条隐藏。 */
export function keepDecisions(review: Review, next: AnimationDoc) {
  const skipped = skippedFor(review);
  if (skipped?.size) decisions.set(next, { epoch: review.epoch, output: review.output, stamp: review.stamp, skipped });
}

export interface AppliedCorrection { before: Review; issue: QualityIssue }
export type ReviewOutcome = 'aligned' | 'targets' | 'grounded' | 'remains' | 'unchecked';

/** 必须完成同范围、同资源、紧接着一次写入的复查。仅凭写入命令成功或条目消失都不能判断已修好。 */
export function reviewOutcome({ before, issue }: AppliedCorrection, after: Review): ReviewOutcome {
  const { repair, layer, sound } = issue;
  if (!repair || !layer || after.epoch !== before.epoch || after.revision !== before.revision + 1 ||
      after.output !== before.output || after.stamp !== before.stamp || after.range.from !== before.range.from ||
      after.range.to !== before.range.to || after.report.skippedScript) return 'unchecked';
  if (after.report.issues.some((other) => other.code === issue.code && other.layer === layer && other.sound === sound &&
    other.at <= (issue.until ?? issue.at) && issue.at <= (other.until ?? other.at))) return 'remains';
  if (repair.type === 'sound') {
    const prior = before.doc.sounds.find((s) => s.id === sound);
    const next = after.doc.sounds.find((s) => s.id === sound);
    if (!prior || !next || JSON.stringify({ ...prior, at: repair.at }) !== JSON.stringify(next)) return 'unchecked';
    return 'aligned';
  }
  const role = after.doc.layers.find((l) => l.id === layer);
  if (role?.type !== 'player') return 'unchecked';
  if (repair.type === 'ground') {
    if (after.partialGround || role.props.y !== repair.y) return 'unchecked';
    const contact = after.report.contacts.get(layer);
    return contact?.some((t) => t >= issue.at && t <= (issue.until ?? issue.at)) ? 'grounded' : 'unchecked';
  }
  if (!role.contacts?.spans.some((s) => s.kind === 'feet' && s.from <= repair.from && s.to >= repair.to) ||
      staleContacts(after.doc, layer).some((s) => s.kind === 'feet' && s.from < repair.to && s.to > repair.from)) return 'unchecked';
  for (const foot of ['leftFoot', 'rightFoot'] as const) {
    if (!role.ik?.[foot] || role.ik[foot]?.target) return 'unchecked';
    for (const axis of ['X', 'Y', 'Z'] as const) {
      const goal = role.props[`${foot}Goal${axis}`];
      if (!isKeyed(goal) || !goal.keys.some((k) => k.t >= repair.from - 1e-4 && k.t <= repair.to + 1e-4)) return 'unchecked';
    }
  }
  // 有 IK 之后无法只靠普通关节曲线确认像素中的脚底接触，单列为已核对目标，仍需看片。
  return 'targets';
}
