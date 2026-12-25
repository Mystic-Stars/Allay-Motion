// 四足动物的自带动作（docs/animation-editor.md 6.22）。前腿是 rightArm、leftArm，后腿是 rightLeg、leftLeg，腿不能弯。
// 位移以动物的身高为单位（人的动作是格），所以大小不同的动物都能用。全部是自己写的。
import { IN, IO, OUT, SOFT, TAU, type Built, type Row } from './clip-build';
import type { ClipKey, ClipTracks } from './schema';

const beast = (length: number, rows: Partial<Record<keyof ClipTracks, readonly Row[]>>, more: Partial<Built> = {}): Built => ({
  length, stay: false, loop: false, keep: [], ...more,
  tracks: Object.fromEntries(Object.entries(rows).map(([p, list]) => [p, list.map(([t, v, ease]): ClipKey => (ease === undefined ? { t, v } : { t, v, ease }))])) as ClipTracks,
});
/** 前倾 p 度时，要让一条腿在世界里往前伸 a 度，关节该转多少 */
const leg = (a: number, p: number) => -(a + p);
/** 甩头：幅度先起后落，每秒 hz 下 */
const wag = (from: number, to: number, amp: number, hz: number, late = 0): Row[] => {
  const n = Math.round((to - from) * hz * 2);
  return [[0, 0], [from + late, 0, SOFT], ...Array.from({ length: n - 1 }, (_, i): Row => {
    const u = (i + 1) / n;
    return [Math.round((from + late + (to - from) * (i + 0.7) / n) * 1000) / 1000, Math.round((i % 2 ? -1 : 1) * amp * Math.sin((TAU / 2) * u ** 0.7) * 10) / 10, SOFT];
  }), [to + late, 0]];
};

export const ANIMALS = {
  /** 扑咬：伏低往后坐，窜出去，落地一口咬住，甩两下 */
  pounce: beast(1.7, {
    y: [[0, 0, IO], [0.3, -0.1, IO], [0.42, -0.11, IN], [0.5, 0, OUT], [0.64, 0.36, IN], [0.8, 0, OUT], [0.88, -0.07, IO], [1.02, 0]],
    z: [[0, 0, IO], [0.3, -0.16], [0.42, -0.17, IN], [0.52, 0.12, 'linear'], [0.78, 1.15, OUT], [0.92, 1.3]],
    rotX: [[0, 0, IO], [0.3, 7, IO], [0.42, 8, IN], [0.52, -24, IO], [0.66, -8, IO], [0.8, 16, OUT], [0.92, 7, IO], [1.2, 5, IO], [1.55, 0]],
    rightArmX: [[0, 0, IO], [0.3, leg(38, 7), IO], [0.42, leg(40, 8), IN], [0.56, leg(66, -20), IO], [0.8, leg(26, 16), OUT], [0.92, leg(20, 7), IO], [1.3, leg(14, 5), IO], [1.6, 0]],
    leftArmX: [[0, 0, IO], [0.3, leg(32, 7), IO], [0.42, leg(34, 8), IN], [0.58, leg(58, -20), IO], [0.8, leg(18, 16), OUT], [0.92, leg(12, 7), IO], [1.3, leg(6, 5), IO], [1.6, 0]],
    rightLegX: [[0, 0, IO], [0.3, leg(-26, 7), IO], [0.42, leg(-24, 8), IN], [0.52, leg(-54, -24), OUT], [0.66, leg(-30, -8), IO], [0.86, leg(12, 12), IO], [1.1, leg(-6, 6), IO], [1.6, 0]],
    leftLegX: [[0, 0, IO], [0.3, leg(-20, 7), IO], [0.42, leg(-18, 8), IN], [0.54, leg(-60, -22), OUT], [0.68, leg(-34, -6), IO], [0.88, leg(4, 11), IO], [1.1, leg(-12, 6), IO], [1.6, 0]],
    tailX: [[0, 0, IO], [0.3, 8, IO], [0.56, 30, IO], [0.84, -12, OUT], [1.1, 10, IO], [1.5, 0]],
    headX: [[0, 0, IO], [0.3, -12, IO], [0.44, -8, IN], [0.62, -34, IN], [0.8, 20, OUT], [0.9, 26, IO], [1.3, 16, IO], [1.6, 0]],
    headZ: [[0, 0], [0.88, 0, SOFT], [0.97, 20, SOFT], [1.08, -22, SOFT], [1.2, 15, SOFT], [1.32, -7, SOFT], [1.44, 0]],
    headY: [[0, 0], [0.88, 0, SOFT], [0.97, -14, SOFT], [1.08, 16, SOFT], [1.2, -10, SOFT], [1.32, 5, SOFT], [1.44, 0]],
  }, { keep: ['x', 'z'] }),
  /** 甩头：先顿一下低头，甩起来，身子跟着晃，慢慢停 */
  shake: beast(1.5, {
    headX: [[0, 0, IO], [0.2, 16, IO], [0.9, 12, IO], [1.2, -5, IO], [1.45, 0]],
    headZ: wag(0.18, 1.12, 34, 5),
    headY: wag(0.18, 1.12, -12, 5, 0.02),
    rotZ: wag(0.18, 1.12, -4.5, 5, 0.06),
  }),
  /** 坐下：后腿收到身下，屁股落地，前腿撑直。停在坐着的姿势 */
  'animal-sit': beast(0.8, {
    rotX: [[0, 0, IO], [0.12, 3, IO], [0.56, -31, IO], [0.7, -27, IO], [0.8, -28]],
    y: [[0, 0, IO], [0.12, 0.01, IN], [0.56, -0.145, IO], [0.8, -0.135]],
    z: [[0, 0, IO], [0.56, -0.09, IO], [0.8, -0.09]],
    rightLegX: [[0, 0, IO], [0.56, leg(80, -31), IO], [0.7, leg(76, -27), IO], [0.8, leg(77, -28)]],
    leftLegX: [[0, 0], [0.04, 0, IO], [0.58, leg(80, -31), IO], [0.72, leg(76, -27), IO], [0.8, leg(77, -28)]],
    rightLegY: [[0, 0, IO], [0.6, -14]], leftLegY: [[0, 0, IO], [0.6, 14]],
    rightArmX: [[0, 0, IO], [0.12, leg(4, 3), IO], [0.56, leg(-3, -31), IO], [0.7, leg(-2, -27), IO], [0.8, leg(-2, -28)]],
    leftArmX: [[0, 0, IO], [0.12, leg(4, 3), IO], [0.56, leg(-3, -31), IO], [0.7, leg(-2, -27), IO], [0.8, leg(-2, -28)]],
    tailX: [[0, 0, IO], [0.62, 38, IO], [0.8, 32]],
    headX: [[0, 0, IO], [0.14, 10, IO], [0.56, 26, IO], [0.72, 18, IO], [0.8, 19]],
  }, { stay: true }),
  /** 坐着起来：接在“坐下”后面用，前身一压，后腿蹬直，抖一下站稳 */
  'animal-rise': beast(0.95, {
    rotX: [[0, 0, IO], [0.14, -3, IN], [0.46, 34, OUT], [0.62, 30, IO], [0.8, 27, IO], [0.92, 28]],
    y: [[0, 0, IO], [0.14, -0.01, IN], [0.46, 0.14, IO], [0.92, 0.135]],
    z: [[0, 0, IO], [0.14, -0.01, IN], [0.5, 0.12, IO], [0.92, 0.09]],
    rightLegX: [[0, leg(77, -28), IO], [0.14, leg(76, -31), IN], [0.46, leg(-10, 6), IO], [0.7, leg(-3, 1), IO], [0.92, 0]],
    leftLegX: [[0, leg(77, -28), IO], [0.16, leg(76, -31), IN], [0.5, leg(-4, 5), IO], [0.72, 0], [0.92, 0]],
    rightLegY: [[0, -14, IO], [0.45, 0]], leftLegY: [[0, 14, IO], [0.45, 0]],
    rightArmX: [[0, leg(-2, -28), IO], [0.14, leg(4, -31), IN], [0.46, leg(-14, 6), IO], [0.92, 0]],
    leftArmX: [[0, leg(-2, -28), IO], [0.14, leg(4, -31), IN], [0.46, leg(-16, 6), IO], [0.92, 0]],
    tailX: [[0, 32, IO], [0.2, 36, IO], [0.6, -10, IO], [0.9, 0]],
    headX: [[0, 19, IO], [0.14, 28, IN], [0.46, -14, IO], [0.72, 5, IO], [0.92, 0]],
  }, { stay: true, keep: ['y', 'z', 'rotX'] }),
  /** 刨地：低头盯着前面，右前蹄往后刨三下，越来越重 */
  paw: beast(2.1, {
    rotX: [[0, 0, IO], [0.3, 4, IO], [1.6, 5, IO], [2, 0]],
    z: [[0, 0, IO], [0.3, -0.04, IO], [1.6, -0.05, IO], [2, 0]],
    rotZ: [[0, 0, IO], [0.3, -2.5, IO], [1.6, -2.5, IO], [2, 0]],
    rightArmX: [[0, 0, IO], [0.36, -48, IN], [0.54, 24, OUT], [0.62, 20, IO], [0.8, -52, IN], [0.98, 28, OUT], [1.06, 22, IO], [1.24, -58, IN], [1.42, 34, OUT], [1.54, 26, IO], [1.9, 0]],
    leftArmX: [[0, 0, IO], [0.3, leg(-1, 4), IO], [1.6, leg(-1, 5), IO], [2, 0]],
    rightLegX: [[0, 0, IO], [0.3, leg(-5, 4), IO], [1.6, leg(-6, 5), IO], [2, 0]], leftLegX: [[0, 0, IO], [0.3, leg(-9, 4), IO], [1.6, leg(-10, 5), IO], [2, 0]],
    headX: [[0, 0, IO], [0.3, 18, IO], [0.54, 26, OUT], [0.8, 20, IO], [0.98, 29, OUT], [1.24, 22, IO], [1.42, 33, OUT], [1.7, 14, IO], [2.05, 0]],
    headZ: [[0, 0, IO], [0.54, 3, IO], [0.8, -2, IO], [0.98, 4, IO], [1.24, -3, IO], [1.42, 4, IO], [1.8, 0]],
  }),
  /** 嗅地面：低头凑近，左右闻一闻，抬头看一眼 */
  sniff: beast(3, {
    rotX: [[0, 0, IO], [0.5, 6, IO], [2, 6, IO], [2.4, -1, IO], [2.8, 0]],
    y: [[0, 0, IO], [0.5, -0.01], [2, -0.01, IO], [2.4, 0]],
    rightArmX: [[0, 0, IO], [0.5, leg(12, 6), IO], [2, leg(12, 6), IO], [2.4, leg(3, -1), IO], [2.8, 0]], leftArmX: [[0, 0, IO], [0.5, leg(-10, 6), IO], [2, leg(-10, 6), IO], [2.4, leg(-2, -1), IO], [2.8, 0]],
    rightLegX: [[0, 0, IO], [0.5, leg(0, 6), IO], [2, leg(0, 6), IO], [2.6, 0]], leftLegX: [[0, 0, IO], [0.5, leg(0, 6), IO], [2, leg(0, 6), IO], [2.6, 0]],
    headX: [[0, 0, IO], [0.12, -4, IO], [0.55, 38, IO], [0.72, 33, IO], [0.86, 39, IO], [1, 34, IO], [1.14, 40, IO], [1.4, 35, IO], [1.54, 40, IO], [1.68, 35, IO], [1.82, 39, IO], [2.3, -14, IO], [2.6, -12, IO], [3, 0]],
    headY: [[0, 0, IO], [0.6, 0, IO], [1, -20, IO], [1.2, -18, IO], [1.7, 20, IO], [1.9, 18, IO], [2.3, -10, IO], [2.6, -8, IO], [3, 0]],
    headZ: [[0, 0], [2.2, 0, IO], [2.45, 9], [2.65, 9, IO], [3, 0]],
  }),
} as const satisfies Record<string, Built>;
