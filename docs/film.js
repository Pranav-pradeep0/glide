/* eslint-env browser, es2021 */
// One continuous shot: a dark sea of dots, lit only by the film floating over it. Scrolling moves the
// camera and folds one cloud of dots from shape to shape. Without WebGL 2, or with reduced motion, the
// page keeps its still pictures instead (see index.html).
(() => {
  const stop = () => document.documentElement.classList.remove('live');
  const query = new URLSearchParams(location.search);
  const root = document.documentElement, canvas = document.getElementById('film');
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || query.has('still')) return stop();
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
  if (!gl) return stop();

  const small = Math.min(screen.width, screen.height) < 600 || matchMedia('(pointer: coarse)').matches && innerWidth < 1100;
  const BODY = small ? 50000 : 80000, SEA_X = small ? 150 : 300, SEA_Z = small ? 150 : 230, SEA_GAP = small ? .125 : .085;

  // ---------------------------------------------------------------- numbers
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const mix = (a, b, t) => a + (b - a) * t;
  const ease = (x) => { x = clamp(x); return x * x * x * (x * (x * 6 - 15) + 10); };
  const span = (x, a, b) => clamp((x - a) / (b - a));
  const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
  // Place, turn (y, then x, then z in the shape's own plane) and scale.
  const pose = ([x, y, z, ry, rx, rz, s]) => {
    const cy = Math.cos(ry), sy = Math.sin(ry), cx = Math.cos(rx), sx = Math.sin(rx), cz = Math.cos(rz), sz = Math.sin(rz);
    const Y = [cy, 0, -sy, 0, 0, 1, 0, 0, sy, 0, cy, 0, 0, 0, 0, 1], X = [1, 0, 0, 0, 0, cx, sx, 0, 0, -sx, cx, 0, 0, 0, 0, 1], Z = [cz, sz, 0, 0, -sz, cz, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const m = mul(mul(Y, X), Z);
    for (let i = 0; i < 12; i++) m[i] *= s;
    m[12] = x; m[13] = y; m[14] = z;
    return m;
  };
  const undo = (m, s) => { // inverse of a pose
    const o = new Float32Array(16), k = 1 / (s * s);
    for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) o[c * 4 + r] = m[r * 4 + c] * k;
    for (let r = 0; r < 3; r++) o[12 + r] = -(o[r] * m[12] + o[4 + r] * m[13] + o[8 + r] * m[14]);
    o[15] = 1;
    return o;
  };

  // ---------------------------------------------------------------- shaders
  const NOISE = `
    float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    float swell(vec2 p, float t) { t *= .55; // slow, heavy water
      return sin(p.x * .9 + t * .8 + sin(p.y * .7)) * .5 + sin(p.y * 1.3 - t * .9 + p.x * .5) * .35 + sin((p.x + p.y) * 2.3 + t * 1.5) * .15 + sin(p.x * 4.1 - p.y * 3.1 + t * 2.1) * .06; }`;
  const LOOK = `
    uniform sampler2D pic0, pic1, pic2, pic3;
    uniform vec4 crop0, crop1, crop2, crop3;
    vec3 grade0(vec3 c) { float l = dot(c, vec3(.3, .59, .11)); return clamp(mix(vec3(l), c, 1.2) * 1.08 + .012, 0., 1.); }
    uniform vec2 board, turn;   // a device shows one picture, or is turning over to the next
    vec3 page(float shape, float next, vec2 uv, float lod) {
      if (shape < .5) return grade0(next < .5 ? textureLod(pic0, uv * crop0.zw + crop0.xy, lod).rgb : textureLod(pic1, uv * crop1.zw + crop1.xy, lod).rgb);
      return grade0(next < .5 ? textureLod(pic2, uv * crop2.zw + crop2.xy, lod).rgb : textureLod(pic3, uv * crop3.zw + crop3.xy, lod).rgb);
    }
    vec3 look(float shape, float kind, vec2 uv, float lod) {
      if ((shape < .5 ? board.x : board.y) > .5) return mix(page(shape, 0., uv, lod), page(shape, 1., uv, lod), shape < .5 ? turn.x : turn.y);
      if (shape < .5) return kind < 1.5 ? grade0(textureLod(pic0, uv * crop0.zw + crop0.xy, lod).rgb) : pow(textureLod(pic1, uv * crop1.zw + crop1.xy, lod).rgb, vec3(1.7)) * 1.25;
      return kind < 1.5 ? grade0(textureLod(pic2, uv * crop2.zw + crop2.xy, lod).rgb) : pow(textureLod(pic3, uv * crop3.zw + crop3.xy, lod).rgb, vec3(1.7)) * 1.25;
    }`;
  const POOL = `
    vec3 pool(float shape, vec4 card, vec3 mid, vec3 p) {
      vec3 d = p - mid; float f = 1. / (1. + dot(d.xz, d.xz) * .3 + d.y * d.y * .12);
      if (card.z > 1.5) return (look(shape, 1., vec2(.3 + d.x * .2, .5), 6.) + .12) * f * f * 1.4;
      vec2 uv = vec2(clamp(d.x / card.w * .4 + .5, .08, .92), .55);
      if (card.z < .5) uv.y = .34; vec3 c = look(shape, card.z > .5 && d.x > 0. ? 2. : 1., uv, 7.); float l = dot(c, vec3(.3, .59, .11)); return max(mix(vec3(l), c, 1.7), 0.) * f * f * 3.2;
    }`;
  const HEAD = `#version 300 es
    precision highp float; precision highp sampler2D;
    uniform mat4 view; uniform vec3 eye; uniform float time, focal, sharp; uniform vec2 size;`;

  // What moves the water and what it mirrors, for both the surface and the grains on it.
  const SURFACE = `
    uniform vec2 drift, power; uniform float floorLight, footA, footB; uniform mat4 undoA, undoB; uniform vec4 cardA, cardB, calm, ring0, ring1, ring2, ring3; uniform vec3 midA, midB;
    // Rings on the water: height, and which way it slopes.
    vec3 ring(vec4 g, vec2 p) { vec2 d = p - g.xy; float l = length(d) + .001, x = (l - g.z) * 3.6, k = g.w * exp(-x * x) / (1. + g.z * .5); return vec3(d / l * sin(x * 2.6) * k, cos(x * 2.6) * k); }
    // The picture upside down under itself. The line of sight goes on to the picture's own plane, below its foot, and is
    // folded back up from there, so the reflection always starts where the picture ends. Folded up more than it went
    // down: the whole picture has to fit on the little water there is to see. sway is how the water pulls it about.
    vec3 mirror(float shape, mat4 m, vec4 card, float foot, vec3 ray, vec2 sway) {
      vec3 o = (m * vec4(eye, 1.)).xyz, d = (m * vec4(ray, 0.)).xyz; float t = -o.z / d.z; if (t < 0.) return vec3(0.);
      vec3 P = eye + ray * t; float down = foot - P.y; if (down < 0.) return vec3(0.);
      P.y = foot + down * 1.7 + sway.y * (.03 + down); P.x += sway.x * (.03 + down);
      vec2 q = (m * vec4(P, 1.)).xy; float far = clamp(down * 1.3, 0., 2.) - 1.2;
      if (card.z < .5) {
        vec2 e = abs(q - vec2(0., 0.)) - card.xy; float in_ = smoothstep(.02, -.05 - down * .06, max(e.x, e.y)) * exp(-down * .75);
        return in_ <= 0. ? vec3(0.) : in_ * .7 * look(shape, 1., clamp(q / card.xy * vec2(.5, -.5) + .5, 0.02, .98), 2. + far);
      }
      if (card.z < 1.5) {
        vec2 l = vec2(q.x * 62. + 98., 100. - q.y * 62.);
        float top = min(min((l.y - 40.) - (l.x - 30.) * .4615, 101. - l.y), (l.x - 30.) - (l.y - 40.) * .333);
        float low = min(min(l.y - (108. - (l.x - 60.) * .04), (160. - (l.x - 50.) * .509) - l.y), (l.x - 60.) + (l.y - 108.) * .192);
        vec3 c = .5 * smoothstep(-5., 4., top) * look(shape, 1., vec2(.52 + (l.x - 86.) / 112., .4 + (l.y - 82.) / 63.), 3. + far);
        return c + .42 * smoothstep(-5., 4., low) * look(shape, 2., vec2(.35 + (l.x - 80.) / 102., .66 + (l.y - 124.) / 60.), 3. + far);
      }
      vec2 e = abs(q) - card.xy; return (look(shape, 1., clamp(q / card.xy * .5 + .5, 0., 1.), 4.) + .15) * smoothstep(.2, -.3, max(e.x, e.y)) * .7;
    }
    vec3 stir(vec2 p) {
      vec3 g = ring(ring0, p) + ring(ring1, p) + ring(ring2, p) + ring(ring3, p);
      return g;
    }
`;
  // The surface itself: a wet mirror. Close to a picture its reflection is nearly whole; further off, ripples pull it apart and spread it.
  const WATER_V = HEAD + `
    out vec2 p;
    void main() { p = vec2(float(gl_VertexID & 1) * 44. - 22., eye.z - .2 - float(gl_VertexID >> 1) * 26.); gl_Position = view * vec4(p.x, -.035, p.y, 1.); }`;
  const WATER_F = HEAD + NOISE + LOOK + POOL + SURFACE + `
    in vec2 p; out vec4 color;
    void main() {
      vec2 w = p + drift * vec2(1., -1.); float e = .05, away = eye.z - p.y;
      vec3 g = stir(p); float h = swell(w, time), f = swell(w * 3.7 + 9., time * 1.4);
      vec2 broad = vec2(swell(w + vec2(e, 0.), time) - h, swell(w + vec2(0., e), time) - h) / e;
      vec2 fine = vec2(swell(w * 3.7 + 9. + vec2(e, 0.), time * 1.4) - f, swell(w * 3.7 + 9. + vec2(0., e), time * 1.4) - f) / e;
      vec3 at = vec3(p.x, -.035, p.y), ray = normalize(at - eye), c = vec3(0.);
      vec2 tilt = broad * .011 + fine * .0045 - g.xy * .22;
      float noise = hash(gl_FragCoord.xy);
      const int TAPS = ${small ? 3 : 6};
      for (int i = 0; i < TAPS; i++) { // rough water smears a reflection towards you far more than sideways
        float k = (float(i) + noise) / float(TAPS) - .5;
        vec2 sway = vec2(tilt.x * 9. + k * .03 * sin(float(i) * 2.4), tilt.y * 14. + k * .13);
        if (power.x > .003) c += power.x * mirror(0., undoA, cardA, footA, ray, sway);
        if (power.y > .003) c += power.y * mirror(1., undoB, cardB, footB, ray, sway);
      }
      c *= 1. / float(TAPS);
      if (power.x > .003) c += power.x * pool(0., cardA, midA, at) * .24;
      if (power.y > .003) c += power.y * pool(1., cardB, midB, at) * .24;
      float graze = pow(1. - clamp(-ray.y, 0., 1.), 3.);
      c *= (.95 + .5 * graze) * (1. + h * .14 + f * .12); c += max(g.z, 0.) * (c * 1.6 + vec3(.02, .022, .028));
      c += floorLight * vec3(.010, .011, .016) * (1. + h * .5 + f * .4);
      vec2 s = gl_FragCoord.xy / size * 2. - 1., z = abs(s - calm.xy) / max(calm.zw, .001);
      c *= 1. - .7 * smoothstep(1.25, .55, max(z.x, z.y)) * step(.002, calm.z);
      color = vec4(c * smoothstep(20., 7., away) * smoothstep(0., .5, away) + (noise - .5) / 220., 0.);
    }`;

  // Dust on the surface, catching the light.
  const SEA_V = HEAD + NOISE + LOOK + POOL + SURFACE + `
    uniform vec4 reach; uniform vec2 grid; uniform float gap, fat; out vec4 tint; out float soft;
    void main() {
      float id = float(gl_VertexID), ix = mod(id, grid.x), iz = floor(id / grid.x);
      vec2 extent = grid * gap;
      vec2 home = vec2(ix + mod(iz, 2.) * .5, iz) * gap;
      vec2 p = mod(home - drift + vec2(extent.x * .5, 0.), extent) - vec2(extent.x * .5, 0.);
      p.y = eye.z + .15 - p.y;
      vec2 w = p + drift * vec2(1., -1.);
      float r = hash(floor(home / gap + .5)); p += (vec2(r, hash(floor(home / gap + 7.5))) - .5) * gap * .9;
      float away = eye.z + .15 - p.y, dim = smoothstep(reach.x, reach.y, away) * (1. - smoothstep(reach.z, reach.w, away)) * smoothstep(0., .5, away) * smoothstep(extent.x * .5, extent.x * .38, abs(p.x));
      // Most grains are off screen or belong to another size's distance: they stop here, before the costly part.
      vec4 near_ = view * vec4(p.x, 0., p.y, 1.);
      if (dim < .004 || near_.w < .1 || abs(near_.x) > near_.w * 1.15 || near_.y < -near_.w * 1.5) { gl_Position = vec4(2., 2., 2., 1.); gl_PointSize = 1.; tint = vec4(0.); soft = 0.; return; }
      float h = swell(w, time), e = .06;
      vec3 g = stir(p);
      vec3 n = normalize(vec3(-(swell(w + vec2(e, 0.), time) - h) / e * .06 + g.x * .5, 1., -(swell(w + vec2(0., e), time) - h) / e * .06 + g.y * .5));
      float crest = h + .5 * sin(w.y * .55 + w.x * .22 - time * .45);
      vec3 at = vec3(p.x, crest * .055 * smoothstep(.2, 2.4, eye.z - p.y) - .035 + g.z * .16, p.y);
      vec3 ray = normalize(at - eye);
      vec3 c = power.x * (mirror(0., undoA, cardA, footA, ray, n.xz * 1.5) * .9 + pool(0., cardA, midA, at) * .45)
             + power.y * (mirror(1., undoB, cardB, footB, ray, n.xz * 1.5) * .9 + pool(1., cardB, midB, at) * .45);
      c += floorLight * vec3(.026, .028, .038) * (.4 + r) * (1. + h * .8); c *= max(.35, 1. + crest * .3) + max(g.z, 0.) * 2.4; c += max(g.z, 0.) * vec3(.05, .055, .065);
      c *= .04 + .8 * pow(r, 10.);
      vec4 clip = view * vec4(at, 1.); gl_Position = clip;
      float px = gap * fat * focal / clip.w, blur = abs(1. - sharp / clip.w) * focal * min(.0032, gap * .035) / max(1., clip.w * .3);
      float shown = max(px + blur, 1.35);
      vec2 s = clip.xy / clip.w; vec2 z = abs(s - calm.xy) / max(calm.zw, .001);
      float quiet = 1. - .82 * smoothstep(1.25, .55, max(z.x, z.y)) * step(.002, calm.z);
      gl_PointSize = shown; soft = clamp(blur / shown, 0., .95);
      float energy = min(1., px * px / (shown * shown) * 1.6);
      tint = vec4(c * dim * quiet * energy, 1.);
    }`;
  // Specks in the air, so the space has depth. They only show in the film's light.
  const DUST_V = HEAD + NOISE + LOOK + POOL + `
    uniform vec2 drift, power; uniform vec4 cardA, cardB; uniform vec3 midA, midB; uniform float amount; out vec4 tint; out float soft;
    void main() {
      float id = float(gl_VertexID); vec3 r = vec3(hash(vec2(id, 1.3)), hash(vec2(id, 7.1)), hash(vec2(id, 4.7)));
      vec3 box = vec3(9., 3.6, 9.), p = r * box; p.xz -= drift * vec2(1., -1.) * .5; p += vec3(sin(time * .21 + id), sin(time * .17 + id * 2.), cos(time * .19 + id)) * .22; p.y += time * .02;
      p = mod(p, box) - vec3(4.5, 0., 0.); p.z = eye.z - .5 - p.z;
      vec3 c = power.x * pool(0., cardA, midA, vec3(p.x, midA.y + (p.y - midA.y) * .7, p.z)) + power.y * pool(1., cardB, midB, vec3(p.x, midB.y + (p.y - midB.y) * .7, p.z));
      vec4 clip = view * vec4(p, 1.); gl_Position = clip;
      float px = .011 * focal / clip.w, blur = abs(1. - sharp / clip.w) * focal * .011, shown = clamp(px + blur, 1.6, 60.);
      gl_PointSize = shown; soft = clamp(blur / shown, 0., .9);
      tint = vec4(c * amount * min(1., px * px / (shown * shown) * 5.) * (.5 + .5 * sin(time * (.4 + r.x) + id)) * smoothstep(.3, 1.2, clip.w) * 1.6, 1.);
    }`;
  // Fine dust the plane sheds as it glides: it leaves the tail in the film's own colours, hangs, sinks and goes out.
  const SHED_V = HEAD + NOISE + LOOK + `
    uniform mat4 pose_; uniform float amount, size_; out vec4 tint; out float soft;
    void main() {
      float id = float(gl_VertexID); vec3 r = vec3(hash(vec2(id, 2.3)), hash(vec2(id, 5.9)), hash(vec2(id, 8.1))), q = vec3(hash(vec2(id, 3.7)), hash(vec2(id, 6.3)), hash(vec2(id, 9.7))) - .5;
      float life = fract(r.x + time * (.16 + .12 * r.z)), age = life * 2.6; bool top = r.y > .45;
      vec2 from = top ? vec2(mix(-1.05, -.77, r.z), mix(.95, .02, r.z)) : vec2(mix(-.6, -.77, r.z), mix(-.1, -.95, r.z));
      vec3 p = (pose_ * vec4(from.x - age * (.35 + .5 * r.z), from.y + q.y * (.06 + age * .5), q.z * (.1 + age * .6), 1.)).xyz;
      p += vec3(sin(time * .9 + id), cos(time * .7 + id * 2.), sin(time * .6 + id * 3.)) * .05 * age; p.y = max(p.y - .07 * age * age * size_, .015);
      vec4 clip = view * vec4(p, 1.); gl_Position = clip;
      vec3 c = look(0., top ? 1. : 2., top ? vec2(.1 + .3 * r.z, .15 + .6 * r.z) : vec2(.15 + .2 * r.z, .3 + .6 * r.z), 4.); float l = dot(c, vec3(.3, .59, .11)); c = max(mix(vec3(l), c, 1.5), 0.) + .07;
      float px = (.004 + .009 * pow(r.y * 9. - floor(r.y * 9.), 5.)) * focal / clip.w, shown = clamp(px, 1.6, 14.); soft = .5;
      tint = vec4(c * amount * min(1., px * px / (shown * shown) * 1.6) * smoothstep(0., .06, life) * pow(1. - life, 1.4) * (.6 + .4 * sin(time * (1. + r.z * 3.) + id)) * 1.8, 1.);
    }`;
  // When a picture is still it is the real, sharp picture. Only the squares whose dots are flying (or turning
  // over to the next picture) are missing from it. The dots work out the same squares, so none is drawn twice.
  const TILES = `
    float tile(vec2 uv, float wide_) { vec2 c = floor(uv * vec2(wide_, wide_ * tall_)); vec3 q = fract(vec3(c.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    float gone(vec2 uv, float y, float r) { float o = side > 0. ? 1. - uv.x : uv.x; if (fall > .5) o = 1. - clamp(y / 2.8, 0., 1.) * .8; return clamp(morph * 1.75 - mix(o, r, .3) * .75, 0., 1.); }
    // Under the pointer the picture comes loose. How far each square has risen, 0 to 1.
    uniform vec4 touch;
    float risen(vec2 spot, vec2 size_, float r) { vec2 d = (spot - touch.xy) * vec2(size_.x / size_.y, 1.); return clamp(exp(-dot(d, d) / .045) * touch.z * 1.5 - .12 - r * .55, 0., 1.); }
    float over(vec2 uv, float r, float t) { return clamp((t * 1.2 - (uv.x * .4 + uv.y * .6) * .88 - r * .1) / .22, 0., 1.); }`;
  // The plane's wings (and the pause sign's bars) are real pictures too. Only the tail frays into dots.
  const WINGED = `
    float cell(vec2 p) { vec3 q = fract(vec3(floor(p * 120.).xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    float frayed(vec2 p) { float l = max(0., .29 - (p.x * 62. + 68.) / 130.) / .29; return step(cell(p + 9.), pow(l, 1.3) * 1.05); }
    vec2 spot(vec2 p) { return vec2(p.x + 1.1, 1. - p.y) / vec2(2.2, 2.); }`;
  const BODY_V = HEAD + NOISE + LOOK + `
    uniform float morph, side, fall; uniform vec2 tiles; uniform vec4 frames; uniform vec2 winged, solid; float tall_;` + TILES + WINGED + `
    layout(location = 0) in vec4 a0; layout(location = 1) in vec4 a1; layout(location = 2) in vec4 b0; layout(location = 3) in vec4 b1; layout(location = 4) in vec4 rnd;
    uniform mat4 poseA, poseB; uniform vec2 scale, show, kick; uniform vec4 lods, calm; uniform vec3 style, mid; uniform float tidy; bool rest; uniform float pulse, rush, gather, wild; uniform vec3 whirl;
    out vec4 tint; out float soft;
    void place(float shape, vec4 q, vec4 k, mat4 m, float s, out vec3 at, out vec3 c, out float d) {
      vec3 p = q.xyz; float shine = min(q.w, 1.), flat_ = 1.;
      if (k.z > 2.5) {                          // the plane's trail
        float t = fract(k.x - 0. + time * (.035 + rnd.x * .05)); t = pow(t, 1.35);
        p.x -= t * 6.5 * (1. + rush * .5); p.y += (rnd.y - .5) * t * .5 + sin(t * 9. - time * 1.4 + k.y * 6.) * .05 * t; p.z += (k.y - .5) * t * 1.6 + (rnd.z - .5) * t * .3;
        shine *= pow(1. - t, 1.5) * smoothstep(0., .03, t) * (.55 + .45 * rnd.w);
        c = look(shape, k.y > .52 ? 2. : 1., k.y > .52 ? vec2(.3, k.y * 1.5 - .4) : vec2(.06, .15 + k.y * 1.5), 3.) * 1.2 + .05;
      } else {
        float loose = max(q.w - 1., 0.);
        if (loose > 0.) { float t = fract(time * (.05 + rnd.x * .06) + rnd.y), f = loose * (.1 + t); p.x -= f * 1.1; p.y += (rnd.z - .42) * f * .5; p.z += (rnd.w - .5) * f * .8; shine *= mix(1., (1. - t) * smoothstep(0., .12, t), min(loose * 1.7, 1.)); }
        if (k.z > .5 && (shape < .5 ? board.x : board.y) > .5) { // a picture dot turns over to its place in the next picture, in a wave
          vec2 f = shape < .5 ? frames.xy : frames.zw; tall_ = f.y / f.x; float w = over(k.xy, tile(p.xy / f * vec2(.5, -.5) + .5, shape < .5 ? tiles.x : tiles.y), shape < .5 ? turn.x : turn.y); rest = w <= 0. || w >= 1.;
          c = page(shape, step(.5, w), k.xy, shape < .5 ? lods.x : lods.z) * 1.5; float lift = sin(3.14159 * w); p.z += lift * .2; c *= 1. + lift * .9; flat_ = 1. - lift * .6;
        } else c = k.z < .5 ? vec3(1.) : look(shape, k.z, k.xy, shape < .5 ? (k.z < 1.5 ? lods.x : lods.y) : (k.z < 1.5 ? lods.z : lods.w));
        if (k.z < .5) shine = pow(shine, 1.2);
      }
      at = (m * vec4(p, 1.)).xyz; c *= shine; d = (k.w >= 1. ? ${.0125 * Math.sqrt(30000 / BODY)} : k.w) * s * flat_;
    }
    void main() {
      vec3 pa, pb, ca, cb; float da, db;
      rest = true; place(0., a0, a1, poseA, scale.x, pa, ca, da); bool restA = rest; rest = true; place(1., b0, b1, poseB, scale.y, pb, cb, db); bool restB = rest;
      float order = float(gl_VertexID) / ${BODY}.; order = side > 0. ? 1. - order : order;
      if (style.y > .5) order = 1. - clamp(pa.y / 2.8, 0., 1.) * .8;  // falling: the lowest go first
      float late = mix(order, rnd.x, .3);
      float m = clamp((morph * 1.75 - late * .75), 0., 1.); m = m * m * m * (m * (m * 6. - 15.) + 10.); if (tidy > .5) m = morph;
      // A dot at rest in a sharp picture is not drawn: the picture is there.
      bool hide = false; float loose = cell(m <= 0. ? a0.xy : b0.xy), up = 0.; vec2 f = m <= 0. ? frames.xy : frames.zw;
      if (f.x > 0. && (m <= 0. || m >= 1.)) {
        tall_ = f.y / f.x; vec3 l = m <= 0. ? a0.xyz : b0.xyz; vec2 u = l.xy / f * vec2(.5, -.5) + .5; float k = gone(u, m <= 0. ? pa.y : pb.y, tile(u, m <= 0. ? tiles.x : tiles.y)); loose = tile(u + 3.7, m <= 0. ? tiles.x : tiles.y);
        hide = (m <= 0. ? k <= .001 && (a1.z < .5 || restA) : k >= .999 && (b1.z < .5 || restB));
      }
      float dimmer = 1.;
      if (tidy > .5) { if (a1.z < 2.5) { if (a0.w > 1.) dimmer = (1. - m) * (1. - m); else hide = m > .5 || frayed(a0.xy) < .5; } }
      else if (m <= 0. && winged.x > .5 && a1.z < 2.5) hide = a0.w <= 1. && gone(spot(a0.xy), pa.y, cell(a0.xy)) <= .001 && (winged.x > 1.5 || frayed(a0.xy) < .5);
      else if (m >= 1. && winged.y > .5 && b1.z < 2.5) hide = b0.w <= 1. && gone(spot(b0.xy), pb.y, cell(b0.xy)) >= .999 && (winged.y > 1.5 || frayed(b0.xy) < .5);
      else if (m <= 0. && solid.x > .5) hide = gone(spot(a0.xy), pa.y, loose = cell(a0.xy + a0.z * 1.7)) <= .001;
      else if (m >= 1. && solid.y > .5) hide = gone(spot(b0.xy), pb.y, loose = cell(b0.xy + b0.z * 1.7)) >= .999;
      if (hide && tidy < .5 && touch.z > .01) { // risen: the square's dot shows, and drifts off round the pointer
        bool board_ = f.x > 0.; vec4 at = view * vec4(m <= 0. ? pa : pb, 1.); vec2 ndc = at.xy / at.w;
        if (m <= 0. ? a1.z > .5 : b1.z > .5) up = risen(ndc, size, loose);
        hide = up <= 0.;
      }
      float open = tidy > .5 ? 0. : 4. * m * (1. - m);
      vec3 p = mix(pa, pb, m);
      if (style.x > .01) { // round in a whirl: whole turns, so both ends stay put
        vec2 c0 = mid.xz, q = p.xz - c0; float a = 6.28318 * m * style.x, ca_ = cos(a), sa_ = sin(a); q = mat2(ca_, sa_, -sa_, ca_) * q * (1. + open * .35); p.xz = c0 + q; p.y += open * (rnd.y - .35) * .9;
      }
      if (style.y > .01) { p.y = mix(p.y, .02 + rnd.w * .05, pow(open, .7)); p.xz += (rnd.xz - .5) * vec2(3.4, 2.) * open * open; }  // down into the water and up again
      p.z += style.z * open * (.25 + rnd.w * .9); p.xy += (rnd.xy - .5) * style.z * open * vec2(.9, .5);  // out past the viewer
      if (pulse > 0.) { float d = length(pa.xy - vec2(0., 1.36)) - pulse, k = exp(-d * d * 5.) * (1. - m); p.z += k * .34; ca *= 1. + k * .7; }
      vec3 n = vec3(sin(p.y * 2.1 + time * .9 + rnd.x * 1.5) + cos(p.z * 1.7 - time * .6), sin(p.x * 1.8 - time * 1.1 + rnd.y) + cos(p.z * 2.3 + time * .7), sin(p.x * 1.5 + time * .8) + cos(p.y * 2.2 - time + rnd.z));
      p += (n * vec3(.24, .16, .42) + vec3(kick, 0.) * (.6 + .6 * rnd.w) + (rnd.xyz - .5) * .35) * open * (1. - style.y * .8);
      p.y = mix(p.y, abs(p.y - .03) + .03, step(.001, open));
      float come = 1. - ease_(gather, rnd.y);
      p += (normalize(rnd.zxy - .5) * vec3(3.4, 2., 3.) * (.3 + rnd.x) + vec3(-1.5, 0., 0.)) * come;
      vec3 c = mix(ca * show.x, cb * show.y, m); float d = mix(da, db, m) * (1. + .35 * open);
      c = mix(c, c * (.8 - .42 * min(style.x, 1.) - .5 * style.y) + .015, open) * (1. - come) * smoothstep(-.03, .02, p.y);
      if (style.z > .01) { float l = dot(c, vec3(.3, .59, .11)); c = max(mix(vec3(l), c, 1. + .55 * open), 0.) * (1. - .62 * open); d *= 1. - .3 * open; } // so many dots crowding into a small sign would add up to white
      if (up > 0.) { p.z += up * (.2 + .5 * rnd.w); p.xy += n.xy * .05 * up; c *= 1. + up * .5; d *= 1. + up * .5; }
      vec4 clip = view * vec4(p, 1.);
      vec2 s = clip.xy / clip.w, aim = (s - touch.xy) * vec2(size.x / size.y, 1.); float near = length(aim) / .2;
      clip.xy += normalize(aim + .0001) * vec2(size.y / size.x, 1.) * .06 * exp(-near * near) * touch.z * clip.w * (up > 0. ? up * 1.5 : 1.); if (up > 0.) clip.xy += vec2(-aim.y * size.y / size.x, aim.x) * .35 * up * clip.w;
      vec2 z = abs(s - calm.xy) / max(calm.zw, .001); c *= 1. - .85 * open * smoothstep(1.2, .7, max(z.x, z.y)) * step(.002, calm.z);  // keep off the words
      gl_Position = clip;
      float px = d * focal / clip.w, blur = abs(1. - sharp / clip.w) * focal * .0065 * step(.25, abs(clip.w - sharp)) * smoothstep(.25, 1.2, abs(clip.w - sharp));
      float shown = max(px + blur, 1.5);
      gl_PointSize = min(shown, 90.); soft = clamp(blur / shown, 0., .95);
      float energy = min(1., (px * px) / (shown * shown) * 1.25) * smoothstep(.12, .5, clip.w);
      tint = vec4(c, mix(show.x, show.y, m) * come) * energy * dimmer;
      if (hide || max(max(tint.r, tint.g), tint.b) < .004) gl_Position = vec4(2., 2., 2., 1.);
    }`.replace('void place', 'float ease_(float g, float r) { float x = clamp(g * 1.6 - r * .6, 0., 1.); return 1. - pow(1. - x, 3.); }\n    void place');
  const DOT_F = `#version 300 es
    precision mediump float; in vec4 tint; in float soft; out vec4 color; uniform float add;
    void main() { float d = length(gl_PointCoord - .5) * 2.; float a = smoothstep(1., mix(.72, .3, soft), d); color = vec4(tint.rgb * a, a * tint.a * add); }`;

  const WING_V = HEAD + `
    layout(location = 0) in vec3 at; layout(location = 1) in vec2 uv0; layout(location = 2) in vec2 bar; layout(location = 3) in vec2 uv1;
    uniform mat4 pose_; uniform float fold; out vec2 a, b, home, sign_; out vec3 world;
    void main() { a = uv0; b = uv1; home = at.xy; sign_ = bar; vec4 p = pose_ * vec4(mix(at, vec3(bar, 0.), fold), 1.); world = p.xyz; vec4 clip = view * p;
      gl_Position = clip; }`;
  const WING_F = `#version 300 es
    precision highp float; in vec2 a, b, home, sign_; in vec3 world; out vec4 color; uniform sampler2D pic; uniform vec2 size; uniform float fold, whole, deep, second, light, morph, side, fall, tall_;
    ${TILES}${WINGED}
    void main() {
      vec2 p = fold > .5 ? sign_ : home;
      if (whole < .5) { float m = gone(spot(p), world.y, cell(p)); if (second > .5 ? m < .999 : m > .001) discard; }
      if (fold < .5 && frayed(home) > .5) discard;
      vec3 c = mix(texture(pic, a, -.5).rgb, texture(pic, b, -.5).rgb, fold); c = pow(c, vec3(deep)); float l = dot(c, vec3(.3, .59, .11));
      if (whole < .5 && touch.z > .01 && risen(gl_FragCoord.xy / size * 2. - 1., size, cell(fold > .5 ? sign_ : home)) > 0.) c *= .16, l *= .16;
      color = vec4(clamp(mix(vec3(l), c, 1.1), 0., 1.) * light, 1.) * smoothstep(-.02, .05, world.y);
    }`;
  // The chat, the parcel and the home server at rest: flat faces drawn sharp. `art` says how much white light (red),
  // film (green) and solid (blue) there is at each point.
  const FACE_V = HEAD + `
    layout(location = 0) in vec3 at; layout(location = 1) in vec2 uv0; layout(location = 2) in vec2 uv1; uniform mat4 pose_; uniform float back; out vec2 a, b; out vec3 home, world;
    void main() { a = uv0; b = uv1; home = at; vec4 p = pose_ * vec4(at.xy, at.z - back, 1.); world = p.xyz; gl_Position = view * p; }`;
  const FACE_F = `#version 300 es
    precision highp float; in vec2 a, b; in vec3 home, world; out vec4 color; uniform sampler2D pic, art; uniform vec2 size; uniform float back, light, second, morph, side, fall, tall_;
    ${TILES}${WINGED}
    void main() {
      vec3 k = texture(art, a, -.6).rgb; if (k.b < .004) discard;
      float r = cell(home.xy + home.z * 1.7), m = gone(spot(home.xy), world.y, r); if (second > .5 ? m < .999 : m > .001) discard;
      vec3 c = texture(pic, b, -.5).rgb; float l = dot(c, vec3(.3, .59, .11)); c = clamp(mix(vec3(l), c, 1.15), 0., 1.);
      if (touch.z > .01 && k.g > .1 && risen(gl_FragCoord.xy / size * 2. - 1., size, r) > 0.) c *= .16;
      c = back > 0. ? vec3(.17, .175, .19) * k.b * (1. - back * 3.) : c * k.g + vec3(.93, .94, .96) * k.r + vec3(.022, .023, .028) * k.b;
      float w = smoothstep(-.02, .05, world.y) * light; color = vec4(c * w, k.b * w);
    }`;
  // The film scene: the picture's edges break up into fine grains that drift away from it.
  const CRUMB_V = HEAD + NOISE + LOOK + `
    uniform mat4 poseA; uniform vec4 glass; uniform float amount, sink, shape, band; out vec4 tint; out float soft;
    void main() {
      float id = float(gl_VertexID); vec4 r = vec4(hash(vec2(id, 2.3)), hash(vec2(id, 9.1)), hash(vec2(id, 5.7)), hash(vec2(id, 13.9))); float up = mod(id, 2.) * 2. - 1.;
      float t = fract(time * (.045 + .07 * r.z) + r.w), go = pow(t, 1.25) * (.05 + .5 * r.y * r.y * r.y);
      vec3 q = vec3((r.x * 2. - 1.) * glass.x, up * (glass.y - .85 * band * hash(vec2(id, 21.)) * hash(vec2(id, 3.3))), .004);
      vec2 uv = q.xy / glass.xz * vec2(.5, -.5) + .5;
      float bend = sin(q.x * 5. + time * .35 + up) + .6 * sin(q.x * 11. - time * .5 + r.y * 2.);
      q += vec3(bend * .07 * t + .05 * t + (r.z - .5) * .05 * t, up * go * (1. + .25 * bend), (r.w - .4) * t * .3);
      vec3 c = look(0., 1., uv, 2.5); vec4 clip = view * (poseA * vec4(q, 1.)); gl_Position = clip;
      float wide_ = .0036;
      if (sink > .001) { // a phone's foot: its grains come loose, sink and spread out over the water
        q = vec3((r.x * 2. - 1.) * glass.x, 0., .004); float h0 = sink * (.05 + 1.05 * r.y); q.y = (h0 - poseA[3][1]) / poseA[1][1]; uv = q.xy / glass.xz * vec2(.5, -.5) + .5;
        c = max(look(shape, 1., uv, 3.), vec3(.2, .21, .25)); vec3 w = (poseA * vec4(q, 1.)).xyz; float fall = min(1., t * 1.5), out_ = t * t;
        w.y = mix(h0, .015 + .03 * r.z, fall * fall) + sin(t * 9. + r.w * 6.) * .012; w.xz += vec2((r.x - .5) * 1.5 + bend * .1, (r.z - .25) * 1.1) * out_;
        clip = view * vec4(w, 1.); gl_Position = clip; wide_ = .0042;
      }
      float px = mix(wide_, .0014, t) * (.6 + .8 * r.y) * focal / clip.w * poseA[1][1], shown = max(px, 1.25); gl_PointSize = shown; soft = .4;
      tint = vec4(c * amount * min(1., px * px / (shown * shown)) * smoothstep(0., .05, t) * pow(1. - t, 1.4), 0.);
      if (amount < .003) gl_Position = vec4(2., 2., 2., 1.);
    }`;
  // Devices: a rounded slab with the picture on its front.
  const SLAB_V = HEAD + `
    layout(location = 0) in vec3 at; layout(location = 1) in vec2 normal; uniform mat4 pose_; out vec2 q; out vec3 n; out vec3 world;
    void main() { q = at.xy; vec4 p = pose_ * vec4(at, 1.); world = p.xyz; n = mat3(pose_) * vec3(normal, 0.); gl_Position = view * p; }`;
  const SLAB_F = `#version 300 es
    precision highp float; in vec2 q; in vec3 n, world; out vec4 color;
    uniform vec4 body, glass, cropP, cropQ; uniform sampler2D picP, picQ; uniform float edge, second, swap, light, morph, side, fall, tiles, tall_, crumb, lip, band, sink, time; uniform vec2 size;
    ${TILES}
    vec3 grade0(vec3 c) { float l = dot(c, vec3(.3, .59, .11)); return clamp(mix(vec3(l), c, 1.08) * 1.04, 0., 1.); }
    void main() {
      vec2 at = q / body.xy * vec2(.5, -.5) + .5; float r = tile(at, tiles), m = gone(at, world.y, r);
      float worn = 1.; float here = second > .5 ? step(.999, m) : step(m, .001), under = smoothstep(-.02, .05, world.y);
      if (here < .5) discard;
      if (crumb > .001 || sink > .001 && world.y < sink * 1.6) { // the film's edges, or a phone's foot, come apart
        vec2 c = floor(q * 520.); vec3 z = fract(vec3(c.xyx) * .1031); z += dot(z, z.yzx + 33.33); float h = fract((z.x + z.y) * z.z);
        float wave = sin(q.x * 7. + time * .4) * .16 + sin(q.x * 17. - time * .6) * .09 + sin(q.x * 41. + time * .3) * .05;
        float in_ = mix(1.4, (lip - abs(q.y)) / band + wave, crumb); if (sink > .001) in_ = min(in_, (world.y - .02) / sink + wave * .7); worn = smoothstep(h * .8 - .1, h * .8 + .3, in_) * smoothstep(-.05, .75, in_); if (worn <= .002) discard;
      }
      if (edge > .5) {
        vec3 m_ = normalize(n); float k = .16 + .55 * pow(max(dot(m_, normalize(vec3(-.5, .8, .5))), 0.), 2.) + .4 * pow(max(dot(m_, normalize(vec3(.8, .1, .6))), 0.), 3.);
        color = vec4(vec3(.78, .8, .86) * k * under, under) * worn * (1. - crumb); return;
      }
      float br = body.z * (1. - crumb), gr = glass.z * (1. - crumb); vec2 e = abs(q) - body.xy + br, g = abs(q) - glass.xy + gr; // square corners once it fills the window
      float d = length(max(e, 0.)) + min(max(e.x, e.y), 0.) - br, s = length(max(g, 0.)) + min(max(g.x, g.y), 0.) - gr, w = fwidth(d), v = fwidth(s);
      vec2 uv = q / glass.xy * vec2(.5, -.5) + .5; float o = over(uv, r, swap);
      vec3 pic = o <= 0. ? texture(picP, uv * cropP.zw + cropP.xy, -.6).rgb : texture(picQ, uv * cropQ.zw + cropQ.xy, -.6).rgb;
      if (body.w > .5) pic = pow(pic, vec3(1.12)); // the opening: as deep as on the wings it turns into
      if (o > 0. && o < 1.) pic = mix(texture(picP, uv * cropP.zw + cropP.xy).rgb, pic, smoothstep(.3, .7, o)) * (1. - .75 * sin(3.14159 * o)); // its dot is up and turning
      if (touch.z > .01 && risen(gl_FragCoord.xy / size * 2. - 1., size, tile(at + 3.7, tiles)) > 0.) pic *= .16; // its dot is up in the air
      vec3 rim = vec3(.55, .57, .62) * (.35 + .65 * smoothstep(-1., 1., q.y / body.y - q.x / body.x * .6));
      vec3 c = mix(vec3(.004), grade0(pic) * light, smoothstep(v, -v, s)); if (body.w < .5) c = mix(c, rim, clamp(smoothstep(w, -w, d) - smoothstep(w, -w, d + .013), 0., 1.));
      float a = smoothstep(w, -w, d) * under * worn; color = vec4(c * a, a);
    }`;
  const QUAD_V = `#version 300 es
    out vec2 uv; void main() { uv = vec2(gl_VertexID % 2, gl_VertexID / 2) * 2.; gl_Position = vec4(uv * 2. - 1., 0., 1.); }`;
  const BLUR_F = `#version 300 es
    precision highp float; in vec2 uv; out vec4 color; uniform sampler2D src; uniform vec2 step_; uniform float knee;
    void main() { vec2 s = step_; vec3 c = texture(src, uv).rgb * 4.; c += texture(src, uv + s).rgb + texture(src, uv - s).rgb + texture(src, uv + vec2(s.x, -s.y)).rgb + texture(src, uv + vec2(-s.x, s.y)).rgb;
      c += (texture(src, uv + vec2(s.x * 2., 0.)).rgb + texture(src, uv - vec2(s.x * 2., 0.)).rgb + texture(src, uv + vec2(0., s.y * 2.)).rgb + texture(src, uv - vec2(0., s.y * 2.)).rgb); c /= 12.;
      color = vec4(max(c - knee, 0.), 1.); }`;
  const LAST_F = `#version 300 es
    precision highp float; in vec2 uv; out vec4 color; uniform sampler2D src, b1, b2, b3; uniform float bloom, time; uniform vec4 shade; uniform vec3 beam;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec4 here = texture(src, uv); vec3 c = here.rgb, g = texture(b1, uv).rgb * .55 + texture(b2, uv).rgb * .8 + texture(b3, uv).rgb * 1.1;
      if (beam.z > .001) { // light fanning out from the shape
        vec2 s = (beam.xy - uv) * ${small ? '.085' : '.05'}, q = uv + s * hash(uv * 913.); vec3 sum = vec3(0.); float k = 1.;
        for (int i = 0; i < ${small ? 9 : 16}; i++) { sum += max(texture(b1, q).rgb - .1, 0.) * k; q += s; k *= ${small ? '.86' : '.92'}; }
        g += sum * beam.z;
      }
      g *= 1. - .8 * here.a; // alpha marks the pictures: light spills round them, not over them, or it would wash them out
      c = 1. - (1. - c) * (1. - clamp(g * bloom, 0., .9));
      c *= 1. - shade.x * smoothstep(shade.y, 1., uv.y) - shade.z * smoothstep(shade.w, 0., uv.y);
      color = vec4(c + (hash(uv * 731. + fract(time)) - .5) / 200., 1.);
    }`;

  const program = (v, f) => {
    const p = gl.createProgram();
    [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]].forEach(([type, src]) => {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    });
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const at = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const { name } = gl.getActiveUniform(p, i); at[name] = gl.getUniformLocation(p, name); }
    return { p, at };
  };
  let water, sea, shed, dust, body, slab, wing, face, crumb, blur, last;
  try { water = program(WATER_V, WATER_F); sea = program(SEA_V, DOT_F); dust = program(DUST_V, DOT_F); shed = program(SHED_V, DOT_F); body = program(BODY_V, DOT_F); slab = program(SLAB_V, SLAB_F); wing = program(WING_V, WING_F); face = program(FACE_V, FACE_F); crumb = program(CRUMB_V, DOT_F); blur = program(QUAD_V, BLUR_F); last = program(QUAD_V, LAST_F); } catch (e) { console.error(e); return stop(); }
  const set = (prog, values) => { gl.useProgram(prog.p); for (const k in values) { const u = prog.at[k], v = values[k]; if (u === undefined) continue; if (typeof v === 'number') gl.uniform1f(u, v); else if (v.length === 16) gl.uniformMatrix4fv(u, false, v); else gl[`uniform${v.length}fv`](u, v); } };
  const units = (prog, names) => { gl.useProgram(prog.p); names.forEach((n, i) => { if (prog.at[n] !== undefined) gl.uniform1i(prog.at[n], i); }); };
  units(water, ['pic0', 'pic1', 'pic2', 'pic3']); units(sea, ['pic0', 'pic1', 'pic2', 'pic3']); units(dust, ['pic0', 'pic1', 'pic2', 'pic3']); units(shed, ['pic0', 'pic1', 'pic2', 'pic3']); units(body, ['pic0', 'pic1', 'pic2', 'pic3']); units(slab, ['picP', 'picQ']); units(wing, ['pic']); units(face, ['pic', 'art']); units(crumb, ['pic0', 'pic1', 'pic2', 'pic3']); units(blur, ['src']); units(last, ['src', 'b1', 'b2', 'b3']);

  // ---------------------------------------------------------------- pictures and films
  const pics = {};
  const texture = () => {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
    return t;
  };
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  const upload = (pic, src) => {
    gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, pic.t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, src);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.generateMipmap(gl.TEXTURE_2D);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    pic.ready = true; pic.w = src.videoWidth || src.width; pic.h = src.videoHeight || src.height;
  };
  const none = { t: texture() };
  const image = (name) => pics[name] ||= (() => {
    const pic = { t: texture() }, img = new Image();
    img.src = `a/${name}.webp`;
    pic.wait = img.decode().then(() => upload(pic, img)).catch(() => {});
    return pic;
  })();
  const films = {};
  const film = (name) => films[name] ||= (() => {
    const v = document.createElement('video'), pic = { t: texture(), v };
    Object.assign(v, { muted: true, loop: true, playsInline: true, preload: 'auto', src: `a/${name}${small && name === 'friends' ? '-small' : ''}.mp4` });
    v.setAttribute('muted', ''); v.setAttribute('playsinline', '');
    let fresh = false;
    if (v.requestVideoFrameCallback) { const next = () => { fresh = true; v.requestVideoFrameCallback(next); }; v.requestVideoFrameCallback(next); }
    v.addEventListener('loadeddata', () => { fresh = true; });
    pic.play = (on, again) => {
      if (on && again && v.paused) v.currentTime = 0;
      if (on === v.paused) { if (on) v.play().catch(() => {}); else v.pause(); }
      if (v.readyState >= 2 && (fresh || !v.requestVideoFrameCallback && on)) { upload(pic, v); fresh = false; }
    };
    pic.v.load();
    return pic;
  })();

  // ---------------------------------------------------------------- dots
  const shapes = {};
  const keep = (name, dots) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, dots, gl.STATIC_DRAW); return shapes[name] = b; };
  const shape = (name) => shapes[name] || keep(name, window.glideShape(name, BODY));  // needed this instant
  let worker = null; const asked = {};
  try { worker = new Worker('shapes.js'); worker.onerror = () => { worker = null; Object.values(asked).forEach((a) => a.done()); }; worker.onmessage = ({ data: [name, dots] }) => { if (!shapes[name]) keep(name, dots); asked[name].done(); }; } catch (e) { /* built when needed instead */ }
  const want = (name) => {
    if (shapes[name] || !worker) return Promise.resolve();
    if (!asked[name]) { const a = asked[name] = {}; a.wait = new Promise((done) => { a.done = done; }); worker.postMessage([name, BODY]); }
    return asked[name].wait;
  };
  const random = gl.createBuffer(); { const r = new Float32Array(BODY * 4); let s = 11; for (let i = 0; i < r.length; i++) { s = (s * 16807) % 2147483647; r[i] = s / 2147483647; } gl.bindBuffer(gl.ARRAY_BUFFER, random); gl.bufferData(gl.ARRAY_BUFFER, r, gl.STATIC_DRAW); }
  // The two wings as fine meshes, each point knowing its place in the plane and in the pause sign.
  const wings = [[[30, 40], [160, 100], [50, 100], .42, 0, -.1, (x, y) => [.52 + (x - 86) / 112, .4 + (y - 82) / 63]],
    [[60, 108], [160, 104], [50, 160], -.1, 0, .42, (x, y) => [.35 + (x - 80) / 102, .66 + (y - 124) / 60]]].map(([a, b, c, za, zb, zc, uv], second) => {
    const T = 30, J = 40, v = [], point = (i, k) => {
      const q = i / T, u = k / J, w = [(1 - q) * (1 - u), (1 - q) * u, q], x = w[0] * a[0] + w[1] * b[0] + w[2] * c[0], y = w[0] * a[1] + w[1] * b[1] + w[2] * c[1];
      v.push((x - 98) / 62, (100 - y) / 62, w[0] * za + w[1] * zb + w[2] * zc, ...uv(x, y), ...window.glideBar(second === 1, u, q));
    };
    for (let i = 0; i < T; i++) for (let k = 0; k < J; k++) [[i, k], [i + 1, k], [i, k + 1], [i, k + 1], [i + 1, k], [i + 1, k + 1]].forEach((p) => point(...p));
    const buffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    return { b: buffer, n: v.length / 9, mid: [((a[0] + b[0] + c[0]) / 3 - 98) / 62, (100 - (a[1] + b[1] + c[1]) / 3) / 62, (za + zb + zc) / 3] };
  });
  // Faces of the chat, the parcel and the server: their drawing, their corners, and where the film falls on them.
  const solids = {};
  const facesOf = (name) => solids[name] ||= (() => {
    const white = (l) => `rgb(${l * 255 | 0} 0 255)`, film = (l) => `rgb(0 ${l * 255 | 0} 255)`, dark = 'rgb(0 0 255)';
    // `o` is a corner, `r` the way across and `d` the way down; `uv` gives the film's place for a point across and down.
    const make = (o, r, d, px, uv, art, layers = 0) => {
      const c = document.createElement('canvas'), k = small ? .7 : 1, w = Math.round(Math.hypot(...r) * px * k), h = Math.round(Math.hypot(...d) * px * k); c.width = w; c.height = h;
      const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.scale(px * k, px * k); art(g, Math.hypot(...r), Math.hypot(...d));
      const pic = { t: texture() }; upload(pic, c);
      const v = [[0, 0], [0, 1], [1, 0], [1, 1]].flatMap(([x, y]) => [...o.map((q, i) => q + r[i] * x + d[i] * y), x, y, ...uv(x, y)]), b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW); return { b, pic, layers };
    };
    const card = (g, x, y, w, h, r, f) => { g.fillStyle = f; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
    const shape = (g, f, ...p) => { g.fillStyle = f; g.beginPath(); p.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, y)); g.closePath(); g.fill(); };
    if (name === 'chat') return [
      make([-1.2, 1, .002], [2.2, 0, 0], [0, -1.7, 0], small ? 420 : 640, (x, y) => [.5 + ((x * 2.2 - 1.1) / 2) * .865, (y * 1.7 - .08) / 1.3], (g) => {
        const X = (x) => x + 1.2, Y = (y) => 1 - y;
        shape(g, white(.9), [X(-1.13), Y(-.1)], [X(-1.13), Y(-.66)], [X(-.66), Y(-.39)]); card(g, X(-1.13), Y(.95), 2.06, 1.36, .19, white(.9)); card(g, X(-1.1), Y(.92), 2, 1.3, .16, film(1));
        g.fillStyle = white(1); g.beginPath(); g.arc(X(-.1), Y(.27), .247, 0, 7); g.fill(); g.fillStyle = film(.28); g.beginPath(); g.arc(X(-.1), Y(.27), .215, 0, 7); g.fill();
        shape(g, white(1), [X(-.178), Y(.395)], [X(-.178), Y(.145)], [X(.03), Y(.27)]); }, 8),
      make([-.18, -.5, .14], [1.4, 0, 0], [0, -.62, 0], small ? 420 : 640, () => [0, 0], (g) => {
        const X = (x) => x + .18, Y = (y) => -.5 - y;
        shape(g, white(.9), [X(1.04), Y(-.7)], [X(1.13), Y(-1.04)], [X(.8), Y(-.93)]); card(g, X(-.12), Y(-.54), 1.18, .4, .18, white(.9)); card(g, X(-.096), Y(-.564), 1.132, .352, .158, white(.1));
        card(g, X(.006), Y(-.655), .84, .056, .028, white(1)); card(g, X(.006), Y(-.763), .56, .056, .028, white(.62)); }, 8)];
    const box = (w, h, d, uvs, arts) => {
      const line = (art) => (g, x, y) => { g.fillStyle = dark; g.fillRect(0, 0, x, y); art(g, x, y); g.strokeStyle = white(.8); g.lineWidth = .026; g.strokeRect(0, 0, x, y); };
      return [[[-w, h, d], [2 * w, 0, 0], [0, -2 * h, 0]], [[w, h, d], [0, 0, -2 * d], [0, -2 * h, 0]], [[-w, h, -d], [2 * w, 0, 0], [0, 0, 2 * d]]].map((f, i) => make(...f, small ? 420 : 640, uvs[i], line(arts[i])));
    };
    if (name === 'parcel') return box(.72, .64, .72, [(x, y) => [.235 + .53 * x, .06 + .84 * y], (x, y) => [.765 - .4 * x, .06 + .84 * y], (x, y) => [.235 + .53 * x, .3 - .24 * y]], [
      (g, w, h) => { const s = w / 400, t = h / 400, c = (x, y, a, b, r, f) => card(g, x * s, y * t, a * s, b * t, r * s, f); g.fillStyle = film(.9); g.fillRect(0, 0, w, h); c(172, 0, 56, 112, 3, white(.95)); c(44, 236, 180, 120, 12, white(.95));
        shape(g, dark, [74 * s, 264 * t], [116 * s, 296 * t], [74 * s, 328 * t]); [270, 294, 318].forEach((y, i) => c(136, y - 4, i === 2 ? 40 : 66, 11, 5, dark)); },
      (g, w, h) => { g.fillStyle = film(.5); g.fillRect(0, 0, w, h); },
      (g, w, h) => { g.fillStyle = film(.4); g.fillRect(0, 0, w, h); g.fillStyle = white(.95); g.fillRect(w * .43, 0, w * .14, h); g.fillStyle = white(.3); g.fillRect(w * .496, 0, w * .008, h); }]);
    return box(.74, .78, .62, [(x, y) => [.5 + (x * 520 - 298) / 372 * .407, .04 + (y * 560 - 34) / 483 * .92], () => [0, 0], () => [0, 0]], [
      (g, w, h) => { const s = w / 520, t = h / 560; for (let i = 0; i < 4; i++) card(g, 112 * s, (34 + i * 125) * t, 372 * s, 108 * t, 14 * s, film(1));
        [1, 1, .4, .4].forEach((l, i) => { g.fillStyle = white(l); g.beginPath(); g.arc(56 * s, (70 + i * 48) * t, 11 * s, 0, 7); g.fill(); }); g.strokeStyle = white(.9); g.lineWidth = 7 * s; g.beginPath(); g.arc(56 * s, h - 78 * t, 21 * s, 0, 7); g.stroke(); },
      (g, w, h) => { g.fillStyle = white(.05); g.fillRect(0, 0, w, h); for (let i = 0; i < 9; i++) card(g, w * .22, h * (.18 + i * .072), w * .56, h * .036, .012, white(.34)); },
      (g, w, h) => { g.fillStyle = white(.13); g.fillRect(0, 0, w, h); }]);
  })();
  const slabs = {};
  const slabOf = (name) => slabs[name] ||= (() => {
    const d = window.glideDevices[name] , ring = [];
    [[1, 1], [-1, 1], [-1, -1], [1, -1]].forEach(([sx, sy], c) => { for (let i = 0; i <= 14; i++) { const t = (c + i / 14) * Math.PI / 2; ring.push([sx * (d.hw - d.r) + d.r * Math.cos(t), sy * (d.hh - d.r) + d.r * Math.sin(t), Math.cos(t), Math.sin(t)]); } });
    const v = []; ring.push(ring[0]);
    ring.forEach(([x, y, nx, ny]) => v.push(x, y, 0, nx, ny, x, y, -d.deep, nx, ny));
    const strip = v.length / 5, w = d.hw + .02, h = d.hh + .02;
    v.push(-w, -h, .001, 0, 0, w, -h, .001, 0, 0, -w, h, .001, 0, 0, w, h, .001, 0, 0);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    return { b, strip, d };
  })();

  // ---------------------------------------------------------------- the light: two passes of blur at three sizes
  let W = 0, H = 0, ratio = 1, targets = null, quality = 1;
  const target = (w, h, samples) => {
    const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    if (samples) { const r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA8, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, r); return { f, r, w, h }; }
    const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]].forEach(([k, v]) => gl.texParameteri(gl.TEXTURE_2D, k, v));
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { f, t, w, h };
  };
  const fit = () => {
    const w = innerWidth, h = canvas.clientHeight || innerHeight;
    // Drawn finer than an ordinary monitor shows, or rows of small dots turn into stripes. A phone's screen is finer
    // than twice, and the pictures show it; `quality` comes down by itself where that is too much.
    ratio = Math.min(Math.max(devicePixelRatio || 1, 1.6), small ? 2.75 : 2, Math.sqrt((small ? 2.1e6 : 4.6e6) / (w * h))) * quality;
    const nw = Math.round(w * ratio), nh = Math.round(h * ratio);
    if (nw === W && nh === H) return;
    W = canvas.width = nw; H = canvas.height = nh;
    if (targets) Object.values(targets).forEach((t) => { gl.deleteFramebuffer(t.f); if (t.t) gl.deleteTexture(t.t); if (t.r) gl.deleteRenderbuffer(t.r); });
    const at = (k) => [Math.max(2, Math.round(W / k)), Math.max(2, Math.round(H / k))];
    targets = { main: target(W, H, Math.min(4, gl.getParameter(gl.MAX_SAMPLES))), flat: target(W, H), a: target(...at(4)), a2: target(...at(4)), b: target(...at(10)), b2: target(...at(10)), c: target(...at(26)), c2: target(...at(26)) };
  };

  window.glideFilm = { gl, canvas, root, query, small, BODY, SEA_X, SEA_Z, SEA_GAP, clamp, mix, ease, span, mul, pose, undo, water, sea, shed, dust, body, slab, wing, wings, face, facesOf, crumb, blur, last, set, image, film, none, shape, want, random, slabOf, fit,
    get W() { return W; }, get H() { return H; }, get ratio() { return ratio; }, get targets() { return targets; }, get quality() { return quality; }, set quality(q) { quality = q; } };
})();
