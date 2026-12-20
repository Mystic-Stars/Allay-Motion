// C229 波列在画面上沿停留，实色幕在背后独立升降。
import type { TemplateModule } from '@allay/template-sdk';
import { createGui, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { transitionClock } from '../../_lib/src/transition-clock';
import { backing, conveyor, CUT, ICON_SIZE, ORIGIN, SEG } from './layout';

const template: TemplateModule = {
  async setup(ctx) {
    const { stage, params } = ctx;
    const clock = transitionClock(ctx,SEG,CUT);
    const item = await ctx.resources.item(str(params.item,''),{optional:true});
    const lanes = num(params.lanes,1), pitch = num(params.pitch,84);
    const gui = createGui(ctx,1);
    const curtain = gui.quads(1,null,-600);
    curtain.rect(0,-stage.width/2-3,-stage.height/2-3,stage.width+6,stage.height+6);
    curtain.color(0,rgbOf(params.backdropColor,'#D99722'));
    curtain.commit();
    curtain.object.visible = params.solidBackdrop === true;
    const k = Math.min(stage.width/640,stage.height/360);
    const count = Math.floor((640 + ICON_SIZE / 2 - ORIGIN) / pitch) + 1;
    const icons = Array.from({length:count*lanes},(_,i) => {
      const obj = item?.single({view:'gui'}) ?? ctx.text.create({text:'◆',size:.12,align:'center',color:'#FFC340',font:'embedded:default'}).object;
      const column = i%count, lane = Math.floor(i/count);
      obj.scale.setScalar(k * Math.min(ICON_SIZE, 440 / lanes));
      gui.put(obj,0,0,i*.02);
      return {obj,column,lane};
    });
    clock.cue(19);
    clock.cue(121,'fallSound','fallVolume');
    return {
      duration:clock.duration,cutTime:clock.cutTime,
      update(t) {
        const {visible,full,f} = clock.sample(t);
        // 保留原片 f128–147 的空尾。换成满格方块或加行也不能拖进这段。
        gui.root.visible=visible && f < 127.5;
        curtain.object.position.y=full ? 0 : -(stage.height+6)*backing(f);
        for (const {obj,column,lane} of icons) {
          const pose = conveyor(f,column,lane,pitch,lanes);
          obj.position.x=(pose.x/640-.5)*stage.width;
          obj.position.y=(.5-pose.y/360)*stage.height;
        }
      },
      dispose(){curtain.dispose();},
    };
  },
};
export default template;
