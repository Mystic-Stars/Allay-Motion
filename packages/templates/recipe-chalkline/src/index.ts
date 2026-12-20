import type { SetupContext, TemplateModule } from '@allay/template-sdk';
import { bool, createGui, fontOf, num, str, type Gui } from '../../_lib/src/gui-kit';
import { formulaEvents, formulaPosition, formulaScale } from '../../_lib/src/nine-grid';
import { recipeClock, recipeInk, recipePiece } from '../../_lib/src/recipe-grid';
import { chalkPaper } from './paper';

const SEG = { inStart: 1, inEnd: 51, outStart: 212, outEnd: 235 };

type IconPose = { size: number; angle: number; x: number; y: number; tint: [number, number, number] };

// 默认物品取资源栈的 GUI 实例，按实拍色块外轮廓调整，不影响替换的物品。
export function iconPose(id: string, result: boolean, style: boolean): IconPose {
  if (style && result && id === 'minecraft:crossbow') return { size: 70, angle: 62, x: 1, y: -3, tint: [1, .7, 2.9] };
  if (style && !result) {
    if (id === 'minecraft:diamond') return { size: 42.5, angle: 0, x: 0, y: 0, tint: [1, 1, 1] };
    if (id === 'minecraft:golden_apple') return { size: 42, angle: 15, x: 0, y: -1, tint: [1, .79, .84] };
    if (id === 'minecraft:lapis_lazuli') return { size: 43, angle: 16, x: 0, y: -1, tint: [.8, .7, 1.1] };
    if (id === 'minecraft:dragon_breath') return { size: 47, angle: -33, x: 0, y: 0, tint: [.54, .018, .25] };
  }
  return { size: result ? 76 : 47, angle: 0, x: 0, y: 0, tint: [1, 1, 1] };
}

async function token(ctx: SetupContext, gui: Gui, key: string, x: number, y: number, count: number) {
  const result = key === 'result';
  const pose = iconPose(str(ctx.params[key], ''), result, bool(ctx.params.styleItems, true));
  const piece = await recipePiece(ctx, gui, key, x, y, pose.size, count, result ? 79 : 52);
  const model = piece.holder.children[0];
  if (model && pose.angle) {
    model.rotation.z += pose.angle * Math.PI / 180;
    model.position.x += pose.x;
    model.position.y -= pose.y;
    model.traverse((node) => {
      if (!(node instanceof ctx.THREE.Mesh)) return;
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      for (const m of materials) if (m instanceof ctx.THREE.MeshBasicMaterial) {
        m.color.r *= pose.tint[0];
        m.color.g *= pose.tint[1];
        m.color.b *= pose.tint[2];
      }
    });
  }
  return {
    present: piece.present,
    show(f: number, frame: number, start: number) {
      const k = formulaScale(f, frame, start, result);
      piece.pose(k, k * (result ? 1.01 : 1.04), k * (result ? 1.015 : .94));
    },
  };
}

function recess(ink: ReturnType<typeof recipeInk>, x: number, y: number, size: number, edge: number) {
  const l = x - size / 2, t = y - size / 2;
  ink.rect(l, t, size, size, '#8A8A8A');
  ink.rect(l, t, edge, size - edge, '#303030');
  ink.rect(l, t, size - edge, edge, '#303030');
  ink.rect(l + edge, t + size - edge, size - edge, edge, '#FFFFFF');
  ink.rect(l + size - edge, t + edge, edge, size - edge, '#FFFFFF');
}

export function chalkPosition(i: number, vertical: boolean) {
  const p = formulaPosition(i, vertical);
  if (vertical) return p;
  return i === 9 ? { x: 134.8, y: 8.2 } : { x: p.x + .32, y: p.y + .22 };
}

const template: TemplateModule = {
  async setup(ctx) {
    const { stage, params } = ctx;
    const clock = recipeClock(ctx, SEG);
    const paper = chalkPaper(ctx);
    const vertical = stage.height > stage.width;
    const fit = Math.min(num(params.scale, 1) * 3.31, stage.width / (vertical ? 253 : 425), stage.height / (vertical ? 492 : 258));
    const gui = createGui(ctx, 1);
    const layer = gui.quads(61, null, -70);
    const ink = recipeInk(layer);
    const positions = Array.from({ length: 10 }, (_, i) => chalkPosition(i, vertical));
    positions.forEach(({ x, y }, i) => recess(ink, x, y, i === 9 ? 85.6 : 53.5, i === 9 ? 3.22 : 3));
    ink.arrow(vertical ? 0 : 33.45, vertical ? 52 : 6.6, 2.5, vertical, '#8A8A8A');
    layer.commit();
    const heading = str(params.heading, '').trim();
    if (heading) {
      const text = ctx.text.create({ text: heading, size: 2.91, font: fontOf(params.headingFont), color: '#404040', align: 'left' });
      const factor = Math.min(1, 160 / Math.max(1, text.width));
      text.object.scale.set(factor, factor * 1.055, 1);
      gui.put(text.object, positions[0]!.x - 25.5, positions[0]!.y - 45.1, 1);
    }
    const keys = Array.from({ length: num(params.filled, 9) }, (_, i) => `cell${i + 1}`);
    const events = formulaEvents(keys.map((key) => str(params[key], '')), false, bool(params.showOrder, true));
    const cells = await Promise.all([...keys, 'result'].map(async (key, i) => {
      const product = key === 'result';
      const p = positions[product ? 9 : i]!;
      const start = product ? events.reveal : events.slots[i]!.start;
      const piece = await token(ctx, gui, key, p.x, p.y, product ? num(params.quantity, 64) : events.slots[i]!.digit);
      return { piece, start, product };
    }));
    clock.cue(33, 'moveSound', 'moveVolume');
    for (const { piece, start, product } of cells) if (piece.present) {
      if (product) clock.cue(start + 2);
      else clock.cue(start + 3, 'fillSound', 'fillVolume');
    }
    clock.cue(223, 'moveSound', 'moveVolume');
    gui.root.scale.setScalar(fit);
    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const { f, frame, visible } = clock.sample(t);
        const delta = t * stage.fps - Math.round(t * stage.fps);
        const step = Math.abs(delta) < 1e-8 ? 0 : (f - frame) / delta;
        const open = visible && frame >= 26 - 1e-6 && frame < 224 - 1e-6;
        const offset = paper.draw(open, f, frame, step);
        gui.root.visible = open;
        gui.root.position.y = -Math.max(offset.y * stage.height / 360, (offset.top / 360 - .5) * stage.height + fit * (vertical ? 188 : 98));
        for (const { piece, start } of cells) piece.show(f, frame, start);
      },
      dispose() { paper.dispose(); layer.dispose(); },
    };
  },
};
export default template;
