import type { TemplateModule } from '@allay/template-sdk';
import { countLabel } from '../../_lib/src/count-label';
import { frameTime } from '../../_lib/src/digit-slots';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { crashAt, SEG, stockAt } from './layout';

const graph = `varying vec2 p;
  uniform float edge, red, opacity, stock, width, cursorY;
  uniform vec4 heights;
  uniform vec3 positive, negative;
  float dist(vec2 a, vec2 b){
    vec2 v=b-a;
    return length(p-a-v*clamp(dot(p-a,v)/dot(v,v),0.,clamp((edge-a.x)/v.x,0.,1.)));
  }
  void main(){
    float d=1000.;
    if(stock>0.5){
      for(int i=0;i<3;i++){
        float x=50.+180.*float(i);
        if(edge>=x) d=min(d,dist(vec2(x,296.-232.*heights[i]),vec2(x+180.,296.-232.*heights[i+1])));
      }
    }else{
      vec2 line[9];
      line[0]=vec2(0.,57.);line[1]=vec2(125.,56.);line[2]=vec2(192.,141.);
      line[3]=vec2(240.,130.);line[4]=vec2(299.,161.);line[5]=vec2(368.,116.);
      line[6]=vec2(497.,247.);line[7]=vec2(609.,314.);line[8]=vec2(640.,337.);
      for(int i=0;i<8;i++) if(edge>=line[i].x) d=min(d,dist(line[i],line[i+1]));
    }
    vec2 grid=abs(mod(p+vec2(19.8,11.2),vec2(75.6,42.5))-vec2(37.8,21.25));
    float stripe=min(grid.x,grid.y);
    vec3 ink=mix(positive,negative,red);
    float grain=mod(dot(floor(p/6.),vec2(31.,101.)),113.)/113.;
    float h=clamp(p.y/360.,0.,1.);
    vec3 c=mix(vec3(0.025),vec3(0.004),h)+negative*red*0.032*h;
    c+=vec3(grain*0.007);
    c+=vec3(0.16)*(1.-smoothstep(0.35,1.,stripe));
    c+=ink*0.23*exp(-d/14.);
    c=mix(c,ink,1.-smoothstep(3.,4.,d));
    if(stock>0.5){
      if(abs(p.y-296.)<0.65 && d>4.) c=vec3(0.45);
      if(length(p-vec2(edge,cursorY))<6.) c=vec3(1.);
    }
    vec2 q=max(abs(p-vec2(320.,stock>0.5?339.:182.))-vec2(width,stock>0.5?10.:24.),vec2(0.));
    c+=ink*0.24*exp(-length(q)/13.);
    gl_FragColor=vec4(c,opacity);
    #include <colorspace_fragment>
  }`;

const template: TemplateModule = {
  async setup(ctx) {
    const { params, THREE, stage, scene } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const stock = params.stock === true, loss = num(params.loss, 15122);
    const values = [num(params.open, 70), num(params.peak, 92), num(params.trough, 24), num(params.close, 38)] as const;
    const series = stockAt(0, values);
    const font = { ...fontOf(params.font), shadow: false };
    const prefix = stock ? '' : '-$';
    const places = String(stock ? Math.max(...values) : loss).length;
    const root = new THREE.Group();
    const unit = Math.min(stage.width / 640, stage.height / 360);
    root.scale.setScalar(unit);
    scene.add(root);
    const tone = ['#24BA6B', '#E4293C'] as const;
    const layers = tone.map((color) => {
      const face = countLabel(ctx, places, { ...font, bold: true }, 9.4, color, prefix);
      const shadow = countLabel(ctx, places, { ...font, bold: true }, 9.4, color === tone[0] ? '#0B552A' : '#831325', prefix);
      const fit = Math.min(1, 540 / face.width);
      shadow.group.position.set(7, stock ? -162 : -14, 1);
      face.group.position.set(0, stock ? -159 : -5, 2);
      face.group.scale.set(stock ? 0.46 : fit * 0.93, stock ? 0.46 : fit, 1);
      shadow.group.scale.copy(face.group.scale);
      root.add(shadow.group, face.group);
      return { face, shadow, fit };
    });
    const cursorY = { value: 0 }, red = { value: 0 }, edge = { value: 0 }, opacity = { value: 0 }, width = { value: 0 };
    const geometry = new THREE.PlaneGeometry(stage.width / unit, stage.height / unit);
    const material = new THREE.ShaderMaterial({ transparent: true, depthWrite: false,
      uniforms: { cursorY, edge, red, opacity, width, stock: { value: Number(stock) }, heights: { value: new THREE.Vector4(...series.heights) }, positive: { value: new THREE.Color(tone[0]) }, negative: { value: new THREE.Color(tone[1]) } },
      vertexShader: `varying vec2 p;
        void main(){p=vec2(position.x+320.,180.-position.y);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: graph,
    });
    root.add(new THREE.Mesh(geometry, material));
    const caption = (text: string, x: number, y: number, size: number) => {
      if (!text) return null;
      const t = ctx.text.create({ text, align: 'center', color: '#FFFFFF', font: { ...font, shadow: true }, size });
      t.object.position.set(x, y, 4);
      t.object.scale.setScalar(Math.min(1, 510 / Math.max(1, t.width)));
      root.add(t.object);
      return t;
    };
    const title = caption(str(params.label, ''), 0, stock ? 152 : 44, 2.1);
    const zero = stock ? caption('0', -288, -116, 2.4) : null;
    const drop = stock && series.drop > 0 ? caption(`-${series.drop}`, 90, -140 + 232 * series.heights[2]!, 2.4) : null;
    if (typeof params.sound === 'string') {
      for (const f of stock ? [130] : [3, 9, 13, 35, 40, 45, 58, 63, 106, 114, 161, 166, 183, 188, 207, 279, 285]) {
        ctx.audio.cue(params.sound, timeAtRef(f, win, SEG), { gain: num(params.volume, 0.3) });
      }
    }
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        const frame = refFrameAt(frameTime(t, stage.fps), win, SEG);
        const pose = crashAt(f, loss);
        root.visible = pose.alpha > 0 && Math.min(t, win.duration - t) * stage.fps > 0.5;
        if (!root.visible) return;
        const amount = stock ? stockAt(frame, values).amount : crashAt(frame, loss).amount;
        const line = stockAt(f, values);
        edge.value = stock ? 50 + 180 * line.edge : pose.edge;
        cursorY.value = 296 - 232 * line.height;
        const segment = Math.min(2, Math.floor(line.edge));
        red.value = stock ? Number(values[segment + 1]! < values[segment]!) : pose.red;
        opacity.value = pose.alpha;
        layers.forEach(({ face, shadow, fit }, i) => {
          const a = pose.alpha * (i === 0 ? 1 - red.value : red.value);
          face.show(amount, a, 'center');
          shadow.show(amount, a, 'center');
          width.value = (face.width - (places - String(amount).length) * face.advance) * (stock ? 0.46 : fit * 0.93) / 2;
        });
        title?.setOpacity(pose.alpha);
        zero?.setOpacity(pose.alpha);
        drop?.setOpacity(f >= 130 ? pose.alpha : 0);
      },
      dispose() { geometry.dispose(); material.dispose(); },
    };
  },
};
export default template;
