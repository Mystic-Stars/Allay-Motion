// 一键的天气（docs/animation-editor.md 13.5）：给场景（或平面）加上雨、雪或雷暴的特效图层。
import { FX_COLORS } from './fx';
import { uniqueLayerId } from './layers';
import { sceneOf } from './scene3d';
import { LayerSchema, MAX_LAYERS, type AnimationDoc } from './schema';

export const WEATHERS = ['rain', 'snow', 'thunder'] as const;
export type Weather = (typeof WEATHERS)[number];
export interface WeatherNames { rain: string; snow: string; lightning: string }

/** scene 是三维场景（或合成）的 id，null 是最外层的平面。返回新的文档和选中哪个图层；放不下时为 null */
export function addWeather(doc: AnimationDoc, weather: Weather, scene: string | null, names: WeatherNames): { doc: AnimationDoc; id: string } | null {
  const next = structuredClone(doc);
  const thunder = weather === 'thunder';
  if (next.layers.length + (thunder ? 2 : 1) > MAX_LAYERS) return null;
  // 地面的高度：场景里第一个结构的底，没有时是 0
  const land = doc.layers.find((l) => l.type === 'structure' && !l.hidden && scene !== null && sceneOf(doc, l.id) === scene);
  const y = typeof land?.props.y === 'number' ? land.props.y : 0;
  const size = land?.type === 'structure' && typeof land.size === 'number' ? { size: land.size } : {};
  const kind = thunder ? 'rain' : weather;
  const add = (prefix: string, fields: Record<string, unknown>) => {
    const id = uniqueLayerId(next, prefix);
    next.layers.push(LayerSchema.parse({ id, type: 'fx', ...(scene !== null && { parent: scene }), ...fields }));
    return id;
  };
  const id = add(kind, { kind, name: names[kind], ...FX_COLORS[kind], ...size, ...(thunder && { count: 9000, splash: 900, overcast: 0.8 }), props: { y } });
  // 远处一道接一道
  if (thunder) add('lightning', { kind: 'lightning', name: names.lightning, ...FX_COLORS.lightning, ...size, every: 3, radius: 1600, props: { y, ...(scene !== null && { z: -3000 }) } });
  return { doc: next, id };
}
