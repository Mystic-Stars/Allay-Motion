// C178 烟花绽幕。三维球壳上均匀取方向，前景的方格放大，背面留下细十字。
import type { TemplateModule } from '@allay/template-sdk';
import { num } from '../../_lib/src/gui-kit';
import { GLSL_NOISE, linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { particleBatch } from '../../_lib/src/shader-particles';
import { transitionClock } from '../../_lib/src/transition-clock';
import { embers } from './embers';
import { CUT, firework, nearStar, SEG, SPARK } from './layout';

const vertex = /* glsl */ `
attribute vec2 aCorner;
attribute vec4 aRay;
attribute vec3 aLife, aWake;
uniform float uFrame, uSize, uRadius, uScale, uY, uEmber;
uniform vec3 uNear[${SPARK.near.length}];
uniform float uHeart;
varying vec2 vUv;
varying float vStep;
void main() {
  float age = uFrame - aLife.x;
  if (age < 1.5 || uFrame > aLife.y) {
    gl_Position = vec4(2.0,2.0,2.0,1.0);
    return;
  }
  if (aRay.w > 2.) {
    vec2 xy = vec2(2.,-uY)+aCorner*2.*uHeart;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(xy*uScale,0.,1.);
    vUv = aCorner * 2.;
    vStep = -1.;
    return;
  }
  if (uFrame < 4.5) {
    gl_Position=vec4(2.,2.,2.,1.);
    return;
  }
  if (aRay.w > 1.) {
    vec3 star = uNear[int(aRay.x)];
    float angle=clamp(star.x*.00054,-.16,.16);
    vec2 xy = vec2(star.x,-star.y) + mat2(cos(angle),sin(angle),-sin(angle),cos(angle)) * aCorner * star.z * 5.;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(xy*uScale,0.,1.);
    vUv = aCorner + .5;
    // 十三格收去外角成为九格，最后仅保留中心和四个对角。
    // 中段先是五格宽的十字，F23 散成棋格，F29–36 中心亮十字重新变宽。
    vStep = uFrame < 22.5 ? 10. : uFrame < 28.5 ? 11. : uFrame < 36.5 ? 10. :
      uFrame + .5 >= aLife.z ? 6. : uFrame + .5 >= ${SPARK.squareAt}. ? 8. : 5.;
    return;
  }
  if (aRay.w < 0.) {
    // 远景的星点沿两次测得的中心插值，后段横向减速，纵向继续下落。
    float f = (uFrame-47.)/9.;
    vec2 center = mix(aRay.xy,aWake.xy,vec2(f-max(f-1.,0.)*aRay.z,f));
    float early=max(0.,47.-uFrame);
    center.y -= .034*early*early;
    center.x *= 1.-.00035*early*early;
    float angle = .00058*center.x;
    vec2 corner = mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*aCorner;
    float side = aWake.z*5.*smoothstep(23.,32.,uFrame);
    gl_Position = projectionMatrix * modelViewMatrix * vec4((center + corner * side)*uScale,0.,1.);
    vUv = aCorner + .5;
    vStep = uFrame+.5>=aLife.z ? 6. : uFrame>=43.5 ? 8. : mod(aLife.z,2.)==0. ? 9. : 5.;
    return;
  }
  float spread=1.+.052*smoothstep(11.,21.,uFrame)*(1.-smoothstep(24.,34.,uFrame));
  float travel = max(0.0, uRadius*spread - 13.0 * aLife.x);
  // 内两层余星稍迟散开，球心先密后疏，20 帧后仍能见到小十字。
  if (aLife.x > 2.) {
    float speed=aLife.x>3. ? .28+.22*aLife.z : .77+.18*aLife.z;
    // 不让内星在十帧里追上外层，否则快门中会出现密集的放射线。
    travel *= speed;
  }
  float side = uSize * uEmber * aRay.w * (.82+.18*smoothstep(14.,22.,age)-.43*smoothstep(25.,40.,age));
  if (aLife.x > 2.) {
    side *= 1.-.40*smoothstep(13.,24.,uFrame);
    side *= 1.-.64*smoothstep(36.,47.,uFrame);
  }
  float depth = mix(1.0, aRay.z, smoothstep(8.0, 38.0, age));
  vec2 center = aRay.xy * max(0.0, travel - 0.37 * side) * depth + vec2(2.0, -uY);
  center.x *= mix(.92,1.,smoothstep(4.,7.,uFrame));
  float angle = 0.09 * aLife.z;
  // 近镜格星正在变大时，后方小星先收掉外角，再熄灭。
  // 让出中部黑隙，避免远处随机尾迹覆盖已经分开的前景大星。
  float interior = 1.-smoothstep(.42,.82,length(aRay.xy));
  side *= 1.-.91*interior*smoothstep(20.,33.,uFrame);
  side *= 1.-smoothstep(35.,45.,uFrame);
  float c = cos(angle), s = sin(angle);
  vec2 pos = center + mat2(c,s,-s,c) * aCorner * side;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos * uScale, 0.0, 1.0);
  vUv = aCorner + 0.5;
  vStep = clamp(floor((uFrame / aLife.y) * 5.0), 0.0, 4.0);
}`;
const fragment = /* glsl */ `
${GLSL_NOISE}
varying vec2 vUv;
varying float vStep;
uniform vec3 uHue;
uniform float uShade, uCells, uHeart, uGrid, uFrame;
void main() {
  if (vStep < 0.) {
    vec2 q = abs(vUv);
    vec2 xy = vUv * uHeart;
    float grain=rand2(ivec2(floor(xy/3.)),73u);
    float breakup=smoothstep(2.,5.,uFrame);
    float d=length(max(q-vec2(.12),0.))+.42*(q.x+q.y);
    // 圆角菱形在对角线上内收，保持横纵直径。
    d+=.28*min(q.x,q.y)*(1.-smoothstep(3.,4.5,uFrame));
    d+=.22*max(0.,-vUv.y)*breakup*(1.-smoothstep(4.,6.,uFrame));
    if (d>1.302+(grain-.5)*.13*breakup) discard;
    vec2 tile=floor(xy/uGrid+.5+(grain-.5)*breakup*.4);
    if(uFrame>6.5 && length(q)>.68 && grain<.08)discard;
    float crossbar=1.-step(3.1,min(abs(xy.x),abs(xy.y)));
    float diamond=step(.65,abs(q.x-q.y));
    float checker=mod(tile.x+tile.y,2.);
    float bright=max(crossbar*(1.-smoothstep(5.,9.,uFrame)),mix(diamond,checker,breakup));
    gl_FragColor=vec4(uHue*mix(uShade,1.,bright),1.);
    return;
  }
  if (vStep >= 5.) {
    vec2 q = abs(floor(vUv*5.)-2.);
    if(vStep>9.5){
      if(q.x+q.y>3.)discard;
      float light=vStep>10.5 ? 1.-mod(q.x+q.y,2.) : 1.-step(.5,min(q.x,q.y));
      gl_FragColor=vec4(uHue*mix(uShade,1.,light),1.);
      return;
    }else if(vStep>8.5){
      if(length(vUv-.5)>.5)discard;
    }else if(vStep>7.5){
      if(max(q.x,q.y)>1.)discard;
    }else if (vStep > 5.5 ? (q.x != q.y || q.x>1.) : (q.x!=q.y && max(q.x,q.y)>1.)) discard;
    // 余星收成五点时，点径约为原格的四分之三，中心之间的间隔不变。
    vec2 local = abs(fract(vUv*5.)-.5);
    if (vStep==6. && uFrame>55.5 && max(local.x,local.y)>.37) discard;
    float tone=mix(1.,uShade,mod(q.x+q.y,2.));
    if(vStep==6. && uFrame>55.5)tone*=.76;
    gl_FragColor = vec4(uHue * tone,1.);
    return;
  }
  vec2 cell = floor(vUv * uCells);
  vec2 a = abs(cell - (uCells - 1.0) * 0.5);
  float d = abs(a.x - a.y);
  if (vStep < 3.0) {
    if (a.x + a.y > 3.5 - .35*vStep && d > 0.0) discard;
  } else if (d > 0.0 || (vStep > 3.0 && a.x > 1.5)) discard;
  float value = mix(1., uShade, mod(cell.x + cell.y, 2.0));
  gl_FragColor = vec4(uHue * value, 1.0);
}`;

const template: TemplateModule = {
  setup(ctx) {
    const { params, stage } = ctx;
    const clock = transitionClock(ctx, SEG, CUT);
    const rng = ctx.random('shell');
    const rays = num(params.bursts, 3) * SPARK.rays;
    const count = rays * SPARK.trail + embers.length + 1;
    const wake = new Float32Array(count * 3);
    const positions = new Float32Array(count * 4);
    const life = new Float32Array(count * 3);
    for (let i = 0; i < rays; i++) {
      const az = rng.range(0, Math.PI * 2);
      const z = rng.range(-1, 1);
      const length = Math.sqrt(1 - z * z) * rng.range(0.9, 1);
      const dx = length * Math.cos(az), dy = length * Math.sin(az);
      const depth = SPARK.minDepth + (1 + z) * (SPARK.maxDepth - SPARK.minDepth) / 2;
      for (let j = 0; j < SPARK.trail; j++) {
        const index = i + (SPARK.trail - j - 1) * rays;
        const size = j === 0 ? rng.range(0.7, 1) : rng.range(0.15, 0.34);
        positions.set([dx,dy,depth,size * (0.65 + 0.35 * z)], index * 4);
        life.set([j * SPARK.trailSpacing, j === 0 ? rng.range(31, 56) : rng.range(SPARK.tailMin, SPARK.tailMax), rng.range(-1,1)], index * 3);
      }
    }
    const near = SPARK.near.map((track,i) => {
      const k = rays * SPARK.trail - 1 - i;
      positions.set([i,0,1,2], k*4);
      life.set([0,track[track.length-1]![0]+.5,SPARK.crossAt[i]!], k*3);
      return new ctx.THREE.Vector3();
    });
    embers.forEach(([x, y, endX, endY, cell, cross, last], i) => {
      const index = rays * SPARK.trail + i;
      positions.set([x - 320, 180 - y, .33, -1], index * 4);
      wake.set([endX - 320, 180 - endY, cell], index * 3);
      life.set([SPARK.emberStart, last + .5, cross], index * 3);
    });
    positions.set([0,0,1,3],(count-1)*4);
    life.set([0,SPARK.heart[SPARK.heart.length-1]![0],0],(count-1)*3);
    const uniforms = {
      uHeart: { value: 0 }, uGrid: { value: 1 },
      uNear: { value: near }, uEmber: { value: 1 }, uFrame: { value: 0 }, uRadius: { value: 0 }, uSize: { value: 0 }, uY: { value: 0 },
      uScale: { value: Math.min(stage.height / 360, stage.width / 360) * num(params.radius, 160) / 160 },
      uHue: { value: linearColor(ctx, params.hue, '#92FF0B') }, uShade: { value: SPARK.shade }, uCells: { value: SPARK.cells },
    };
    const sparks = particleBatch(ctx, { count, attributes: { aRay: { data: positions, size: 4 }, aLife: { data: life, size: 3 }, aWake: { data: wake, size: 3 } }, vertex, fragment, uniforms });
    const alpha = { value: 0 };
    const backing = shaderQuad(ctx, {
      fragment: 'uniform vec3 uBack; uniform float uAlpha; void main() { gl_FragColor = vec4(uBack, uAlpha); }',
      renderOrder: -1, uniforms: { uBack: { value: linearColor(ctx, params.back, '#081409') }, uAlpha: alpha },
    });
    clock.cue(2);
    clock.cue(47, 'tailSound', 'tailVolume');
    return {
      duration: clock.duration, cutTime: clock.cutTime,
      update(t) {
        const { f, visible, full: held } = clock.sample(t);
        // 低帧率下剪辑帧需取整，两侧各一帧还要留出半帧曝光时间。
        const full = held || Math.abs(t * stage.fps - Math.round(clock.cutTime * stage.fps)) <= 1.5;
        backing.mesh.visible = visible;
        sparks.mesh.visible = visible && params.sparks !== false;
        alpha.value = full ? 1 : Math.max(0, Math.min(1, (f - 18) / 5, (32 - f) / 5));
        near.forEach((v,i) => {
          const star = nearStar(f,i);
          v.set(star.x,star.y,star.cell);
        });
        const field = firework(f);
        uniforms.uFrame.value = f;
        uniforms.uHeart.value = field.heart;
        uniforms.uGrid.value = field.grid;
        uniforms.uRadius.value = field.radius;
        uniforms.uSize.value = field.size;
        uniforms.uY.value = field.y;
        uniforms.uEmber.value = field.emberScale;
      },
      dispose() { sparks.dispose(); backing.dispose(); },
    };
  },
};
export default template;
