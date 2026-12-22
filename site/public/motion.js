/* eslint-env browser */
// The opening: dots form a phone, fold into the Glide plane, fly, and settle as a TV. One loop is LOOP seconds.
(() => {
    const canvas = document.getElementById('motion');
    const words = document.getElementById('words');
    const button = document.getElementById('pause');
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false });
    if (!gl) { document.body.classList.add('still'); return; }

    const COUNT = 24000;
    // Evenly spread pairs of numbers (the R2 sequence), so a surface looks woven, not like noise.
    let step = 0;
    const even = () => { step += 1; return [(step * .7548776662) % 1, (step * .5698402910) % 1]; };
    // A dot inside a rounded box, or on its edge when `edge` is its thickness.
    const box = (x, y, w, h, r, z, shade, edge) => () => {
        for (;;) {
            const [s, t] = even(), px = (s * 2 - 1) * w, py = (t * 2 - 1) * h;
            const qx = Math.abs(px) - w + r, qy = Math.abs(py) - h + r;
            const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
            if (d < 0 && (!edge || d > -edge)) return [x + px, y + py, z, shade];
        }
    };
    const tri = (a, b, c, shade) => () => {
        let [u, v] = even();
        if (u + v > 1) { u = 1 - u; v = 1 - v; }
        return [0, 1, 2].map((i) => a[i] + u * (b[i] - a[i]) + v * (c[i] - a[i])).concat(shade);
    };
    // Each part is [share of the dots, sampler]. Dots are ordered in columns, so neighbours stay neighbours from shape to shape.
    const fill = (parts) => {
        const total = parts.reduce((sum, p) => sum + p[0], 0), dots = [];
        parts.forEach(([share, sample], i) => {
            const n = i === parts.length - 1 ? COUNT - dots.length : Math.round(COUNT * share / total);
            for (let k = 0; k < n; k++) dots.push(sample());
        });
        dots.sort((p, q) => p[0] - q[0]);
        const column = COUNT / 60, out = [];
        for (let i = 0; i < 60; i++) out.push(...dots.slice(i * column, (i + 1) * column).sort((p, q) => p[1] - q[1]));
        return out;
    };

    const phone = [[30, box(0, 0, .5, 1, .13, 0, 1, .022)], [2, box(0, .9, .09, .012, .012, .03, .7)], [16, box(0, .5, .41, .27, .06, .07, .62)], [7, box(0, .1, .41, .065, .065, .12, 1)]];
    [-.16, -.4, -.64].forEach((y) => phone.push([4, box(-.32, y, .085, .085, .03, .07, .75)], [3, box(.08, y + .035, .26, .02, .02, .07, .8)], [2, box(-.02, y - .04, .16, .015, .015, .07, .45)]));

    const tv = [[34, box(0, .06, 1.3, .74, .06, 0, 1, .022)], [3, box(-.62, -.76, .03, .09, .01, 0, .8)], [3, box(.62, -.76, .03, .09, .01, 0, .8)],
        [20, box(.12, .36, 1.03, .3, .05, .07, .5)], [4, box(-.62, .2, .2, .045, .045, .14, 1)]];
    [.5, .25, 0, -.25].forEach((y) => tv.push([1.2, box(-1.1, y, .045, .045, .045, .07, .8)]));
    [-.68, -.14, .4, .94].forEach((x) => tv.push([7, box(x, -.27, .235, .22, .04, .1, .72)]));

    // The logo's own corners, with the wing tips lifted towards the viewer.
    const v = (x, y, z) => [(x - 98) / 62, (100 - y) / 62, z];
    const plane = [[58, tri(v(30, 40, .5), v(160, 100, 0), v(50, 100, -.12), 1)], [42, tri(v(60, 108, -.12), v(160, 104, 0), v(50, 160, .5), .5)]];

    const data = new Float32Array(COUNT * 16);
    const shapes = [phone, plane, tv].map(fill);
    for (let i = 0; i < COUNT; i++) data.set([...shapes[0][i], ...shapes[1][i], ...shapes[2][i], Math.random(), Math.random(), Math.random(), Math.random()], i * 16);

    const VERT = `
        attribute vec4 phone, plane, tv, rnd;
        uniform float clock, unit, dpr, clear;   // clear: the right edge of the text, which the dots fade out before
        uniform vec2 size, centre, touch;
        varying float light;
        float move(float t, float from, float side) { float x = clamp((t - from - (side * .9 + rnd.x * .12)) / 1.5, 0., 1.); return x * x * x * (x * (x * 6. - 15.) + 10.); }
        vec3 turn(vec3 p, float y, float x) {
            p.xz = mat2(cos(y), sin(y), -sin(y), cos(y)) * p.xz;
            p.yz = mat2(cos(x), sin(x), -sin(x), cos(x)) * p.yz;
            return p;
        }
        void main() {
            float t = mod(clock, 14.);
            float toPlane = move(t, 2.2, .5 - phone.x), toTv = move(t, 7., .5 - plane.x * .5), toPhone = move(t, 11.4, .5 - tv.x * .38);
            float sway = sin(clock * .7);

            vec3 a = turn(phone.xyz, -.42 + sway * .16, .1);
            float fly = clamp((t - 2.6) / 6.4, 0., 1.);
            vec3 b = plane.xyz * .92;
            float glow = plane.w;
            if (rnd.y > .84) {               // the wake behind the plane
                float back = fract(rnd.z + clock * .42);
                b = vec3(-.72 - back * 2.4, (floor(rnd.w * 9.) / 8. - .5) * (.42 + back * .5) + sin(back * 5. - clock * 2.) * .05, (floor(rnd.w * 9.) / 8. - .5) * .3);
                glow = .7 * (1. - back) * smoothstep(0., .1, back);
            }
            b = turn(b, .28 - fly * .56, .5 * sin(fly * 6.28));
            float up = .12 + .1 * sin(clock * 1.1);
            b.xy = mat2(cos(up), sin(up), -sin(up), cos(up)) * b.xy + vec2(mix(-.3, .3, fly), .06 * sin(clock * 1.6));
            vec3 c = turn(tv.xyz, .3 + sway * .14, .06);

            vec3 p = mix(mix(mix(a, b, toPlane), c, toTv), a, toPhone);
            light = mix(mix(mix(phone.w, glow, toPlane), tv.w, toTv), phone.w, toPhone);

            float loose = 4. * (toPlane * (1. - toPlane) + toTv * (1. - toTv) + toPhone * (1. - toPhone));
            float open = 1. - smoothstep(0., 1., clamp((clock - rnd.x * .6) / 1.5, 0., 1.));
            vec3 wave = vec3(sin(p.y * 2.6 + clock * 1.4), sin(p.x * 2.8 - clock * 1.8), cos(p.x * 2.2 + p.y * 1.7 + clock));
            vec3 dust = vec3(sin(rnd.z * 6.28), cos(rnd.w * 6.28), sin(rnd.y * 6.28));
            p += wave * vec3(.12, .3, .7) * loose + dust * (loose * .035 + open * open * 1.5);
            light *= 1. - open;

            float lens = 4.2 / (4.2 - p.z);
            vec2 at = centre + p.xy * lens * unit * vec2(1., -1.);
            vec2 away = at - touch;
            float near = length(away) / (unit * .42);
            at += normalize(away + .001) * unit * .22 * exp(-near * near * 2.);
            light *= smoothstep(clear, clear + unit * .8, at.x);
            gl_Position = vec4(at / size * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
            gl_PointSize = dpr * (1.15 + rnd.w * .35) * lens * clamp(unit / dpr / 190., .82, 1.5);
        }`;
    const FRAG = `
        precision mediump float;
        varying float light;
        void main() { float d = length(gl_PointCoord - .5); gl_FragColor = vec4(vec3(1.), light * smoothstep(.5, .3, d)); }`;

    const program = gl.createProgram();
    [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]].forEach(([type, source]) => {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(program, shader);
    });
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { document.body.classList.add('still'); return; }
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    ['phone', 'plane', 'tv', 'rnd'].forEach((name, i) => {
        const at = gl.getAttribLocation(program, name);
        gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 4, gl.FLOAT, false, 64, i * 16);
    });
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.clearColor(0, 0, 0, 1);
    const u = (name) => gl.getUniformLocation(program, name);
    const at = { clock: u('clock'), unit: u('unit'), dpr: u('dpr'), size: u('size'), centre: u('centre'), touch: u('touch'), clear: u('clear') };

    const PLANE = 5.6;                    // a moment that shows the whole plane, for people who turn motion off
    const calm = matchMedia('(prefers-reduced-motion: reduce)');
    let clock = calm.matches ? PLANE : 0, last = 0, frame = 0, seen = true, paused = calm.matches, touch = [-9999, -9999], dpr = 1;

    const draw = () => {
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform1f(at.clock, clock); gl.uniform2f(at.touch, touch[0] * dpr, touch[1] * dpr);
        gl.drawArrays(gl.POINTS, 0, COUNT);
    };
    const tick = (now) => {
        clock += Math.min((now - last) / 1000, .05); last = now;
        draw();
        frame = requestAnimationFrame(tick);
    };
    const run = () => {
        cancelAnimationFrame(frame);
        if (!paused && seen) frame = requestAnimationFrame((now) => { last = now; tick(now); });
        button.setAttribute('aria-label', paused ? 'Play animation' : 'Pause animation');
        button.classList.toggle('paused', paused);
    };
    new ResizeObserver(() => {
        const w = canvas.clientWidth, h = canvas.clientHeight, wide = w >= 860;
        // Wide: the text has the left side, the dots the rest.
        const text = wide ? words.offsetLeft + words.offsetWidth : 0;
        dpr = Math.min(devicePixelRatio || 1, 2);
        canvas.width = w * dpr; canvas.height = h * dpr;
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform1f(at.dpr, dpr);
        gl.uniform1f(at.clear, wide ? text * dpr : -99999);
        gl.uniform2f(at.size, canvas.width, canvas.height);
        gl.uniform2f(at.centre, (wide ? (text + w) / 2 : w / 2) * dpr, h * (wide ? .5 : .37) * dpr);
        gl.uniform1f(at.unit, (wide ? Math.min((w - text) * .34, h * .4) : Math.min(w * .335, h * .27)) * dpr);
        draw();
    }).observe(canvas);
    new IntersectionObserver(([entry]) => { seen = entry.isIntersecting; run(); }).observe(canvas);
    const hero = canvas.parentElement;
    hero.addEventListener('pointermove', (e) => { const r = canvas.getBoundingClientRect(); touch = [e.clientX - r.left, e.clientY - r.top]; });
    ['pointerleave', 'pointerup', 'pointercancel'].forEach((name) => hero.addEventListener(name, () => { touch = [-9999, -9999]; }));
    button.hidden = false;
    button.addEventListener('click', () => { paused = !paused; run(); });
    calm.addEventListener('change', () => { paused = calm.matches; run(); });
})();
