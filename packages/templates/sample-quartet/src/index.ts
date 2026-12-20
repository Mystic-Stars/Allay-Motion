// C106 四角样品。紫光跟随模型的局部坐标，不改变资源的透明度。
import type { ItemHandle, SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { bool, num, str } from '../../_lib/src/gui-kit';
import { refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { materialCopies } from '../../_lib/src/material-copies';
import { armorPose, delayAt, lightFrame, SEG, windows, writeGleam } from './layout';

const ITEMS = ['netherite_helmet', 'netherite_chestplate', 'netherite_leggings', 'netherite_boots'];

function display(ctx: SetupContext, handle: ItemHandle, size: number) {
  const { THREE, params } = ctx;
  const side = Math.ceil(128 * size);
  const bounds = { width: side, height: side };
  const layer = ctx.compositions.create(bounds);
  const depth = handle.kind === 'item' ? num(params.thickness, 2) : 1;
  const edge = 93.75 * size;
  const model = handle.single({ view: 'model', glint: false });
  model.scale.set(edge, edge, edge * depth);
  if (handle.kind === 'item') model.rotation.y = (depth - 2) * Math.PI / 144;
  layer.scene.add(model);
  layer.setEffects({
    blur: 0.42 * size, shadow: num(params.shadow, 0.75),
    shadowRadius: 12.4 * size, shadowX: size, shadowY: -size,
  });
  ctx.scene.add(layer.object);

  // 17 × 17 只存解析光场，不含物品像素。颜色在模型取样后相加，保留原材质的侧壁、镂空和贴图动画。
  const strength = num(params.glint, 1);
  const levels = new Uint8Array(17 * 17 * 4);
  const light = new THREE.DataTexture(levels, 17, 17);
  light.magFilter = light.minFilter = THREE.LinearFilter;
  const copies = strength > 0 ? materialCopies(THREE, model, (material) => {
    const key = material.customProgramCacheKey();
    const before = material.onBeforeCompile.bind(material);
    material.customProgramCacheKey = () => key + '|quartet-gleam';
    material.onBeforeCompile = (shader, renderer) => {
      before(shader, renderer);
      shader.uniforms.quartetLight = { value: light };
      shader.uniforms.quartetEdge = { value: edge };
      shader.uniforms.quartetStrength = { value: strength };
      shader.vertexShader = 'uniform float quartetEdge; varying vec2 vQuartet;\n' + shader.vertexShader.replace(
        '#include <project_vertex>', /* glsl */ `
          #include <project_vertex>
          vec2 plate = (modelMatrix * vec4(transformed, 1.)).xy / quartetEdge;
          vQuartet = .5 + vec2(plate.x, -plate.y) * (16. / 17.);
        `);
      shader.fragmentShader = 'uniform sampler2D quartetLight; uniform float quartetStrength; varying vec2 vQuartet;\n'
        + shader.fragmentShader.replace('#include <color_fragment>', /* glsl */ `
          #include <color_fragment>
          vec4 surface = sRGBTransferOETF(diffuseColor);
          surface.rgb = min(vec3(1.), surface.rgb + texture2D(quartetLight, vQuartet).rgb * quartetStrength);
          diffuseColor.rgb = sRGBTransferEOTF(surface).rgb;
        `);
    };
  }) : null;
  return {
    update(pose: ReturnType<typeof armorPose>, unit: number, lit: number) {
      layer.object.visible = pose.scale > 0;
      layer.object.position.set((pose.x - 320) * unit, (180 - pose.y) * unit, 0);
      layer.object.scale.setScalar(pose.scale);
      if (!copies || !layer.object.visible) return;
      writeGleam(levels, lit);
      light.needsUpdate = true;
    },
    dispose() {
      copies?.dispose();
      light.dispose();
      layer.dispose();
    },
  };
}

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = windows(stage.fps, params);
    const pitch = num(params.pitch, 52);
    const scale = num(params.scale, 1);
    const diagonal = bool(params.diagonalFirst, false);
    const extent = 34 + 100 * pitch / 52 + 110 * scale;
    const unit = Math.min(stage.height / 360, stage.width / extent, stage.height / extent);
    const slots: { index: number; item: ReturnType<typeof display> }[] = [];
    const cues = new Set<number>();
    for (const [index, name] of ITEMS.entries()) {
      const id = str(params[`item${index + 1}`], `minecraft:${name}`);
      if (!id.trim()) continue;
      slots.push({ index, item: display(ctx, await ctx.resources.item(id), unit * scale) });
      const delay = delayAt(index, diagonal);
      cues.add(4 + delay);
      cues.add(98 + delay);
    }
    if (typeof params.sound === 'string') {
      for (const frame of cues) {
        ctx.audio.cue(params.sound, timeAtRef(frame, win, SEG), { gain: num(params.volume, 0.4) });
      }
    }

    return {
      duration: win.duration,
      cutTime: null,
      update(t) {
        const frame = refFrameAt(t, win, SEG);
        const lit = lightFrame(frame);
        for (const { index, item } of slots) {
          item.update(armorPose(index, frame, pitch, diagonal), unit, lit - delayAt(index, diagonal));
        }
      },
      dispose() {
        for (const { item } of slots) item.dispose();
      },
    };
  },
};
export default template;
