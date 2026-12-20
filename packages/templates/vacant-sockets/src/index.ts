// C212 留空物格 allay.builtin.vacant-sockets（docs/templates/vacant-sockets.md）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { materialCopies } from '../../_lib/src/material-copies';
import { lerpKeys, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { SLOT_CARD_DURATIONS, SLOT_CARD_MAX } from '../../_lib/src/slot-card';
import { createSlotRow, rowStagger, slotScreenY, slotX, type BevelFrame } from '../../_lib/src/slot-row';
import { overlayWindows } from '../../_lib/src/timing';

const SIZE = 30;
const FRAME: BevelFrame = {
  size: SIZE, outline: '#000000', round: true,
  rings: [
    { w: 2, tl: '#FEFEFE', br: '#555555' },
    { w: 2, tl: '#C6C6C6', br: '#C6C6C6' },
    { w: 1, tl: '#373737', br: '#FFFFFF' },
  ],
  fill: '#8B8B8B',
};

const CONTENT = [
  'minecraft:black_bundle',
  'minecraft:purple_bundle',
  'minecraft:blue_bundle',
  'minecraft:light_blue_bundle',
  'minecraft:green_bundle',
  'minecraft:red_bundle',
  'minecraft:yellow_bundle',
  'minecraft:white_bundle',
] as const;

export const TAIL = 0.3243333333333333;
export const ITEM_SIZE = 17.8;
// 用实际的段长定位分界。原来把第 1 帧映到 0.5，快速升降时相差约 10 像素（360 高）。
const d = SLOT_CARD_DURATIONS;
const SEG = { inStart: 1, inEnd: 60 * d.inDuration, outStart: 60 * (d.inDuration + d.hold), outEnd: 60 * (d.inDuration + d.hold + d.outDuration) - 1 };
const centers = [106, 212, 318.67, 425.33, 532] as const;

export function rowTiming(fps: number, enter: number, hold: number, leave: number, tail: number) {
  const win = overlayWindows(fps, enter, hold, leave);
  return {
    duration: win.duration + tail,
    appear: (i: number, count: number) => timeAtRef(2 + i * rowStagger(count), win, SEG),
    frame: (t: number) => t <= win.in.start || t >= win.out.end ? -1 : refFrameAt(t, win, SEG),
  };
}

// 边缘被画面下沿截断时，按首格和另外四格错开 4 帧后的上沿定中心。中段保留公共曲线。
const ENTRY = [[1, 426], [2, 404.8], [3, 384.9], [4, 363.5], [5, 342.9], [6, 325.2], [7, 310.3], [8, 297.8], [9, 287.2], [10, 278]] as const;
const EXIT = [[156, 270.3], [157, 277.8], [158, 286.2], [159, 296], [160, 307.2], [161, 320.5], [162, 336.3], [163, 354.8], [164, 375], [165, 394.1], [166, 417]] as const;

export function cellY(f: number): number | null {
  if (f < 1.5 || f >= 165.5) return null;
  if (f <= 10) return 3 * lerpKeys(ENTRY, f);
  if (f >= 156) return 3 * lerpKeys(EXIT, f);
  return slotScreenY(f, 0, 1) + 0.5;
}

// 只对这五种染色袋调色。亮度取自运行时模型，白扎带按材质里的暖色高光提亮。
const DYES: Readonly<Record<string, readonly [number, number, number]>> = {
  'minecraft:black_bundle': [1, 0.69, 1],
  'minecraft:purple_bundle': [0.48, 0.21, 0.49],
  'minecraft:blue_bundle': [0.25, 0.22, 0.64],
  'minecraft:light_blue_bundle': [0.18, 0.34, 0.51],
  'minecraft:green_bundle': [0.4, 1.05, 0.66],
};

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const timing = rowTiming(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration), num(params.tail, TAIL));
    const count = Math.min(SLOT_CARD_MAX, Math.max(1, Math.round(num(params.slots, 5))));
    const filled = Math.min(count, Math.max(0, Math.round(num(params.filled, count))));
    const contents = Array.from({ length: count }, (_, i) => i < filled ? str(params[`slot${i + 1}`], CONTENT[i]!) : '');
    const scale = num(params.scale, 1);
    const k = stage.height / 1080 * scale;
    const row = await createSlotRow(ctx, {
      slots: contents.map(item => ({ frame: FRAME, item })),
      size: SIZE, unit: 238.5 / SIZE, itemSize: ITEM_SIZE,
      shadow: 0.26, shadowSpread: 8, k, designWidth: stage.width / k,
    });
    const copies: ReturnType<typeof materialCopies>[] = [];
    for (const [i, { item, gui }] of row.slots.entries()) {
      if (!item) continue;
      if (typeof params.sound === 'string') ctx.audio.cue(params.sound, timing.appear(i, count), { gain: num(params.volume, 0.4) });
      const dye = DYES[contents[i]!];
      if (!dye) continue;
      item.position.x += 0.55 * gui.unit;
      item.position.y -= 0.75 * gui.unit;
      copies.push(materialCopies(ctx.THREE, item, material => {
        if (!(material instanceof ctx.THREE.MeshBasicMaterial) || !material.map) return;
        const before = material.onBeforeCompile.bind(material);
        const key = material.customProgramCacheKey();
        material.customProgramCacheKey = () => key + '-bundle-dye';
        material.onBeforeCompile = (shader, renderer) => {
          before(shader, renderer);
          shader.uniforms.bundleDye = { value: new ctx.THREE.Vector3(...dye) };
          shader.fragmentShader = 'uniform vec3 bundleDye;\n' + shader.fragmentShader.replace('#include <color_fragment>', /* glsl */ `
            #include <color_fragment>
            vec3 bag = diffuseColor.rgb;
            float dyeLight = max(bag.g, bag.b);
            float cord = smoothstep(0.025, 0.14, bag.r - max(bag.g, bag.b));
            vec3 cloth = (0.81 * dyeLight + 0.008) * bundleDye;
            diffuseColor.rgb = mix(cloth, vec3(min(1.0, bag.r * 1.45)), cord);
          `);
        };
      }));
    }

    const stagger = rowStagger(count);
    return {
      duration: timing.duration,
      cutTime: null,
      update(t) {
        const frame = timing.frame(t);
        row.slots.forEach(({ object }, i) => {
          const y = cellY(frame - i * stagger);
          object.visible = y !== null;
          if (y === null) return;
          const correction = count === 5 ? 3 * centers[i]! - 960 - slotX(i, count, 1) : 0;
          object.position.set((slotX(i, count, row.scale) + correction * row.scale) * k, (540 - y) * Math.max(1, scale) * stage.height / 1080, 0);
        });
      },
      dispose() {
        for (const copy of copies) copy.dispose();
        row.dispose();
      },
    };
  },
};

export default template;
