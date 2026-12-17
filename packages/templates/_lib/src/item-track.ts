// 照参考片轨迹摆一件有厚度的物品（ccleaf-234 的卡，docs/ccleaf-234-plan.md）：位置、整体缩放、偏离竖直的角度、
// 绕物品长轴转成侧面（宽度倍数），右下带一层染黑的投影。物品贴图里斜放的（剑、紫水晶碎片……）先转成竖直再摆。
// 在 setup 里建；update 里只按 t 改姿态（硬性规则 2）。
import type { ItemHandle, SetupContext } from '@allay/template-sdk';

type Three = SetupContext['THREE'];
type Object3D = InstanceType<Three['Object3D']>;
type Material = InstanceType<Three['Material']>;

export interface TrackedItemOptions {
  /** 贴图里物品长轴偏离竖直的角度（度，顺时针为正；原版剑是 45） */
  spriteTilt: number;
  /** 一个单位（图标边长）对应多少设计单位 */
  unit: number;
  /** 厚度：物品原来厚度的倍数 */
  thickness: number;
  /** 投影的不透明度（0 不画）和往右下错开的距离（图标边长的比例） */
  shadow: number;
  shadowOffset?: number;
  /** 停留时绕长轴转的角度（度），看得见一点侧面 */
  restYaw?: number;
  /** 左右翻过来（参考片里物品朝向和原版贴图相反时） */
  mirror?: boolean;
  /** 前后位置（设计单位，越大越靠前；几件物品叠在一起时决定谁挡谁，默认 0） */
  z?: number;
  /** 要不要建高光（沿长轴扫过的一道白光，只亮在物品自己的像素上） */
  sheen?: boolean;
}

export interface ItemPose {
  /** 图标中心（设计单位，+y 向上） */
  x: number;
  y: number;
  /** 整体缩放（0 = 不见） */
  scale: number;
  /** 长轴偏离竖直的角度（度，顺时针为正） */
  tilt: number;
  /** 侧向的宽度倍数：1 是停留时的样子，越小越接近侧面 */
  width: number;
  /** 高光带中心沿长轴的位置（−1 在下端、1 在上端；不给或在 ±1.4 之外时不画） */
  sheen?: number | undefined;
}

/** 高光的着色器：物品贴图透明的地方丢掉，其余按到高光带中心的距离画白色 */
const SHEEN_VERTEX = /* glsl */ `
varying vec2 vUv;
varying vec2 vPos;
void main() {
  vUv = uv;
  vPos = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const SHEEN_FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform vec2 uDir;
uniform float uCenter;
uniform float uWidth;
uniform float uStrength;
varying vec2 vUv;
varying vec2 vPos;
void main() {
  if (texture2D(map, vUv).a < 0.5) discard;
  float d = abs(dot(vPos, uDir) - uCenter);
  float a = (1.0 - smoothstep(0.0, uWidth, d)) * uStrength;
  if (a <= 0.0) discard;
  gl_FragColor = vec4(1.0, 1.0, 1.0, a);
}
`;

export interface TrackedItem {
  update(p: ItemPose): void;
  dispose(): void;
}

/** 建一件被跟踪的物品（加进 scene） */
export function trackedItem(ctx: SetupContext, handle: ItemHandle, opts: TrackedItemOptions): TrackedItem {
  const { THREE, scene } = ctx;
  const own: Material[] = [];
  const make = () => {
    // 层次：root（位置、缩放、角度）→ turn（绕长轴转成侧面）→ item（把斜放的贴图转成竖直、加厚）
    const root = new THREE.Group();
    const turn = new THREE.Group();
    const item = handle.single();
    item.rotation.z = (opts.spriteTilt * Math.PI) / 180;
    item.scale.set(opts.mirror ? -1 : 1, 1, Math.max(1, opts.thickness));
    turn.add(item);
    root.add(turn);
    scene.add(root);
    return { root, turn, item };
  };
  const shadow = opts.shadow > 0 ? make() : null;
  if (shadow) {
    shadow.root.position.z = (opts.z ?? 0) - 1;
    shadow.item.traverse((o: Object3D) => {
      // 打包后类型断言没了，用 instanceof 收窄（复制出去的模板按公开类型面做 checkJs）
      if (!(o instanceof THREE.Mesh)) return;
      const first = Array.isArray(o.material) ? o.material[0] : o.material;
      const src = { map: first instanceof THREE.MeshBasicMaterial ? first.map : null };
      // 没有贴图的层（附魔光效这类叠加层）不投影：不然投影是一整块方的
      if (!src.map) {
        o.visible = false;
        return;
      }
      const m = new THREE.MeshBasicMaterial({ color: 0x000000, map: src.map, transparent: true, opacity: opts.shadow, alphaTest: 0.1, depthWrite: false });
      own.push(m);
      o.material = m;
    });
  }
  const main = make();
  main.root.position.z = opts.z ?? 0;
  // 高光：同一件物品再建一份，材质换成高光着色器，不做深度测试、排在物品后面画（物品前面没有别的东西挡着）
  let sheenUniforms: { uCenter: { value: number } } | null = null;
  let sheenObj: Object3D | null = null;
  if (opts.sheen) {
    const obj = handle.single();
    obj.rotation.z = (opts.spriteTilt * Math.PI) / 180;
    obj.scale.set(opts.mirror ? -1 : 1, 1, Math.max(1, opts.thickness));
    const t = (opts.spriteTilt * Math.PI) / 180;
    // 贴图坐标里物品长轴的方向（竖直往上顺时针转 spriteTilt）
    const uni = { uDir: { value: new THREE.Vector2(Math.sin(t), Math.cos(t)) }, uCenter: { value: 0 }, uWidth: { value: 0.18 }, uStrength: { value: 0.85 } };
    sheenUniforms = uni;
    obj.traverse((o: Object3D) => {
      // 打包后类型断言没了，用 instanceof 收窄（复制出去的模板按公开类型面做 checkJs）
      if (!(o instanceof THREE.Mesh)) return;
      const first = Array.isArray(o.material) ? o.material[0] : o.material;
      const src = { map: first instanceof THREE.MeshBasicMaterial ? first.map : null };
      const m = new THREE.ShaderMaterial({
        uniforms: { map: { value: src.map ?? null }, ...uni },
        vertexShader: SHEEN_VERTEX,
        fragmentShader: SHEEN_FRAGMENT,
        transparent: true,
        depthWrite: false,
        depthTest: false,
      });
      own.push(m);
      o.material = m;
      o.renderOrder = 1;
    });
    main.turn.add(obj);
    sheenObj = obj;
  }
  const restCos = Math.cos(((opts.restYaw ?? 20) * Math.PI) / 180);
  const off = opts.shadowOffset ?? 0.028;
  const place = (g: { root: Object3D; turn: Object3D }, p: ItemPose, yaw: number, dx: number, dy: number) => {
    g.root.position.set(p.x + dx, p.y + dy, g.root.position.z);
    g.root.scale.setScalar(opts.unit * p.scale);
    g.root.rotation.z = (-p.tilt * Math.PI) / 180;
    g.turn.rotation.y = yaw;
  };
  return {
    update(p) {
      const on = p.scale > 0;
      main.root.visible = on;
      if (shadow) shadow.root.visible = on;
      if (!on) return;
      // 宽度倍数换成绕长轴的转角（停留时是 restYaw）
      const yaw = Math.acos(Math.min(1, Math.max(0, p.width * restCos)));
      place(main, p, yaw, 0, 0);
      if (sheenObj && sheenUniforms) {
        const c = p.sheen;
        sheenObj.visible = c !== undefined && Math.abs(c) < 1.4;
        // 长轴在贴图坐标里大约是 ±0.65（对角线的 0.92 倍的一半）
        if (c !== undefined) sheenUniforms.uCenter.value = c * 0.65;
      }
      if (shadow) {
        const d = off * opts.unit * p.scale;
        place(shadow, p, yaw, d, -d);
      }
    },
    dispose() {
      for (const m of own) m.dispose();
    },
  };
}
