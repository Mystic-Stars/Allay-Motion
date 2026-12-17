// 059 闪电 allay.builtin.lightning-flash（docs/templates/lightning-flash.md）。转场。
// 进入：一道（或几道）分叉的闪电从画面上方劈到落点，劈到时天空闪一下，白光从落点向四周铺满全屏（剪辑点完全不透明）；
// 退出：白光褪去，露出淡掉的闪电残影；余光里闪电换个形状再闪一下（游戏里闪电每闪一次换一个种子），然后全部消失。
// 闪电是纯几何（游戏的 LightningBoltRenderer 也没有贴图）：折线在 setup 里按种子算好（layout.ts），每段一块错切的四边形，
// 4 层由外到内越来越亮，一道闪电一个网格、一次绘制。白光是一块全屏着色器四边形。
// 只用公开的模板接口：THREE 从 ctx 拿，只从 template-sdk 做类型导入（docs/04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { num } from '../../_lib/src/gui-kit';
import { cuePosition } from '../../_lib/src/particle-sprites';
import { linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { progress, transitionWindows } from '../../_lib/src/timing';
import { afterBoltAlpha, boltQuads, boltShape, flashIn, flashOut, residualAlpha, SEGMENTS, strikeHit, strikeReveal, type BoltPlacement } from './layout';

const BOLT_VERTEX = /* glsl */ `
attribute vec4 aColor;
attribute float aBolt;
uniform vec3 uFront;
varying vec4 vColor;
varying float vY;
varying float vFront;
void main() {
  vColor = aColor;
  vY = position.y;
  vFront = aBolt < 0.5 ? uFront.x : (aBolt < 1.5 ? uFront.y : uFront.z);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const BOLT_FRAGMENT = /* glsl */ `
uniform float uAlpha;
varying vec4 vColor;
varying float vY;
varying float vFront;
void main() {
  // 还没劈到的部分不画（往下劈的那一下）
  if (vY < vFront) discard;
  float a = vColor.a * uAlpha;
  if (a <= 0.0) discard;
  gl_FragColor = vec4(vColor.rgb, a);
}
`;

const FLASH_FRAGMENT = /* glsl */ `
uniform float uF;
uniform vec3 uColor;
uniform vec2 uCenter;
uniform float uDiag;
varying vec2 vPos;
void main() {
  if (uF <= 0.0) discard;
  // layout.ts 的 flashCoverage：F = 1 时整屏全满
  float g = clamp(length(vPos - uCenter) / uDiag, 0.0, 1.0);
  float a = clamp(uF + 0.6 * (uF - g), 0.0, 1.0);
  if (a <= 0.0) discard;
  gl_FragColor = vec4(uColor, a);
}
`;

/**
 * 4 层的颜色（线性，直通 alpha），由内到外。游戏里每层是 (0.45, 0.45, 0.5)、alpha 0.3 的加法混合，叠起来中间发白；
 * 导出是直通 alpha、表达不了加法混合（docs/template-catalog.md 3.3），这里直接给每层叠出来的样子：芯是白的，往外越来越蓝、越淡。
 */
const LAYER_COLORS: readonly (readonly [number, number, number, number])[] = [
  [1, 1, 1, 1],
  [0.8, 0.84, 1, 0.6],
  [0.55, 0.6, 0.95, 0.4],
  [0.4, 0.45, 0.85, 0.28],
];

type Three = SetupContext['THREE'];
type Mesh = InstanceType<Three['Mesh']>;
type Vector3 = InstanceType<Three['Vector3']>;

interface BoltMesh {
  mesh: Mesh;
  front: Vector3;
  alpha: { value: number };
  dispose(): void;
}

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, params } = ctx;
    const W = stage.width;
    const H = stage.height;
    const short = Math.min(W, H);
    const win = transitionWindows(stage.fps, num(params.inDuration, 0.5), num(params.hold, 0.1), num(params.outDuration, 0.9));
    const bolts = Math.max(1, Math.min(3, Math.round(num(params.bolts, 1))));
    const branches = Math.round(num(params.branches, 2));
    const after = num(params.afterFlash, 0.6);
    const volume = num(params.volume, 0.8);

    // 落点：第一道在 strikeX、strikeY；其余几道在它左右随机错开，不出画
    const groundY = (num(params.strikeY, 0.15) - 0.5) * H;
    const x0 = (num(params.strikeX, 0.5) - 0.5) * W;
    const prng = ctx.random('place');
    const xs = [x0];
    for (let b = 1; b < bolts; b++) {
      const side = b % 2 === 1 ? (x0 > 0 ? -1 : 1) : x0 > 0 ? 1 : -1;
      const x = x0 + side * W * (0.18 + 0.2 * prng.next());
      xs.push(Math.max(-0.42 * W, Math.min(0.42 * W, x)));
    }
    // 顶上留出半段：闪电从画面外劈进来
    const top = H / 2;
    const segment = (top - groundY) / (SEGMENTS - 0.5);
    const core = Math.max(0.5, num(params.thickness, 1) * short * 0.0018);
    const placements: BoltPlacement[] = xs.map((x, b) => ({ x, y: groundY - (b === 0 ? 0 : segment * 0.15 * prng.next()), segment, coreHalfWidth: core }));

    const buildMesh = (key: string): BoltMesh => {
      const rng = ctx.random(key);
      const next = () => rng.next();
      const quads = placements.flatMap((at, b) => boltQuads(boltShape(next, branches), at).map((q) => ({ ...q, bolt: b })));
      const n = quads.length;
      const position = new Float32Array(n * 12);
      const color = new Float32Array(n * 16);
      const boltIndex = new Float32Array(n * 4);
      const index: number[] = [];
      quads.forEach((q, i) => {
        for (let v = 0; v < 4; v++) {
          position.set([q.corners[v * 2]!, q.corners[v * 2 + 1]!, 0], (i * 4 + v) * 3);
          color.set(LAYER_COLORS[q.layer]!, (i * 4 + v) * 4);
          boltIndex[i * 4 + v] = q.bolt;
        }
        index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
      });
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
      geometry.setAttribute('aColor', new THREE.BufferAttribute(color, 4));
      geometry.setAttribute('aBolt', new THREE.BufferAttribute(boltIndex, 1));
      geometry.setIndex(index);
      const front = new THREE.Vector3(-1e9, -1e9, -1e9);
      const alpha = { value: 0 };
      const material = new THREE.ShaderMaterial({ uniforms: { uFront: { value: front }, uAlpha: alpha }, vertexShader: BOLT_VERTEX, fragmentShader: BOLT_FRAGMENT, transparent: true, depthWrite: false, depthTest: false });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.frustumCulled = false;
      mesh.renderOrder = 1;
      mesh.visible = false;
      ctx.scene.add(mesh);
      return {
        mesh,
        front,
        alpha,
        dispose() {
          geometry.dispose();
          material.dispose();
        },
      };
    };
    // 剪辑前的那道和余光里换了形状的那道（游戏里每闪一次换一个种子，落点不变）
    const boltA = buildMesh('bolt');
    const boltB = buildMesh('after');

    const flashU = {
      uF: { value: 0 },
      uColor: { value: linearColor(ctx, params.flashColor, '#FFFFFF') },
      uCenter: { value: new THREE.Vector2(x0, groundY) },
      uDiag: { value: Math.hypot(W, H) },
    };
    const flash = shaderQuad(ctx, { fragment: `varying vec2 vPos;\n${FLASH_FRAGMENT.replace('varying vec2 vPos;\n', '')}`, uniforms: flashU, renderOrder: 0 });

    // 声音：雷声在第一道劈到地面时（不带位置：游戏里雷声几乎整个世界都听得见），每道闪电劈到时一个落雷声（带位置）
    const inLen = win.in.end - win.in.start;
    const srng = ctx.random('sound');
    const hitAt = (b: number) => win.in.start + strikeHit(b) * inLen;
    if (typeof params.thunderSound === 'string') ctx.audio.cue(params.thunderSound, hitAt(0), { gain: volume, rate: 0.8 + 0.2 * srng.next() });
    const impact = typeof params.impactSound === 'string' ? params.impactSound : null;
    if (impact !== null) {
      placements.forEach((at, b) => ctx.audio.cue(impact, hitAt(b), { gain: volume, rate: 0.5 + 0.2 * srng.next(), position: cuePosition(stage, at.x, at.y) }));
    }

    // 一道闪电从落点到顶上的高度（8 段）
    const span = SEGMENTS * segment;
    // 往下劈：第 k 道此刻劈到的高度，它下面的部分不画；还没开始劈的整道不画
    const frontOf = (p: number, k: number) => {
      if (k >= bolts) return 1e9;
      const r = strikeReveal(p, k);
      return r <= 0 ? 1e9 : placements[k]!.y + span * (1 - r);
    };
    return {
      duration: win.duration,
      cutTime: win.cutTime,
      update(t: number) {
        let f: number;
        let a: number;
        let b = 0;
        if (t <= win.cutTime) {
          const p = progress(t, win.in);
          f = flashIn(p);
          boltA.front.set(frontOf(p, 0), frontOf(p, 1), frontOf(p, 2));
          a = strikeReveal(p, 0) > 0 ? 1 - f * f * f : 0;
        } else {
          const q = progress(t, win.out);
          f = flashOut(q, after);
          boltA.front.set(-1e9, -1e9, -1e9);
          a = residualAlpha(q) * (1 - f * f * f);
          b = afterBoltAlpha(q, after);
        }
        flashU.uF.value = f;
        flash.mesh.visible = f > 0;
        boltA.alpha.value = a;
        boltA.mesh.visible = a > 0;
        boltB.alpha.value = b;
        boltB.mesh.visible = b > 0;
      },
      dispose() {
        boltA.dispose();
        boltB.dispose();
        flash.dispose();
      },
    };
  },
};

export default template;
