// 094 故障色块 allay.builtin.glitch-blocks（docs/templates/glitch-blocks.md）。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（docs/04-templates.md 4.9）。
// 一块全屏着色器，不用任何贴图，只画色块，不扭曲底下的视频（那做不到，docs/template-catalog.md 3.3）。
// 画面按色块的高度分成横条，每一条每一步随机错开、随机合并成长条；每一块按散列和覆盖率比较决定显不显示。
// 步按帧对齐（_lib 的 frameStep：换步的时刻在两帧正中间），同一帧的运动模糊子帧看到同一步，色块是清楚的一块，不叠成重影；
// 覆盖率也按步取（这一步开始时的值），只有雪花块里的雪花每帧换一次。覆盖率在 layout.ts 里算（一阵阵闪出来），
// 着色器只读 uniform，仍是 t 的纯函数。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { num } from '../../_lib/src/gui-kit';
import { framesPerStep, frameStep, GLSL_COMMON, linearColor, shaderQuad, shaderSeed, stepStart } from '../../_lib/src/shader-kit';
import { hashF, hashU, hashU2, hashU3, rand2 } from '../../_lib/src/shader-hash';
import { eased, transitionWindows } from '../../_lib/src/timing';
import { burstAt, coverIn, coverOut, jittered, stepJitter } from './layout';

const FRAGMENT = /* glsl */ `
${GLSL_COMMON}
uniform uint uStepSeed;
uniform uint uFrameSeed;
uniform sampler2D uRows;
uniform vec2 uRowFrom;
uniform float uCover;
uniform float uBlock;
uniform float uSplit;
uniform float uNoise;
uniform float uTear;
uniform vec3 uBase;
uniform vec3 uA;
uniform vec3 uB;
uniform vec3 uC;
varying vec2 vPos;

// 散列的次数决定了核显上的开销（32 位整数乘法慢）：这一步、这一帧的种子，每一条横条的错开量和长度、每一条细行有没有撕裂线，
// 都在 update 里算好（shader-hash.ts，和着色器逐位相同）放进 uniform 和 uRows；左右错开的两个采样落在同一块里时直接用中间那一块。
// 画面和每个像素、每个通道各算一遍时一样。

/** 一块色块（雪花另算）：a 为 0 表示这里没有；noise 表示这一块是雪花，要按位置再取灰度 */
vec4 cellAt(float cell, float row, float y, uint seed, out uint hc, out bool noise) {
  hc = hashU(uvec3(uint(cell + 65536.0), uint(row + 4096.0), seed));
  noise = false;
  if (!(hashF(hc) < uCover)) return vec4(0.0);
  float h = hashF(hashU(hc ^ 0x2c1bu));
  // 覆盖率低的时候看得见的块多是亮色；盖满时多是底色
  float baseShare = mix(0.1, 0.78, uCover * uCover);
  vec3 col;
  if (h < baseShare) col = uBase;
  else {
    float k = (h - baseShare) / (1.0 - baseShare);
    col = k < 0.4 ? uA : k < 0.75 ? uB : uC;
  }
  // 一部分块是雪花（块里再分小格，每格一个灰度，每帧都换），少数块是横线纹
  if (hashF(hashU(hc ^ 0x7f4au)) < uNoise) noise = true;
  else if (hashF(hashU(hc ^ 0x33u)) < 0.18) {
    float l = step(0.5, fract(y / max(2.0, uBlock / 5.0)));
    col = mix(col, uBase, l * 0.7);
  }
  return vec4(col, 1.0);
}

/** 雪花块在 (x, y) 处的灰度（色块的排布按步换，雪花每帧换） */
vec4 snowAt(vec4 c, bool noise, uint hc, float x, float y) {
  if (!noise || c.a <= 0.0) return c;
  float g = rand2(ivec2(floor(vec2(x, y) / max(2.0, uBlock / 6.0))), hc ^ uFrameSeed);
  return vec4(mix(uBase, uA, g * g), 1.0);
}

void main() {
  uint seed = uStepSeed;
  float y = vPos.y;
  // 这一条横条：一部分横向错开，块合并成 1–6 格长的条
  float row = floor(y / uBlock);
  vec2 rd = texelFetch(uRows, ivec2(int(row - uRowFrom.x), 0), 0).rg;
  float shift = rd.r;
  float run = rd.g;
  // 色块自己的色散：红、绿、蓝三个通道各取左右错开的位置
  float xr = (vPos.x - uSplit) + shift;
  float xg = vPos.x + shift;
  float xb = (vPos.x + uSplit) + shift;
  float cr = floor(xr / (uBlock * run));
  float cg = floor(xg / (uBlock * run));
  float cb = floor(xb / (uBlock * run));
  uint hg;
  bool ng;
  vec4 g = cellAt(cg, row, y, seed, hg, ng);
  uint hcr = hg;
  bool nr = ng;
  vec4 r = g;
  if (cr != cg) r = cellAt(cr, row, y, seed, hcr, nr);
  uint hcb = hg;
  bool nb = ng;
  vec4 b = g;
  if (cb != cg) b = cellAt(cb, row, y, seed, hcb, nb);
  r = snowAt(r, nr, hcr, xr, y);
  g = snowAt(g, ng, hg, xg, y);
  b = snowAt(b, nb, hcb, xb, y);
  float a = max(r.a, max(g.a, b.a));
  vec3 c = vec3(r.r * r.a, g.g * g.a, b.b * b.a);
  // 横贯全屏的细亮线（撕裂）
  float fine = floor(vPos.y / 3.0);
  if (texelFetch(uRows, ivec2(int(fine - uRowFrom.y), 1), 0).r < uTear * uCover * 0.03) {
    c = uA;
    a = 1.0;
  }
  if (a <= 0.0) discard;
  gl_FragColor = vec4(c / a, a);
}
`;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, params } = ctx;
    const inDuration = num(params.inDuration, 0.55);
    const hold = num(params.hold, 0.2);
    const outDuration = num(params.outDuration, 0.55);
    const win = transitionWindows(stage.fps, inDuration, hold, outDuration);
    const ease = ctx.ease.from(params.easing);
    const bursts = Math.max(1, Math.round(num(params.bursts, 4)));
    // 一步几帧：步频按帧率取整（60 fps、15 次每秒就是 4 帧一步）
    const stepFrames = framesPerStep(1 / Math.max(1, num(params.stepRate, 15)), stage.fps);
    const seed = shaderSeed(params.seed);
    const volume = num(params.volume, 0.55);

    // 每一条横条（错开量、合并成几格）和每一条 3 个单位高的细行（撕裂线的散列）：每一步在 update 里算一遍（散列同着色器原来逐像素算的）
    const H = stage.height;
    const blockSize = Math.max(4, num(params.blockSize, 48));
    const rowFrom = Math.floor(-H / 2 / blockSize) - 1;
    const rowCount = Math.floor(H / 2 / blockSize) + 2 - rowFrom;
    const fineFrom = Math.floor(-H / 6) - 1;
    const fineCount = Math.floor(H / 6) + 2 - fineFrom;
    const rowWidth = Math.max(rowCount, fineCount);
    const rowData = new Float32Array(rowWidth * 2 * 2);
    const rowTex = new THREE.DataTexture(rowData, rowWidth, 2, THREE.RGFormat, THREE.FloatType);
    rowTex.magFilter = THREE.NearestFilter;
    rowTex.minFilter = THREE.NearestFilter;
    rowTex.generateMipmaps = false;
    const bandShift = num(params.bandShift, 0.5) * stage.width;
    const fillRows = (stepSeed: number) => {
      for (let i = 0; i < rowCount; i++) {
        const hr = hashU3(rowFrom + i + 4096, stepSeed, 17);
        rowData[i * 2] = hashF(hr) < 0.45 ? (hashF(hashU(hr ^ 0x51)) - 0.5) * bandShift : 0;
        rowData[i * 2 + 1] = 1 + Math.floor(hashF(hashU(hr ^ 0xa3)) * 6);
      }
      for (let i = 0; i < fineCount; i++) rowData[(rowWidth + i) * 2] = rand2(fineFrom + i, 7, stepSeed);
      rowTex.needsUpdate = true;
    };
    fillRows(hashU2(1, seed));

    const u = {
      // 这一步、这一帧的种子（着色器里原来每个像素各算一遍的散列，见 shader-hash.ts）
      uStepSeed: { value: hashU2(1, seed) },
      uFrameSeed: { value: hashU(7) },
      uCover: { value: 0 },
      uBlock: { value: blockSize },
      uRows: { value: rowTex },
      uRowFrom: { value: new THREE.Vector2(rowFrom, fineFrom) },
      uSplit: { value: num(params.rgbSplit, 10) },
      uNoise: { value: num(params.noiseBlocks, 0.25) },
      uTear: { value: num(params.tears, 0.5) },
      uBase: { value: linearColor(ctx, params.baseColor, '#101014') },
      uA: { value: linearColor(ctx, params.colorA, '#E8E8E8') },
      uB: { value: linearColor(ctx, params.colorB, '#00D9FF') },
      uC: { value: linearColor(ctx, params.colorC, '#FF3D5A') },
    };
    const quad = shaderQuad(ctx, { fragment: FRAGMENT, uniforms: u });

    // 音效：每一阵一个，音高随机（同一种声音最多 12 个，阵数最多 6，进出加起来正好 12）
    if (typeof params.sound === 'string') {
      const rng = ctx.random('sound');
      const at = (w: { start: number; end: number }, x: number) => w.start + x * (w.end - w.start);
      for (let k = 0; k < bursts; k++) {
        ctx.audio.cue(params.sound, at(win.in, burstAt(k, bursts)), { gain: volume, rate: 0.7 + rng.next() * 0.9 });
        ctx.audio.cue(params.sound, at(win.out, 1 - burstAt(k, bursts)), { gain: volume * 0.8, rate: 0.7 + rng.next() * 0.9 });
      }
    }

    return {
      duration: win.duration,
      cutTime: win.cutTime,
      update(t: number) {
        const step = frameStep(t, stage.fps, stepFrames);
        // 覆盖率取这一步开始时的值；两端照旧精确：进入结束后为 1，退出结束后为 0
        const ts = Math.max(stepStart(step, stage.fps, stepFrames), 0);
        let raw: number;
        if (t <= win.cutTime) raw = t >= win.in.end ? 1 : coverIn(eased(Math.max(ts, win.in.start), win.in, ease), bursts);
        else raw = t >= win.out.end ? 0 : t <= win.out.start ? 1 : coverOut(eased(Math.max(ts, win.out.start), win.out, ease), bursts);
        u.uStepSeed.value = hashU2(step + 1, seed);
        fillRows(u.uStepSeed.value);
        u.uFrameSeed.value = hashU(Math.round(t * stage.fps) + 7);
        u.uCover.value = jittered(raw, stepJitter(step, seed));
      },
      dispose() {
        quad.dispose();
        rowTex.dispose();
      },
    };
  },
};

export default template;
