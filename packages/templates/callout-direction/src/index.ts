import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str, textAtScale } from '../../_lib/src/gui-kit';
import { noteAt, noteHeading } from '../../_lib/src/note-heading';
import { arrowAt, dashAt, headAt, pointOn, route, type Point } from './layout';

const template: TemplateModule = {
  async setup(ctx) {
    const { params, THREE, stage } = ctx;
    const title = str(params.label, '').trim();
    const subtitle = str(params.caption, '').trim();
    const plate = noteHeading(ctx, title, false);
    // 仅覆盖本卡题字的着色，不改共享标题的字形、参数及计时。
    const panels: InstanceType<typeof THREE.MeshBasicMaterial>[] = [];
    plate.group.traverse(part => {
      if (!(part instanceof THREE.Mesh)) return;
      const material = part.material;
      if (material instanceof THREE.MeshBasicMaterial) panels.push(material);
      if (material instanceof THREE.ShaderMaterial) {
        if (material.uniforms.bitmap) material.fragmentShader = greenInk;
        if (material.uniforms.progress) material.fragmentShader = greenStroke;
      }
    });
    const font = { ...fontOf(params.captionFont), shadow: false };
    const options = { text: subtitle, size: 2.12, align: 'left', font } as const;
    const small = subtitle ? textAtScale(ctx, options, 3) : null;
    const shade = small && !font.outline ? textAtScale(ctx, { ...options, color: '#0B0B0B' }, 3) : null;
    if (shade) plate.group.add(shade.object);
    if (small) plate.group.add(small.object);
    const w = Math.max(175, Math.min(400, plate.width + 48), (small?.width ?? 0) + 20);
    const fit = Math.min(3 * num(params.scale, 1), stage.width * 0.72 / w, stage.height * 0.54 / 184);
    const width = stage.width / fit, height = stage.height / fit;
    const path = route(width, height, w, 184, num(params.targetX, 0.056), num(params.targetY, 0.467), num(params.elbow, 24));
    plate.group.scale.setScalar(fit);
    plate.group.position.set((path.x - width / 2) * fit, (height / 2 - path.y) * fit, 0);
    plate.place(w, path.inside ? 184 : 115, 12, 70.3, 11.3, 95.7, w - 12.3);

    // 按曲线取样画独立的虚线段，阴影与白线共用几何。短箭头按距离等比收小箭镞。
    const quad = new THREE.PlaneGeometry(1, 1);
    const white = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false });
    const black = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, color: 0 });
    const length = Math.hypot(path.end.x - path.start.x, path.end.y - path.start.y);
    const dashes = path.inside ? 3 : Math.max(2, Math.ceil(length / 31));
    const tipInk = white.clone(), tipShadow = black.clone();
    const lines = Array.from({ length: dashes * 4 + 2 }, (_, i) => {
      const wing = i >= dashes * 4;
      const line = new THREE.Mesh(quad, wing ? tipInk : white), shade = new THREE.Mesh(quad, wing ? tipShadow : black);
      plate.group.add(line, shade);
      return (a: Point, b: Point, show: boolean) => {
        const dx = b.x - a.x, dy = b.y - a.y;
        const size = Math.hypot(dx, dy);
        line.visible = shade.visible = show && size > 0.001;
        line.scale.set(size + 1, path.inside ? (wing ? 6.6 : 5.9) : 5, 1);
        shade.scale.copy(line.scale);
        line.rotation.z = shade.rotation.z = -Math.atan2(dy, dx);
        line.position.set(a.x + dx / 2 - path.x, path.y - a.y - dy / 2, 3);
        shade.position.set(line.position.x + 1, line.position.y - 2.6, 2);
      };
    });
    return {
      duration: plate.win.duration, cutTime: null,
      update(t) {
        const { f, fade } = plate.update(t);
        const { caption, shift } = arrowAt(f);
        for (const panel of panels) panel.opacity = .746 * noteAt(f).panel;
        if (small) {
          small.object.position.set(9.3 + shift, -23, 1);
          if (shade) {
            shade.object.position.set(11.25 + shift, -25, .5);
            shade.setOpacity(fade * caption);
          }
          small.setOpacity(fade * caption);
        }
        white.opacity = fade;
        black.opacity = fade * 0.46;
        for (let i = 0; i < dashes; i++) {
          const { start, end } = dashAt(f, i, dashes, path.inside);
          for (let j = 0; j < 4; j++) {
            const a = start + (end - start) * j / 4;
            const b = start + (end - start) * (j + 1) / 4;
            lines[i * 4 + j]!(pointOn(path, a), pointOn(path, b), end > start);
          }
        }
        const { head, top, bottom, opacity } = headAt(path, f);
        tipInk.opacity = fade * opacity;
        tipShadow.opacity = .46 * fade * opacity;
        lines[dashes * 4]!(head, top, opacity > 0);
        lines[dashes * 4 + 1]!(head, bottom, opacity > 0);
      },
      dispose() { plate.dispose(); quad.dispose(); white.dispose(); black.dispose(); tipInk.dispose(); tipShadow.dispose(); },
    };
  },
};
export default template;

// 横向色阶按显示亮度插值，避免绿色标题左半段过早偏黄。
const greenInk = /* glsl */ `
  varying vec2 v;
  uniform sampler2D bitmap;
  uniform vec2 dims;
  uniform float offset, span, opacity;
  void main(){
    vec2 cell = 1./(dims-8.);
    vec2 q = (floor(v*dims-4.)+.5)*cell;
    float face = texture2D(bitmap,q).r;
    float edge = texture2D(bitmap,q+vec2(0.,2.)*cell).r;
    float halo = 0.;
    for(int i=-2;i<=2;i++) for(int j=-2;j<=2;j++){
      vec2 d=vec2(float(i),float(j));
      halo+=texture2D(bitmap,q+2.*d*cell).r*exp(-.4*dot(d,d));
    }
    float x=clamp(offset+span*v.x,0.,1.);
    vec3 ink=vec3(pow(.54*x,2.2),.985,.009*(1.-x));
    vec3 wall=vec3(.038+.035*x,.165,.003);
    gl_FragColor=vec4(face>.5 ? ink : edge>.5 ? wall : vec3(.003,.175,0.),opacity*max(max(face,edge),halo*.042));
    #include <colorspace_fragment>
  }`;

const greenStroke = /* glsl */ `
  varying vec2 v;
  uniform float progress, opacity;
  void main(){
    float x=v.x;
    float y=v.y*30.-9.-floor(36.*x*(1.-x)+2.*x);
    float radius=1.+1.95*sin(3.14159*pow(x,.76));
    float d=max(abs(y)-radius,(x-progress)*251.);
    float lower=max(abs(y+2.)-radius,(x-progress)*251.);
    vec3 ink=vec3(pow(.56*x,2.2),.985,.009*(1.-x));
    float a=d<=0. ? 1. : lower<=0. ? .87 : .15*exp(-d/3.);
    gl_FragColor=vec4(ink*(d<=0. ? 1. : lower<=0. ? .13 : .18),opacity*a);
    #include <colorspace_fragment>
  }`;
