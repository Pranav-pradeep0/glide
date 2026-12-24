/* eslint-env browser */
// The opening: dots form a phone, fold into the Glide plane, fly, and settle as a TV. One loop is LOOP seconds.
(() => {
    const canvas = document.getElementById('motion');
    const stage = document.getElementById('stage');
    const button = document.getElementById('pause');
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false });
    if (!gl) { document.body.classList.add('still'); return; }

    const COUNT = 48000;
    // Evenly spread pairs of numbers (the R2 sequence), so a surface looks woven, not like noise.
    let step = 0;
    const even = () => { step += 1; return [(step * .7548776662) % 1, (step * .5698402910) % 1]; };

    // What the screens show, painted in greys; a dot's brightness is read from it.
    const paint = (w, h, art) => {
        const sheet = document.createElement('canvas');
        sheet.width = w; sheet.height = h;
        const c = sheet.getContext('2d', { willReadFrequently: true });
        c.fillStyle = '#000'; c.fillRect(0, 0, w, h);
        art(c, w, h);
        const data = c.getImageData(0, 0, w, h).data;
        return { w, h, at: (u, v) => data[(Math.floor(v * h) * w + Math.floor(u * w)) * 4] / 255 };
    };
    const grey = (l, a = 1) => `rgba(${Math.floor(l * 255)},${Math.floor(l * 255)},${Math.floor(l * 255)},${a})`;
    const fade = (c, x0, y0, x1, y1, stops) => {
        const g = c.createLinearGradient(x0, y0, x1, y1);
        stops.forEach(([at, l, a]) => g.addColorStop(at, grey(l, a)));
        return g;
    };
    const card = (c, x, y, w, h, r, fill) => { c.beginPath(); c.roundRect(x, y, w, h, r); c.fillStyle = fill; c.fill(); };
    // A lake at dusk: sky, sun, three ridges and the sun on the water. The same picture on both screens.
    const scene = (c, x, y, w, h, sunAt = .68) => {
        c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
        c.fillStyle = fade(c, 0, y, 0, y + h * .66, [[0, .16], [1, .8]]); c.fillRect(x, y, w, h);
        const sx = x + w * sunAt, sy = y + h * .33, sr = Math.min(w, h) * .1;
        const glow = c.createRadialGradient(sx, sy, sr, sx, sy, sr * 3.4);
        glow.addColorStop(0, grey(1, .5)); glow.addColorStop(1, grey(1, 0));
        c.fillStyle = glow; c.fillRect(x, y, w, h);
        c.fillStyle = grey(1); c.beginPath(); c.arc(sx, sy, sr, 0, 7); c.fill();
        [[[.60, .47, .55, .38, .53, .50, .44, .56], .34, 1], [[.52, .60, .46, .58, .64, .56, .66, .50], .15, .8], [[.62, .56, .68, .66, .66, .70, .60, .66], .03, .62]].forEach(([ridge, top, edge]) => {
            const line = () => ridge.forEach((r, i) => c[i ? 'lineTo' : 'moveTo'](x + w * i / (ridge.length - 1), y + h * r));
            c.beginPath(); line(); c.lineTo(x + w, y + h * .72); c.lineTo(x, y + h * .72); c.fillStyle = grey(top); c.fill();
            c.beginPath(); line(); c.strokeStyle = grey(edge); c.lineWidth = h * .011; c.stroke();
        });
        c.fillStyle = fade(c, 0, y + h * .71, 0, y + h, [[0, .3], [1, .05]]); c.fillRect(x, y + h * .71, w, h * .29);
        for (let i = 0; i < 9; i++) {
            const wide = w * (.2 - i * .016) * (i % 2 ? .65 : 1);
            c.fillStyle = grey(1, .75 - i * .07); c.fillRect(sx - wide / 2, y + h * (.73 + i * .029), wide, h * .009);
        }
        c.restore();
    };
    // A soft slanted band of light, as on glass.
    const gloss = (c, w, h) => {
        c.fillStyle = fade(c, 0, h * .15, w, h * .65, [[0, 1, 0], [.36, 1, 0], [.37, 1, .13], [.56, 1, .03], [.57, 1, 0], [1, 1, 0]]);
        c.fillRect(0, 0, w, h);
    };
    const phoneArt = paint(450, 980, (c, w, h) => {
        scene(c, 0, 0, w, h * .47, .66);
        c.fillStyle = fade(c, 0, h * .3, 0, h * .47, [[0, 0, 0], [1, 0, 1]]); c.fillRect(0, h * .3, w, h * .18);
        card(c, 34, 30, 62, 16, 8, grey(.85)); card(c, w - 92, 30, 56, 16, 8, grey(.85));
        card(c, 34, h * .42, 230, 30, 10, grey(1)); card(c, 34, h * .465, 150, 16, 8, grey(.55));
        card(c, 34, h * .505, w - 68, 68, 34, grey(.95));
        c.fillStyle = '#000'; c.beginPath(); c.moveTo(208, h * .505 + 20); c.lineTo(246, h * .505 + 34); c.lineTo(208, h * .505 + 48); c.fill();
        card(c, 34, h * .61, 170, 18, 9, grey(.8));
        [.2, .52, .8].forEach((sun, i) => {
            const px = 34 + i * 132;
            c.save(); c.beginPath(); c.roundRect(px, h * .645, 118, 168, 14); c.clip(); scene(c, px, h * .645, 118, 168, sun); c.restore();
            card(c, px, h * .828, 88 - i * 8, 12, 6, grey(.55));
        });
        c.fillStyle = grey(.13); c.fillRect(0, h * .875, w, h * .125);
        [.2, .5, .8].forEach((at, i) => card(c, w * at - 20, h * .9, 40, 36, i === 1 ? 18 : 9, grey(i ? .5 : 1)));
        card(c, w * .34, h - 26, w * .32, 9, 5, grey(.9));
        gloss(c, w, h);
        c.fillStyle = '#000'; c.beginPath(); c.arc(w / 2, 40, 24, 0, 7); c.fill();
    });
    const tvArt = paint(1280, 720, (c, w, h) => {
        scene(c, 0, 0, w, h, .7);
        c.fillStyle = fade(c, 0, 0, w * .6, 0, [[0, 0, .85], [1, 0, 0]]); c.fillRect(0, 0, w, h);
        c.fillStyle = fade(c, 0, h * .66, 0, h * .9, [[0, 0, 0], [1, 0, .9]]); c.fillRect(0, h * .66, w, h * .34);
        card(c, 72, 160, 430, 58, 14, grey(1)); card(c, 72, 248, 360, 22, 11, grey(.7)); card(c, 72, 288, 290, 22, 11, grey(.7));
        card(c, 72, 348, 210, 66, 33, grey(1)); card(c, 302, 348, 170, 66, 33, grey(.32));
        [.3, .8, .5, .2, .65, .4].forEach((sun, i) => {
            const px = 72 + i * 222, py = 516, big = i ? 0 : 8;
            c.save(); c.beginPath(); c.roundRect(px - big, py - big, 200 + big * 2, 122 + big * 2, 14); c.clip();
            scene(c, px - big, py - big, 200 + big * 2, 122 + big * 2, sun); c.restore();
            if (!i) { c.strokeStyle = grey(1); c.lineWidth = 8; c.beginPath(); c.roundRect(px - 16, py - 16, 232, 154, 20); c.stroke(); }
            card(c, px, 668, 130, 14, 7, grey(i ? .45 : .9));
        });
        gloss(c, w, h);
    });

    // A screen: the picture decides where the dots crowd and how bright they are.
    const screen = (art, x, y, w, h, r, z) => () => {
        for (;;) {
            const [s, t] = even(), px = (s * 2 - 1) * w, py = (t * 2 - 1) * h;
            const qx = Math.abs(px) - w + r, qy = Math.abs(py) - h + r;
            if (Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) > r) continue;
            const l = art.at(s, 1 - t);
            if ((step * .6180339887) % 1 < .3 + .7 * l) return [x + px, y + py, z, l ** 1.15];
        }
    };
    // The point `s` (0 to 1) of the way round a rounded box, and which way it faces there.
    const round = (w, h, r, s) => {
        const a = w - r, b = h - r, arc = r * Math.PI / 2;
        let d = s * (4 * (a + b) + 4 * arc);
        for (let side = 0; side < 4; side++) {
            const long = side % 2 ? a : b, turn = side * Math.PI / 2, cos = Math.cos(turn), sin = Math.sin(turn);
            const spin = (x, y, nx, ny) => [x * cos - y * sin, x * sin + y * cos, nx * cos - ny * sin, nx * sin + ny * cos];
            const out = side % 2 ? h : w;
            if (d < 2 * long) return spin(out, d - long, 1, 0);
            d -= 2 * long;
            if (d < arc) {
                const t = d / r;
                return spin(out - r + r * Math.cos(t), long + r * Math.sin(t), Math.cos(t), Math.sin(t));
            }
            d -= arc;
        }
        return [w, -b, 1, 0];
    };
    // Light from the upper left, with a weaker one from the right.
    const lit = (nx, ny) => Math.min(1, .34 + .6 * Math.max(0, ny * .8 - nx * .6) + .5 * Math.max(0, nx * .9 + ny * .2));
    // The front edge of the metal frame.
    const rim = (x, y, w, h, r, wide) => () => {
        const [s, t] = even(), [px, py, nx, ny] = round(w, h, r, s);
        return [x + px - nx * t * wide, y + py - ny * t * wide, 0, lit(nx, ny)];
    };
    // The frame's side and back edge, only where the viewer can see them: the right side and the top.
    const side = (x, y, w, h, r, deep, edge) => () => {
        for (;;) {
            const [s, t] = even(), [px, py, nx, ny] = round(w, h, r, s);
            if ((nx < .2 && ny < .5) || ny < -.3 || nx < -.3) continue;
            const l = edge ? .75 : (.1 + .4 * Math.max(0, nx) * (.6 + .4 * py / h) + .2 * Math.max(0, ny)) * (t < .18 ? 2 : 1);
            return [x + px, y + py, -deep * (edge ? 1 : t), l];
        }
    };
    // A flat quad, corners in order; `shade` gets how far across and down the dot is.
    const quad = (a, b, c, d, shade) => () => {
        const [u, v] = even();
        const p = [0, 1, 2].map((i) => (a[i] * (1 - u) + b[i] * u) * (1 - v) + (d[i] * (1 - u) + c[i] * u) * v);
        return p.concat(shade(u, v));
    };
    // A faint pool of light on the table under a device.
    const pool = (y, w, deep) => () => {
        const [s, t] = even(), r = Math.sqrt(s), turn = t * Math.PI * 2;
        return [r * w * Math.cos(turn), y, r * deep * Math.sin(turn), .2 * (1 - r)];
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

    // A 19.5:9 phone, 8 mm thick to scale: metal frame, thin black bezel, camera hole, buttons on the right.
    const deep = .11, key = (y0, y1) => quad([.48, y1, -.03], [.503, y1, -.04], [.503, y0, -.04], [.48, y0, -.03], (u) => u > .6 ? 1 : .6);
    const phone = [
        [66, screen(phoneArt, 0, 0, .447, .972, .11, .002)],
        [11, rim(0, 0, .478, 1, .14, .016)],
        [7, side(0, 0, .478, 1, .14, deep)],
        [3, side(0, 0, .478, 1, .14, deep, true)],
        [.5, () => { const turn = Math.random() * Math.PI * 2; return [.027 * Math.cos(turn), .893 + .027 * Math.sin(turn), .006, .75]; }],
        [.8, key(.3, .54)], [.5, key(.08, .2)],
        [4, pool(-1.13, .62, .3)],
    ];
    // A 16:9 television with a hair-thin bezel, a slightly deeper chin, and a neck on a flat foot.
    const foot = -.88, front = .14, back = -.24;
    const tv = [
        [66, screen(tvArt, 0, .1, 1.282, .721, .008, .002)],
        [9, rim(0, .093, 1.3, .745, .022, .011)],
        [3, side(0, .093, 1.3, .745, .022, .09)],
        [2, side(0, .093, 1.3, .745, .022, .09, true)],
        [3.5, quad([-.085, -.65, -.07], [.085, -.65, -.07], [.11, foot, -.07], [-.11, foot, -.07], (u, v) => (u < .08 || u > .92 ? 1 : .2 + .4 * u) * (.4 + .6 * v))],
        [5, quad([-.5, foot, back], [.5, foot, back], [.56, foot, front], [-.56, foot, front], (u, v) => v < .05 ? .5 : .1 + .34 * v * v)],
        [2.2, quad([-.56, foot, front], [.56, foot, front], [.56, foot - .022, front], [-.56, foot - .022, front], (u, v) => v < .4 ? 1 : .45)],
        [.6, quad([.56, foot, front], [.5, foot, back], [.5, foot - .022, back], [.56, foot - .022, front], () => .55)],
        [4, pool(foot - .03, 1.25, .5)],
    ];

    // The logo's own corners, with the wing tips lifted towards the viewer.
    const v = (x, y, z) => [(x - 98) / 62, (100 - y) / 62, z];
    const plane = [[58, tri(v(30, 40, .5), v(160, 100, 0), v(50, 100, -.12), 1)], [42, tri(v(60, 108, -.12), v(160, 104, 0), v(50, 160, .5), .5)]];

    const data = new Float32Array(COUNT * 16);
    const shapes = [phone, plane, tv].map(fill);
    for (let i = 0; i < COUNT; i++) data.set([...shapes[0][i], ...shapes[1][i], ...shapes[2][i], Math.random(), Math.random(), Math.random(), Math.random()], i * 16);

    const VERT = `
        attribute vec4 phone, plane, tv, rnd;
        uniform float clock, unit, dpr, clear;   // clear: the text's side of the gap beside it, which the dots fade out before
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
            b = turn(b, -.28 + fly * .56, .5 * sin(fly * 6.28));
            float up = .12 + .1 * sin(clock * 1.1);
            b.xy = mat2(cos(up), sin(up), -sin(up), cos(up)) * b.xy + vec2(mix(-.3, .3, fly), .06 * sin(clock * 1.6));
            vec3 c = turn(tv.xyz, -.3 + sway * .14, .13);

            // Each shape about its own middle and sized to fill the same square: half its longer side is 1.14,
            // as the plane's. Measured as for the app's dots (qrdots/DotsMath.kt).
            a.xy = (a.xy - vec2(.03, -.065)) * 1.032;
            b.xy -= vec2(-.26, -.05);
            c.xy = (c.xy - vec2(.08, -.055)) * .864;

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
            light *= smoothstep(clear, clear + 32. * dpr * (1. + toPlane * (1. - toTv)), at.x);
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
    const fit = new ResizeObserver(() => {
        const w = canvas.clientWidth, h = canvas.clientHeight, side = Math.min(stage.offsetWidth, stage.offsetHeight);
        const left = stage.offsetLeft, beside = getComputedStyle(stage).position === 'absolute'; // the words are at its left
        dpr = Math.min(devicePixelRatio || 1, 2);
        canvas.width = w * dpr; canvas.height = h * dpr;
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform1f(at.dpr, dpr);
        gl.uniform1f(at.clear, beside ? (left - 32) * dpr : -99999);
        gl.uniform2f(at.size, canvas.width, canvas.height);
        gl.uniform2f(at.centre, (left + stage.offsetWidth / 2) * dpr, (stage.offsetTop + stage.offsetHeight / 2) * dpr);
        gl.uniform1f(at.unit, side / 2 / 1.14 * dpr);
        draw();
    });
    // The room too: "Open Glide" shows up late and takes some of it.
    fit.observe(canvas); fit.observe(stage);
    new IntersectionObserver(([entry]) => { seen = entry.isIntersecting; run(); }).observe(canvas);
    const hero = canvas.parentElement;
    hero.addEventListener('pointermove', (e) => { const r = canvas.getBoundingClientRect(); touch = [e.clientX - r.left, e.clientY - r.top]; });
    ['pointerleave', 'pointerup', 'pointercancel'].forEach((name) => hero.addEventListener(name, () => { touch = [-9999, -9999]; }));
    button.hidden = false;
    button.addEventListener('click', () => { paused = !paused; run(); });
    calm.addEventListener('change', () => { paused = calm.matches; run(); });
})();
