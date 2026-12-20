// C179 悬挂图旗（docs/templates/picture-pennant.md）。
import type { TemplateModule } from '@allay/template-sdk';
import { bool, num, rgbOf } from '../../_lib/src/gui-kit';
import { loadImage } from '../../_lib/src/channel-image';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { crop, CUES, pose, SEG } from './layout';

// 按旗杆上沿定位所有布面细节。图窗和尖角都按像素阶梯切边。
const FRAGMENT = `
  varying vec2 point;
  uniform vec3 dye, blank;
  uniform float topY, opacity, frameOpacity, shade, radius, bandWidth, ripple, shadow, loaded;
  uniform vec4 cropUv;
  uniform vec3 ground;
  uniform sampler2D picture;
  void main() {
    vec2 p = vec2(point.x, 180.0-point.y);
    float x = abs(p.x), y = p.y-topY;
    // 尖底每一级的实测落差为 5.7–7.7，最外一阶比中段窄。
    float bottom = x<6.1 ? 235.0 : x<12.65 ? 229.0 : x<18.7 ? 223.0 :
      x<26.0 ? 217.0 : x<31.5 ? 210.0 : x<38.7 ? 202.7 :
      x<44.8 ? 196.5 : x<52.3 ? 190.5 : x<58.7 ? 184.5 : 177.0;
    vec3 ink = vec3(0.006,0.014,0.003);
    vec3 col;
    float alpha = 1.0;
    float fade = opacity;
    vec2 q = vec2(p.x+0.8, y-104.8);
    // 杆影和布影在地面相接，旗尖沿着左、右两条斜率不同的边收束。
    float sy=p.y-ground.x+p.x*0.02;
    float syRatio=sy/ground.y;
    float left=-93.2+27.9*syRatio;
    float right=-6.0+69.0*syRatio;
    float slope=mix(2.66,3.0,smoothstep(17.,72.,topY));
    float tip=ground.y-(p.x<0.0 ? slope*floor((-p.x+1.0)/7.2) : 3.96*floor((p.x+1.)/5.6));
    bool inShadow=sy>=0.0 && (sy<6.4 ? abs(p.x+49.3-sy*0.29)<59.5 :
      p.x>=left && p.x<right && sy<tip);
    float dark=inShadow ? 0.502*shadow*shade : 0.0;
    if (p.x >= -63.0 && p.x < 63.33 && y >= 0.0 && y < bottom) {
      float light = y < 10.45 ? 0.409 : y < 18.55 ? 0.735 : y < 24.75 ? 0.411 : y < 32.5 ? 0.735 : 1.0;
      if (x>52.0 && y>=11.0) light=y>=18.45 && y<24.5 ? 0.75 : 1.0;
      if (y>bottom-13.0) light=0.72;
      col = x > 58.4 || y < 6.0 || y > bottom-6.5 ? ink : dye*light;
      if (x<52.0 && y>=6.0 && y<32.5) col*=vec3(1.105,1.,1.16);
      if (dark>0.0) {
        float a=fade+dark*(1.0-fade);
        col*=pow(fade/max(a,0.00001),2.2);
        fade=a;
      }
      if (abs(q.x)<53.0 && abs(q.y)<59.5 && (abs(q.x)<45.5 || abs(q.y)<52.0)) {
        col = vec3(0.0,0.008,0.0);
        fade = frameOpacity+dark*(1.0-frameOpacity);
        if (abs(q.x)<49.0 && abs(q.y)<56.0 && (abs(q.x)<42.0 || abs(q.y)<49.0)) {
          vec2 uv = mix(cropUv.xy, cropUv.zw, q / vec2(98.0,112.0)+0.5);
          vec4 sampleColor = texture2D(picture, vec2(uv.x,1.0-uv.y));
          col = mix(blank, sampleColor.rgb, loaded);
          alpha = loaded > 0.5 ? sampleColor.a : float(abs(q.x)>48.0 || abs(q.y)>55.0);
        }
      }
    } else if (x < 83.0 && y >= 0.0 && y < 18.67) {
      col = x < 77.0 && y > 6.0 && y < 10.5 ? dye*vec3(.253,.12,.56) : ink;
    } else {
      // 投影沿左上方向压扁，地面波纹中心固定。
      fade = 1.0;
      float d = abs(length(vec2(p.x+2.35,ground.z*(p.y-309.0)))-radius);
      float core = 1.0-smoothstep(1.0,1.0+bandWidth,d);
      float halo = exp(-d*d/mix(405.0,600.0,smoothstep(13.0,42.0,radius)));
      float spread = mix(0.106,0.174,smoothstep(3.9,8.5,bandWidth));
      float glow = opacity*ripple*mix(core,halo,spread);
      alpha = dark + glow*(1.0-dark);
      if (alpha < 0.001) discard;
      // 让影子盖在地面光之上。在线性空间还原混色权重。
      float lit=glow*(1.0-dark)/alpha;
      col = dye*vec3(0.32,1.46,0.38)*pow(lit,2.2);
    }
    vec2 corner=abs(vec2(x-52.0,y-14.5));
    float star=1.0-smoothstep(2.3,5.6,max(corner.x,corner.y));
    star+=.46*exp(-length(vec2(corner.x*.78,corner.y*.5))*.38)
      *step(0.,y-6.)*step(x,58.4);
    col=mix(col,dye*vec3(1.75,1.08,1.68),star);
    gl_FragColor = vec4(col,fade*alpha);
    #include <colorspace_fragment>
  }`;

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, params, stage } = ctx;
    const clock = recipeClock(ctx, SEG);
    const image = await loadImage(ctx, params.image);
    const uniforms = {
      dye: { value: new THREE.Color(rgbOf(params.dye, '#49FA1B')) },
      blank: { value: new THREE.Color(rgbOf(params.blank, '#298F12')) },
      ground: { value: [0, 1, 1] },
      bandWidth: { value: 0 }, frameOpacity: { value: 0 }, shade: { value: 0 },
      topY: { value: 0 }, opacity: { value: 0 }, radius: { value: 0 }, ripple: { value: 0 },
      shadow: { value: Number(bool(params.shadow, true)) }, loaded: { value: Number(!!image) },
      picture: { value: image?.texture ?? null }, cropUv: { value: crop(image?.aspect ?? 1) },
    };
    const geometry = new THREE.PlaneGeometry(260, 410);
    const material = new THREE.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false, fragmentShader: FRAGMENT,
      vertexShader: `varying vec2 point;
        void main(){ point = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.scale.setScalar(num(params.scale, 1) * Math.min(stage.width / 245, stage.height / 360));
    ctx.scene.add(mesh);
    for (const f of CUES) clock.cue(f);
    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const { f, visible } = clock.sample(t);
        const p = pose(f, num(params.sway, 1));
        mesh.visible = visible && (p.frameAlpha > 0 || p.alpha > 0);
        uniforms.ground.value = [p.castY, p.castHeight, p.ratio];
        uniforms.topY.value = p.edgeY;
        uniforms.opacity.value = p.alpha;
        uniforms.frameOpacity.value = p.frameAlpha;
        uniforms.shade.value = p.shade;
        uniforms.radius.value = p.radius;
        uniforms.bandWidth.value = p.width;
        uniforms.ripple.value = bool(params.ripple, true) ? p.ring : 0;
      },
      dispose() { geometry.dispose(); material.dispose(); },
    };
  },
};
export default template;
