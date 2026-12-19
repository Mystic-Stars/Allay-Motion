import type { SetupContext } from '@allay/template-sdk';
import { showcase } from '../../_lib/src/showcase';
import { str } from '../../_lib/src/gui-kit';
import type { RefSegments } from '../../_lib/src/ref-track';

type Node = InstanceType<SetupContext['THREE']['Object3D']>;

// 左上为原点。多层边框合批，头像和文字用各自的模型与字体。
export function roster(ctx: SetupContext, seg: RefSegments, cues: readonly number[]) {
  const s = showcase(ctx, seg);
  const { params } = ctx;
  const page = s.group(-320, -180);
  cues.forEach((f, i) => s.cue(f, i ? `sound${i + 1}` : 'sound'));
  function ink(parent: Node, capacity: number, z = 0) {
    const q = s.keep(s.quads(capacity, null, z));
    parent.add(q.object);
    let i = 0;
    function rect(x: number, y: number, w: number, h: number, color: string, opacity = 1) {
      q.rect(i, x, y, w, h);
      q.color(i++, color, opacity);
    }
    function bevel(x: number, y: number, w: number, h: number, edge: number, fill: string, top: string, bottom: string) {
      rect(x, y, w, h, fill);
      rect(x, y, w - edge, edge, top);
      rect(x, y + edge, edge, h - edge * 2, top);
      rect(x + edge, y + h - edge, w - edge, edge, bottom);
      rect(x + w - edge, y + edge, edge, h - edge * 2, bottom);
    }
    return { rect, bevel, q };
  }
  function label(parent: Node, text: string, x: number, y: number, size: number, width: number, color = '#FFFFFF', depth = 1.5) {
    const g = s.group(x, y, 60, parent);
    if (depth) s.label(g, '', depth, depth, size, width, '#160F1F', 'center', text, 'font');
    s.label(g, '', 0, 0, size, width, color, 'center', text, 'font');
    return g;
  }
  async function head(parent: Node, key: string, x: number, y: number, width: number) {
    const skin = params[key];
    const model = skin && typeof skin === 'object' && !Array.isArray(skin) ? skin : null;
    const skull = await ctx.resources.entity('minecraft:player_head', {
      optional: true,
      skin: model?.source === 'user' && typeof model.id === 'string'
        ? { source: 'user', id: model.id, model: model.model === 'slim' ? 'slim' : 'wide' }
        : model?.model === 'slim' ? { source: 'default', model: 'slim' } : null,
    }) ?? await ctx.resources.entity('minecraft:player_head', { optional: true });
    const g = s.group(x, y, 35, parent);
    if (skull) {
      const shadow = ink(g, 1, -width * .62);
      shadow.rect(2 - width / 2, 2 - width / 2, width, width, '#120E20', .72);
      shadow.q.commit();
      // 头颅以底面中心为原点，边长为半个方块。
      skull.object.scale.setScalar(2 * width);
      skull.object.position.y = -width / 2;
      g.add(skull.object);
    }
    return g;
  }
  function pointer(parent: Node) {
    // 斜边按扫描行取交点，箭杆右下伸出，白芯保留左下的凹角。
    const g = s.group(15.5, 7.5, 180, parent);
    const { rect, q } = ink(g, 110);
    function shape(points: readonly (readonly [number, number])[], color: string) {
      for (let y = .5; y < 32; y++) {
        const cuts: number[] = [];
        points.forEach(([x0, y0], i) => {
          const [x1, y1] = points[(i + 1) % points.length]!;
          if ((y0 > y) !== (y1 > y)) cuts.push(x0 + (x1 - x0) * (y - y0) / (y1 - y0));
        });
        cuts.sort((a, b) => a - b);
        for (let j = 0; j + 1 < cuts.length; j += 2) {
          rect(cuts[j]!, y - .5, cuts[j + 1]! - cuts[j]!, 1, color);
        }
      }
    }
    shape([[0, 0], [20, 19], [20, 21], [12, 21], [16, 29], [10, 32], [6, 23], [0, 29]], '#070707');
    shape([[1.7, 3.8], [18, 19.5], [10, 19.5], [14, 28.5], [11, 30], [6.6, 20.5], [1.7, 25]], '#FFFFFF');
    q.commit();
  }
  function run(draw: (f: number) => void) {
    return { duration: s.duration, cutTime: null, dispose: s.dispose, update(t: number) {
      const { f, visible } = s.sample(t);
      s.root.visible = visible;
      draw(f);
    } };
  }
  return { ...s, page, ink, head, label, pointer, run, text: (key: string) => str(params[key], '') };
}
