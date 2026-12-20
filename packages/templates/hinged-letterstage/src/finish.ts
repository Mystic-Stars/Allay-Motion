import type { SetupContext } from '@allay/template-sdk';
import { extrudedTitle, type LetterStyle } from '../../_lib/src/extruded-title';
import { slabs } from './slabs';

// 只给正面加光。侧墙和描边保留挤出时的顶点颜色，字面纹理与字块一起转动。
const vertexShader = `
varying vec3 vPoint, vInk;
void main() {
  vPoint = position;
  vInk = color;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`;
const fragmentShader = `
varying vec3 vPoint, vInk;
uniform vec3 uTop, uBottom;
uniform bool uGold;
void main() {
  vec3 ink = vInk;
  if (vPoint.z > -.001) {
    float t = clamp(.5 - vPoint.y / 62., 0., 1.);
    float x = vPoint.x;
    if (uGold) {
      float col = floor((x + 27.) / 5.);
      float stripe = fract(col * .618034);
      float edge = .72 - .13 * step(.64, stripe);
      float gleam = step(.78, fract(stripe + floor(t*12.)*.381966));
      float level = clamp(.85*t + .19*smoothstep(edge-.015,edge+.015,t),0.,1.);
      ink = mix(uTop, uBottom, vec3(level,level,.28*t+.72*smoothstep(.53,.86,t)));
      ink *= .97 + .06*stripe;
      ink = mix(ink, vec3(1.,.94,.4), .22*gleam*step(.24,t)*step(t,edge));
    } else {
      float band = fract((x - t*32.)/38. + .6);
      float shine = smoothstep(.32,.48,band)*(1.-smoothstep(.72,.87,band));
      ink = mix(uTop, uBottom, 1.-(1.-shine*.69)*(1.-smoothstep(0.,.48,t)));
    }
  }
  // 越深入侧壁越暗，缩小字底的透亮缝，保留可调的正面和侧面色。
  if (vPoint.z < -.001) ink *= mix(.89,.22,smoothstep(0.,22.,-vPoint.z));
  gl_FragColor = vec4(ink,1.);
}`;

// 以字块的实际宽度和挤出深度铺一层软影，翻板时随字底一起抬升。
const shadowFragment = `
varying vec2 vUv;
uniform vec2 uHalf;
void main(){
  vec2 p = abs(vUv-.5)*(2.*uHalf+26.) - uHalf;
  float d = length(max(p,0.))+min(max(p.x,p.y),0.);
  gl_FragColor=vec4(0.,0.,0.,.49*(1.-smoothstep(-3.,6.,d)));
}`;

export function finish(ctx: SetupContext, style: LetterStyle, gold: boolean) {
  const { font } = style;
  const standard = style.text === (gold ? 'CIVILISATION' : 'MINESHAFT') && font.family === 'embedded:default'
    && font.bold && !font.italic && !font.underline && !font.strikethrough && !font.outline && !font.shadow;
  const row = standard ? slabs(ctx, style, gold) : extrudedTitle(ctx,style), T = ctx.THREE;
  const metal = new T.ShaderMaterial({ vertexShader, fragmentShader, vertexColors:true, side:T.DoubleSide,
    uniforms:{ uTop:{value:new T.Color(style.top)}, uBottom:{value:new T.Color(style.bottom)}, uGold:{value:gold} },
  });
  const owned: {dispose(): void}[] = [metal];
  for(const {object,center} of row.letters) {
    const face = object.children[0];
    if (!(face instanceof T.Mesh)) continue;
    face.material = metal;
    const points = face.geometry.getAttribute('position');
    if (!points) continue;
    let width = 0;
    for (let i=0;i<points.count;i++) {
      if (points.getZ(i) === 0) width = Math.max(width,2*Math.abs(points.getX(i)));
    }
    const h = 62+style.depth*.79;
    const plane = new T.PlaneGeometry(width+26,h+26);
    const material = new T.ShaderMaterial({ transparent:true, depthWrite:false,
      uniforms:{uHalf:{value:new T.Vector2(width/2,h/2)}},
      vertexShader:`varying vec2 vUv; void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:shadowFragment,
    });
    const shadow = new T.Mesh(plane,material);
    shadow.position.set(0,-style.depth*.395,-style.depth-1);
    object.add(shadow);
    owned.push(plane,material);
    for (const part of object.children) {
      if (!gold) part.position.y += 31;
      part.updateMatrix();
      part.matrixAutoUpdate = false;
      part.matrix.elements[4] = -center * (gold ? .0005 : .00062);
    }
  }
  return {group:row.group, letters:row.letters, dispose(){row.dispose();for(const item of owned)item.dispose();}};
}
