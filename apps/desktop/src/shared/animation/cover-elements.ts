// 封面标注只生成普通图层。样张和实际插入共用这里的几何、文字和取景。
import type { z } from 'zod';
import type { FrameSize } from './cover-framing';
import { arrow, heartRow } from './cover-marks';
import { lettering, type LetteringId } from './cover-type';
import { uniqueLayerId } from './layers';
import { LayerSchema, type AnimationDoc } from './schema';
import { stageSize } from './stage-geometry';

export const ELEMENT_IDS = ['arrow-red', 'arrow-white', 'focus', 'divider', 'nameplate', 'speech', 'episode', 'timer', 'hearts', 'last-heart', 'burst', 'sparkles'] as const;
export type CoverElementId = (typeof ELEMENT_IDS)[number];
type Label = (key: string) => string;
type Part = z.input<typeof LayerSchema>;
const ink = '#140F24';
const points = (pairs: [number, number][]) => pairs.map(([x, y]) => ({ x, y }));

/** 长、短半径交替，外尖错落的光爆和四角星都能在画布上继续改节点。 */
function rays(count: number, radius: number, inner: number) {
  return Array.from({ length: count * 2 }, (_, i) => {
    const a = i * Math.PI / count;
    const r = i % 2 ? inner : count > 4 && i % 4 ? radius * 0.78 : radius;
    // 轴上的点统一为 0，避免负零在保存后改变。
    return { x: Math.round(Math.cos(a) * r) || 0, y: Math.round(Math.sin(a) * r) || 0 };
  });
}

function parts(id: CoverElementId, frame: FrameSize, label: Label): Part[] {
  const { width, height } = frame;
  const name = label(`cover.elements.names.${id}`);
  const text = (style: LetteringId, size: number, fit: number, x = 0, y = 0): Part => ({
    id: 'caption', name: label('cover.elements.text'), type: 'text', text: label(`cover.elements.copy.${id}`),
    size, ...lettering(style, fit), props: { x, y },
  });
  const badge = (w: number, x: number, edge: string, rotZ = 0): Part => ({
    id, name, type: 'rect', width: w, height: 232, radius: 36, color: ink, stroke: { color: edge, width: 14 },
    props: { x, y: Math.round(height / 2 - 192), rotZ },
  });
  switch (id) {
    case 'arrow-red': return [arrow(id, name, 0, 0, 1.48, 17)];
    case 'arrow-white': {
      const white = arrow(id, name, 0, 0, 1.48, -17, '#FFFFFF');
      return [{ ...white, props: { ...white.props, scaleX: -1 } }];
    }
    case 'focus':
      // 不闭合就只画描边，圈内仍能看到要强调的东西。
      return [{
        id, name, type: 'shape', color: '#FF2C28', closed: false, stroke: { color: '#FF2C28', width: 47 },
        points: [
          { x: 206, y: 183, out: { x: -159, y: 109 } }, { x: -330, y: 24, in: { x: 39, y: 180 }, out: { x: -83, y: -361 } },
          { x: 313, y: -58, in: { x: -89, y: -273 }, out: { x: 60, y: 203 } }, { x: -87, y: 248, in: { x: 162, y: 65 } },
        ], props: { rotZ: 10 },
      }];
    case 'divider':
      return [{
        id, name, type: 'shape', color: '#FFEF6B', stroke: { color: ink, width: 14 },
        points: points([[86, 570], [182, 570], [-8, 26], [124, 71], [-95, -570], [-185, -570], [-4, -32], [-135, -77]]),
        props: { scaleY: height / 1080 },
      }];
    case 'nameplate':
      return [{
        id, name, type: 'shape', color: ink, stroke: { color: '#54EFFA', width: 16 }, props: {},
        points: points([[-422, -85], [-422, 85], [-388, 85], [-388, 119], [388, 119], [388, 85], [422, 85], [422, -85], [388, -85], [388, -119], [-388, -119], [-388, -85]]),
      }, text('ore', 18, 710)];
    case 'speech':
      return [{
        id, name, type: 'shape', color: '#FFFFFF', stroke: { color: ink, width: 22 }, props: { rotZ: 5 },
        points: points([[-438, 138], [-377, 202], [378, 202], [438, 138], [438, -89], [378, -141], [-111, -141], [-295, -263], [-254, -141], [-377, -141], [-438, -89]]),
      }, text('lava', 25, 720, 0, 34)];
    case 'episode':
      return [badge(540, Math.round(322 - width / 2), '#FFC432', 6), text('treasure', 19, 448)];
    case 'timer':
      return [badge(664, Math.round(width / 2 - 392), '#F7F7FF'),
        { type: 'ellipse', id: 'lamp', name: label('cover.elements.light'), width: 85, height: 85, color: '#FF3340', props: { x: -231 } },
        text('snow', 20, 422, 52)];
    case 'hearts':
    case 'last-heart': return heartRow(name, frame, 10, id === 'hearts' ? 10 : 1);
    case 'burst':
      return [{
        id, name, type: 'shape', points: rays(14, 430, 156), color: '#FFDA21',
        gradient: { type: 'radial', from: '#FFFFF3', to: '#FFB600' }, stroke: { color: '#FF8021', width: 12 }, props: { rotZ: 9 },
      }];
    case 'sparkles':
      return ([[0, 0, 252], [-241, 153, 112], [234, -117, 136]] as const).map(([x, y, r], i): Part => ({
        id: 'spark-' + i, name, type: 'shape', points: rays(4, r, r * 0.27), color: '#FFFEE3',
        stroke: { color: '#FFC72A', width: 14 }, props: { x, y },
      }));
  }
}

/** 只在传入的草稿末尾追加。第一层带着其余部件一起移动、缩放，文字仍然可以单独编辑。 */
export function addCoverElement(doc: AnimationDoc, output: FrameSize, design: CoverElementId, label: Label): string {
  const root = uniqueLayerId(doc, design);
  const taken = new Set([root]);
  const layers = parts(design, stageSize(output), label).map((part, i) => {
    if (!i) return LayerSchema.parse({ ...part, id: root, pinned: true });
    const id = uniqueLayerId(doc, part.id, taken);
    taken.add(id);
    return LayerSchema.parse({ ...part, id, parent: root });
  });
  doc.layers.push(...layers);
  return root;
}
