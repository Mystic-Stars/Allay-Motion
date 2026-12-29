// 封面模板只生成图层初始值。没有专用播放器；静帧、预览和导出都用动画解释器。
import { z } from 'zod';
import type { SkinValue } from '@allay/template-sdk';
import { COVER_DURATION } from './cover';
import { COVER_IDS, COVER_LAYOUTS, type Caption, type CoverLayout, type CoverLayoutId, type Placement, type Subject } from './cover-catalog';
import { frameImage, type FrameSize } from './cover-framing';
import { studioSet } from './cover-materials';
import { coverSkin, POSES } from './cover-poses';
import { setFor } from './cover-scenes';
import { lettering } from './cover-type';
import { ANIMATION_FORMAT_VERSION, ANIMATION_KIND, AnimationDocSchema, type AnimationDoc, type LayerSchema } from './schema';
import { stageSize } from './stage-geometry';
import { arrow, heartRow } from './cover-marks';
import { addCoverProps } from './cover-props';

export { COVER_GROUPS, COVER_IDS, COVER_LAYOUTS, type CoverLayoutId, type CoverGroup } from './cover-catalog';
export const CoverLayoutIdSchema = z.enum(COVER_IDS);
export const DEFAULT_COVER_ID: CoverLayoutId = 'hundred-days';
type Part = z.input<typeof LayerSchema>;
type Label = (key: string) => string;
const CAPE = { scout: '#E4381B', azure: '#1758E5', ember: '#ED2816', dusk: '#9B44CE', gear: '#DA8013', fern: '#17B494' };

interface Options {
  vanilla?: boolean;
  skin?: SkinValue;
}

export function personalParts(doc: AnimationDoc): Options {
  const players = doc.layers.filter((l) => l.type === 'player');
  const hero = players.find((l) => l.id === 'hero') ?? players[0];
  if (hero && 'source' in hero.skin) return { skin: hero.skin };
  return {};
}

type Positions = { wide: Placement; tall: Placement; square?: Placement };
function actorLayer(actor: Subject, index: number, place: (positions: Positions) => { x: number; y: number; size: number },
  id: CoverLayoutId, label: Label, { vanilla, skin }: Options): Part {
  const { x, y, size } = place(actor);
  // 单方块两侧是同一人。Steve 优先用已启用的原版资源，离线时用随包的同款原图。
  const hero = !index || id === 'one-block';
  const layout: CoverLayout = COVER_LAYOUTS[id];
  const preset = hero ? layout.lead ?? 'mystic_stars' : 'steve';
  const wearer: SkinValue = vanilla && preset === 'steve' ? { source: 'default', model: 'wide' } : coverSkin(preset);
  const gear = actor.armor;
  const held = (key: string) => actor.enchanted ? { id: 'minecraft:' + key, enchanted: true } : 'minecraft:' + key;
  return {
    id: !index ? 'hero' : 'rival-' + index, name: !index ? label('cover.library.layers.hero') : label('cover.library.layers.rival') + ' ' + index,
    parent: 'cast', type: 'player', action: 'still', hidden: !!actor.hide,
    skin: hero && skin ? skin : wearer, size: Math.round(size * 10.8 / 1.875),
    cape: { color: CAPE[actor.cape], amount: 1.4 },
    ...(vanilla && (actor.main || actor.off) && { items: {
      ...(actor.main && { mainHand: held(actor.main) }), ...(actor.off && { offHand: 'minecraft:' + actor.off }),
    } }),
    ...(vanilla && gear && { armor: { head: gear, chest: gear, legs: gear, feet: gear } }),
    props: {
      x, y, rotY: actor.yaw, rotZ: actor.roll ?? 0, ...POSES[actor.pose],
      ...(actor.main && { mainHandRotY: 68, mainHandScale: 1.14 }), ...actor.props,
    },
  };
}

export function layoutDoc(id: CoverLayoutId, name: string, output: FrameSize, label: Label, options: Options = {}): AnimationDoc {
  const frame = stageSize(output);
  const { width, height } = frame;
  const layout: CoverLayout = COVER_LAYOUTS[id];
  const vanilla = !!options.vanilla;
  const text = (key: string) => label('cover.library.layers.' + key);
  // 宽屏与竖屏连续过渡。多人、长标题在正方形用独立站位，避免过渡时互相遮挡。
  const aspect = Math.max(0, Math.min(1, (1 - Math.log(width / height) / Math.log(16 / 9)) / 2));
  const mix = (w: number, h: number) => w + (h - w) * aspect;
  const X = (x: number) => Math.round((x / 100 - 0.5) * width);
  const Y = (y: number) => Math.round((0.5 - y / 100) * height);
  const place = ({ wide, tall, square }: Positions) => {
    const value = (i: 0 | 1 | 2) => !square ? mix(wide[i], tall[i]) : aspect < 0.5
      ? wide[i] + (square[i] - wide[i]) * aspect * 2 : square[i] + (tall[i] - square[i]) * (aspect * 2 - 1);
    return { x: X(value(0)), y: Y(value(1)), size: value(2) };
  };
  const photo = (scene: string, right = false): Part => ({
    id: right ? 'background-b' : 'background', type: 'image', name: label('cover.layers.background') + (layout.second ? (right ? ' B' : ' A') : ''),
    image: 'cover:scene/' + scene, width: 1920, height: 1080,
    ...frameImage(output, !layout.second ? 'full' : right ? 'right' : 'left', { width: 1920, height: 1080 }),
  });
  const background: Part[] = [photo(layout.scene)];
  if (layout.second) background.push(photo(layout.second, true));
  const scenery = setFor(id, frame, label);
  background.push(...(vanilla ? scenery : studioSet(scenery)));
  if (layout.second) background.push({ id: 'split', type: 'rect', name: text('split'), color: id === 'one-block' ? '#151121' : '#FFFFFF',
    width: id === 'one-block' ? 16 : 22, height: 1080, props: { scaleY: height / 1080 } });
  background.push({ id: 'grade', type: 'adjust', name: text('grade'), props: { brightness: 0, blur: layout.blur ?? 0, saturation: 0.04 } });

  const cave = id === 'hundred-days';
  const cool = ['clash', 'cavern', 'ice'].includes(layout.scene);
  const lighting = layout.lighting;
  const cast: Part[] = [
    { id: 'cast', name: text('cast'), type: 'group', composite: true, scene3d: true,
      camera: { type: 'perspective', fov: id === 'one-block' ? 11 : 20 },
      look: { ao: {}, edge: { width: 3 }, shine: {}, bloom: { threshold: 1, radius: 0.49 } },
      props: { ao: 1.2, edge: 0.8, bloom: 0.32, shine: 1.1, exposure: 0.05, saturation: 0.1 } },
    { id: 'fill', parent: 'cast', type: 'light', kind: 'ambient', name: label('anim.scene3d.kinds.ambient'),
      color: lighting?.fill ?? (cool ? '#C3CBFF' : '#DBEAFF'), props: { intensity: cave ? 0.48 : 0.64 } },
    { id: 'rim', parent: 'cast', type: 'light', kind: 'directional', name: label('anim.scene3d.presetLights.rim'),
      color: lighting?.rim ?? (cool ? '#60EFFF' : '#FFB14C'), props: { intensity: 2.6, rotX: -76, rotY: -29 } },
    { id: 'key', parent: 'cast', type: 'light', kind: 'directional', name: label('anim.scene3d.presetLights.key'),
      color: lighting?.key ?? '#FFF3E5', props: { intensity: lighting?.intensity ?? (cave ? 0.72 : 1.09), rotX: 57, rotY: cave ? -31 : 8 } },
  ];
  const under: Part[] = [], over: Part[] = [];
  const prop = (material: string, x: number, y: number, size: number, turn: number): Part => ({
    type: 'item', id: 'item-' + cast.length, name: text('prop'), parent: 'cast', size, item: 'minecraft:' + material,
    props: { x: X(x), y: Y(y), rotZ: turn, rotY: 16 },
  });
  const shade = (x: number, y: number, w: number): Part => ({
    id: 'shadow-' + under.length, name: text('shade'), type: 'ellipse', width: w, height: 52,
    color: '#0E071A', mask: { shape: 'ellipse', width: 100, height: 100, feather: 65 }, props: { x: X(x), y: Y(y), opacity: 0.56 },
  });
  if (vanilla && cave) {
    cast.push({ id: 'lava-fill', parent: 'cast', type: 'light', kind: 'directional', name: text('shine'), color: '#FF752E', props: { intensity: 1.16, rotX: 135, rotY: -70 } });
    for (const [i, entity] of (['minecraft:zombie', 'minecraft:skeleton'] as const).entries()) {
      cast.push({ id: 'enemy-' + i, name: label('anim.layerTypes.entity') + ' ' + (i + 1), parent: 'cast', type: 'entity', entity,
        action: 'still', size: mix(294, 233), props: { x: width * (-0.39 + i * 0.18), y: -height * 0.41, rotY: 22, rotZ: i ? 10 : -8 } });
    }
  }
  if (id === 'one-block') {
    cast.push({ id: 'island', name: text('platform'), type: 'block', parent: 'cast',
      ...(vanilla ? { block: 'minecraft:grass_block' } : { block: 'cover:stage', state: { finish: 'turf' } }),
      size: 226, props: { x: -width / 4, y: -height * mix(0.432, 0.27), rotY: 15 } });
    under.push(shade(73, mix(82, 70), mix(376, 287)));
  }
  if (id === 'duel') {
    over.push({ id: 'effect', type: 'image', image: 'cover:art/impact', name: text('effect'), width: 430, height: 430, props: { y: Y(mix(49, 52)) } });
  }
  if (id === 'crystal') {
    if (vanilla) cast.push(prop('diamond', 71, 41, mix(586, 400), -16));
    else cast.push({ type: 'block', block: 'cover:stage', id: 'gem', parent: 'cast', state: { finish: 'gem' },
      name: text('crystal'), size: mix(495, 325), color: '#26E8ED', props: { x: X(71), y: Y(41), rotX: 17, rotY: 31, rotZ: 43, emission: 0.35 } });
    over.push(arrow('arrow', text('arrow'), X(86), Y(21), mix(0.74, 0.48), -145));
  }
  if (id === 'vault' || id === 'makeover') {
    over.push(arrow('arrow', text('arrow'), X(id === 'vault' ? mix(31, 30) : 50), Y(id === 'vault' ? mix(77, 38) : 55), mix(0.81, 0.53), id === 'vault' ? mix(9, -21) : -8));
  }
  if (id === 'last-heart') over.push(...heartRow(text('heart'), frame));
  if (id === 'first-day') {
    over.push(arrow('arrow', text('arrow'), X(26), Y(29), mix(0.65, 0.33), 143));
    over.push(arrow('arrow-2', text('arrow'), X(76), Y(64), mix(0.65, 0.33), -39));
  }
  if (id === 'chest') {
    cast.push({ type: 'block', id: 'chest', name: text('prop'), parent: 'cast', size: vanilla ? mix(604, 465) : mix(507, 392),
      ...(vanilla ? { block: 'minecraft:chest' } : { block: 'cover:stage', state: { finish: 'open' } }),
      props: { x: X(mix(66, 64)), y: Y(mix(65, 58)), rotY: vanilla ? 145 : -28, rotX: -16, ...(vanilla && { open: 0.79 }) } });
    cast.push({ id: 'treasure', parent: 'cast', type: 'light', kind: 'point', color: '#FFB039', range: 1428, name: text('shine'),
      props: { x: X(60), y: 36, z: 270, intensity: 3.9 } });
  }
  if (id === 'archer') under.push(shade(76, 80, 270));
  if (id === 'team') {
    for (const x of [9, 28, 72, 91]) cast.push({ id: 'ledge-' + x, name: text('platform'), type: 'block',
      ...(vanilla ? { block: 'minecraft:grass_block' } : { block: 'cover:stage', state: { finish: 'turf' } }),
      size: mix(214, 155), parent: 'cast', props: { x: X(x), y: Y(mix(84, 61)), rotY: 7 } });
  }
  addCoverProps(id, { frame, text, X, Y, mix, vanilla, cast, under, over });
  layout.actors.forEach((actor, i) => cast.push(actorLayer(actor, i, place, id, label, options)));

  // 无字构图也有一个可打开的标题层。字体、文案与每一行最终的位置都写回文档。
  const fallback: Caption = { wide: [50, 15, 20], tall: [50, 13, 20], style: 'treasure', span: 81, turn: 0 };
  const titles = (layout.captions ?? [fallback]).map((p, i): Part => {
    // 并排双标题跨到竖版时一次换行，中间画幅不让两行文字交叉。
    const stack = layout.stackInPortrait && width < height;
    const { x, y, size } = stack ? { x: X(p.tall[0]), y: Y(p.tall[1]), size: p.tall[2] * Math.min(1, height / 1920) } : place(p);
    const content = label(`cover.library.${layout.captions ? 'copy' : 'names'}.${p.copy ?? id}`);
    const span = stack ? Math.min(92, p.span * 1.75) : p.square ? p.span * (1 + 0.75 * Math.max(0, 2 * aspect - 1)) : mix(p.span, Math.min(92, p.span * 1.75));
    const fit = Math.round(Math.min(7200, (width - Math.abs(x) * 2) * 0.94, width * span / 100));
    return { id: i ? 'title-' + i : 'title', type: 'text', name: i ? text('caption') + ' ' + i : label('cover.layers.title'),
      text: content, hidden: !layout.captions, size, ...lettering(p.style, fit), props: { x, y, rotZ: p.turn } };
  });
  return AnimationDocSchema.parse({
    kind: ANIMATION_KIND, formatVersion: ANIMATION_FORMAT_VERSION, name, category: 'overlay', duration: COVER_DURATION,
    cutTime: null, camera: { type: 'ortho' }, cover: { t: 0, layout: { id, vanilla } }, sounds: [],
    layers: [...background, ...under, ...cast, ...over, ...titles],
  });
}
