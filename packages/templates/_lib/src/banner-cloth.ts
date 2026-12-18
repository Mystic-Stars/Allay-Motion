import type { SetupContext } from '@allay/template-sdk';
import type { bannerAt } from './banner-track';

// 旗面沿水平折线反折。正面与反面用同一布料坐标，反面遮住下层的图案和数字。
const CLOTH = `
  varying vec2 point;
  uniform vec3 dye;
  uniform float rod, fold, hall, blank;
  float edge(float x) {
    float stepX = 6.0 * floor(abs(x)/6.0);
    return hall > 0.5 ? 200.0 + stepX : 264.0 - stepX;
  }
  bool cloth(vec2 q) {
    float x = abs(q.x);
    if (q.y > edge(x)) return false;
    if (hall < 0.5) return x < 70.0 && q.y >= -14.0;
    if (q.y < -15.0 || x >= 75.0) return false;
    if (q.y >= 23.0) return true;
    float band = abs(mod(q.x+29.0,58.0)-29.0);
    return band < (q.y < -7.0 ? 15.0 : 8.0) || (x > 67.0 && q.y >= 0.0);
  }
  vec3 surface(vec2 q, bool reverse) {
    float x = abs(q.x);
    float rim = min((hall > 0.5 ? 75.0 : 70.0)-x,edge(x)-q.y);
    if (hall < 0.5 && (rim < 6.0 || q.y < -8.0)) return vec3(0.0);
    float shade = hall > 0.5 ? (rim < 7.0 ? 0.45 : 1.0) : (q.y < 16.0 ? 0.78 : 1.0);
    shade += 0.4 * exp(-max(0.0,rim-6.0)/8.0);
    if (hall > 0.5 && reverse && rim < 6.0) shade = 0.19;
    if (reverse) shade += 0.65 * exp(-abs(fold-rod-q.y)/9.0);
    if (blank < 0.5) {
      // 两种原创像素纹章，共用折线，中央文字启用时腾出位置。
      if (hall < 0.5 && x < 40.0 && abs(q.y-115.0) < 40.0) {
        vec2 cell = floor(vec2(x, q.y-75.0)/10.0);
        shade = (cell.y == 3.0 && cell.x == 2.0) ? 0.32 : (cell.y >= 2.0 && cell.y < 6.0 ? 0.18 : 0.11);
      }
      if (hall > 0.5) {
        float j = floor(x/9.0);
        float k = floor((q.y-62.0)/9.0);
        bool crest = (k >= 0.0 && k < 3.0 && abs(j+k-5.0) < 1.5) ||
          (k >= 2.0 && k < 5.0 && j < 5.0) || (k >= 5.0 && k < 8.0 && (j == 0.0 || j == 4.0)) ||
          (k >= 7.0 && k < 10.0 && j < 3.0 && !(j == 1.0 && k == 9.0));
        if (crest) shade = 0.51;
      }
    }
    return dye * shade;
  }
  void main() {
    float y = 270.0 - point.y;
    float x = point.x;
    float dy = y-rod;
    vec2 front = vec2(x,dy);
    vec2 back = vec2(x,2.0*fold-y-rod);
    vec3 rgb = vec3(0.0);
    float alpha = 1.0;
    float halfRod = hall > 0.5 ? 7.5 : 15.0;
    if (y <= fold && cloth(back)) {
      rgb = surface(back,true);
    } else if (y <= fold && cloth(front)) {
      rgb = surface(front,false);
    } else if (abs(dy) <= halfRod && abs(x) < 106.0) {
      float v = dy/halfRod;
      rgb = hall > 0.5 ? vec3(0.065,0.064,0.049)*(1.0+0.6*v) : abs(v) > 0.62 || abs(x) > 100.0 ? vec3(0.0) : vec3(0.075);
    } else {
      vec2 d = max(vec2(abs(x)-65.0,max(rod-y,y-min(fold,rod+edge(x)))),vec2(0.0));
      alpha = 0.38 * exp(-dot(d,d)/380.0);
      if (alpha < 0.005) discard;
    }
    gl_FragColor = vec4(rgb,alpha);
    #include <colorspace_fragment>
  }`;

export function bannerCloth(ctx: SetupContext, hall: boolean, color: string, blank: boolean) {
  const { THREE } = ctx;
  const rod = { value: 0 };
  const fold = { value: 0 };
  const geometry = new THREE.PlaneGeometry(320, 540);
  const material = new THREE.ShaderMaterial({
    uniforms: { rod, fold, dye: { value: new THREE.Color(color) }, hall: { value: Number(hall) }, blank: { value: Number(blank) } },
    transparent: true, depthWrite: false,
    vertexShader: `varying vec2 point;
      void main(){ point = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: CLOTH,
  });
  const object = new THREE.Mesh(geometry, material);
  object.position.z = 2;
  return {
    object,
    update(pose: ReturnType<typeof bannerAt>) {
      rod.value = pose.rod;
      fold.value = pose.fold;
    },
    dispose() {
      material.dispose();
      geometry.dispose();
    },
  };
}
