// D024 Boss 登场。压暗、名字卡、可选用户立绘和血条各用独立层，所有状态只由 t 决定。
import type { SetupContext, TemplateInstance, TemplateModule, TextObject } from '@allay/template-sdk';
import { containSize, imageAspect } from '../../_lib/src/channel-image';
import { fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { introBar } from './bar';
import { introEffects } from './effects';
import { CARD, introAt, introLayout, introTiming, textFit } from './layout';

function line(text: string) {
  return text.replace(/[\r\n]+/g, ' ').trim();
}

function lettering(ctx: SetupContext, name: string, second: boolean) {
  const { params, THREE } = ctx;
  const root = new THREE.Object3D();
  const font = fontOf(params.nameFont);
  const size = second ? 9.6 : 11;
  const heading = name ? ctx.text.create({
    text: name, align: 'center', size, font: { ...font, shadow: false }, color: rgbOf(params.nameColor, '#FFFFFF'),
  }) : null;
  // D003 的深色硬投影偏移 6 参考像素，由字体参数控制。正文和投影共用缩放。
  const shadow = heading && font.shadow && !font.outline ? ctx.text.create({
    text: name, align: 'center', size, font: { ...font, shadow: false }, color: '#150C0D',
  }) : null;
  const epithet = line(str(params.epithet, ''));
  const subtitle = epithet ? ctx.text.create({
    text: epithet, align: 'center', size: second ? 4.2 : 4.7,
    font: fontOf(params.epithetFont), color: rgbOf(params.accent, '#F3CD4E'),
  }) : null;

  const place = (text: TextObject | null, x: number, y: number, order: number, height: number) => {
    if (!text) return 0;
    const scale = textFit(text.width, text.height, 894, height);
    text.object.scale.setScalar(scale);
    text.object.position.set(x, y, order);
    text.object.traverse(node => { node.renderOrder = order; });
    root.add(text.object);
    return text.width * scale;
  };
  const nameY = second ? 59 : 64;
  const titleW = place(heading, 0, nameY, 5, 102);
  place(shadow, 6, nameY - 6, 4, 102);
  const subtitleW = place(subtitle, 0, second ? -62 : -72, 6, 55);
  return {
    root,
    width: Math.max(titleW, subtitleW),
    update(alpha: number, subAlpha: number, side: number) {
      heading?.setOpacity(alpha);
      shadow?.setOpacity(alpha);
      if (subtitle) {
        subtitle.object.position.x = side * 42 * (1 - subAlpha);
        subtitle.setOpacity(subAlpha);
      }
    },
  };
}

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { params, stage, THREE } = ctx;
    const plan = introTiming(stage.fps, params);
    const name = line(str(params.name, ''));
    const ref = str(params.portrait, '').trim();
    const image = ref ? await ctx.resources.texture(ref, { optional: true, filter: 'linear' }) : null;
    const layout = introLayout(stage, params, image !== null);
    const bar = await introBar(ctx, layout, name);
    const text = lettering(ctx, name, layout.second);
    const effects = introEffects(ctx, layout, text.width);
    const root = new THREE.Object3D();
    const card = new THREE.Object3D();
    card.scale.setScalar(layout.block.k);
    text.root.position.set(layout.textX, layout.textY, 0);
    effects.root.position.copy(text.root.position);
    card.add(text.root, effects.root);
    root.add(effects.shade, card);
    if (bar) root.add(bar.root);
    ctx.scene.add(root);

    const portrait = image ? ctx.sprite.create(image) : null;
    if (portrait && image) {
      const animation = ctx.resources.animation(image);
      const aspect = animation ? animation.frameWidth / animation.frameHeight : imageAspect(image);
      const size = containSize(aspect, CARD.portraitWidth, CARD.portraitHeight);
      portrait.setSize(size.width, size.height);
      portrait.object.position.set(layout.portraitX, layout.portraitY, 1);
      portrait.object.traverse(node => { node.renderOrder = 1; });
      card.add(portrait.object);
    }
    const gain = num(params.volume, 0.75);
    if (typeof params.sound === 'string' && gain > 0) {
      ctx.audio.cue(params.sound, plan.hit, { gain, rate: num(params.pitch, 0.72) });
    }

    return {
      duration: plan.duration,
      cutTime: null,
      update(t: number) {
        const frame = introAt(plan, t);
        root.visible = frame.visible;
        const x = layout.center.x + (layout.outsideX - layout.center.x) * frame.travel;
        card.position.set(x, layout.center.y, 0);
        card.visible = frame.name > 0;
        text.update(frame.name, frame.epithet, layout.side);
        portrait?.setOpacity(frame.name);
        effects.update(frame);
        bar?.update(frame);
      },
      dispose() {
        ctx.scene.remove(root);
        effects.dispose();
        bar?.dispose();
      },
    };
  },
};

export default template;
