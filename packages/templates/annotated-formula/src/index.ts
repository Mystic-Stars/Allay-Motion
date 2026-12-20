import type { TemplateModule } from '@allay/template-sdk';
import { bool, fontOf, num, str } from '../../_lib/src/gui-kit';
import { annotatedSheetAt, sheetSample } from '../../_lib/src/nine-grid';
import { annotationPose, coverOpacity, noteAt, noteLift } from './layout';
import { annotatedGrid, sheetTravel } from './sheet';

const template: TemplateModule = {
  async setup(ctx) {
    const { params, THREE } = ctx;
    const detail = str(params.detail, '').trim();
    const target = detail ? num(params.pointAt, 4) : 4;
    const sheet = await annotatedGrid(ctx, target);
    const { clock, vertical, result, gui } = sheet;
    const cover = gui.quads(1, null, 80);
    cover.rect(0, -212, -209, 424, 419);
    cover.color(0, '#C5C5C5');
    cover.commit();
    const own: { dispose(): void }[] = [];
    const offset = { value: 0 };
    const note = new THREE.Group();
    result.put(note, vertical ? 0 : 65, vertical ? 94 : 0, 70);
    if (detail) {
      const label = str(params.caption, '').trim();
      function mask(text: string, key: string, size: number, wrap: boolean) {
        const bitmap = ctx.text.rasterize({ text: text || ' ', font: fontOf(params[key]), size, cells: 2, ...(wrap ? { maxWidth: 192 } : {}) });
        const w = Math.max(1, bitmap.width), h = Math.max(1, bitmap.height);
        const ink = new THREE.DataTexture(text ? bitmap.data.map((a) => a * 255) : new Uint8Array(w * h), w, h, THREE.RedFormat);
        ink.needsUpdate = true;
        own.push(ink);
        const k = Math.min(size / 2, 196 / w, (wrap ? 39 : 18) / h);
        return { ink, size: new THREE.Vector2(w * k, h * k) };
      }
      const title = mask(label, 'captionFont', 1.78, false);
      const body = mask(detail, 'detailFont', 1.37, true);
      const geometry = new THREE.PlaneGeometry(218, 74);
      const material = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false,
        uniforms: { offset, title: { value: title.ink }, body: { value: body.ink }, ts: { value: title.size }, bs: { value: body.size }, portrait: { value: vertical } },
        vertexShader: `varying vec2 p;void main(){p=vec2(position.x+109.,37.-position.y);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader: `varying vec2 p;uniform float offset;uniform bool portrait;uniform sampler2D title,body;uniform vec2 ts,bs;
          float readInk(sampler2D tex,vec2 q,vec2 size){if(any(lessThan(q,vec2(0.)))||any(greaterThanEqual(q,size)))return 0.;return texture2D(tex,q/size).r;}
          void main(){
            if(!portrait&&p.x+offset < -21.)discard;
            vec2 d=abs(p-vec2(109.,37.))-vec2(109.,37.);
            float distanceToEdge=max(max(d.x,d.y),d.x+d.y+5.);
            if(distanceToEdge>0.)discard;
            vec3 c=distanceToEdge> -2.?vec3(0.):distanceToEdge> -6.5?vec3(0.008,0.,0.033):vec3(0.00273,0.,0.00605);
            vec2 a=p-vec2(10.,12.5),b=p-vec2(10.,31.5);
            c=mix(c,vec3(0.09,0.,0.08),readInk(title,a-2.,ts));
            c=mix(c,vec3(1.,0.024,0.86),readInk(title,a,ts));
            c=mix(c,vec3(0.57),readInk(body,b,bs));
            gl_FragColor=vec4(c,1.);
            #include <colorspace_fragment>
          }`,
      });
      own.push(geometry, material);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.x = vertical ? 0 : 109;
      note.add(mesh);
      clock.cue(162, 'noteSound', 'noteVolume');
    }
    const leader = result.quads(1, null, 68);
    if (detail && bool(params.leader, false)) {
      leader.rect(0, 0, -1, 1, 2);
      leader.color(0, '#45196B');
      leader.commit();
    } else leader.object.visible = false;
    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const sample = clock.sample(t);
        const { f, frame } = sample;
        const p = noteAt(f, vertical, target, detail, frame);
        sheet.draw(sample, p.x, p.y, p.zoom, t);
        gui.root.visible = gui.root.visible && p.input > 0;
        cover.setOpacity(coverOpacity(p.input));
        note.visible = p.note;
        const motion = sheetSample(f, frame, params.motionBlur !== false);
        const lift = noteLift(motion) + sheetTravel(motion) - annotatedSheetAt(motion).y;
        const pose = annotationPose(f, vertical, p, lift * ctx.stage.height / (360 * result.root.scale.y));
        offset.value = pose.clipOffset;
        note.position.x = pose.x;
        note.position.y = pose.y + (vertical ? 0 : .5 * pose.scale);
        note.scale.setScalar(pose.scale);
        leader.object.position.x = pose.startX;
        leader.object.position.y = pose.startY;
        leader.object.rotation.z = pose.angle;
        leader.object.scale.set(pose.length, 1 / p.zoom, 1);
        leader.setOpacity(pose.opacity);
      },
      dispose() { sheet.dispose(); cover.dispose(); leader.dispose(); for (const resource of own) resource.dispose(); },
    };
  },
};
export default template;
