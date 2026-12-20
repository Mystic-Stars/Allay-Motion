import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { beatAt, blockInk, digitAt, dotAt, exposureAt, finishAt, finishInk, PARTICLES, SEG, streakAt } from './layout';

const vertexShader = `varying vec2 p;
  void main() {
    p = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  }`;

// 字面的颜色在显示色域中分段。火苗随高度变细，外沿的淡色辉光跟随字形。
const fire = `varying vec2 p;
  uniform float frame, opacity, kind, dots, cell, speed, brightness;
  uniform sampler2D mask;
  uniform vec2 size;
  float ink(vec2 pos) {
    vec2 uv = pos / size + 0.5;
    if (min(uv.x, uv.y) < 0. || max(uv.x, uv.y) >= 1.) return 0.;
    return texture2D(mask, uv).r;
  }
  float field(vec2 v) {
    vec2 q = mod(v, 251.);
    return mod((q.x + 67.) * (q.y + 91.) * 31. + q.x * 19. + q.y * 7., 251.) / 251.;
  }
  float heat(vec2 v) {
    vec2 q = floor(v);
    float f = smoothstep(0.13, 0.87, fract(v.y));
    return mix(field(q), field(q + vec2(0., 1.)), f);
  }
  void main() {
    vec2 uv = p / size + 0.5;
    float face = ink(p);
    float haze = 0.;
    if (dots > 0.5) {
      if (max(abs(fract(uv.x * 15.) - 0.5), abs(fract(uv.y * 9.) - 0.5)) > 0.455) discard;
    } else {
      vec2 dx = vec2(3.5, 0.);
      vec2 dy = vec2(0., 3.5);
      haze = (ink(p - dx) + ink(p + dx) + ink(p - dy) + ink(p + dy)) * 0.18;
      haze += (ink(p + dx - dy) + ink(p - dx - dy) + ink(p - dx + dy) + ink(p + dx + dy)) * 0.07;
      face = 0.5 * face + 0.125 * (ink(p + dx * 0.2) + ink(p - dx * 0.2)
        + ink(p + dy * 0.2) + ink(p - dy * 0.2));
    }
    if (face + haze < 0.001) discard;
    float y = clamp(uv.y, 0., 1.);
    vec2 v = vec2(p.x, p.y - floor(frame * 0.5) * speed) / cell;
    float fuel = heat(v / vec2(2.5, 4.4)) * 0.53 + heat(v / vec2(1.2, 2.2)) * 0.32 + heat(v) * 0.15;
    float hot = smoothstep(0.23, 0.73, fuel - y * 0.88) * brightness;
    vec3 c;
    vec3 rim;
    if (kind < 0.5) {
      c = mix(vec3(238., 61., 3.), vec3(247., 212., 9.), pow(y, 1.05));
      c += vec3(13., 126., 8.) * hot;
      c.g += 41. * exp(-pow(abs(y - .39) / .15, 2.)) - 7. * y;
      rim = vec3(146., 66., 32.);
    } else if (kind < 1.5) {
      c = mix(vec3(165., 0., 246.), vec3(36., 105., 248.), smoothstep(0.06, 0.55, y));
      c = mix(c, vec3(19., 250., 251.), clamp((y - 0.55) / 0.45, 0., 1.));
      c += vec3(96., 75., 7.) * hot;
      c.g *= smoothstep(0.04, 0.38, y);
      float flare = exp(-pow(abs(y - .4) / .22, 2.)) * (.32 + fuel);
      c += vec3(42., 48., 0.) * flare;
      rim = vec3(0., 113., 124.);
    } else if (kind < 2.5) {
      c = mix(vec3(245., 154., 250.), vec3(145., 0., 244.), smoothstep(0.1, 0.96, y));
      c.g *= 1. - smoothstep(0.63, 0.83, y);
      c.r += 28. * exp(-pow(abs(y - .47) / .17, 2.));
      c.g -= 29. * exp(-pow(abs(y - .59) / .24, 2.));
      c += vec3(51., 136., 12.) * hot * hot;
      rim = vec3(140., 41., 105.);
    } else {
      float tint = smoothstep(246., 273., frame);
      c = vec3(27. + 205. * y * tint, 255., 4. + 63. * y * tint);
      c.r += tint * (hot * 73. + 80. * exp(-pow(abs(y - 0.4) / 0.17, 2.)) - 32. * (1. - smoothstep(0., 0.23, y)));
      rim = vec3(148., 105., 38.);
    }
    float alpha = face + (1. - face) * haze * 0.67;
    vec3 rgb = mix(rim, c, face / max(0.001, alpha));
    vec3 srgb = clamp(rgb / 255., 0., 1.);
    gl_FragColor = vec4(mix(srgb / 12.92, pow((srgb + 0.055) / 1.055, vec3(2.4)), step(0.04045, srgb)), alpha * opacity);
    #include <colorspace_fragment>
  }`;

// 星芒按对角线半径确定腰宽。旋转前先落到像素格，光晕单独用连续距离求值。
const burst = `varying vec2 p;
  uniform float frame, radius, fade, reach, unit, tail;
  uniform vec3 star;
  uniform vec2 origin;
  void main() {
    vec2 point = (p - origin) / unit;
    float pixel = mix(2., 6., smoothstep(299., 303., frame));
    vec2 q = pixel * floor(point / pixel + 0.5);
    float angle = radians(star.x);
    vec2 v = abs(mat2(cos(angle), sin(angle), -sin(angle), cos(angle)) * q);
    float along = max(v.x, v.y);
    float across = min(v.x, v.y);
    float r = length(q);
    float waist = max(0.1, star.y * 0.707107);
    float power = mix(0.95, 0.73, smoothstep(311., 322., frame));
    float thickness = waist * pow(waist / max(waist, along), power);
    thickness = mix(thickness, 0.28 * star.y + 0.006 * max(0., reach - along), smoothstep(323., 325., frame));
    float ray = max(across - thickness, along - reach);
    float ring = max(star.z - r, r - radius);
    float after = smoothstep(319., 324., frame);
    float d = frame < 300. ? r - radius : min(ray, ring + 900. * after);
    float softness = mix(2., 10., smoothstep(297., 304., frame)) * (1. - 0.84 * smoothstep(321., 326., frame));
    float solid = 1. - smoothstep(-softness, softness, d);
    float distanceToLight = max(0., d);
    float hazeWidth = mix(6., 22., smoothstep(298., 303., frame)) * (1. - 0.68 * smoothstep(320., 325., frame));
    hazeWidth *= mix(.55, 1., smoothstep(301., 305., frame));
    float bloom = exp(-distanceToLight / hazeWidth);
    float flash = fade * 0.48 * exp(-dot(point, point) / 157000.);
    float arc = after * smoothstep(-0.67, 0.51, dot(point, vec2(0.77, 0.64)) / max(1., length(point)));
    float ember = 0.69 * arc * exp(-max(0., ring) / 6.);
    float spark = 0.4 * smoothstep(286., 291., frame) * (1. - smoothstep(293., 296., frame));
    float alpha = max(ember, max(spark * exp(-r / 47.), flash + (1. - flash) * bloom));
    float warm = max(solid, 0.24 * bloom);
    vec3 c = mix(vec3(252., 130., 53.), vec3(251., 254., 129.), warm);
    if (frame < 290.) alpha = spark * exp(-r / 47.);
    float falloff = smoothstep(20., 305., r);
    alpha *= mix(1., tail, falloff);
    if (frame >= 325.) alpha *= mix(1., tail, .22);
    vec3 srgb = c / 255.;
    gl_FragColor = vec4(pow((srgb + 0.055) / 1.055, vec3(2.4)), alpha);
    #include <colorspace_fragment>
  }`;

const template: TemplateModule = {
  async setup(ctx) {
    const { params, THREE, scene, stage } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const start = num(params.start, 3);
    const descending = params.descending === true;
    const text = str(params.finish, '');
    const font = fontOf(params.font);
    const customFont = font.family !== 'embedded:default';
    const scale = num(params.scale, 1);
    const fit = Math.min(stage.height / 360, stage.width / 310);
    const frame = { value: 0 };
    const makeWord = (w: number, h: number, width: number, height: number, dots: boolean) => {
      const data = new Uint8Array(w * h * 4);
      const map = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
      map.magFilter = map.minFilter = THREE.NearestFilter;
      const opacity = { value: 0 };
      const kind = { value: 3 };
      const geometry = new THREE.PlaneGeometry(width + 12, height + 12);
      const material = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, vertexShader, fragmentShader: fire,
        uniforms: {
          frame, opacity, kind, dots: { value: Number(dots) },
          mask: { value: map }, size: { value: new THREE.Vector2(width, height) },
          cell: { value: PARTICLES.flame.cell }, speed: { value: PARTICLES.flame.speed },
          brightness: { value: PARTICLES.flame.brightness },
        },
      });
      const mesh = new THREE.Mesh(geometry, material);
      scene.add(mesh);
      const unit = Math.min(fit * scale, stage.width * 0.86 / width, stage.height / (height + 18));
      return {
        mesh, opacity, kind, unit,
        paint(get: (x: number, y: number) => number) {
          for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) data[((h - y - 1) * w + x) * 4] = Math.round(get(x, y) * 255);
          }
          map.needsUpdate = true;
        },
        dispose() { geometry.dispose(); material.dispose(); map.dispose(); },
      };
    };
    function lettering(value: string) {
      const glyph = ctx.text.rasterize({ text: value, size: 8, font: { ...font, bold: true }, align: 'center', cells: 2 });
      const w = Math.max(1, glyph.width);
      const h = Math.max(1, glyph.height);
      const word = makeWord(w, h, 132 * w / h, 132, false);
      word.paint((x, y) => Number(Boolean(glyph.data[y * w + x])));
      return word;
    }

    // 正数拍各自有独立字面，允许前一字消散时后一字从中心冒出。
    const digits = Array.from({ length: descending ? 0 : start }, (_, i) => {
      const value = i + 1;
      if (customFont || value > 3) return lettering(String(value));
      const width = [60, 105, 102][i]!;
      const word = makeWord(width, 134, width, 134, false);
      word.paint((x, y) => Number(blockInk(value, x, y)));
      return word;
    });
    const cell = num(params.dotSize, 8) * 1.5;
    const counter = descending ? makeWord(15, 9, 15 * cell, 9 * cell, true) : null;
    const blockFinish = text === 'GO' && !customFont;
    const end = blockFinish ? makeWord(242, 132, 242, 132, false) : text ? lettering(text) : null;
    if (blockFinish) end?.paint((x, y) => Number(finishInk(x, y)));

    const streakGeometry = new THREE.PlaneGeometry(1, 1);
    const trails = PARTICLES.streaks.map((spec) => {
      const material = new THREE.MeshBasicMaterial({ color: PARTICLES.color, transparent: true, depthWrite: false, opacity: spec.alpha });
      const mesh = new THREE.Mesh(streakGeometry, material);
      scene.add(mesh);
      return { mesh, material, spec };
    });
    const unit = stage.height / 360;
    const geometry = new THREE.PlaneGeometry(stage.width / unit, 360);
    const light = {
      frame, tail: { value: 1 }, radius: { value: 0 }, reach: { value: 0 }, fade: { value: 0 },
      star: { value: new THREE.Vector3() }, origin: { value: new THREE.Vector2() },
      unit: { value: Math.max(stage.width / (unit * 640), 1) },
    };
    const material = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, vertexShader, fragmentShader: burst, uniforms: light });
    const flash = new THREE.Mesh(geometry, material);
    flash.position.z = 3;
    flash.scale.setScalar(unit);
    scene.add(flash);
    if (typeof params.sound === 'string') {
      const beats = start === 3 ? (descending ? [1, 81, 156, 241] : [12, 93, 172, 240, 244]) : [...Array.from({ length: start }, (_, i) => i * 235 / start), 241];
      if (params.flash !== false) beats.push(286);
      for (const f of beats) ctx.audio.cue(params.sound, timeAtRef(Math.max(1, f), win, SEG), { gain: num(params.volume, 0.3) });
    }
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        const visible = Math.min(t, win.duration - t) * stage.fps > 0.5;
        frame.value = f;
        digits.forEach((digit, i) => {
          const pose = digitAt(f, i, start);
          digit.mesh.visible = visible && pose.scale > 0 && pose.alpha > 0;
          digit.kind.value = i % 3;
          digit.opacity.value = pose.alpha;
          digit.mesh.position.set(pose.x * fit, pose.y * fit, 1 + i / 20);
          digit.mesh.scale.setScalar(pose.scale * digit.unit);
        });
        if (counter) {
          const beat = beatAt(f, start, true);
          counter.mesh.visible = visible && beat.scale > 0;
          if (counter.mesh.visible) {
            counter.paint((x, y) => dotAt(beat, x, y));
            counter.kind.value = beat.index % 3;
            counter.opacity.value = beat.alpha;
            counter.mesh.position.set(-7 * fit, -2 * fit, 1);
            counter.mesh.scale.setScalar(beat.scale * counter.unit);
          }
        }
        const finish = finishAt(f);
        if (end) {
          end.mesh.visible = visible && finish.alpha > 0;
          end.mesh.scale.setScalar(end.unit);
          const entry = Math.max(0, Math.min(1, (264 - f) / 23));
          const displacement = 180 * fit - stage.height / 2 + 66 * (fit - end.unit);
          end.mesh.position.set((finish.x - (blockFinish ? .8 : 0)) * fit, finish.y * fit + entry * displacement, 2);
          end.opacity.value = finish.alpha;
        }
        for (const { mesh, spec } of trails) {
          const streak = streakAt(f, spec);
          mesh.visible = visible && !!streak && streak.bottom > streak.top;
          if (streak) {
            mesh.position.set((spec.x - 320) * fit, (180 - (streak.top + streak.bottom) / 2) * fit, 0);
            mesh.scale.set(spec.width * fit, (streak.bottom - streak.top) * fit, 1);
          }
        }
        flash.visible = visible && params.flash !== false && f >= 286 && f < 328;
        const exposure = exposureAt(f);
        light.origin.value.set(f < 303 ? finish.x + 7 : 0, f < 303 ? finish.y + 2 + exposure.lift : 0);
        light.tail.value = exposure.tail;
        light.radius.value = finish.radius;
        light.reach.value = finish.reach;
        light.star.value.set(finish.angle, finish.core, finish.inner);
        light.fade.value = finish.fade * exposure.wash;
      },
      dispose() {
        for (const digit of digits) digit.dispose();
        counter?.dispose();
        end?.dispose();
        for (const trail of trails) trail.material.dispose();
        streakGeometry.dispose();
        geometry.dispose();
        material.dispose();
      },
    };
  },
};
export default template;
