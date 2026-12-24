package com.glide.app.qrdots

/**
 * The shader of site/public/motion.js, with the turns, story and fades of the approved QR screen
 * mock-up. "phone" is the first shape: the subject itself when the story starts there. Positions are worked out in view pixels, y up until the last line.
 *
 * Keep the vertex shader short: an old TV's GPU (Mali-400) takes 512 instructions and shows nothing past
 * that. What is the same for every dot, such as the turns, is worked out in QrDotsView instead.
 */
internal object Shaders {
    const val VERTEX = """
attribute vec4 phone, plane, subject, rnd;
uniform float t, clock, opened, dotSize, clear, depth;  // clear: the left edge the dots fade out before; depth: under 1 darkens the midtones
uniform vec2 size, centre, soft;             // soft: the fade at an edge, and at the left of the plane's wake
uniform vec3 unit;
uniform vec4 turnFirst, turnPlane, turnLast;  // the cosine and sine of each shape's yaw, then of its pitch
uniform vec4 bank;                           // the plane's: the cosine and sine of its climb, then where it has flown
uniform vec2 sweep;                          // how far across the first and the last shape a fold runs
uniform vec3 midX, midY;                     // the middle of the phone, the plane and the subject
varying float light, radius;

float ease(float x) { x = clamp(x, 0., 1.); return x * x * x * (x * (x * 6. - 15.) + 10.); }
float move(float from, float side) { return ease((t - from - (side * .9 + rnd.x * .12)) / 1.5); }
vec3 turn(vec3 p, vec4 r) {
    float x = p.x * r.x + p.z * r.y, z = p.z * r.x - p.x * r.y;
    return vec3(x, p.y * r.z - z * r.w, p.y * r.w + z * r.z);
}

void main() {
    vec4 p0 = phone / 16384., q = plane / 16384., s = subject / 16384.;
    float k1 = move(2.2, .5 - p0.x * sweep.x), k2 = move(7., .5 - q.x * .5), k3 = move(11.4, .5 - s.x * sweep.y);
    float wp = (1. - k1) * (1. - k2) * (1. - k3) + k3, wf = k1 * (1. - k2) * (1. - k3), ws = k2 * (1. - k3);

    vec3 a = turn(p0.xyz, turnFirst);
    vec3 b = q.xyz * .92;
    float glow = q.w;
    if (rnd.y > .84) {                       // the wake behind the plane
        float back = fract(rnd.z + clock * .42), lane = floor(rnd.w * 9.) / 8. - .5;
        b = vec3(-.72 - back * 2.4, lane * (.42 + back * .5) + sin(back * 5. - clock * 2.) * .05, lane * .3);
        glow = .7 * (1. - back) * min(1., back * 10.);
    }
    b = turn(b, turnPlane);
    b.xy = mat2(bank.x, bank.y, -bank.y, bank.x) * b.xy + bank.zw;
    vec3 c = turn(s.xyz, turnLast);
    a.xy -= vec2(midX.x, midY.x);
    b.xy -= vec2(midX.y, midY.y);
    c.xy -= vec2(midX.z, midY.z);

    vec3 p = vec3(a.xy * unit.x * wp + b.xy * unit.y * wf + c.xy * unit.z * ws, a.z * wp + b.z * wf + c.z * ws);
    float l = p0.w * wp + glow * wf + s.w * ws;

    float loose = 4. * (k1 * (1. - k1) + k2 * (1. - k2) + k3 * (1. - k3));
    float open = 1. - ease((opened - rnd.x * .6) / 1.5);
    vec2 n = p.xy / unit.y;
    float d = loose * .035 + open * open * 1.5;
    p.x += unit.y * (sin(n.y * 2.6 + clock * 1.4) * .12 * loose + sin(rnd.z * 6.28) * d);
    p.y += unit.y * (sin(n.x * 2.8 - clock * 1.8) * .3 * loose + cos(rnd.w * 6.28) * d);
    p.z += cos(n.x * 2.2 + n.y * 1.7 + clock) * .7 * loose + sin(rnd.y * 6.28) * d;
    l *= 1. - open;

    float lens = 4.2 / (4.2 - p.z);
    vec2 at = centre + p.xy * lens * vec2(1., -1.);
    l *= clamp((at.x - clear) / mix(soft.x, soft.y, wf), 0., 1.) * clamp((size.x - at.x) / soft.x, 0., 1.)
        * clamp(at.y / soft.x, 0., 1.) * clamp((size.y - at.y) / soft.x, 0., 1.);

    light = min(1., pow(max(l, 0.), depth) * (.86 + .3 * rnd.w));
    radius = dotSize * lens * (.86 + .28 * rnd.w);
    gl_PointSize = 2. * radius + 1.;
    gl_Position = light < .012 ? vec4(2., 2., 0., 1.) : vec4(at / size * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
}
"""

    /** A round dot with a soft rim, premultiplied for a see-through TextureView. */
    const val FRAGMENT = """
precision mediump float;
uniform vec3 ink;
varying float light, radius;
void main() {
    float d = length(gl_PointCoord - .5) * (2. * radius + 1.);
    float a = light * clamp(radius + .5 - d, 0., 1.);
    gl_FragColor = vec4(ink * a, a);
}
"""
}
