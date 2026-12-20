// C263 地图正向采样，退出时只平移，不翻转 UV。
import type { TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { transitionClock } from '../../_lib/src/transition-clock';
import { atlas, CUT, SEG } from './layout';
import { garden } from './garden';
import { surface } from './surface';

const template: TemplateModule = {
  async setup(ctx) {
    const { params } = ctx;
    const clock = transitionClock(ctx,SEG,CUT);
    const image = str(params.map,'').trim();
    const map = image ? await ctx.resources.texture(image,{optional:true}) : null;
    const wood = await ctx.resources.texture(str(params.wood,''),{optional:true});
    const terrain = map ? null : garden(ctx);
    const side = params.axis === 'right' ? -1 : 1;
    const u = {
      uPageCenter:{value:new ctx.THREE.Vector2()},uFull:{value:false}, uImage:{value:map ?? terrain}, uWood:{value:!!wood}, uPlanks:{value:wood},
      uPaper:{value:linearColor(ctx,params.paper,'#A99878')}, uRim:{value:num(params.rim,9)},
      uSeam:{value:0},uPlank:{value:244},uBlur:{value:0},uAngle:{value:0},uEdge:{value:0},uDx:{value:0},uScale:{value:1},uOpacity:{value:0},
    };
    const sheet=shaderQuad(ctx,{fragment:surface,uniforms:u});
    clock.cue(42);
    clock.cue(61,'pageSound','pageVolume');
    clock.cue(181,'slideSound','slideVolume');
    return {
      duration:clock.duration,cutTime:clock.cutTime,
      update(t) {
        const {visible,full,f}=clock.sample(t);
        const p=atlas(f,side);
        sheet.mesh.visible=visible && (full || p.visible);
        u.uPageCenter.value.set(p.pageX-320,p.pageY-180);
        u.uSeam.value=p.seam; u.uPlank.value=p.plank; u.uBlur.value=p.blur;
        u.uFull.value=full; u.uAngle.value=p.angle; u.uEdge.value=p.edge;
        u.uDx.value=p.dx; u.uScale.value=p.scale; u.uOpacity.value=p.opacity;
      },
      dispose(){ terrain?.dispose(); sheet.dispose(); },
    };
  },
};
export default template;
