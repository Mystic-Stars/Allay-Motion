// 外部检查清单不串联任何工程文字、素材编号、路径或报错。复制时只给数组下标；授权的取帧客户端已有图层 ID。
import { observed, type QualityCode, type QualityIssue } from './quality-timeline';
import type { AnimationDoc } from './schema';

const notes: Record<QualityCode, string> = {
  slide: 'Both feet move horizontally near their resting height. Check foot contact and stride.',
  float: 'Both soles appear above the ground. Check height from the side.',
  body: 'Torso estimates overlap. Check depth from the top or side.',
  weapon: 'A weapon center or grip appears inside a torso. Check arm pose and depth.',
  outside: 'The projected bounds appear entirely outside the camera. Check framing.',
  jump: 'Camera keys change sharply within two frames. Check whether the cut is intentional.',
  flash: 'An intervening shot lasts at most two frames before returning to the same camera. Review both cuts.',
  offset: 'The linked sound starts at a different time from its planned event.',
  lostCue: 'The planned event has no corresponding sound clip.',
  stale: 'Foot contact inputs have changed. Review the generated contact range before recalculating.',
  missing: 'A media reference cannot be resolved. Relink the source in the app.',
  changed: 'A media reference has changed. Check the source in the app.',
};

function qualityLine(issue: QualityIssue, doc: AnimationDoc, exposeIds: boolean) {
  const layers = [issue.layer, issue.other].flatMap((id) => {
    if (!id) return [];
    const i = doc.layers.findIndex((l) => l.id === id);
    if (i < 0) return [];
    return [exposeIds ? id : `layers[${i}]`];
  });
  const sound = issue.sound ? doc.sounds.findIndex((s) => s.id === issue.sound) : -1;
  if (sound !== -1) layers.push(`sounds[${sound}]`);
  const at = issue.at.toFixed(3) + (issue.until !== undefined ? '–' + issue.until.toFixed(3) : '') + 's';
  const amount = issue.amount === undefined ? '' : issue.code === 'offset' ? ` (${issue.amount} ms)` : ` (${issue.amount.toFixed(2)} blocks)`;
  return [observed(issue.code) ? 'Document' : 'Estimate', at, ...layers, notes[issue.code] + amount].join(' · ');
}

export function qualityChecklist(doc: AnimationDoc, issues: readonly QualityIssue[]): string {
  return issues.map((issue) => qualityLine(issue, doc, false)).join('\n');
}

/** 只回复请求时刻附近有依据的提示，给已有的素材遗漏诊断让位。 */
export function frameQualityNotes(doc: AnimationDoc, issues: readonly QualityIssue[], times: readonly number[], limit: number): string[] {
  const out: string[] = [];
  for (const issue of issues) {
    if (out.length >= limit) break;
    if (issue.media !== undefined) continue;
    const end = issue.until ?? issue.at;
    if (times.some((t) => t >= issue.at - 0.18 && t <= end + 0.18)) out.push(qualityLine(issue, doc, true).slice(0, 500));
  }
  return out;
}
