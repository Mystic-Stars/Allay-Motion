import type { SetupContext } from '@allay/template-sdk';
import { showcase } from '../../_lib/src/showcase';
import { bool, str } from '../../_lib/src/gui-kit';
import type { RefSegments } from '../../_lib/src/ref-track';

type Node = InstanceType<SetupContext['THREE']['Object3D']>;

// 左上为原点。多层边框合批，头像和文字用各自的模型与字体。
export function roster(ctx: SetupContext, seg: RefSegments, cues: readonly number[]) {
  const s = showcase(ctx, seg);
  const { params, stage } = ctx;
  const page = s.group(-stage.width / (2 * s.fit), -stage.height / (2 * s.fit));
  cues.forEach((f, i) => s.cue(f, i ? `sound${i + 1}` : 'sound'));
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
      // 头颅以底面中心为原点，边长为半个方块。
      skull.object.scale.setScalar(2 * width);
      skull.object.position.y = -width / 2;
      g.add(skull.object);
    }
    return g;
  }
  function backdrop(shader: string) {
    if (bool(params.background, false)) s.backdrop(shader, {}).renderOrder = -100;
  }
  function run(draw: (f: number) => void) {
    return { duration: s.duration, cutTime: null, dispose: s.dispose, update(t: number) {
      const { f, visible } = s.sample(t);
      s.root.visible = visible;
      draw(f);
    } };
  }
  return { ...s, page, head, label, backdrop, run, text: (key: string) => str(params[key], '') };
}
