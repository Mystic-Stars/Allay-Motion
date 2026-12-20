import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str, textAtScale } from '../../_lib/src/gui-kit';
import { noteHeading } from '../../_lib/src/note-heading';
import { detailAt, DETAIL_SIZE, detailOrder, noteBox } from './layout';

const template: TemplateModule = {
  async setup(ctx) {
    const { params, stage } = ctx;
    const title = str(params.title, '').trim();
    const detail = str(params.detail, '').trim();
    const inset = num(params.inset, 14);
    const plate = noteHeading(ctx, title, true);
    // 复用标题的字形、逐字回弹和曲线进度，只为本卡的字面换成粉色横向渐变。
    plate.group.traverse(part => {
      if (!(part instanceof ctx.THREE.Mesh) || !(part.material instanceof ctx.THREE.ShaderMaterial)) return;
      const shader = part.material;
      if (shader.uniforms.bitmap) shader.fragmentShader = pinkInk;
      if (shader.uniforms.progress) shader.fragmentShader = penStroke;
    });
    const lines = detail ? detail.split(/\r?\n/u) : [];
    const { order, count } = detailOrder(lines);
    const rows = lines.map((text) => {
      const font = { ...fontOf(params.detailFont), shadow: false };
      const options = { text, align: 'left', size: DETAIL_SIZE, maxWidth: 460, font } as const;
      const label = text.trim() ? textAtScale(ctx, options, 3) : null;
      const shadow = label && !font.outline ? textAtScale(ctx, { ...options, color: '#100C10' }, 3) : null;
      if (shadow) plate.group.add(shadow.object);
      if (label) plate.group.add(label.object);
      return { label, shadow, width: label?.width ?? 0, height: label?.height ?? 0 };
    });
    const box = noteBox(plate.width, rows, inset);
    const fit = Math.min(3 * num(params.scale, 1), stage.width * 0.82 / box.width, stage.height * 0.9 / box.height);
    plate.group.scale.setScalar(fit);
    plate.group.position.set(-stage.width * 0.4785, stage.height * 0.4705, 0);
    if (title || detail) plate.place(box.width, box.height, inset + 5.4, box.baseline + .35, inset - 6, inset + 55, box.width - 2 * inset - 2.5);
    return {
      duration: plate.win.duration, cutTime: null,
      update(t) {
        const { f, fade } = plate.update(t);
        if (!title && !detail) plate.group.visible = false;
        rows.forEach(({ label, shadow }, i) => {
          if (!label) return;
          const pose = detailAt(f, order[i]!, count);
          const x = inset + 1.1 + pose.x, y = -box.centers[i]! - 6.8;
          label.object.position.set(x, y, 1);
          label.setOpacity(fade * pose.alpha);
          if (shadow) {
            shadow.object.position.set(x + 1.35, y - 1.55, .5);
            shadow.setOpacity(fade * pose.alpha);
          }
        });
      },
      dispose: plate.dispose,
    };
  },
};
export default template;

// 标题墨迹来自 noteHeading 在 setup 调用的 SDK 光栅接口。暗边向下延伸一格，柔光只落在字外。
const pinkInk = /* glsl */ `
  varying vec2 v;
  uniform sampler2D bitmap;
  uniform vec2 dims;
  uniform float offset, span, opacity;
  void main(){
    vec2 cell = 1. / (dims - 8.);
    vec2 q = (floor(v*dims - 4.) + .5)*cell;
    float face = texture2D(bitmap,q).r;
    float edge = texture2D(bitmap,q + vec2(0.,2.)*cell).r;
    float glow = 0.;
    for(int x=-2;x<=2;x++) for(int y=-2;y<=2;y++) {
      vec2 d = vec2(float(x),float(y));
      glow += texture2D(bitmap,q+2.*d*cell).r*exp(-.4*dot(d,d));
    }
    float t = clamp(offset + span*v.x,0.,1.);
    vec3 ink = vec3(.982,pow((.31-.25*t)/1.055,2.4),.982);
    vec3 color = face>.5 ? ink : edge>.5 ? vec3(.178,0.,.18) : vec3(.21,0.,.21);
    gl_FragColor = vec4(color,opacity*max(max(face,edge),glow*.039));
    #include <colorspace_fragment>
  }`;

const penStroke = /* glsl */ `
  varying vec2 v;
  uniform float progress, opacity;
  void main(){
    float x = v.x;
    float y = v.y*30. - 9. - floor(24.*x*(1.-x) - 3.*x);
    float radius = 1. + 1.95*sin(3.14159*pow(x,.76));
    float d = max(abs(y)-radius,(x-progress)*302.);
    float lower = max(abs(y+2.)-radius,(x-progress)*302.);
    vec3 ink = vec3(.995,pow((.52-.46*x)/1.055,2.4),.98);
    float a = d<=0. ? 1. : lower<=0. ? .9 : .16*exp(-d/3.);
    gl_FragColor = vec4(ink*(d<=0. ? 1. : lower<=0. ? .13 : .27),a*opacity);
    #include <colorspace_fragment>
  }`;
