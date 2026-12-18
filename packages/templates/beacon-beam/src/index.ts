// 027 信标光柱 allay.builtin.beacon-beam（docs/templates/beacon-beam.md）。转场。
// 进入：信标方块从画面下面升起，光柱从方块里射出、冲出画面上沿；然后光柱越来越宽、方块往下落出画面（像镜头顺着光柱往上走），
// 内层光柱盖满整个画面（剪辑点）。退出：光柱收窄回游戏里的粗细，再从上往下缩回画面下面熄灭。
// 光柱照游戏的画法：内层是不透明的正方柱，绕竖轴转、贴图向上滚；外层是不转的半透明光晕。游戏里两层都是普通混合（不是加法），
// 这里也是普通混合（docs/template-catalog.md 3.3）。剪辑点时内层（不透明）铺满画面，外层只是叠在上面的一层颜色。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（docs/04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { boxGeometry } from '../../_lib/src/block-box';
import { cuePosition } from '../../_lib/src/block-kit';
import { bool, num } from '../../_lib/src/gui-kit';
import { animatedFrame, GLSL_COMMON, linearColor, optionalTexture, shaderQuad } from '../../_lib/src/shader-kit';
import { progress, transitionWindows } from '../../_lib/src/timing';
import { beaconLayout, beamIn, beamOut, coreFaces, GAME_GLOW, inPhases, OUT_NARROW, OUTER_RADIUS, INNER_RADIUS, scrollOffset, spinAngle } from './layout';

const FRAGMENT = /* glsl */ `
${GLSL_COMMON}
uniform sampler2D uTex;
uniform float uHasTex;
uniform vec2 uOff;
uniform vec2 uRep;
uniform vec3 uColor;
uniform float uGlow;
uniform float uX;
uniform float uR;
uniform float uGlowR;
uniform vec3 uFaces;
uniform float uBase;
uniform float uTop;
uniform float uV;
varying vec2 vPos;

void main() {
  vec2 p = vPos;
  if (p.y < uBase || p.y > uTop) discard;
  float x = p.x - uX;
  // 内层：看得见的两个面各自 u 从 0 到 1（左面 [左, 中]、右面 [中, 右]）；贴图像素是正方形：竖向一个贴图高 = 面的边长 2r
  float onLeft = step(x, uFaces.y);
  float u = onLeft > 0.5 ? (x - uFaces.x) / max(uFaces.y - uFaces.x, 1e-3) : (x - uFaces.y) / max(uFaces.z - uFaces.y, 1e-3);
  vec2 cp = vec2(clamp(u, 0.0, 0.9999), (p.y - uBase) / (2.0 * uR) + uV);
  // 外层：不转，只看得见正面
  vec2 gp = vec2(clamp((x + uGlowR) / (2.0 * uGlowR), 0.0, 0.9999), (p.y - uBase) / (2.0 * uGlowR) + uV);
  // 导数在分支外面算（textureGrad 要连续的导数）
  vec4 ct = tileFrame(uTex, uOff, uRep, cp);
  vec4 gt = tileFrame(uTex, uOff, uRep, gp);
  if (uHasTex < 0.5) { ct = vec4(1.0); gt = vec4(1.0); }
  vec4 col = vec4(0.0);
  if (x >= uFaces.x && x <= uFaces.z) col = vec4(ct.rgb * uColor, 1.0);
  if (abs(x) <= uGlowR) col = over(pm(gt.rgb * uColor, uGlow), col);
  if (col.a <= 0.0) discard;
  gl_FragColor = straight(col);
}
`;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, scene, params } = ctx;
    const W = stage.width;
    const H = stage.height;
    const win = transitionWindows(stage.fps, num(params.inDuration, 1), num(params.hold, 0.2), num(params.outDuration, 0.7));
    const ease = ctx.ease.from(params.easing ?? 'quadIn');
    const speed = num(params.scroll, 1);
    const volume = num(params.volume, 0.8);
    const showBeacon = bool(params.showBeacon, true);
    const L = beaconLayout(W, H, num(params.origin, 0));

    // 光柱贴图：26.x 在 entity/beacon/beacon_beam，更早在 entity/beacon_beam（对照过 26.1.2；旧路径凭记忆）
    const beamTex = await optionalTexture(ctx, ['minecraft:entity/beacon/beacon_beam', 'minecraft:entity/beacon_beam']);
    const frame = animatedFrame(ctx, beamTex);
    const u = {
      uTex: { value: beamTex },
      uHasTex: { value: beamTex ? 1 : 0 },
      uOff: frame.off,
      uRep: frame.rep,
      uColor: { value: linearColor(ctx, params.color, '#FFFFFF') },
      uGlow: { value: num(params.glow, GAME_GLOW) },
      uX: { value: L.x },
      uR: { value: L.r0 },
      uGlowR: { value: (L.r0 * OUTER_RADIUS) / INNER_RADIUS },
      uFaces: { value: new THREE.Vector3(-L.r0, 0, L.r0) },
      uBase: { value: 0 },
      uTop: { value: 0 },
      uV: { value: 0 },
    };
    const quad = shaderQuad(ctx, { fragment: FRAGMENT, uniforms: u, renderOrder: 0 });
    quad.mesh.visible = false;

    // 信标方块（正面）：光柱在方块里面，挡在它前面的是信标核心（block/beacon，模型的 3–13 × 3–14 像素）、黑曜石底座（2–14 × 0–3）
    // 和玻璃外壳（整面）。贴图缺了画纯色。方块模型照游戏的 models/block/beacon.json（对照过 26.1.2）
    const geometries: InstanceType<typeof THREE.BufferGeometry>[] = [];
    const materials: InstanceType<typeof THREE.MeshBasicMaterial>[] = [];
    const block = new THREE.Group();
    if (showBeacon) {
      const S = L.size;
      const parts: { tex: string; color: string; px: readonly number[]; uv: readonly number[] }[] = [
        { tex: 'minecraft:block/beacon', color: '#76E4DA', px: [3, 3, 13, 14], uv: [3, 2, 13, 13] },
        { tex: 'minecraft:block/obsidian', color: '#140F1E', px: [2, 0, 14, 3], uv: [2, 13, 14, 16] },
        { tex: 'minecraft:block/glass', color: '#BFE8EE', px: [0, 0, 16, 16], uv: [0, 0, 16, 16] },
      ];
      let order = 1;
      for (const part of parts) {
        const tex = await ctx.resources.texture(part.tex, { optional: true });
        // 没有玻璃贴图时不画外壳（纯色的外壳会盖住核心）
        if (!tex && part.tex.endsWith('glass')) continue;
        const [x0 = 0, y0 = 0, x1 = 16, y1 = 16] = part.px;
        const geometry = boxGeometry(THREE, [((x1 - x0) / 16) * S, ((y1 - y0) / 16) * S, 1], { south: { material: 0, uv: part.uv } }, { center: [((x0 + x1) / 32 - 0.5) * S, ((y0 + y1) / 32) * S, 0] });
        const material = new THREE.MeshBasicMaterial({ map: tex, color: tex ? '#FFFFFF' : part.color, vertexColors: true, transparent: true, depthTest: false, depthWrite: false });
        geometries.push(geometry);
        materials.push(material);
        const mesh = new THREE.Mesh(geometry, material);
        mesh.renderOrder = order++;
        block.add(mesh);
      }
      block.position.set(L.x, L.hiddenBottom, 0);
      scene.add(block);
    }

    // 音效：光柱射出时信标激活，开始熄灭时信标失效；声源在光柱底部
    const ph = inPhases(showBeacon);
    const inLen = win.in.end - win.in.start;
    const outLen = win.out.end - win.out.start;
    const where = cuePosition(L.x, -H / 2, W);
    if (typeof params.activateSound === 'string') ctx.audio.cue(params.activateSound, win.in.start + ph.shoot[0] * inLen, { gain: volume, position: where });
    if (typeof params.deactivateSound === 'string') ctx.audio.cue(params.deactivateSound, win.out.start + OUT_NARROW * outLen, { gain: volume, position: where });

    return {
      duration: win.duration,
      cutTime: win.cutTime,
      update(t: number) {
        frame.update(t);
        const s = t <= win.cutTime ? beamIn(progress(t, win.in), L, showBeacon, ease) : beamOut(progress(t, win.out), L, ease);
        if (showBeacon) block.position.y = s.blockBottom;
        quad.mesh.visible = s.visible && s.top > s.base;
        const faces = coreFaces(s.r, spinAngle(t, speed));
        u.uR.value = s.r;
        u.uGlowR.value = (s.r * OUTER_RADIUS) / INNER_RADIUS;
        u.uFaces.value.set(faces[0], faces[1], faces[2]);
        u.uBase.value = s.base;
        u.uTop.value = s.top;
        u.uV.value = scrollOffset(t, speed);
      },
      dispose() {
        quad.dispose();
        for (const g of geometries) g.dispose();
        for (const m of materials) m.dispose();
      },
    };
  },
};

export default template;
