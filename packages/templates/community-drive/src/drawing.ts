import type { SetupContext, TextSpan } from '@allay/template-sdk';
import { fontOf, str } from '../../_lib/src/gui-kit';
import type { Uniforms } from '../../_lib/src/shader-kit';
import { clamp } from './motion';

type Three = SetupContext['THREE'];
export type Node = InstanceType<Three['Object3D']>;
export type Drawing = ReturnType<typeof drawing>;

interface LabelOptions {
  width: number;
  height: number;
  align?: 'left' | 'right' | 'center';
  color?: string;
  bold?: boolean;
  font?: string;
  text?: string | readonly TextSpan[];
  reveal?: boolean;
  shadow?: boolean;
  fit?: boolean;
}

// 组件几何以参考画面的像素为单位，局部坐标朝右、朝下。文字与原生模型仍按 Three 的轴向绘制。
export function drawing(ctx: SetupContext) {
  const { THREE, params } = ctx;
  const owned: { dispose(): void }[] = [];
  function keep<T extends { dispose(): void }>(value: T): T {
    owned.push(value);
    return value;
  }
  function group(parent: Node, x = 0, y = 0, z = 0) {
    const g = new THREE.Group();
    g.position.set(x, -y, z);
    parent.add(g);
    return g;
  }
  function plane(parent: Node, w: number, h: number, fragment: string, uniforms: Uniforms, order: number, z: number) {
    const material = keep(new THREE.ShaderMaterial({
      uniforms: { ...uniforms, extent: { value: new THREE.Vector2(w, h) } },
      vertexShader: `
        uniform vec2 extent;
        varying vec2 p;
        void main() {
          p = vec2(uv.x, 1.0 - uv.y) * extent;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: COMMON + fragment, transparent: true, depthWrite: false,
    }));
    const object = new THREE.Mesh(keep(new THREE.PlaneGeometry(w, h)), material);
    object.renderOrder = order;
    object.position.z = z;
    parent.add(object);
    return object;
  }
  function label(parent: Node, key: string, x: number, y: number, opts: LabelOptions) {
    const text = opts.text ?? str(params[key], '');
    const font = fontOf(params[opts.font ?? `${key}Font`]);
    const align = opts.align ?? 'center';
    const line = ctx.text.create({
      text: typeof text === 'string' && !text.trim() ? ' ' : text,
      size: Math.max(3, Math.ceil(opts.height / 3)), font, align, bold: opts.bold, shadow: opts.shadow,
      color: opts.color ?? '#ffffff',
    });
    const holder = group(parent, x, y, 8);
    const { object } = line;
    holder.add(object);
    const sx = opts.width / Math.max(1, line.width);
    const sy = opts.height / Math.max(1, line.height);
    const fit = Math.min(sx, sy);
    object.scale.set(opts.fit ? sx : fit, opts.fit ? sy : fit, 1);
    const width = line.width * object.scale.x;
    const left = align === 'left' ? 0 : align === 'right' ? -width : -width / 2;
    const clip = opts.reveal ? ctx.clip(object, { x: 0, y: 0, width: 0, height: 0 }) : null;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const colors: InstanceType<Three['Color']>[] = [];
    if (clip) {
      // clip 为此行创建独立材质。渐变只改本行的颜色，不改共享字形。
      object.traverse(node => {
        if (node instanceof THREE.Mesh && node.material instanceof THREE.MeshBasicMaterial) colors.push(node.material.color);
      });
    }
    function show(amount: number, alpha = 1) {
      const fraction = clamp(amount);
      holder.visible = fraction > 0 && alpha > 0;
      line.setOpacity(clamp(alpha));
      if (!clip) return;
      if (!holder.visible) {
        clip.enabled = false;
        return;
      }
      clip.enabled = fraction < 1;
      if (!clip.enabled) return;
      // 使用当前父级变换，卡片按下和整页缩放时裁边始终贴合文字。
      holder.localToWorld(a.set(left - 0.4, -opts.height, 0));
      holder.localToWorld(b.set(left + width * fraction, opts.height, 0));
      clip.setRect((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    }
    function tint(value: InstanceType<Three['Color']>) {
      for (const color of colors) color.copy(value);
    }
    return { holder, line, show, tint, width };
  }
  return {
    ctx, keep, group, plane, label,
    dispose() {
      for (const resource of owned) resource.dispose();
      owned.length = 0;
    },
  };
}

// 量测色板为 8 位 sRGB，片元只在最后一步转线性，交给宿主做正常混合。
const COMMON = /* glsl */ `
  uniform vec2 extent;
  varying vec2 p;
  vec3 lin(vec3 rgb) {
    vec3 c = clamp(rgb / 255., 0., 1.);
    return mix(c / 12.92, pow((c + .055) / 1.055, vec3(2.4)), step(vec3(.04045), c));
  }
  float rect(vec2 q, vec2 halfSize, float radius) {
    vec2 d = abs(q) - halfSize + radius;
    return min(max(d.x, d.y), 0.) + length(max(d, 0.)) - radius;
  }
  float ink(float d) {
    float aa = max(.025, fwidth(d) * .52);
    return 1. - smoothstep(-aa, aa, d);
  }
  float stroke(vec2 q, vec2 a, vec2 b, float radius) {
    vec2 ab = b-a;
    return ink(length(q-a-ab*clamp(dot(q-a,ab)/max(dot(ab,ab),.0001),0.,1.))-radius);
  }
  // 中性对话框图形，内侧两行文字，尖角与左下描边相接。
  float bubble(vec2 q) {
    float border = ink(abs(rect(q, vec2(6.85,5.5),1.4))-.85);
    float tail = max(stroke(q,vec2(-4.,5.5),vec2(-4.,8.4),.9),
      stroke(q,vec2(-4.,8.4),vec2(.4,5.6),.85));
    return max(max(border,tail),max(stroke(q,vec2(-3.,-1.6),vec2(3.,-1.6),.67),
      stroke(q,vec2(-3.,1.3),vec2(.8,1.3),.67)));
  }
`;
