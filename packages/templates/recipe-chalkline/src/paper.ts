import type { SetupContext } from '@allay/template-sdk';
import { sheetSample } from '../../_lib/src/nine-grid';
import { lerpKeys } from '../../_lib/src/ref-track';

// 灰底铺满后，格盘还要向上走 14 像素。按成品槽的暗边累计亮度调整高速段。
export function chalkGridY(f: number) {
  return lerpKeys([
    [26, 370], [27, 321], [28, 278], [29, 231], [30, 187], [31, 155], [32, 131], [33, 110],
    [34, 92.6], [35, 78.6], [36, 65.6], [37, 54.6], [38, 45.5], [39, 36], [40, 29], [41, 23],
    [42, 18], [43, 14], [44, 11], [45, 8], [47, 4], [49, 1], [51, 0],
    [212.25, 0], [213, 10], [214, 34], [215, 81], [216, 141], [217, 206], [218, 265], [219, 306], [222, 410],
  ], f);
}

// 参考片 58，x=30–63。灰底与预览棋盘的中间亮度定位帧心，连续两帧的明暗端定位半帧。
const EDGE = [
  [26, 367], [26.5, 350], [27, 331], [27.5, 307], [28, 278], [28.5, 251], [29, 222], [29.5, 199],
  [30, 177], [30.5, 160], [31, 142], [31.5, 129], [32, 115], [33, 94], [34, 76], [35, 60], [36, 48],
  [37, 37], [38, 28], [39, 19], [40, 13], [41, 7], [42, 2], [42.5, 0],
  [213.5, 0], [214, 16], [214.5, 37], [215, 63], [215.5, 96], [216, 131], [216.5, 164], [217, 193],
  [217.5, 220], [218, 242], [218.5, 262], [219, 278], [219.5, 294], [220, 306], [220.5, 318],
  [221, 328], [221.5, 337], [222, 345], [222.5, 352], [223, 359], [223.5, 364],
] as const;

// 标准快门每个子帧占输出帧的 1/16。用子帧两端的实际位移填满采样间隙；
// 缩短快门时，内侧样本的覆盖区间不越过中心。单次中心采样和关闭模糊均保持硬边。
export function paperBand(f: number, frame: number, step: number, blur: boolean) {
  const delta = blur ? f - frame : 0;
  const center = f + delta;
  const radius = Math.min(Math.abs(delta) * 2, Math.abs(step) / 16);
  const a = lerpKeys(EDGE, center - radius);
  const b = lerpKeys(EDGE, center + radius);
  return { top: Math.min(a, b), bottom: Math.max(a, b) };
}

export function chalkPaper(ctx: SetupContext) {
  const { THREE, stage } = ctx;
  const bounds = new THREE.Vector2();
  const plane = new THREE.PlaneGeometry(stage.width, stage.height);
  const ink = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { bounds: { value: bounds }, gray: { value: new THREE.Color('#C5C5C5') } },
    vertexShader: `varying float row;
      void main(){row=(1.-uv.y)*360.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying float row;uniform vec2 bounds;uniform vec3 gray;
      void main(){
        if(row<bounds.x) discard;
        float a=row>=bounds.y ? 1. : (row-bounds.x)/max(.00001,bounds.y-bounds.x);
        gl_FragColor=vec4(gray,a);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(plane, ink);
  mesh.position.z = -450;
  ctx.scene.add(mesh);
  return {
    draw(open: boolean, f: number, frame: number, step: number) {
      const band = paperBand(f, frame, step, ctx.params.motionBlur !== false);
      mesh.visible = open && band.top < 360;
      bounds.set(band.top, band.bottom);
      const y = chalkGridY(sheetSample(f, frame, ctx.params.motionBlur !== false));
      return { top: band.bottom, y };
    },
    dispose() { plane.dispose(); ink.dispose(); },
  };
}
