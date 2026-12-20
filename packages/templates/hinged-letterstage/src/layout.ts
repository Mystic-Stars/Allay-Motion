import { lerpKeys } from '../../_lib/src/ref-track';

// 参考片 575，60 fps，左上角为原点，按 640 × 360 量。
export const SEG = { inStart: 1, inEnd: 90, outStart: 122, outEnd: 178 };

// 两行退场时共用舞台中心，但两端收缩速度略有差别。用金字正面宽度换算。
export function exitScale(f: number) {
  return lerpKeys([
    [122,552],[125,545],[128,548],[132,564],[136,585],[140,595],[144,599],[148,596],
    [152,585],[155,573],[159,546],[161,528],[163,504],[165,476],[166,456],[167,436],
    [168,410],[169,378],[170,342],[171,298],[172,242],[173,174],[174,110],[175,64],
    [176,32],[177,14],[178,0],
  ], f) / 552;
}

export function pose(f: number) {
  const second = lerpKeys([
    [25,0],[26,82],[27,174],[28,268],[29,360],[30,452],[31,540],[32,559],[33,575],
    [34,587],[35,596],[37,604],[38,603],[39,599],[41,583],[44,549],[48,511],[51,503],
    [54,513],[57,535],[61,560],[64,567],[66,566],[72,540],[78,526],[83,536],[90,552],
  ],f) / 552;
  const white = lerpKeys([
    [31,568],[33,572],[35,563],[38,529],[41,488],[44,457],[48,443],[51,452],
    [57,480],[62,491],[66,489],[72,478],[79,474],[90,480],[122,480],[128,485],
    [136,518],[144,527],[152,517],[159,483],[163,445],[165,418],[168,359],[169,329],
    [170,298],[171,254],[172,204],[173,147],[174,94],[175,54],[176,27],[177,12],[178,0],
  ],f) / 480;
  return { second, white, scale: exitScale(f) };
}

// 第 4、6、8、10、12 帧可从棋盘上单独分出末端字块。前部字块先靠拢，
// 后部在右侧仍有独立投影。行内按字心插值，替换文案时仍沿用同一组时间差。
const sweep = [
  [3,-552,-371,-201,-41,119,271,426,583,754],
  [4,-370,-184,3,114,241,382,526,678,834],
  [5,-265,-111,22,123,235,365,506,645,792],
  [6,-178,-53,34,126,230,348,477,617,761],
  [7,-118,-27,44,135,229,335,458,585,720],
  [8,-58,1,57,143,229,324,430,546,672],
  [9,-11,36,81,151,230,313,409,508,621],
  [10,36,78,104,165,232,301,385,478,585],
  [11,75,106,131,182,237,295,367,449,545],
  [12,115,138,165,203,244,289,350,420,503],
  [14,178,191,215,242,271,305,343,385,440],
  [16,220,231,248,264,282,305,331,361,399],
  [18,234,244,260,276,292,309,330,357,386],
  [19,229,242,259,276,295,314,335,362,390],
  [21,210,230,251,273,298,324,353,384,415],
  [24,159,189,219,257,299,342,387,432,475],
  [27,107,146,190,241,290,348,410,470,531],
  [29,84,132,180,236,291,350,413,484,554],
  [31,72,120,171,229,288,352,418,491,567],
] as const;

function path(column: number) {
  return sweep.map(row => [row[0], row[column + 1]!] as const);
}
const paths = Array.from({length:9}, (_,i) => path(i));

// 第 4–6 帧的独立字块外缘清晰，曝光中心附近先停留，随后逐步恢复连续横移。
export function sweepFrame(f: number) {
  const center = Math.round(f);
  const offset = f - center;
  const hold = lerpKeys([[6,.215],[10,.09],[16,0]], f);
  return center + Math.sign(offset) * Math.max(0, Math.abs(offset) - hold) * .5 / (.5 - hold);
}

export function hinge(f: number, index: number, count: number, rebound: number) {
  const rank = count > 1 ? 8 * index / (count-1) : 4;
  const left = Math.min(7,Math.floor(rank));
  const t = rank-left;
  const at = sweepFrame(f);
  const x = (1-t)*lerpKeys(paths[left]!,at) + t*lerpKeys(paths[left+1]!,at);
  const age = f - rank * 1.01;
  const lift = lerpKeys([[-4,.32],[-2,.52],[0,.64],[2,.77],[4,.87],[6,.98],[8,1.12],[10,1.26],[12,1.37],[14,1.34],[18,1.18],[23,1.06],[28,.92],[35,1.04],[43,1.01],[57,1]],age);
  const pitch = lerpKeys([[-2,-1.08],[1,-.76],[4,-.48],[8,-.19],[13,0],[20,.12],[28,0]],age);
  const yaw = lerpKeys([[-2,1.2],[0,.84],[2,.42],[5,.18],[9,-.13],[14,-.24],[18,-.09],[25,.18],[31,.24],[42,-.1],[60,0]],age);
  const weight = Math.abs(rank-4)/4;
  const settle = Math.max(0, 1 - Math.max(0,f-22)/(19+31*weight));
  const wave = Math.sin((age-10)*.235) * rebound * Math.PI/180 * settle;
  const roll = lerpKeys([[0,-.29],[6,-.2],[12,.12],[17,.16],[25,0]],age) + wave*.38;
  const blend = lerpKeys([[31,0],[39,1]],f);
  return { x, lift, pitch: pitch + wave*.42, yaw: yaw * settle, roll, blend, visible: f >= 3.5 && at >= rank - 1.5 };
}

// 首四帧为空。聚拢时远端翻板比近端暗而窄，接近站直后切回两行各自的回弹宽度。
export function letterPose(f: number, index: number, count: number, center: number, rebound: number) {
  const turn = hinge(f, index, count, rebound);
  const { white } = pose(f);
  const rank = count > 1 ? 8 * index / (count - 1) : 4;
  const travel = 1 - turn.blend;
  const shift = lerpKeys([[4, 6], [8, 7], [10, 10], [13, 9], [18, 11], [23, 6], [27, 4], [32, 5]], f);
  const offset = lerpKeys([[4, 1], [8, 2], [10, 0], [14, -5], [18, -6], [26, -4], [31, -2]], f);
  const lift = lerpKeys([[4, .86], [8, .92], [11, .94], [18, .91], [24, .97], [31, 1]], f);
  const scale = turn.lift * lift * travel + white * turn.blend;
  const depth = lerpKeys([[4, 1.22], [10, 1.16], [18, 1.06], [32, 1]], f);
  const converge = lerpKeys([[12, 0], [16, .38], [18, .88], [21, .75], [24, .22], [27, 0]], f);
  return {
    ...turn,
    x: (turn.x + shift - 320) * travel + (center * 1.008 - 4.5) * turn.blend * white,
    y: (13 + offset + Math.min(0, (f - 10) * 1.7)) * travel + 13 * white * turn.blend,
    scale, depth, overlap: converge * Math.sin(Math.PI * rank / 8),
  };
}

export function goldPose(f: number) {
  const { second, scale } = pose(f);
  const width = second * scale;
  const height = width * 1.028;
  return {
    visible: f >= 25.5 && f < 178 && width > 0,
    width, height,
    x: (-2 + 2 * Math.max(0, 1 - second)) * scale,
    y: -(36.1 + 18 * (1 - second)) * scale,
  };
}
