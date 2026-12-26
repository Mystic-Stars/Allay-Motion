// 封面字效是文字图层的普通字段。每次只套用一次样式，之后字体、颜色、描边和字面可单独调。
import type { TitleStyle } from '@allay/template-sdk';
import { uniqueLayerId } from './layers';
import { LayerSchema, type AnimationDoc, type Layer } from './schema';

type Material = [face: string, bottom: string, edge: string, side: string];
// 描边、厚度、倒角、增粗、高光、投影、倾斜
type Finish = [outline: number, depth: number, bevel: number, weight: number, gloss: number, shade: number, slant: number];

function type(family: string, colors: Material, finish: Finish, square = false) {
  const [color, bottom, outline, side] = colors;
  const [outlineWidth, depth, bevel, weight, gloss, shade, slant] = finish;
  return {
    color, outline, outlineWidth, shadow: false,
    font: { family, bold: square },
    titleStyle: { bottom, side, depth, bevel, weight, gloss, shade, slant, square },
  };
}

export const LETTERING = {
  treasure: type('embedded:russo', ['#FFFDBE', '#FF970B', '#2B1208', '#AE4209'], [0.52, 1.04, 0.22, 0.08, 0.8, 0.76, 0]),
  ice: type('embedded:anton', ['#F7FFFF', '#47CAFF', '#080F29', '#1A5495'], [0.5, 0.8, 0.19, 0.05, 0.6, 0.75, 8]),
  quartz: type('embedded:barlow', ['#FFFFFF', '#ECE7F2', '#100E19', '#716C87'], [0.46, 0.63, 0.15, 0.11, 0.4, 0.69, 0]),
  lava: type('embedded:bangers', ['#FFE86D', '#FF2B07', '#300617', '#A7110F'], [0.53, 0.91, 0.25, 0.12, 0.77, 0.84, 6]),
  ore: type('embedded:default', ['#FCFFFF', '#8E9BAA', '#0B0816', '#464055'], [0.55, 1.33, 0.22, 0.08, 0.46, 0.85, 0], true),
  coin: type('embedded:default', ['#FFF86A', '#FFA006', '#251020', '#A3370E'], [0.52, 1.15, 0.22, 0.09, 0.65, 0.86, 0], true),
  amethyst: type('embedded:russo', ['#FFDFFA', '#A05BFF', '#190A43', '#521DB6'], [0.45, 1.21, 0.29, 0.06, 0.79, 0.68, -4]),
  slime: type('embedded:bangers', ['#EAFF72', '#39DF4A', '#052B18', '#087648'], [0.49, 0.79, 0.18, 0.07, 0.37, 0.7, 1]),
  redstone: type('embedded:anton', ['#FF9282', '#EF123C', '#250923', '#8C0320'], [0.43, 0.9, 0.17, 0.04, 0.49, 0.89, 0]),
  snow: type('embedded:anton', ['#FFFFFF', '#FFFFFF', '#09080E', '#141022'], [0.52, 0.29, 0.07, 0.05, 0.03, 0.61, 0]),
  pearl: type('embedded:barlow', ['#FFFFFF', '#FFC6E0', '#391237', '#AF3E75'], [0.57, 0.72, 0.2, 0.09, 0.57, 0.79, 10]),
  prism: type('embedded:russo', ['#5CFFF5', '#04ADA9', '#11152D', '#04606D'], [0.48, 0.95, 0.23, 0.07, 0.7, 0.65, 0]),
  cobalt: type('embedded:barlow', ['#70ABFF', '#3835EB', '#0D0743', '#080F86'], [0.3, 1.42, 0.21, 0.19, 0.63, 0.8, 0]),
  signal: type('embedded:bangers', ['#FFFFFF', '#FFF1B0', '#AB0523', '#4B071A'], [0.53, 0.77, 0.14, 0.14, 0.15, 0.95, 12]),
  acid: type('embedded:anton', ['#FFFC27', '#FFCA05', '#100F16', '#11111B'], [0.65, 0.34, 0.06, 0.01, 0.13, 0.67, -7]),
  moss: type('embedded:default', ['#BAFF72', '#66BF3A', '#16120D', '#763D1D'], [0.43, 1.72, 0.12, 0.04, 0.29, 0.82, 0], true),
  ink: type('embedded:russo', ['#303051', '#09061B', '#FFFBFA', '#392945'], [0.54, 0.45, 0.16, 0.12, 0.27, 0.77, -2]),
  ember: type('embedded:default', ['#FFAF54', '#EF4444', '#290E1C', '#890F2D'], [0.35, 1.02, 0.23, 0.07, 0.68, 0.86, 6], true),
} as const;

export type LetteringId = keyof typeof LETTERING;
export const LETTERING_IDS = Object.keys(LETTERING) as LetteringId[];

export function lettering(id: LetteringId, fit?: number) {
  const { titleStyle, font, ...fields } = LETTERING[id];
  return { ...fields, font: { ...font }, titleStyle: { ...titleStyle, ...(fit !== undefined && { fit }) } as TitleStyle };
}

export type TextLayer = Extract<Layer, { type: 'text' }>;
export function matchLettering(layer: TextLayer) {
  const style = layer.titleStyle;
  if (!style) return undefined;
  return LETTERING_IDS.find((id) => {
    const item = LETTERING[id];
    return item.color === layer.color && item.outline === layer.outline && item.outlineWidth === layer.outlineWidth &&
      layer.font && 'family' in layer.font && item.font.family === layer.font.family && item.font.bold === !!layer.font.bold &&
      Object.entries(item.titleStyle).every(([k, v]) => style[k as keyof TitleStyle] === v);
  });
}

// 多行排版。字效、字号、位置都可以在插入后单独改；不用模板专有的文字对象。
const STACKS = {
  milestone: [['treasure', -0.22, 0.22, 32, 0.51, 0], ['quartz', -0.22, -0.06, 20, 0.46, 0]],
  speed: [['ice', 0, 0.145, 28, 0.82, 7], ['snow', 0, -0.12, 18, 0.58, 7]],
  level: [['ore', 0, 0.24, 22, 0.79, 0], ['coin', 0, -0.045, 32, 0.75, 0]],
  split: [['slime', -0.25, 0.32, 19, 0.4, 0], ['lava', 0.25, 0.32, 19, 0.4, 0]],
  score: [['quartz', 0, 0.26, 16, 0.64, 0], ['amethyst', 0, 0.05, 29, 0.88, 0], ['ice', 0, -0.2, 16, 0.56, 0]],
  surprise: [['redstone', 0.16, 0.17, 26, 0.58, -4], ['snow', 0.14, -0.11, 21, 0.64, -4]],
  duel: [['ice', -0.27, 0.3, 19, 0.39, 5], ['snow', 0, 0, 21, 0.18, 8], ['lava', 0.27, 0.3, 19, 0.39, -5]],
  episode: [['quartz', -0.32, -0.07, 14, 0.27, 0], ['treasure', -0.32, -0.28, 29, 0.28, 0]],
  myth: [['prism', 0, 0.12, 26, 0.89, 0], ['pearl', 0, -0.16, 24, 0.59, 0]],
  final: [['quartz', 0, 0.17, 29, 0.86, 0], ['cobalt', 0, -0.15, 37, 0.88, 0]],
  alarm: [['signal', -0.18, 0.21, 29, 0.55, 8], ['acid', -0.11, -0.07, 23, 0.68, 8]],
  choices: [['moss', -0.23, 0.13, 22, 0.46, 3], ['ink', 0, -0.06, 14, 0.24, 0], ['ember', 0.22, -0.2, 22, 0.44, -3]],
  ranked: [['acid', 0, 0.27, 19, 0.48, 0], ['snow', 0, 0.04, 26, 0.87, 0], ['redstone', 0, -0.24, 24, 0.56, 0]],
  chase: [['ink', 0.22, 0.24, 18, 0.52, -5], ['signal', 0.2, -0.01, 28, 0.52, -5]],
  blocks: [['moss', 0, 0.18, 23, 0.8, 0], ['ore', 0, -0.12, 28, 0.82, 0]],
  secret: [['lava', -0.23, -0.035, 28, 0.46, 3], ['quartz', -0.23, -0.277, 17, 0.48, 3]],
  series: [['ink', 0.17, 0.26, 16, 0.48, 0], ['treasure', 0.18, 0, 29, 0.51, 0], ['snow', 0.19, -0.26, 17, 0.32, 0]],
  banner: [['ice', -0.21, 0.27, 17, 0.42, 6], ['signal', 0, 0.03, 32, 0.78, 6], ['acid', 0.23, -0.19, 16, 0.39, 6]],
} as const satisfies Record<string, readonly [LetteringId, number, number, number, number, number][]>;

export type StackId = keyof typeof STACKS;
export const STACK_IDS = Object.keys(STACKS) as StackId[];

export function addType(doc: AnimationDoc, width: number, design: LetteringId | StackId, label: (k: string) => string, customText = ''): string {
  const stack = Object.hasOwn(STACKS, design);
  const rows = stack ? STACKS[design as StackId] : [[design as LetteringId, 0, 0, 32, 0.85, 0] as const];
  let first = '';
  rows.forEach(([style, x, y, size, fit, rotZ], i) => {
    const id = uniqueLayerId(doc, 'title');
    const text = stack ? label(`cover.type.examples.${design}`).split('|')[i]! : customText.trim() || label(`cover.type.samples.${style}`);
    doc.layers.push(LayerSchema.parse({ type: 'text', id, name: text.slice(0, 60), text, size, ...lettering(style, Math.round(width * fit)),
      props: { x: Math.round(width * x), y: Math.round(y * 1080), rotZ } }));
    if (!i) first = id;
  });
  return first;
}
