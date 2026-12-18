// C250 棱片碎物 allay.builtin.prism-fragments（docs/templates/prism-fragments.md）。
// 一件物品从画面下边冒上来停在正中，从正中偏上一点裂出放射状的白色裂缝，整件按裂缝碎成一块块带贴图的玻璃碎片（三角、四边），
// 一边往外飘一边在立体里翻转（转到侧面时变暗、朝光时变亮），陆续缩没。
// 轨迹按参考片量（见 layout.ts）；碎片的形状、方向、快慢、转轴、消失时刻在 setup 里用 ctx.random 定好，位置和朝向按时间闭式算。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { refPoint } from '../../_lib/src/multi-item';
import { lerpKeys, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { itemMap } from '../../_lib/src/split-item';
import { overlayWindows } from '../../_lib/src/timing';
import { CRACKS, FRACTURE, ITEM, ITEM_SIZE, LIGHT, SEG, SHARDS, shakeAt } from './layout';

type Mesh = InstanceType<SetupContext['THREE']['Mesh']>;
type Vector3 = InstanceType<SetupContext['THREE']['Vector3']>;

const VERTEX = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormal;
void main() {
  vUv = uv;
  vNormal = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

// 受光：环境光 + 一盏斜上方的平行光（漫反射）+ 转向光时的高光（平放时为 0）；平放（法线朝镜头）时正好是原贴图的颜色
const FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform vec3 uLight;
uniform float uAmbient;
uniform float uDiffuse;
uniform float uSpecular;
uniform float uShininess;
uniform float uSpec0;
varying vec2 vUv;
varying vec3 vNormal;
void main() {
  if (vUv.x < 0.0 || vUv.x > 1.0 || vUv.y < 0.0 || vUv.y > 1.0) discard;
  vec4 c = texture2D(map, vUv);
  if (c.a < 0.5) discard;
  vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
  float lit = uAmbient + uDiffuse * max(dot(n, uLight), 0.0);
  vec3 h = normalize(uLight + vec3(0.0, 0.0, 1.0));
  float spec = uSpecular * max(pow(max(dot(n, h), 0.0), uShininess) - uSpec0, 0.0) / (1.0 - uSpec0);
  gl_FragColor = vec4(c.rgb * lit + vec3(spec), 1.0);
  #include <colorspace_fragment>
}
`;

// 裂缝：只画在物品不透明的地方（按片元在图标里的位置取贴图的不透明度）
const CRACK_VERTEX = /* glsl */ `
uniform float uSize;
uniform vec2 uCenter;
varying vec2 vUv;
void main() {
  vec4 p = modelMatrix * vec4(position, 1.0);
  vUv = (p.xy - uCenter) / uSize + 0.5;
  gl_Position = projectionMatrix * viewMatrix * p;
}
`;

const CRACK_FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform vec3 uColor;
varying vec2 vUv;
void main() {
  if (vUv.x < 0.0 || vUv.x > 1.0 || vUv.y < 0.0 || vUv.y > 1.0) discard;
  if (texture2D(map, vUv).a < 0.5) discard;
  gl_FragColor = vec4(uColor, 1.0);
  #include <colorspace_fragment>
}
`;

interface Piece {
  mesh: Mesh;
  /** 碎片中心（画面坐标） */
  x: number;
  y: number;
  vx: number;
  vy: number;
  axis: Vector3;
  spin: number;
  /** 开始飞的参考帧、缩没的参考帧 */
  start: number;
  end: number;
}

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, scene, stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.942), num(params.hold, 0.233), num(params.outDuration, 1.258));
    const H = stage.height;
    const k = (H / 1080) * num(params.scale, 1);
    const size = ITEM_SIZE * k;
    const own: { dispose(): void }[] = [];
    const handle = await ctx.resources.item(str(params.item, 'minecraft:axolotl_bucket'));
    const map = itemMap(ctx, handle);

    const item = handle.single({ view: 'gui' });
    item.scale.setScalar(size);
    scene.add(item);

    const rng = ctx.random('shards');
    const r = () => rng.next();
    const restY = lerpKeys(ITEM.y, SEG.inEnd);
    const [ix, iy] = refPoint(ITEM.x, restY, H);
    // 裂缝中心（相对图标中心，以图标边长为 1，y 向上）
    const cx = (CRACKS.x - ITEM.x) / ITEM_SIZE;
    const cy = (restY - CRACKS.y) / ITEM_SIZE;

    // 裂纹网：从裂缝中心放射出去的几道线 × 几圈，每个交点抖一点；相邻两道线、两圈之间是一块（中心一圈是三角）
    const rays = FRACTURE.rays;
    const rings = FRACTURE.rings;
    const ang: number[] = [];
    for (let i = 0; i < rays; i++) ang.push(((i + (r() - 0.5) * FRACTURE.angleJitter) / rays) * Math.PI * 2);
    const vert: [number, number][][] = [];
    for (let i = 0; i < rays; i++) {
      const row: [number, number][] = [];
      for (let j = 0; j < rings.length; j++) {
        const a = ang[i]! + (r() - 0.5) * FRACTURE.pointJitter * (Math.PI * 2) / rays;
        const d = rings[j]! * (1 + (r() - 0.5) * FRACTURE.radiusJitter);
        row.push([cx + Math.cos(a) * d, cy + Math.sin(a) * d]);
      }
      vert.push(row);
    }
    const center: [number, number] = [cx, cy];
    const polys: [number, number][][] = [];
    for (let i = 0; i < rays; i++) {
      const n = (i + 1) % rays;
      polys.push([center, vert[i]![0]!, vert[n]![0]!]);
      for (let j = 0; j + 1 < rings.length; j++) {
        const a = vert[i]![j]!;
        const b = vert[n]![j]!;
        const c = vert[n]![j + 1]!;
        const d = vert[i]![j + 1]!;
        const roll = r();
        if (roll < FRACTURE.keepQuad) polys.push([a, b, c, d]);
        else if (roll < (1 + FRACTURE.keepQuad) / 2) polys.push([a, b, c], [a, c, d]);
        else polys.push([a, b, d], [b, c, d]);
      }
    }

    // 漫反射的强度：平放（法线朝镜头）时环境光 + 漫反射正好是 1、高光为 0，碎开那一刻和整件一模一样
    const light = new THREE.Vector3(LIGHT.x, LIGHT.y, LIGHT.z).normalize();
    const half = light.clone().add(new THREE.Vector3(0, 0, 1)).normalize();
    const spec0 = Math.pow(half.z, LIGHT.shininess);
    const diffuse = (1 - LIGHT.ambient) / light.z;
    const material = map
      ? new THREE.ShaderMaterial({
          vertexShader: VERTEX,
          fragmentShader: FRAGMENT,
          side: THREE.DoubleSide,
          uniforms: {
            map: { value: map },
            uLight: { value: light },
            uAmbient: { value: LIGHT.ambient },
            uDiffuse: { value: diffuse },
            uSpecular: { value: LIGHT.specular },
            uShininess: { value: LIGHT.shininess },
            uSpec0: { value: spec0 },
          },
        })
      : null;
    if (material) own.push(material);

    const pieces: Piece[] = [];
    const shards = new THREE.Group();
    shards.visible = false;
    scene.add(shards);
    if (material) {
      for (const raw of polys) {
        // 顶点一律排成逆时针（正面朝镜头；外圈的四边形按交点的顺序是顺时针的）
        const area = raw.reduce((s, p, i) => {
          const q = raw[(i + 1) % raw.length]!;
          return s + p[0] * q[1] - q[0] * p[1];
        }, 0);
        const poly = area < 0 ? [...raw].reverse() : raw;
        // 整块都在图标外面的不建（贴图外是透明的）
        if (poly.every(([x, y]) => Math.abs(x) > 0.5 || Math.abs(y) > 0.5)) continue;
        const mx = poly.reduce((s, p) => s + p[0], 0) / poly.length;
        const my = poly.reduce((s, p) => s + p[1], 0) / poly.length;
        const pos: number[] = [];
        const uv: number[] = [];
        for (const [x, y] of poly) {
          pos.push((x - mx) * size, (y - my) * size, 0);
          uv.push(x + 0.5, y + 0.5);
        }
        const index = poly.length === 3 ? [0, 1, 2] : [0, 1, 2, 0, 2, 3];
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
        geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
        geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(poly.flatMap(() => [0, 0, 1])), 3));
        geo.setIndex(index);
        own.push(geo);
        const mesh = new THREE.Mesh(geo, material);
        shards.add(mesh);
        // 往外飘：方向是从裂缝中心指向碎片中心（抖一点），离中心越远越快
        const dx = mx - cx;
        const dy = my - cy;
        const d = Math.hypot(dx, dy) / 0.5;
        const a = Math.atan2(dy, dx) + (r() - 0.5) * SHARDS.angleJitter;
        const v = (SHARDS.base + SHARDS.perDist * d) * k * (1 - SHARDS.speedJitter / 2 + SHARDS.speedJitter * r());
        const axis = new THREE.Vector3(r() - 0.5, r() - 0.5, (r() - 0.5) * 0.4).normalize();
        pieces.push({
          mesh,
          x: ix + mx * size,
          y: iy + my * size,
          vx: Math.cos(a) * v,
          vy: Math.sin(a) * v * (Math.sin(a) > 0 ? SHARDS.up : SHARDS.down),
          axis,
          spin: (SHARDS.spinMin + (SHARDS.spinMax - SHARDS.spinMin) * r()) * (r() < 0.5 ? -1 : 1),
          start: SHARDS.frame + Math.min(1, d) * SHARDS.spread,
          // 前面没得快、后面慢（幂次 fadeCurve > 1）：按参考片逐帧数的碎片块数定
          end: SHARDS.fadeFrom + (SHARDS.fadeTo - SHARDS.shrink - SHARDS.fadeFrom) * r() ** SHARDS.fadeCurve,
        });
      }
    }

    // 白色裂缝：沿裂纹网的放射线从中心往外长（一段一段的细白条，越往外越细）
    const crackGroup = new THREE.Group();
    const crackGeo = new THREE.PlaneGeometry(1, 1);
    // 裂缝着色器的中心：留着这个对象的引用，每帧直接改它（跟着抖动）
    const crackCenter = new THREE.Vector2(ix, iy);
    const crackMat = map
      ? new THREE.ShaderMaterial({
          vertexShader: CRACK_VERTEX,
          fragmentShader: CRACK_FRAGMENT,
          transparent: true,
          depthTest: false,
          uniforms: { map: { value: map }, uColor: { value: new THREE.Color(str(params.crackColor, '#FFFFFF')) }, uSize: { value: size }, uCenter: { value: crackCenter } },
        })
      : new THREE.MeshBasicMaterial({ color: str(params.crackColor, '#FFFFFF'), transparent: true, depthTest: false });
    own.push(crackGeo, crackMat);
    const segs: { mesh: Mesh; t0: number; t1: number }[] = [];
    for (let i = 0; i < rays; i++) {
      let prev = center;
      for (let j = 0; j < rings.length; j++) {
        const p = vert[i]![j]!;
        const m = new THREE.Mesh(crackGeo, crackMat);
        const len = Math.hypot(p[0] - prev[0], p[1] - prev[1]) * size;
        const w = CRACKS.width * k * (1 - (j / rings.length) * 0.6);
        m.position.set((prev[0] + p[0]) * 0.5 * size, (prev[1] + p[1]) * 0.5 * size, 0);
        m.rotation.z = Math.atan2(p[1] - prev[1], p[0] - prev[0]);
        m.scale.set(len + w * 0.5, w, 1);
        m.renderOrder = 2;
        crackGroup.add(m);
        segs.push({ mesh: m, t0: j / rings.length, t1: (j + 1) / rings.length });
        prev = p;
      }
    }
    scene.add(crackGroup);

    const volume = num(params.volume, 0.5);
    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, win.in.start, { gain: volume });
    if (typeof params.breakSound === 'string') ctx.audio.cue(params.breakSound, timeAtRef(CRACKS.start, win, SEG), { gain: volume });

    const q = new THREE.Quaternion();
    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const on = t > win.in.start && t < win.out.end;
        const f = on ? refFrameAt(t, win, SEG) : Number.NaN;
        const broken = on && f >= SHARDS.frame && pieces.length > 0;
        item.visible = on && !broken;
        shards.visible = broken;
        const [sx, sy] = on ? shakeAt(f) : [0, 0];
        if (item.visible) {
          const [x, y] = refPoint(ITEM.x, lerpKeys(ITEM.y, f), H);
          item.position.set(x + sx * k, y - sy * k, 0);
        }
        crackGroup.position.set(ix + sx * k, iy - sy * k, 2);
        crackCenter.set(ix + sx * k, iy - sy * k);
        const g = (f - CRACKS.start) / CRACKS.grow;
        crackGroup.visible = on && g > 0 && f < CRACKS.end;
        if (crackGroup.visible) for (const s of segs) s.mesh.visible = g >= s.t0;
        if (!broken) return;
        for (const p of pieces) {
          const shrink = Math.min(1, Math.max(0, (p.end + SHARDS.shrink - f) / SHARDS.shrink));
          p.mesh.visible = shrink > 0;
          if (!p.mesh.visible) continue;
          // 时间按参考帧算（秒 = 帧 / 60），所以整段时长改了碎片照样飞完
          const tau = Math.max(0, f - p.start) / 60;
          // 速度先在 ramp 秒内从 0 起来（刚碎时还贴在一起），再按 drag 慢慢衰减：v(τ) = v0·(1 − e^(−τ/ramp))·e^(−drag·τ) 的积分
          const fast = SHARDS.drag + 1 / SHARDS.ramp;
          const glide = SHARDS.drag > 0 ? (1 - Math.exp(-SHARDS.drag * tau)) / SHARDS.drag : tau;
          const travel = glide - (1 - Math.exp(-fast * tau)) / fast;
          // 整片往左漂（参考片的碎片整体偏左散开）；重力从第 gravityFrom 帧起才往下拉（之前碎片停在半空）
          const fall = Math.max(0, f - SHARDS.gravityFrom) / 60;
          p.mesh.position.set(p.x + (p.vx + SHARDS.drift * k) * travel, p.y + p.vy * travel - 0.5 * SHARDS.gravity * k * fall * fall, 1);
          p.mesh.quaternion.copy(q.setFromAxisAngle(p.axis, p.spin * (tau - SHARDS.ramp * (1 - Math.exp(-tau / SHARDS.ramp)))));
          p.mesh.scale.setScalar(Math.max(shrink, 1e-6));
        }
      },
      dispose() {
        for (const o of own) o.dispose();
      },
    };
  },
};

export default template;
