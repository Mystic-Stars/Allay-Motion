// 自己写的 .bbmodel 小模型（docs/model-editor.md 9）：全部由这个脚本生成，不含别人的模型和贴图
import { encodePng } from '../../../scripts/mascot-bake/png';

type Rgb = readonly [number, number, number];

/** 贴图：每一格 8 × 8 像素一个颜色；alpha 默认不透明 */
export function tiles(width: number, height: number, color: (x: number, y: number) => Rgb, alpha = 255): string {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set([...color(x >> 3, y >> 3), alpha], (y * width + x) * 4);
  return `data:image/png;base64,${Buffer.from(encodePng({ width, height, data })).toString('base64')}`;
}

export interface BbFile {
  meta: Record<string, unknown>;
  resolution: { width: number; height: number };
  elements: Record<string, unknown>[];
  groups?: Record<string, unknown>[];
  outliner: unknown[];
  textures: Record<string, unknown>[];
  animations?: Record<string, unknown>[];
}

const key = (channel: string, time: number, points: readonly (readonly [number | string, number | string, number | string])[], interpolation = 'linear', extra: Record<string, unknown> = {}) => ({
  channel, time, interpolation, data_points: points.map(([x, y, z]) => ({ x: String(x), y: String(y), z: String(z) })), ...extra,
});

/**
 * 对照用的模型：盒式 UV、镜像、膨胀、拉伸、每面 UV 和旋转、网格、两层带旋转的骨骼，动作里有直线、平滑、贝塞尔、阶跃、
 * 前后不同的键和 Molang。REFERENCE 里的数是同一份内容在 Blockbench 5.2.4 里量的世界坐标和 UV
 */
export function referenceModel(): BbFile {
  const face = (uv: number[], rotation = 0) => ({ uv, texture: 0, ...(rotation ? { rotation } : {}) });
  return {
    meta: { format_version: '5.0', model_format: 'free', box_uv: false },
    resolution: { width: 64, height: 32 },
    elements: [
      { type: 'cube', uuid: 'a', name: 'a', box_uv: true, from: [-4, 0, -2], to: [4, 9, 2.5], rotation: [0, 22.5, 0], origin: [0, 2, 0], uv_offset: [4, 2], faces: Object.fromEntries(['north', 'east', 'south', 'west', 'up', 'down'].map((f) => [f, face([0, 0, 0, 0])])) },
      { type: 'cube', uuid: 'b', name: 'b', box_uv: true, mirror_uv: true, inflate: 0.25, from: [4, 5, -2], to: [7, 13, 1], origin: [0, 0, 0], uv_offset: [0, 8], faces: Object.fromEntries(['north', 'east', 'south', 'west', 'up', 'down'].map((f) => [f, face([0, 0, 0, 0])])) },
      {
        type: 'cube', uuid: 'c', name: 'c', box_uv: false, from: [7, 5, -2], to: [9, 13, 1], stretch: [1, 1.5, 1], origin: [0, 0, 0],
        faces: { north: face([1, 2, 3, 8], 90), east: face([8, 8, 2, 1]), south: face([5, 6, 7, 8], 270), west: { uv: [1, 1, 2, 2], texture: null }, up: face([9, 1, 4, 3], 180), down: face([0, 0, 8, 8]) },
      },
      {
        type: 'mesh', uuid: 'm', name: 'm', origin: [0, 14, 0], rotation: [0, 30, 0], vertices: { p: [0, 0, 0], q: [4, 0, 0], r: [4, 5, 1], s: [0, 5, 1], w: [2, 8, -3] },
        faces: { one: { uv: { s: [0, 0], q: [8, 8], r: [8, 0], p: [0, 8] }, texture: 0, vertices: ['p', 'q', 'r', 's'] }, two: { uv: { w: [4, 1], r: [8, 8], s: [1, 8] }, texture: 0, vertices: ['s', 'r', 'w'] } },
      },
    ],
    groups: [
      { uuid: 'body', name: 'body', origin: [1, 6, -2], rotation: [10, 20, 30] },
      { uuid: 'arm', name: 'arm', origin: [5, 10, 0], rotation: [0, -15, 40] },
    ],
    outliner: [{ uuid: 'body', children: [{ uuid: 'arm', children: ['b', 'c'] }, 'a', 'm'] }],
    textures: [{ name: 't.png', width: 64, height: 32, uv_width: 64, uv_height: 32, source: tiles(64, 32, (x, y) => [x * 30, y * 60, 120]) }],
    animations: [
      {
        name: 'wave', loop: 'loop', length: 2, override: false,
        animators: {
          body: {
            type: 'bone',
            keyframes: [
              key('position', 0, [[0, 0, 0]], 'bezier', { bezier_left_time: [-0.1, -0.1, -0.1], bezier_left_value: [0, 0, 0], bezier_right_time: [0.4, 0.2, 0.1], bezier_right_value: [1, 3, 0] }),
              key('position', 1, [[4, 6, -3]], 'bezier', { bezier_left_time: [-0.3, -0.5, -0.1], bezier_left_value: [0, 2, 1], bezier_right_time: [0.1, 0.1, 0.1], bezier_right_value: [0, 0, 0] }),
              key('position', 1.5, [[4, 6, -3], [-2, 0, 0]], 'step'),
              key('position', 2, [[1, 1, 1]]),
              key('scale', 0, [[1, 1, 1]]),
              key('scale', 2, [[2, 0.5, 1.5]]),
            ],
          },
          arm: {
            type: 'bone',
            keyframes: [
              key('rotation', 0, [[0, 0, 0]]),
              key('rotation', 0.5, [['math.sin(query.anim_time*180)*30 + 5', 10, -20]], 'catmullrom'),
              key('rotation', 1.25, [[30, -40, 15]], 'catmullrom'),
              key('rotation', 2, [[0, 5, 0]]),
            ],
          },
        },
      },
    ],
  };
}

/** 每个元素三个顶点：[x, y, z, u, v]，v 朝下。rest 是静止，其余是 wave 的那一秒 */
export const REFERENCE: Readonly<Record<string, readonly (readonly number[])[]>> = {
  rest: [[3.7012,10.4138,-0.1879,0.0627,0.188],[2.8139,-0.9468,3.7045,0.3748,0.063],[-0.1612,-1.8308,0.4461,0.2498,0.4683],[1.7567,14.4089,1.6218,0.1404,0.3442],[7.5822,8.0782,-1.6165,0.094,0.2505],[6.6105,8.8572,-4.8874,0.0471,0.5933],[0.9268,16.6947,2.1453,0.125,0.25],[9.5721,11.0729,-4.9721,0,0.25],[9.5721,11.0729,-4.9721,0.0469,0.0625],[-2.5845,12.6267,1.4983,0,0.25],[-4.0546,17.2901,2.9446,0,0],[-7.2854,19.7314,-0.6054,0.0625,0.0313]],
  '0.3': [[5.4542,14.5197,-0.82,0.0627,0.188],[3.454,3.2382,3.7742,0.3748,0.063],[0.1507,2.2271,0.3156,0.2498,0.4683],[5.3492,18.7493,0.8592,0.1404,0.3442],[8.1301,11.6705,-3.215,0.094,0.2505],[6.1343,12.2898,-6.2972,0.0471,0.5933],[5.3621,21.1032,1.231,0.125,0.25],[9.6577,14.0758,-7.8679,0,0.25],[9.6577,14.0758,-7.8679,0.0469,0.0625],[-1.2561,16.0728,0.9896,0,0.25],[-2.4752,20.4416,2.4091,0,0],[-5.7662,22.6594,-1.4736,0.0625,0.0313]],
  '0.7': [[8.3593,16.9622,-1.979,0.0627,0.188],[4.8752,5.786,3.551,0.3748,0.063],[1.1342,4.6056,-0.1745,0.2498,0.4683],[8.9209,19.9432,0.9569,0.1404,0.3442],[10.7321,15.3583,-6.4885,0.094,0.2505],[8.6269,16.7334,-9.2552,0.0471,0.5933],[9.3352,21.8737,2.2628,0.125,0.25],[12.7665,19.1176,-10.7039,0,0.25],[12.7665,19.1176,-10.7039,0.0469,0.0625],[1.0828,17.6354,-0.0048,0,0.25],[0.1983,21.6115,1.3791,0,0],[-3.1729,23.5313,-2.9474,0.0625,0.0313]],
  '1.1': [[9.9889,16.6432,-3.3023,0.0627,0.188],[5.0208,5.5723,3.1634,0.3748,0.063],[0.8422,4.2226,-0.8291,0.2498,0.4683],[8.3093,16.7295,0.9631,0.1404,0.3442],[15.1409,18.4178,-8.9317,0.094,0.2505],[13.6716,20.4317,-11.1336,0.0471,0.5933],[7.5483,17.1758,3.6117,0.125,0.25],[18.0776,23.143,-10.0483,0,0.25],[18.0776,23.143,-10.0483,0.0469,0.0625],[2.1462,16.4366,-1.1636,0,0.25],[1.5964,20.0199,0.1846,0,0],[-1.8552,21.6417,-4.5856,0.0625,0.0313]],
  '1.4': [[10.6129,16.7058,-3.3335,0.0627,0.188],[4.5318,5.7138,3.834,0.3748,0.063],[0.0249,4.2371,-0.3587,0.2498,0.4683],[8.8858,16.247,1.2476,0.1404,0.3442],[16.3976,19.5502,-9.6576,0.094,0.2505],[14.5206,21.1524,-11.6981,0.0471,0.5933],[7.9709,16.2954,4.1961,0.125,0.25],[19.1549,24.0866,-10.5225,0,0.25],[19.1549,24.0866,-10.5225,0.0469,0.0625],[2.3455,15.8393,-1.0714,0,0.25],[2.0466,19.1281,0.2501,0,0],[-1.4651,20.5264,-4.853,0.0625,0.0313]],
  '1.7': [[5.2368,10.7684,-0.3647,0.0627,0.188],[-1.9572,-0.1446,7.5046,0.3748,0.063],[-6.7924,-1.7483,3.1117,0.2498,0.4683],[3.745,11.6315,3.4875,0.1404,0.3442],[10.8798,12.2964,-5.0618,0.094,0.2505],[9.4583,13.529,-9.0266,0.0471,0.5933],[3.1666,12.4495,5.3266,0.125,0.25],[14.8552,16.9214,-9.1064,0,0.25],[14.8552,16.9214,-9.1064,0.0469,0.0625],[-3.4552,9.242,2.0208,0,0.25],[-3.5031,12.2362,3.3156,0,0],[-7.0751,13.411,-2.1203,0.0625,0.0313]],
};

/** 截图和引擎测试用的小机器人：六块骨骼，走路（循环）、招手（一次）两个动作，眼睛是自发光贴图 */
export function robotModel(options: { body?: Rgb } = {}): BbFile {
  const body = options.body ?? [70, 140, 200];
  const skin = tiles(64, 64, (x, y) => (y < 2 ? [226, 190, 120] : y < 4 ? body : y < 6 ? [90, 96, 110] : (x + y) % 2 ? [200, 90, 70] : [230, 170, 60]));
  const eyes = tiles(16, 16, () => [120, 255, 210]);
  const cube = (uuid: string, from: number[], to: number[], tile: readonly [number, number], texture = 0) => ({
    type: 'cube', uuid, name: uuid, box_uv: false, from, to, origin: [0, 0, 0],
    faces: Object.fromEntries(['north', 'east', 'south', 'west', 'up', 'down'].map((f) => [f, { uv: [tile[0] * 8, tile[1] * 8, tile[0] * 8 + 8, tile[1] * 8 + 8], texture }])),
  });
  const bone = (uuid: string, origin: number[]) => ({ uuid, name: uuid, origin, rotation: [0, 0, 0] });
  const swing = (angle: number) => ({ type: 'bone', keyframes: [key('rotation', 0, [[angle, 0, 0]], 'catmullrom'), key('rotation', 0.5, [[-angle, 0, 0]], 'catmullrom'), key('rotation', 1, [[angle, 0, 0]], 'catmullrom')] });
  return {
    meta: { format_version: '5.0', model_format: 'free', box_uv: false },
    resolution: { width: 64, height: 64 },
    elements: [
      cube('torso', [-4, 8, -2], [4, 18, 2], [0, 2]),
      cube('skull', [-4, 18, -4], [4, 26, 4], [0, 0]),
      cube('eyeL', [-3, 21, -4.1], [-1, 23, -4], [0, 0], 1),
      cube('eyeR', [1, 21, -4.1], [3, 23, -4], [0, 0], 1),
      cube('handL', [-7, 8, -1.5], [-4, 18, 1.5], [0, 6]),
      cube('handR', [4, 8, -1.5], [7, 18, 1.5], [1, 6]),
      cube('footL', [-4, 0, -2], [-0.5, 8, 2], [0, 4]),
      cube('footR', [0.5, 0, -2], [4, 8, 2], [0, 4]),
    ],
    groups: [bone('root', [0, 0, 0]), bone('head', [0, 18, 0]), bone('armL', [-4, 17, 0]), bone('armR', [4, 17, 0]), bone('legL', [-2, 8, 0]), bone('legR', [2, 8, 0])],
    outliner: [{ uuid: 'root', children: ['torso', { uuid: 'head', children: ['skull', 'eyeL', 'eyeR'] }, { uuid: 'armL', children: ['handL'] }, { uuid: 'armR', children: ['handR'] }, { uuid: 'legL', children: ['footL'] }, { uuid: 'legR', children: ['footR'] }] }],
    textures: [
      { name: 'body.png', width: 64, height: 64, uv_width: 64, uv_height: 64, source: skin },
      { name: 'eyes.png', width: 16, height: 16, uv_width: 64, uv_height: 64, render_mode: 'emissive', source: eyes },
    ],
    animations: [
      { name: 'walk', loop: 'loop', length: 1, animators: { armL: swing(35), armR: swing(-35), legL: swing(-30), legR: swing(30) } },
      { name: 'wave', loop: 'once', length: 1.5, animators: { armR: { type: 'bone', keyframes: [key('rotation', 0, [[0, 0, 0]]), key('rotation', 0.4, [[0, 0, 150]]), key('rotation', 1, [[0, 0, 120]]), key('rotation', 1.5, [[0, 0, 0]])] } } },
    ],
  };
}
