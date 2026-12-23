package com.glide.app.qrdots

/**
 * The onboarding film's shaders. The sums are the approved mock-up's (engine.js, one program of 2760
 * steps), cut into parts: the Mali-400 family, still in cheap phones and TVs, takes at most 512. A program
 * over that does not compile there, so keep new work out of the shader or in a part of its own.
 */
internal object FilmShaders {
    const val VERTEX = """
precision highp float;
// One program for each PART: small chips take 512 steps. FREE is one for each LEG of the way as well.
#define LAND 0
#define SUN 1
#define FREE 3
#define FRONT 4
#define SIDES 5
#define GROUND 6
#define SCREEN 7
attribute vec4 place, shape, lock, logo, chrome, text, rnd;   // place.x: the part
attribute vec4 hillA, hillB;                // the land under a dot, from FilmLand: height, its slopes, how far hidden
uniform float blend;
uniform float clock, page, rise, enter, dotSize, tv, dpr, unit, wipe, beat, line, level, talk, playing, item, arc;
uniform vec2 size, half0, half1, half2, half3;    // half the film's size in each of the four pictures
uniform float paper, back;                  // light mode
uniform vec3 ink;
uniform vec2 ring;                          // how far the rings of each pulse have gone
uniform vec4 clear;                         // left, top, right, bottom: where the dots have faded out
uniform vec4 soft;
// The same for every dot, so worked out once a frame (FilmStory.paint).
uniform vec4 w, pose;                       // how much of each picture; cos and sin of yaw and of pitch
uniform vec2 mid, hf, screen, eye, bank, shake;
uniform float corner, bez, deep, aspect, sx, screenR, cz;
varying float light, radius; varying vec3 shade;

const float H = .95, F = 1.12, LEVEL = -.06;
float slab(vec2 p, vec2 b, float r) { vec2 d = abs(p) - b + r; return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - r; }
float sq(float x) { return x * x; }   // not pow(x, 2.), which is undefined below zero
float ease(float x) { x = clamp(x, 0., 1.); return x * x * x * (x * (x * 6. - 15.) + 10.); }
vec3 turn(vec3 p, float yaw, float pitch) {
  float x = p.x * cos(yaw) + p.z * sin(yaw), z = p.z * cos(yaw) - p.x * sin(yaw);
  return vec3(x, p.y * cos(pitch) - z * sin(pitch), p.y * sin(pitch) + z * cos(pitch));
}
vec2 spin(vec2 p, float a) { return vec2(p.x * cos(a) - p.y * sin(a), p.x * sin(a) + p.y * cos(a)); }
vec3 face3(vec3 p) {   // turned as the screen is
  float x = p.x * pose.x + p.z * pose.y, z = p.z * pose.x - p.x * pose.y;
  return vec3(x, p.y * pose.z - z * pose.w, p.y * pose.w + z * pose.z);
}
// The point 's' of the way round a rounded box, and which way it faces.
vec4 round4(vec2 b, float r, float s) {
  vec2 k = b - r; float arc = r * 1.5708, d = fract(s) * (4. * (k.x + k.y) + 4. * arc);
  vec4 o = vec4(b.x, 0., 1., 0.);
  for (int i = 0; i < 4; i++) {
    bool odd = i == 1 || i == 3; float along = odd ? k.x : k.y, outer = odd ? b.y : b.x; vec4 q;
    if (d < 2. * along) q = vec4(outer, d - along, 1., 0.);
    else if (d < 2. * along + arc) { float t = (d - 2. * along) / r; q = vec4(outer - r + r * cos(t), along + r * sin(t), cos(t), sin(t)); }
    else { d -= 2. * along + arc; continue; }
    float g = float(i) * 1.5708; return vec4(spin(q.xy, g), spin(q.zw, g));
  }
  return o;
}
void main() {
  float u = place.y, v = place.z, R = place.w, w0 = w.x, w2 = w.z, w3 = w.w;
#if PART == SCREEN
  // Light mode: a video is dark in a light app too, so the film plays on a solid screen that opens out of the logo.
  vec3 e = vec3(0.); if (v > .5) e.xy = round4(screen, max(screenR, .5), u).xy;
  e = face3(vec3(e.xy, deep * (.5 * w3 - back) - 1.)); e.xy += shake;
  vec2 to = mid + e.xy * (4.62 * unit / (4.62 * unit - e.z)) * vec2(1., -1.);
  light = 1.; radius = 1.; shade = back > 0. ? vec3(.12, .12, .135) : vec3(.035, .035, .043); gl_PointSize = 1.; gl_Position = vec4(to / size * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
#else
  vec3 p = vec3(0.); float l = 0., loose = 4. * w3 * (1. - w3), big = 1.;
#if PART == LAND || PART == SUN
  vec2 q; vec3 hue; float thump = beat * w2;
#if PART == LAND
    float wide = 2. * R * max(aspect, .9) / F * 1.05;
    float dz = mod(v * R - cz, R), x = mod((u * .5 + .5) * wide - eye.x, wide) - wide * .5;
    vec2 at = vec2(x + eye.x, dz + cz);
    float gap = 1. - .82 * exp(-sq((x / max(dz, .05) * F - sx) / .3)) * smoothstep(1.5, 5., dz);   // the valley opens towards the sun
    vec4 hill = mix(hillA, hillB, blend); float h = hill.x * gap, e = .09, hx = hill.y * gap, hz = hill.z * gap;
    q = vec2(x, h - H) / max(dz, .05) * F;
    float seen = 1. - smoothstep(.01, .07, hill.w);
    vec3 face = normalize(vec3(-hx / e, 1., -hz / e));
    float sun = max(0., dot(face, normalize(vec3(.42, .5, .78))));
    float wet = 1. - smoothstep(.0, .05, h);
    float slope = .34 + 1.3 * pow(sun, 1.7) * (.6 + .4 * smoothstep(.2, 2., h));
    float glint = exp(-sq((q.x - sx + .05 * sin(at.y * 9. + clock * 2.)) / (.07 + .22 * smoothstep(20., .8, dz))));
    float ripple = .5 + .5 * sin(at.y * 7. + at.x * 1.7 + clock * 1.6 + rnd.x * 2.);
    float water = .16 + .2 * ripple + glint * (.4 + .75 * ripple);
    l = mix(slope, water, wet) * seen;
    l *= smoothstep(.0, .12, dz / R) * smoothstep(1., .86, dz / R) * smoothstep(.25, .8, dz);
    l *= mix(1., .7, smoothstep(8., 38., dz) * (1. - wet));
    big = mix(1.7, 1.25, smoothstep(.8, 9., dz));
    hue = mix(mix(vec3(.32, .86, .5), vec3(.74, .52, 1.), clamp(h * .42 + dz * .03, 0., 1.)), mix(vec3(.22, .62, 1.), vec3(1., .66, .3), min(1., glint * 1.2)), wet);
#else
  float kind = place.x;
    float d = 1.; if (kind > 1.5) { d = .17 + .5 * v * v; q = vec2(sx, .33) + d * vec2(cos(u * 3.1416), sin(u * 3.1416)); l = .5 * pow(1. - v, 1.5); }
    else { q = vec2(sx, .33) + .15 * vec2(u, v); l = 1.; big = 1.25; }
    l *= smoothstep(-.02, .05, q.y); hue = kind < 1.5 ? vec3(1., .62, .22) : vec3(1., .42, .34);
#endif
    q = vec2(q.x * bank.x - q.y * bank.y, q.x * bank.y + q.y * bank.x); q.y += LEVEL;
    // Colour: the picture is pale until the line has passed, then rich. The film stays rich from there on.
    float side = q.x / aspect - wipe; float col = (1. - tv) * min(1., w2 + w3 + ease(page - 3.)) * mix(.42, 1., 1. - smoothstep(-.02, .02, side));
    l = min(1., l * (1. + .25 * col)); l = max(l, (1. - tv) * w2 * step(abs(side), .012) * .75 * step(abs(wipe), 1.));
    l = min(1., l * (1. + .2 * thump));
    vec2 b = vec2(q.x, q.y) * hf.y;
    vec2 in2 = hf - abs(b);
    float out2 = slab(b, hf, corner);
    l *= smoothstep(0., 1.5 * dpr, -out2);
    vec2 key = b / hf.y; float hole = min(length(key - vec2(0., .14)) - .17, max(abs(key.x) - .07 - .05 * (.1 - key.y), max(key.y - .1, -.36 - key.y)));
    l *= mix(1., smoothstep(.0, .03, hole), smoothstep(.75, 1., w3));
    p = vec3(b, 0.);
    p = face3(vec3(p.xy, deep * .5 * w3));
#elif PART == FREE
#if LEG == 0 || LEG == 3
    float go1 = clamp(enter * 1.4 - rnd.x * .4, 0., 1.), fm = min(half0.x, half0.y);
    // The logo, then the play button and the line under it.
    vec3 a = vec3(logo.xy * unit * .52, 0.); float la = logo.w;
    float ua = clamp((chrome.x + .3) / .82, 0., .999), area = 1. - (1. - ua) * (1. - ua), half1of2 = step(.5, area);   // the same triangle, cut in two and squared off
    vec2 bars = vec2(-.33 + half1of2 * .42 + (area - half1of2 * .5) * .48, clamp(chrome.y / (.46 * (1. - ua)), -1., 1.) * .43), btn = chrome.w > 1.5 ? mix(chrome.xy, bars, ease(playing)) : chrome.xy;
    btn *= 1. - .14 * sin(3.1416 * clamp(playing, 0., 1.));
    float sofar = min(.94, .2 + .014 * max(0., clock - 12.)), lx = chrome.x; float lineY = -half0.y * (tv > .5 ? .7 : .5), lineX = tv > .5 ? min(unit * 1.35, half0.x * .82) : half0.x * .8;
    vec3 c = chrome.z < .5 ? vec3(btn * fm * .2, 0.) : chrome.z < 1.5 ? vec3(lx * lineX, lineY + chrome.y * 1.3 * dpr, 0.) : vec3((sofar * 2. - 1.) * lineX + chrome.x * 6. * dpr, lineY + chrome.y * 6. * dpr, 0.);
    float lc = chrome.z > .5 && chrome.z < 1.5 && lx > sofar * 2. - 1. ? .3 : 1.;
    float g1 = ease(go1); vec3 s0 = mix(a, c, g1); float l0 = mix(la, lc, g1) * (1. - ease(page - 3.));
    s0.xy += unit * .22 * 4. * g1 * (1. - g1) * vec2(sin(rnd.y * 6.28), cos(rnd.z * 6.28));
#endif
#if LEG == 0 || LEG == 1
    // Where films come from, and the dots running from there into the screen.
    float id = place.y > 3.5 ? shape.x : place.y, off = id - 1.5;
    vec3 home = vec3(off * item * 2.55, half1.y + arc - abs(off) * item * .34 + sin(clock * 1.1 + id * 1.9) * item * .06, 0.); vec3 s1; float l1; 
    if (place.y < 3.5) { s1 = home + turn(shape.xyz, .28 * sin(clock * .8 + id * 1.3), .1) * item; l1 = shape.w; }
    else {   // Each dot sinks into the film to a place of its own, slowing and fading: the stream has no edge.
      float t = fract(rnd.x + clock * .3), slow = t * (2. - t), sp = (rnd.y + rnd.w) * .5 - .5;
      vec3 start = home + vec3(sp * item * 1.5, -item * (.95 + .5 * rnd.z), 0.), end = vec3(off * half1.x * .36 + sp * half1.x * (.3 + .5 * rnd.z), half1.y * (.72 - 1.1 * rnd.z), 2.);
      s1 = mix(start, end, vec3(t * t * (3. - 2. * t), slow, t)); l1 = .95 * smoothstep(0., .25, t) * (1. - smoothstep(.4, 1., t)); }
#endif
#if LEG == 1 || LEG == 2
    // The subtitle, and what the phone feels (rings off its edge) or what the TV evens out (sound).
    vec3 s2 = vec3(0.); float l2 = 0., lock4 = ease((line - .2) / .4);
#if ACT == 0
    float lit = smoothstep(0., .15, (line - .5) / .3 * 1.2 - (text.x + .55) / 1.1);   // written left to right, on the film itself
s2 = face3(vec3(text.xy * half2.x * 1.02 + vec2(0., -half2.y * .7), 0.)); l2 = lit; loose = max(loose, (1. - lit) * w2 * .5); 
#elif ACT == 1
    vec2 at = vec2(0., -half2.y * (tv > .5 ? 1.62 : 1.55));
if (text.x < .3) { vec4 e = round4(vec2(half2.x * .36, unit * .125), unit * .05, text.x / .3); s2 = face3(vec3(e.xy + at + vec2(half2.x * (.06 + .5 * (1. - lock4)), 0.), 0.)); l2 = talk; }
else { float u4 = (text.x - .3) / .7 * 41., n4 = floor(u4), x = (n4 + .25 + .5 * fract(u4)) / 41. * 2. - 1., said = smoothstep(.36, .3, abs(x - .075)); float amp = mix(.05, .35 + .6 * abs(sin(n4 * 1.9 + clock * 2.6) * sin(n4 * .7 - clock * 1.3)), said);
s2 = face3(vec3(vec2(x * half2.x * .8, (text.y * 2. - 1.) * amp * unit * .1) + at, 0.)); l2 = talk * mix(.4, mix(.6, 1., lock4), said); } 
#elif ACT == 2
    float g4 = floor(rnd.x * 4.), out4 = clamp((g4 < 2. ? ring.x : ring.y) * 1.25 - mod(g4, 2.) * .25, 0., 1.); vec4 e = round4(hf + bez + out4 * unit * .19, corner + bez + out4 * unit * .19, text.x); s2 = face3(vec3(e.xy, 0.)); l2 = level * (1. - out4) * smoothstep(0., .1, out4); 
#else
    float n2 = floor(text.x * 28.), x = (n2 + .2 + .6 * fract(text.x * 28.)) / 28. * 2. - 1.; float g = sin(n2 * .62 + clock * .4), loud = g > .1 ? 1. + .5 * sin(n2 * 1.9 + clock * 3.) * g : .12 + .06 * sin(n2 * 1.7 + clock * 2.3), even2 = .56 + .12 * sin(n2 * 1.7 + clock * 2.3);
float past = 1. - smoothstep(-.04, .04, x - (line * 0. + level * 2.6 - 1.3)); s2 = face3(vec3(x * half2.x * .8, -half2.y * 1.62 + (text.y * 2. - 1.) * mix(loud, even2, past) * unit * .115, 0.)); l2 = mix(.45, 1., past) * smoothstep(0., .08, level); 
#endif
#endif
#if LEG == 2 || LEG == 3
    float unit2 = half3.y / .62;
    // The lock's shackle, which drops shut as the screen arrives.
    float drop = (1. - ease((page - 2.72) / .26)) * step(page, 3.) + ease((page - 3.) * 4.) * step(3., page);
    vec3 s3 = face3(vec3(lock.xy * unit2 + vec2(0., half3.y * .98 + .26 * unit2 * drop), lock.z * unit2));
#endif
#if LEG == 0
    vec3 from = s0, to = s1; float lf = l0, lt = l1;
#elif LEG == 1
    vec3 from = s1, to = s2; float lf = l1, lt = l2;
#elif LEG == 2
    vec3 from = s2, to = s3; float lf = l2, lt = lock.w;
#else
    vec3 from = s3, to = s0; float lf = lock.w, lt = l0;
#endif
    float kk = ease(clamp((page - float(LEG)) * 1.35 - rnd.x * .35, 0., 1.));
    p = mix(from, to, kk); l = max(mix(lf, lt, kk), .5 * 4. * kk * (1. - kk)); loose = max(loose, 4. * kk * (1. - kk) * .8);
#else
#if PART == GROUND
    float z0 = deep * .5 * w3;
      float base = hf.y + bez;
      vec3 foot = rnd.x < .4 ? vec3(u * hf.y * .12, -base - v * hf.y * .22, -.04 * hf.y) : vec3(u * hf.y * .75, -base - hf.y * .22, (rnd.y - .7) * hf.y * .45);
      float fl = rnd.x < .4 ? .35 + .4 * v : .3 + .55 * step(.92, rnd.y);
      float s = sqrt(v), g = u * 3.1416; vec3 pool = vec3(s * cos(g) * hf.x * 1.25, -base - .16 * hf.y, s * sin(g) * hf.x * .5); float pl = .26 * (1. - s);
      float st = tv * (1. - smoothstep(0., .5, w3)); p = mix(pool, foot, st); l = mix(pl, fl, st);
      float t = rnd.z, w = .015 * (rnd.x - .5); vec2 key;   // half of them trace the keyhole
      if (t < .56) { float a = -.98 + (t / .56) * 5.1; key = vec2(0., .14) + (.17 + w) * vec2(cos(a), sin(a)); }
      else if (t < .72) key = vec2(-.07 - .03 * (t - .56) / .16 * 1.5 + w, .0 - .36 * (t - .56) / .16);
      else if (t < .84) key = vec2(-.115 + .23 * (t - .72) / .12, -.36 + w);
      else key = vec2(.07 + .045 * (t - .84) / .16 + w, .0 - .36 * (t - .84) / .16);
      float kk = step(.45, rnd.y) * smoothstep(.3, .8, w3); p = mix(p, vec3(key * hf.y, z0 + 1.), kk); l = mix(l, .95, kk);
#else
    vec4 r = round4(hf + bez, corner + bez * .9, u); vec2 out3 = r.zw;
    float lit = min(1., .34 + .6 * max(0., out3.y * .8 - out3.x * .6) + .5 * max(0., out3.x * .9 + out3.y * .2));
    float z0 = deep * .5 * w3;
#if PART == FRONT
    p = vec3(r.xy - out3 * v * bez * .8, z0); l = lit; 
#else
    p = vec3(r.xy, z0 - deep * (rnd.x < .3 ? 1. : v)); float vis = smoothstep(-.1, .3, out3.x) * step(-.6, out3.y) + smoothstep(.4, .8, out3.y); l = min(1., vis) * (rnd.x < .3 ? .8 : .22 + .3 * max(0., out3.x) + .15 * max(0., out3.y)); 
#endif
#endif
    l *= 1. - smoothstep(.5, .95, w0);
    p = face3(p);
#endif
  // Loosen into a wave between the film and the lock, and gather out of dust at the start.
  p.xy += shake;   // about one dp, everything together
#if PART == FREE
  float own2 = min(1., enter + rise * 8.);
#else
  float own2 = rise;
#endif
  float open = 1. - ease(own2 * 1.5 - rnd.x * .5), un = unit;
  vec2 m = p.xy / un; float dust = loose * .05 + open * open * .9;
  float go = loose * (.35 + .65 * rnd.y);
  p.x += un * (sin(m.y * 2.6 + clock * 1.4) * .1 * go + sin(rnd.z * 6.28) * dust);
  p.y += un * (sin(m.x * 2.8 - clock * 1.8) * .3 * go + cos(rnd.w * 6.28) * dust);
  p.z += un * (cos(m.x * 2.2 + m.y * 1.7 + clock) * .5 * go + sin(rnd.y * 6.28) * dust * .5);
  l *= 1. - open;

  float D = 4.62 * unit, lens = D / max(D - p.z, D * .2);
  vec2 spot = mid + p.xy * lens * vec2(1., -1.);
  l *= clamp((spot.x - clear.x) / soft.x, 0., 1.) * clamp((spot.y - clear.y) / soft.y, 0., 1.) * clamp((clear.z - spot.x) / soft.z, 0., 1.) * clamp((clear.w - spot.y) / soft.w, 0., 1.);
  light = min(1., l * (.86 + .3 * rnd.w));
  // On the light mode's dark screen a dot is white, off it ink.
  float within = 1. - smoothstep(-1., 2. * dpr, slab(p.xy, screen, screenR));
#if PART == LAND || PART == SUN
  if (paper > .5) light *= within;
  shade = mix(mix(ink, vec3(1.), paper), hue, col);
#elif PART == FREE
  within *= 1. - smoothstep(.8, 1., w3);   // the shackle stays dark where it meets the body
  if (paper > .5) light = mix(light, 1. - .62 * smoothstep(.45, 1., light), w3 * (1. - within));   // the shackle: dark metal with a pale shine
  shade = mix(ink, vec3(1.), paper * within);
#elif PART == GROUND
  shade = mix(ink, vec3(1.), paper * step(.45, rnd.y) * smoothstep(.3, .8, w3));
#else
  shade = mix(ink, vec3(1.), paper * max(within, 1. - min(1., loose * 2.)));
#endif
  radius = dotSize * dpr * lens * (.86 + .28 * rnd.w) * mix(1., big, w0);
  gl_PointSize = 2. * radius + 1.;
  gl_Position = light < .012 ? vec4(2., 2., 0., 1.) : vec4(spot / size * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
#endif
}
"""

    const val FRAGMENT = """
precision mediump float; varying float light, radius; varying vec3 shade;
#if PART == 7
void main() { gl_FragColor = vec4(shade, 1.); }   // the solid screen
#else
void main() { float d = length(gl_PointCoord - .5) * (2. * radius + 1.), a = light * clamp(radius + .5 - d, 0., 1.); gl_FragColor = vec4(shade * a, a); }
#endif
"""
}
