import type { SetupContext } from '@allay/template-sdk';
import { bool, createGui, fontOf, num, str, type Gui } from '../../_lib/src/gui-kit';
import { annotatedSheetAt, formulaEvents, formulaPosition, formulaScale, sheetSample } from '../../_lib/src/nine-grid';
import { recipeClock, recipeInk, recipePiece } from '../../_lib/src/recipe-grid';
import { lerpKeys } from '../../_lib/src/ref-track';
import { paperTop, SEG } from './layout';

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

// 九格和成品的快门采样共用工单位移，说明框另外算提拉量。
export function sheetTravel(f: number) {
  if (f < 299) return annotatedSheetAt(f).y;
  return lerpKeys([[299, 0], [300, 1], [301, 6], [302, 18], [303, 40], [304, 72], [305, 114],
    [306, 170], [307, 236], [308, 303], [310, 380]], f);
}

export async function annotatedGrid(ctx: SetupContext, target: number) {
  const { stage, params, THREE } = ctx;
  const clock = recipeClock(ctx, SEG);
  const vertical = stage.height > stage.width;
  const fit = Math.min(num(params.scale, 1) * 3, stage.width / (vertical ? 253 : 425), stage.height / (vertical ? 492 : 258));
  const bounds = new THREE.Vector2();
  const plane = new THREE.PlaneGeometry(stage.width, stage.height);
  const paper = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { bounds: { value: bounds }, gray: { value: new THREE.Color('#C5C5C5') } },
    vertexShader: `varying float row;
      void main(){row=(1.-uv.y)*360.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying float row;uniform vec2 bounds;uniform vec3 gray;
      void main(){
        if(row<bounds.x)discard;
        float a=row>=bounds.y?1.:(row-bounds.x)/max(.00001,bounds.y-bounds.x);
        gl_FragColor=vec4(gray,a);
        #include <colorspace_fragment>
      }`,
  });
  const back = new THREE.Mesh(plane, paper);
  back.position.z = -450;
  ctx.scene.add(back);
  const gui = createGui(ctx, 1), result = createGui(ctx, 1);
  const layer = gui.quads(61, null, -70);
  const ink = recipeInk(layer);
  const positions = Array.from({ length: 10 }, (_, i) => formulaPosition(i, vertical));
  for (const p of positions.slice(0, 9)) recess(ink, p.x + .4, p.y, 53.5, 3);
  ink.arrow(vertical ? 0 : 33.35, vertical ? 52 : 6.35, 2.5, vertical, '#8A8A8A');
  const focus = target === 4 ? 9 : target - 1;
  const product = positions[9]!;
  if (focus !== 9) recess(ink, product.x + .3, product.y, 85.5, 3.2);
  layer.commit();
  const output = result.quads(5, null, -55);
  recess(recipeInk(output), .4, 0, focus === 9 ? 85.5 : 53.5, focus === 9 ? 3.2 : 3);
  output.commit();
  const heading = str(params.heading, '').trim();
  if (heading) {
    const text = ctx.text.create({ text: heading, size: 2.91, font: fontOf(params.headingFont), color: '#404040', align: 'left' });
    const k = Math.min(1, 160 / Math.max(1, text.width));
    text.object.scale.set(k, k * 1.05, 1);
    gui.put(text.object, positions[0]!.x - 24.4, positions[0]!.y - 45.15, 1);
  }
  const keys = Array.from({ length: 9 }, (_, i) => `part${i + 1}`);
  const events = formulaEvents(keys.map((key) => str(params[key], '')), true, true);
  const cells = await Promise.all([...keys, 'result'].map(async (key, i) => {
    const selected = i === focus;
    const p = positions[i]!;
    const start = i === 9 ? events.reveal : events.slots[i]!.start;
    const count = i === 9 ? num(params.quantity, 64) : events.slots[i]!.digit;
    const piece = await token(ctx, selected ? result : gui, key, selected ? .4 : p.x + .4, selected ? 0 : p.y, count);
    return { piece, start };
  }));
  clock.cue(10, 'moveSound', 'moveVolume');
  for (const { piece, start } of cells) if (piece.present) {
    if (start === events.reveal) clock.cue(start + 2);
    else clock.cue(start + 3, 'fillSound', 'fillVolume');
  }
  clock.cue(315, 'moveSound', 'moveVolume');
  gui.root.scale.setScalar(fit);
  return {
    clock, vertical, gui, result,
    draw(sample: ReturnType<typeof clock.sample>, x: number, y: number, zoom: number, t: number) {
      const { f, frame, visible } = sample;
      const blur = params.motionBlur !== false;
      const open = visible && frame >= 3 - 1e-6 && frame < 319 - 1e-6;
      const delta = t * stage.fps - Math.round(t * stage.fps);
      const half = blur && Math.abs(delta) > 1e-8 ? Math.min(2 * Math.abs(f - frame), Math.abs((f - frame) / delta) / 16) : 0;
      const at = blur ? f + (f - frame) : f;
      const a = paperTop(at - half), b = paperTop(at + half);
      bounds.set(Math.min(a, b), Math.max(a, b));
      back.visible = open && bounds.x < 360;
      const motion = sheetSample(f, frame, blur);
      const dy = Math.max(sheetTravel(motion) * stage.height / 360, (bounds.y / 360 - .5) * stage.height + fit * (vertical ? 188 : 98));
      gui.root.visible = result.root.visible = open;
      gui.root.position.y = -dy;
      result.root.position.set(x * fit, -dy - y * fit, 175 * fit);
      result.root.scale.setScalar(fit * zoom);
      for (const { piece, start } of cells) piece.show(f, frame, start);
    },
    dispose() { layer.dispose(); output.dispose(); plane.dispose(); paper.dispose(); },
  };
}
