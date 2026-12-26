// 封面里的三维布景。一个景是一组普通图层，相同的方块用网格复制器铺开。只记录资源 ID，
// 实际材质由用户已启用的原版层、资源包提供。摄像机、灯、矿脉、地板等均可独立调整。
import type { z } from 'zod';
import type { LayerSchema, SceneLookSchema } from './schema';
import type { FrameSize } from './cover-framing';

export type Part = z.input<typeof LayerSchema>;
type Look = z.input<typeof SceneLookSchema>;
export type Point = [x: number, y: number, z: number];
type Count = [columns: number, rows: number, depth: number];
type Numbers = Record<string, number>;
interface Options {
  fov: number;
  unit: number;
  look?: Look;
  props?: Numbers;
  right?: boolean;
  aim?: Numbers;
  name?: string;
}

export class SetBuilder {
  readonly layers: Part[] = [];
  readonly id: string;
  readonly span: number;
  readonly scale: number;
  readonly root: string;

  constructor(readonly frame: FrameSize, readonly label: (key: string) => string, options: Options) {
    this.id = options.right ? 'environment-b' : 'environment';
    this.root = this.id + '-blocks';
    this.scale = Math.min(options.unit, 1024);
    this.span = frame.width / this.scale;
    // 竖构图的相机按长边退后，雾的起止位置要同步退，避免中景和主体一起变灰。
    const fog = options.look?.fog;
    const shift = Math.min(80_000, (frame.height - 1080) / (2 * Math.tan(options.fov * Math.PI / 360)));
    this.layers.push({
      id: this.id, name: this.text(options.name ?? (options.right ? 'room' : 'environment')), type: 'group', composite: true, scene3d: true,
      camera: { type: 'perspective', fov: options.fov },
      look: { ao: { radius: 90 }, bloom: { threshold: 0.88, radius: 0.55 }, ...options.look,
        ...(fog && { fog: { ...fog, near: (fog.near ?? 600) + shift, far: (fog.far ?? 8000) + shift } }) },
      props: { ao: 1.2, bloom: 0.3, ...options.props },
    });
    this.layers.push({ id: this.root, name: this.text('environment'), parent: this.id, type: 'group', props: options.aim ?? {} });
  }

  text(key: string) { return this.label('cover.library.layers.' + key); }
  next() { return this.id + '-' + this.layers.length; }
  pos([x, y, z]: Point) { return { x: x * this.scale, y: y * this.scale, z: z * this.scale }; }

  grid(material: string, point: Point, count: Count = [1, 1, 1], role = 'rocks', props: Numbers = {}, size = 1, state?: Record<string, string>) {
    const [cols, rows, layers] = count;
    const k = size * this.scale;
    const repeat = cols * rows * layers > 1 ? { mode: 'grid' as const, cols, rows, layers, spacing: { x: k, y: k, z: k } } : undefined;
    const layer: Extract<Part, { type: 'block' }> = {
      id: this.next(), parent: this.root, name: this.text(role) + ' ' + this.layers.length, type: 'block',
      block: 'minecraft:' + material, size: k, repeat, ...(state && { state }), props: { ...this.pos(point), ...props },
    };
    this.layers.push(layer);
    return layer;
  }

  item(item: string, point: Point, size: number, props: Numbers = {}) {
    this.layers.push({ id: this.next(), name: this.text('prop') + ' ' + this.layers.length, parent: this.root, type: 'item',
      item: 'minecraft:' + item, size: this.scale * size, props: { ...this.pos(point), ...props } });
  }

  ambient(color: string, intensity: number) {
    this.layers.push({ id: this.next(), parent: this.id, name: this.label('anim.scene3d.kinds.ambient'), type: 'light', kind: 'ambient', color, props: { intensity } });
  }

  sun(color: string, intensity: number, rotX: number, rotY: number, castShadow = false) {
    this.layers.push({ id: this.next(), parent: this.id, name: this.label('anim.scene3d.kinds.directional'), type: 'light', kind: 'directional',
      castShadow, shadowDistance: 5200, color, props: { intensity, rotX, rotY } });
  }

  lamp(color: string, intensity: number, point: Point, radius: number) {
    this.layers.push({ id: this.next(), parent: this.root, name: this.text('shine') + ' ' + this.layers.length, type: 'light',
      kind: 'point', color, range: radius * this.scale, props: { ...this.pos(point), intensity } });
  }
}

export type MakeSet = (frame: FrameSize, label: (key: string) => string) => SetBuilder;

// 室外共用一套透视和太阳。不同的地形可选输出原版天空或透出独立的图片层。
export function outdoors(s: SetBuilder, dusk = false) {
  s.ambient(dusk ? '#A9BAFF' : '#D3E6FF', dusk ? 0.48 : 0.65);
  s.sun(dusk ? '#FFBC67' : '#FFEFCE', dusk ? 2.2 : 1.35, 47, -32, true);
  s.sun(dusk ? '#FF6881' : '#B8EBFF', dusk ? 1.55 : 0.63, -51, 17);
}
