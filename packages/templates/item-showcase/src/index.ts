// 031 获得物品 allay.builtin.item-showcase（docs/templates/item-showcase.md）。叠加层，没有剪辑点。
// 物品转着从下面升上来，背后一圈放射光慢慢转，下面弹出带稀有度颜色的名称；可以带附魔光效。
// 游戏里附魔光效是加法混合，导出是直通 alpha、表达不了“只加亮”（docs/template-catalog.md 3.3）：这里把光效贴图的亮度当覆盖率，
// 用它自己的颜色普通混合，只盖在物品不透明的像素上（同 glint-sweep 的近似）。放射光也是普通混合。
// 只用公开的模板接口；版式和动作曲线在 layout.ts。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { anchorTopLeft, type Anchor } from '../../_lib/src/gui';
import { bool, firstTexture, fontOf, num, parseFormatted, richText, str } from '../../_lib/src/gui-kit';
import { GLSL_COMMON, linearColor, optionalTexture, shaderQuad } from '../../_lib/src/shader-kit';
import { overlayWindows, progress } from '../../_lib/src/timing';
import {
  BLOCK_SHARE,
  bob,
  enterPose,
  exitPose,
  fitShrink,
  GLINT_ANGLE,
  GLINT_PERIOD,
  GLINT_TILE,
  ITEM_SHARE,
  maskTextureIds,
  NAME_PIXEL,
  namePop,
  RARITY_COLORS,
  rarityOf,
  RAY_RADIUS,
  rayEnvelope,
  RISE_SHARE,
  showcaseBox,
} from './layout';

const ANCHORS: readonly Anchor[] = ['topLeft', 'top', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottom', 'bottomRight'];
const FALLBACK_FACE = '#8B8B8B';
const FALLBACK_EDGE = '#373737';

const RAY_FRAGMENT = /* glsl */ `
${GLSL_COMMON}
uniform vec3 uColor;
uniform float uRays;
uniform float uRadius;
uniform float uPixel;
uniform float uTurn;
uniform float uEnvelope;
varying vec2 vUv;
void main() {
  // 按物品半个贴图像素吸附，放射光的边是像素画那样的台阶
  vec2 p = snapTo((vUv - 0.5) * 2.0 * uRadius, uPixel);
  float r = length(p) / (uRadius * max(uEnvelope, 1e-3));
  if (r >= 1.0) discard;
  float a = atan(p.y, p.x) + uTurn;
  float k = a * uRays / 6.2831853;
  float cell = floor(k);
  float d = abs(fract(k) - 0.5) * 2.0;
  // 长短相间：奇数根短一些、窄一些
  float longRay = mod(cell, 2.0) < 0.5 ? 1.0 : 0.72;
  float width = longRay > 0.9 ? 0.42 : 0.3;
  float ray = (1.0 - smoothstep(width - 0.08, width, d)) * (1.0 - smoothstep(0.55 * longRay, longRay, r));
  float core = 1.0 - smoothstep(0.0, 0.55, r);
  float alpha = clamp(ray * 0.6 + core * 0.55, 0.0, 0.9) * uEnvelope;
  if (alpha <= 0.002) discard;
  gl_FragColor = vec4(mix(uColor, vec3(1.0), core * 0.5), alpha);
}
`;

const GLINT_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const GLINT_FRAGMENT = /* glsl */ `
${GLSL_COMMON}
uniform sampler2D uGlint;
uniform float uHasGlint;
uniform sampler2D uMask;
uniform float uHasMask;
uniform float uTime;
uniform float uAlpha;
uniform vec2 uPeriod;
uniform float uTile;
uniform float uAngle;
uniform vec3 uTint;
varying vec2 vUv;
void main() {
  float m = 1.0;
  if (uHasMask > 0.5) {
    // 物品贴图的像素（最近邻）：光效只在不透明的像素上
    ivec2 size = textureSize(uMask, 0);
    ivec2 px = clamp(ivec2(vUv * vec2(size)), ivec2(0), size - 1);
    m = texelFetch(uMask, px, 0).a > 0.1 ? 1.0 : 0.0;
  }
  if (m <= 0.0) discard;
  vec2 g = rot2(uAngle) * (vUv * uTile) + vec2(-uTime / uPeriod.x, uTime / uPeriod.y);
  vec3 c;
  if (uHasGlint > 0.5) {
    c = bilerpRepeat(uGlint, g).rgb;
  } else {
    // 没有光效贴图时：两组斜纹
    float s = pow(0.5 + 0.5 * sin(g.x * 40.0 + g.y * 9.0), 8.0) + 0.5 * pow(0.5 + 0.5 * sin(g.x * 23.0 - g.y * 31.0), 10.0);
    c = uTint * s * 0.35;
  }
  float peak = max(max(c.r, c.g), c.b);
  float a = clamp(peak * 3.0, 0.0, 0.85) * uAlpha;
  if (a <= 0.002) discard;
  gl_FragColor = vec4(c / max(peak, 1e-4), a);
}
`;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, params } = ctx;
    const W = stage.width;
    const H = stage.height;
    const short = Math.min(W, H);
    const inDuration = num(params.inDuration, 0.8);
    const hold = num(params.hold, 2.5);
    const outDuration = num(params.outDuration, 0.5);
    const win = overlayWindows(stage.fps, inDuration, hold, outDuration);
    const rays = bool(params.rays, true);
    const glintOn = bool(params.glint, true);
    const spin = num(params.spin, 0.4);
    // 正面朝镜头的时刻：模板库封面的取法（没有剪辑点时是前 4 秒的中间一帧）
    const faceAt = Math.min(4, win.duration) / 2;
    const rarity = rarityOf(params.rarity);

    // 透视相机：物品转起来看得出厚度；z = 0 平面正好铺满舞台，名称和放射光都在这个平面上
    ctx.setCamera(ctx.createStageCamera({ fov: 30 }));

    // 名称：按稀有度上色，§ / & 格式码可以盖掉
    const S0 = ITEM_SHARE * short * Math.max(0.1, num(params.scale, 1));
    const font = fontOf(params.font);
    const nameLine = str(params.name, '').replace(/\n/g, ' ');
    const segments = parseFormatted(nameLine, { color: RARITY_COLORS[rarity], bold: false, italic: false, underline: false, strikethrough: false });
    const fontPx = (S0 / 16) * NAME_PIXEL;
    const name = richText(ctx, segments, fontPx, font, true);

    // 版式：放不下时整组缩小
    const box0 = showcaseBox(S0, name.width, name.height, rays);
    const anchor = ANCHORS.find((a) => a === params.anchor) ?? 'center';
    const margin = anchor === 'center' ? Math.min(40, short * 0.04) : Math.max(0, num(params.margin, 40));
    const k = fitShrink(W, H, box0, margin);
    const S = S0 * k;
    const box = showcaseBox(S, name.width * k, name.height * k, rays);
    const tl = anchorTopLeft({ width: W, height: H }, anchor, box.width, box.height, margin);
    const cx = -W / 2 + tl.x + box.width / 2;
    const itemY = H / 2 - tl.y - box.itemY;
    const nameY = H / 2 - tl.y - box.nameTop - (box.height - box.nameTop) / 2;

    // 放射光：物品后面的一块着色器四边形
    const R = RAY_RADIUS * S;
    const rayU = {
      uColor: { value: linearColor(ctx, params.rayColor, '#FFF3B0') },
      uRays: { value: Math.max(4, Math.round(num(params.rayCount, 16))) },
      uRadius: { value: R },
      uPixel: { value: S / 32 },
      uTurn: { value: 0 },
      uEnvelope: { value: 0 },
    };
    const rayQuad = rays ? shaderQuad(ctx, { fragment: RAY_FRAGMENT, uniforms: rayU, width: 2 * R, height: 2 * R, renderOrder: -2 }) : null;
    if (rayQuad) {
      // 放在物品后面（物品转起来前后各伸出半个物品）、做深度测试，透视下按离相机的距离放大回原来的位置和大小
      const D = H / 2 / Math.tan((15 * Math.PI) / 180);
      const back = 0.6 * S;
      const f = (D + back) / D;
      rayQuad.mesh.position.set(cx * f, itemY * f, -back);
      rayQuad.mesh.scale.setScalar(f);
      rayQuad.material.depthTest = true;
    }

    // 物品：model 视角（平面物品 1/16 厚，方块是立方体）
    const itemId = str(params.item, 'minecraft:nether_star');
    const pivot = new THREE.Object3D();
    ctx.scene.add(pivot);
    const handle = await ctx.resources.item(itemId, { optional: true });
    const isBlock = handle?.kind === 'block';
    const sizeOf = isBlock ? S * BLOCK_SHARE : S;
    const own: { dispose(): void }[] = [];
    if (handle) {
      pivot.add(handle.single());
    } else {
      const geo = new THREE.BoxGeometry(1, 1, 1 / 16);
      const edge = new THREE.MeshBasicMaterial({ color: FALLBACK_EDGE });
      const face = new THREE.MeshBasicMaterial({ color: FALLBACK_FACE });
      own.push(geo, edge, face);
      pivot.add(new THREE.Mesh(geo, [edge, edge, edge, edge, face, face]));
    }

    // 附魔光效：平面物品在正反两面各贴一块（遮罩用物品自己的贴图），方块套一个略大的立方体壳
    const glintU = {
      uGlint: { value: null as InstanceType<typeof THREE.Texture> | null },
      uHasGlint: { value: 0 },
      uMask: { value: null as InstanceType<typeof THREE.Texture> | null },
      uHasMask: { value: 0 },
      uTime: { value: 0 },
      uAlpha: { value: 0 },
      uPeriod: { value: new THREE.Vector2(GLINT_PERIOD[0], GLINT_PERIOD[1]) },
      uTile: { value: GLINT_TILE },
      uAngle: { value: GLINT_ANGLE },
      uTint: { value: linearColor(ctx, '#8040CC', '#8040CC') },
    };
    if (glintOn) {
      const glintTex = await optionalTexture(ctx, ['minecraft:misc/enchanted_glint_item']);
      glintU.uGlint.value = glintTex;
      glintU.uHasGlint.value = glintTex ? 1 : 0;
      const mask = isBlock || !handle ? null : await firstTexture(ctx, maskTextureIds(itemId));
      // 缺素材时（灰板）整块都盖光效；平面物品找不到自己的贴图时不画光效（不知道哪些像素是物品）
      const canGlint = isBlock || !handle || mask !== null;
      if (canGlint) {
        glintU.uMask.value = mask?.texture ?? null;
        glintU.uHasMask.value = mask ? 1 : 0;
        const glintMat = new THREE.ShaderMaterial({ uniforms: glintU, vertexShader: GLINT_VERTEX, fragmentShader: GLINT_FRAGMENT, transparent: true, depthWrite: false, side: THREE.DoubleSide });
        own.push(glintMat);
        if (isBlock) {
          const geo = new THREE.BoxGeometry(1.01, 1.01, 1.01);
          own.push(geo);
          const shell = new THREE.Mesh(geo, glintMat);
          shell.renderOrder = 2;
          pivot.add(shell);
        } else {
          const geo = new THREE.PlaneGeometry(1, 1);
          own.push(geo);
          for (const z of [1 / 32 + 0.004, -1 / 32 - 0.004]) {
            const plane = new THREE.Mesh(geo, glintMat);
            plane.position.z = z;
            plane.renderOrder = 2;
            pivot.add(plane);
          }
        }
      }
    }

    // 名称放在一个枢轴里，弹出时以中心缩放
    const nameHolder = new THREE.Object3D();
    name.object.position.set(-name.width / 2, 0, 0);
    nameHolder.add(name.object);
    nameHolder.position.set(cx, nameY, 0);
    ctx.scene.add(nameHolder);
    // 文字的字号已经按缩小前的物品算，这里一起缩小
    const nameScale = k;

    // 物品升到位的时刻（进入阶段的 RISE_SHARE 处）响升级音效
    const arrive = win.in.start + (win.in.end - win.in.start) * RISE_SHARE;
    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, arrive, { gain: num(params.volume, 0.6) });
    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const pIn = progress(t, win.in);
        const pOut = progress(t, win.out);
        const shown = t > win.in.start && t < win.out.end;
        pivot.visible = shown;
        nameHolder.visible = shown;
        if (rayQuad) rayQuad.mesh.visible = shown;
        if (!shown) return;

        const pose = pOut > 0 ? exitPose(pOut) : enterPose(pIn);
        const sc = Math.max(1e-4, pose.scale * sizeOf);
        pivot.scale.setScalar(sc);
        pivot.visible = pose.scale > 0;
        const y = itemY + (pose.dy + bob(t - arrive)) * S;
        pivot.position.set(cx, y, 0);
        // 方块斜着一点，看得见顶面
        // 转的相位对齐到 faceAt：那一刻正面朝镜头（封面取前 4 秒的中间一帧，不会刚好侧着、只剩一条线）
        pivot.rotation.set(isBlock ? 0.35 : 0, 2 * Math.PI * (spin * (t - faceAt) + pose.extraTurns), 0);

        const env = rayEnvelope(pIn, pOut);
        rayU.uEnvelope.value = env;
        rayU.uTurn.value = -0.35 * t;
        if (rayQuad) rayQuad.mesh.visible = env > 0;

        const pop = namePop(pIn, pOut);
        nameHolder.scale.setScalar(Math.max(1e-4, pop.scale * nameScale));
        nameHolder.visible = pop.alpha > 0;
        name.setOpacity(pop.alpha);

        glintU.uTime.value = t;
        glintU.uAlpha.value = pose.scale > 0 ? 1 : 0;
      },
      dispose() {
        rayQuad?.dispose();
        for (const o of own) o.dispose();
      },
    };
  },
};

export default template;
