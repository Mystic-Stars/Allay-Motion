// C215 随身九位栏 allay.builtin.belt-loadout（docs/templates/belt-loadout.md）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { materialCopies } from '../../_lib/src/material-copies';
import { lerpKeys, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { SLOT_CARD_DURATIONS, SLOT_CARD_MAX } from '../../_lib/src/slot-card';
import { createSlotRow, rowStagger, slotScreenY, slotX, type BevelFrame } from '../../_lib/src/slot-row';
import { overlayWindows } from '../../_lib/src/timing';

const SIZE = 26;
// 参考片 198 右边和下边由外向内先深再亮。左上内侧另有一圈凹边。
const FRAME: BevelFrame = {
  size: SIZE, outline: '#000000', round: true,
  rings: [
    { w: 1, tl: '#919191', br: '#5D5D5D' },
    { w: 1, tl: '#5E5E5E', br: '#7D7D7D' },
    { w: 1, tl: '#0B0B0B', br: '#1B1B1B' },
  ],
  fill: '#1B1B1B',
};

const CONTENT = [
  'minecraft:diamond_sword',
  'minecraft:diamond_helmet',
  'minecraft:diamond_chestplate',
  'minecraft:diamond_leggings',
  'minecraft:diamond_boots',
  'minecraft:diamond_pickaxe',
  'minecraft:shield',
  'minecraft:golden_apple',
] as const;

export const TAIL = 0.341;
export const ITEM_SIZE = 15.55;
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
const ENTRY = [[1, 426], [2, 403.8], [3, 384.9], [4, 363.5], [5, 342.9], [6, 325.2], [7, 310.3], [8, 297.8], [9, 287.2], [10, 278]] as const;
const EXIT = [[156, 270.3], [157, 277.8], [158, 286.2], [159, 296], [160, 307.2], [161, 320.5], [162, 336.3], [163, 354.8], [164, 375], [165, 394.5], [166, 417]] as const;

export function cellY(f: number): number | null {
  if (f < 1.5 || f >= 165.5) return null;
  if (f <= 10) return 3 * lerpKeys(ENTRY, f);
  if (f >= 156) return 3 * lerpKeys(EXIT, f);
  return slotScreenY(f, 0, 1) + 0.5;
}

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
      size: SIZE, unit: 274 / SIZE, itemSize: ITEM_SIZE,
      shadow: 0.26, shadowSpread: 6, k, designWidth: stage.width / k,
    });
    const copies: ReturnType<typeof materialCopies>[] = [];
    for (const [i, { item, gui }] of row.slots.entries()) {
      if (!item) continue;
      if (typeof params.sound === 'string') ctx.audio.cue(params.sound, timing.appear(i, count), { gain: num(params.volume, 0.4) });
      item.position.x -= 0.09 * gui.unit;
      if (!contents[i]!.startsWith('minecraft:diamond_')) continue;
      // 只把钻石的青色部分往冰蓝推。剑柄、其他套装和引擎缓存的材质不变。
      copies.push(materialCopies(ctx.THREE, item, material => {
        if (!(material instanceof ctx.THREE.MeshBasicMaterial) || !material.map) return;
        const before = material.onBeforeCompile.bind(material);
        const key = material.customProgramCacheKey();
        material.customProgramCacheKey = () => key + '-diamond-blue';
        material.onBeforeCompile = (shader, renderer) => {
          before(shader, renderer);
          shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', /* glsl */ `
            #include <color_fragment>
            vec3 gem = diffuseColor.rgb;
            float cyan = smoothstep(0.001, 0.012, min(gem.g, gem.b) - gem.r);
            vec3 blue = vec3(gem.r + 0.012 + 0.075 * gem.g, gem.g * 1.08, gem.b * 1.14 + 0.115);
            diffuseColor.rgb = mix(gem, min(blue, vec3(1.0)), cyan);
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
