/* eslint-env browser */
// The shapes of the QR screens' dots, copied from the approved mock-up's renderer. gen.js runs this
// in a headless browser and stores the points, so Android never draws the art itself.
// eslint-disable-next-line no-unused-vars, @typescript-eslint/no-unused-vars -- gen.js calls it in the browser
const qrShapes = (light, COUNT) => {
  let step = 0, seed = 7;
  const even = () => { step += 1; return [(step * .7548776662) % 1, (step * .5698402910) % 1]; };
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const tone = (l) => light ? .06 + .94 * (1 - l) : l;
  const paint = (w, h, art) => {
    const s = document.createElement('canvas'); s.width = w; s.height = h;
    const c = s.getContext('2d', { willReadFrequently: true });
    c.fillStyle = '#000'; c.fillRect(0, 0, w, h); art(c, w, h);
    const d = c.getImageData(0, 0, w, h).data;
    return (u, v) => tone(d[(Math.min(h - 1, Math.floor(v * h)) * w + Math.min(w - 1, Math.floor(u * w))) * 4] / 255);
  };
  const grey = (l, a = 1) => { const k = Math.floor(l * 255); return 'rgba(' + k + ',' + k + ',' + k + ',' + a + ')'; };
  const fade = (c, x0, y0, x1, y1, stops) => { const g = c.createLinearGradient(x0, y0, x1, y1); stops.forEach(([p, l, a]) => g.addColorStop(p, grey(l, a))); return g; };
  const card = (c, x, y, w, h, r, f) => { c.beginPath(); c.roundRect(x, y, w, h, r); c.fillStyle = f; c.fill(); };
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
      c.beginPath(); line(); c.strokeStyle = grey(edge); c.lineWidth = h * .016; c.stroke();
    });
    c.fillStyle = fade(c, 0, y + h * .71, 0, y + h, [[0, .3], [1, .05]]); c.fillRect(x, y + h * .71, w, h * .29);
    for (let i = 0; i < 9; i++) { const wide = w * (.2 - i * .016) * (i % 2 ? .65 : 1); c.fillStyle = grey(1, .75 - i * .07); c.fillRect(sx - wide / 2, y + h * (.73 + i * .029), wide, h * .011); }
    c.restore();
  };
  const phoneArt = () => paint(450, 980, (c, w, h) => {
    scene(c, 0, 0, w, h * .47, .66);
    c.fillStyle = fade(c, 0, h * .3, 0, h * .47, [[0, 0, 0], [1, 0, 1]]); c.fillRect(0, h * .3, w, h * .18);
    card(c, 34, h * .42, 230, 34, 10, grey(1)); card(c, 34, h * .468, 150, 18, 8, grey(.55));
    card(c, 34, h * .505, w - 68, 68, 34, grey(.95));
    c.fillStyle = '#000'; c.beginPath(); c.moveTo(208, h * .505 + 18); c.lineTo(250, h * .505 + 34); c.lineTo(208, h * .505 + 50); c.fill();
    card(c, 34, h * .61, 170, 20, 9, grey(.8));
    [.2, .52, .8].forEach((sun, i) => { const px = 34 + i * 132; c.save(); c.beginPath(); c.roundRect(px, h * .645, 118, 168, 14); c.clip(); scene(c, px, h * .645, 118, 168, sun); c.restore(); });
    c.fillStyle = grey(.13); c.fillRect(0, h * .875, w, h * .125);
    [.2, .5, .8].forEach((p, i) => card(c, w * p - 20, h * .9, 40, 36, i === 1 ? 18 : 9, grey(i ? .5 : 1)));
    card(c, w * .34, h - 26, w * .32, 10, 5, grey(.9));
    c.fillStyle = '#000'; c.beginPath(); c.arc(w / 2, 40, 24, 0, 7); c.fill();
  });
  const screen = (art, x, y, w, h, r, z) => () => {
    for (;;) {
      const [s, t] = even(), px = (s * 2 - 1) * w, py = (t * 2 - 1) * h, qx = Math.abs(px) - w + r, qy = Math.abs(py) - h + r;
      if (Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) > r) continue;
      const l = art(s, 1 - t);
      if ((step * .6180339887) % 1 < .3 + .7 * l) return [x + px, y + py, z, l ** 1.15];
    }
  };
  const round = (w, h, r, s) => {
    const a = w - r, b = h - r, arc = r * Math.PI / 2;
    let d = s * (4 * (a + b) + 4 * arc);
    for (let side = 0; side < 4; side++) {
      const long = side % 2 ? a : b, turn = side * Math.PI / 2, cos = Math.cos(turn), sin = Math.sin(turn);
      const spin = (x, y, nx, ny) => [x * cos - y * sin, x * sin + y * cos, nx * cos - ny * sin, nx * sin + ny * cos], out = side % 2 ? h : w;
      if (d < 2 * long) return spin(out, d - long, 1, 0);
      d -= 2 * long;
      if (d < arc) { const t = d / r; return spin(out - r + r * Math.cos(t), long + r * Math.sin(t), Math.cos(t), Math.sin(t)); }
      d -= arc;
    }
    return [w, -b, 1, 0];
  };
  const lit = (nx, ny) => Math.min(1, .34 + .6 * Math.max(0, ny * .8 - nx * .6) + .5 * Math.max(0, nx * .9 + ny * .2));
  const rim = (x, y, w, h, r, wide, z = 0) => () => { const [s, t] = even(), [px, py, nx, ny] = round(w, h, r, s); return [x + px - nx * t * wide, y + py - ny * t * wide, z, lit(nx, ny)]; };
  const side = (x, y, w, h, r, deep, edge, z = 0) => () => {
    for (;;) {
      const [s, t] = even(), [px, py, nx, ny] = round(w, h, r, s);
      if ((nx < .2 && ny < .5) || ny < -.3 || nx < -.3) continue;
      return [x + px, y + py, z - deep * (edge ? 1 : t), edge ? .75 : (.1 + .4 * Math.max(0, nx) * (.6 + .4 * py / h) + .2 * Math.max(0, ny)) * (t < .18 ? 2 : 1)];
    }
  };
  const quad = (a, b, c, d, shade) => () => {
    for (;;) {
      const [u, v] = even(), l = shade(u, v);
      if ((step * .6180339887) % 1 > .35 + .65 * l) continue;
      return [0, 1, 2].map((i) => (a[i] * (1 - u) + b[i] * u) * (1 - v) + (d[i] * (1 - u) + c[i] * u) * v).concat(l);
    }
  };
  const edge = (a, b, l = 1) => () => { const [u] = even(); return [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * u + (rand() - .5) * .014).concat(l); };
  const pool = (y, w, deep) => () => { const [s, t] = even(), r = Math.sqrt(s), q = t * Math.PI * 2; return [r * w * Math.cos(q), y, r * deep * Math.sin(q), .2 * (1 - r)]; };
  const tri = (a, b, c, l) => () => { let [u, v] = even(); if (u + v > 1) { u = 1 - u; v = 1 - v; } return [0, 1, 2].map((i) => a[i] + u * (b[i] - a[i]) + v * (c[i] - a[i])).concat(l); };
  const fill = (parts) => {
    const total = parts.reduce((s, p) => s + p[0], 0), out = [];
    parts.forEach(([share, sample], i) => { const n = i === parts.length - 1 ? COUNT - out.length : Math.round(COUNT * share / total); for (let k = 0; k < n; k++) out.push(sample()); });
    out.sort((p, q) => p[0] - q[0]);
    const col = COUNT / 60, all = [];
    for (let i = 0; i < 60; i++) all.push(...out.slice(i * col, (i + 1) * col).sort((p, q) => p[1] - q[1]));
    return all;
  };
  // A box seen from above its right corner: three faces and its edges.
  const box = (w, h, d, front, flank, top) => {
    const H = [-w, -h, -d];
    const p = (x, y, z) => [x * w, y * h, z * d], A = p(-1, 1, 1), B = p(1, 1, 1), C = p(1, -1, 1), D = p(-1, -1, 1), E = p(1, 1, -1), G = p(-1, 1, -1);
    return [[40, quad(A, B, C, D, front)], [19, quad(G, A, D, H, flank)], [16, quad(G, E, B, A, top)],
      ...[[A, B], [B, C], [C, D], [D, A], [A, G], [G, H], [H, D], [B, E], [G, E]].map(([a, b]) => [2, edge(a, b)]), [3, pool(-h - .04, w * 1.5, d * 1.4)]];
  };
  const SHAPES = {
    phone: () => { const key = (y0, y1) => quad([.48, y1, -.03], [.503, y1, -.04], [.503, y0, -.04], [.48, y0, -.03], () => .9);
      return [[66, screen(phoneArt(), 0, 0, .447, .972, .11, .002)], [11, rim(0, 0, .478, 1, .14, .016)], [7, side(0, 0, .478, 1, .14, .11)], [3, side(0, 0, .478, 1, .14, .11, true)], [.8, key(.3, .54)], [.5, key(.08, .2)], [4, pool(-1.13, .62, .3)]]; },
    tv: () => { const art = paint(1280, 720, (c, w, h) => {
        scene(c, 0, 0, w, h, .7);
        c.fillStyle = fade(c, 0, 0, w * .6, 0, [[0, 0, .85], [1, 0, 0]]); c.fillRect(0, 0, w, h);
        c.fillStyle = fade(c, 0, h * .66, 0, h * .9, [[0, 0, 0], [1, 0, .9]]); c.fillRect(0, h * .66, w, h * .34);
        card(c, 72, 160, 430, 62, 14, grey(1)); card(c, 72, 250, 360, 24, 11, grey(.7)); card(c, 72, 292, 290, 24, 11, grey(.7));
        card(c, 72, 348, 210, 70, 33, grey(1)); card(c, 302, 348, 170, 70, 33, grey(.32));
        [.3, .8, .5, .2, .65, .4].forEach((sun, i) => { const px = 72 + i * 222, py = 516, big = i ? 0 : 8; c.save(); c.beginPath(); c.roundRect(px - big, py - big, 200 + big * 2, 122 + big * 2, 14); c.clip(); scene(c, px - big, py - big, 200 + big * 2, 122 + big * 2, sun); c.restore();
          if (!i) { c.strokeStyle = grey(1); c.lineWidth = 9; c.beginPath(); c.roundRect(px - 16, py - 16, 232, 154, 20); c.stroke(); } });
      }), f = -.88;
      return [[66, screen(art, 0, .1, 1.282, .721, .008, .002)], [9, rim(0, .093, 1.3, .745, .022, .014)], [3, side(0, .093, 1.3, .745, .022, .09)], [2, side(0, .093, 1.3, .745, .022, .09, true)],
        [3.5, quad([-.085, -.65, -.07], [.085, -.65, -.07], [.11, f, -.07], [-.11, f, -.07], (u, v) => (u < .08 || u > .92 ? 1 : .2 + .4 * u) * (.4 + .6 * v))],
        [5, quad([-.5, f, -.24], [.5, f, -.24], [.56, f, .14], [-.56, f, .14], (u, v) => v < .05 ? .5 : .1 + .34 * v * v)],
        [2.2, quad([-.56, f, .14], [.56, f, .14], [.56, f - .022, .14], [-.56, f - .022, .14], () => .9)], [4, pool(f - .03, 1.25, .5)]]; },
    // A chat with a video in it: the video's bubble, and a line of text under it.
    chat: () => { const film = paint(800, 520, (c, w, h) => { scene(c, 0, 0, w, h, .74);
          c.fillStyle = grey(0, .62); c.beginPath(); c.arc(w / 2, h / 2, 96, 0, 7); c.fill(); c.strokeStyle = grey(1); c.lineWidth = 12; c.stroke();
          c.fillStyle = grey(1); c.beginPath(); c.moveTo(w / 2 - 30, h / 2 - 48); c.lineTo(w / 2 + 52, h / 2); c.lineTo(w / 2 - 30, h / 2 + 48); c.fill();
          card(c, 36, h - 66, 110, 34, 17, grey(.95)); }),
        line = paint(560, 170, (c, w, h) => { c.fillStyle = grey(.2); c.fillRect(0, 0, w, h); card(c, 48, 44, 420, 28, 14, grey(1)); card(c, 48, 98, 280, 28, 14, grey(.7)); });
      return [[60, screen(film, -.1, .27, 1.0, .65, .16, .002)], [11, rim(-.1, .27, 1.03, .68, .19, .022)], [4, side(-.1, .27, 1.03, .68, .19, .12)], [2, side(-.1, .27, 1.03, .68, .19, .12, true)],
        [14, screen(line, .47, -.74, .56, .17, .15, .14)], [5, rim(.47, -.74, .59, .2, .18, .018, .138)], [1.6, side(.47, -.74, .59, .2, .18, .12, true, .138)],
        [2.4, tri([-1.11, -.2, 0], [-1.11, -.62, 0], [-.72, -.41, 0], .8)], [.8, edge([-1.12, -.2, 0], [-1.12, -.63, 0])], [.8, edge([-1.12, -.63, 0], [-.72, -.41, 0])], [1.2, tri([1.05, -.72, .13], [1.13, -1.02, .13], [.84, -.94, .13], .9)]]; },
    // An addon: a parcel, taped shut, with a label.
    parcel: () => { const front = paint(400, 400, (c, w, h) => { c.fillStyle = fade(c, 0, 0, w, h, [[0, .4], [1, .16]]); c.fillRect(0, 0, w, h); card(c, 168, 0, 64, 118, 3, grey(.95));
          card(c, 48, 222, 190, 130, 12, grey(.95)); c.fillStyle = '#000'; c.beginPath(); c.moveTo(78, 252); c.lineTo(124, 287); c.lineTo(78, 322); c.fill(); card(c, 144, 262, 70, 12, 6, grey(0)); card(c, 144, 288, 70, 12, 6, grey(0)); card(c, 144, 314, 44, 12, 6, grey(0)); }),
        top = paint(400, 400, (c, w, h) => { c.fillStyle = grey(.55); c.fillRect(0, 0, w, h); card(c, 168, 0, 64, h, 0, grey(1)); c.fillStyle = '#000'; c.fillRect(198, 0, 5, h); });
      return box(.74, .66, .74, front, (u, v) => tone(.2 - .12 * v), top); },
    // A home server: four drives behind their doors, lights on the left.
    server: () => { const front = paint(520, 560, (c, w, h) => { c.fillStyle = grey(.1); c.fillRect(0, 0, w, h);
          for (let i = 0; i < 4; i++) { const y = 40 + i * 122; card(c, 118, y, 362, 106, 12, fade(c, 118, 0, 480, 0, [[0, .95], [1, .55]])); card(c, 138, y + 40, 26, 26, 13, grey(0)); for (let k = 0; k < 9; k++) card(c, 236 + k * 25, y + 24, 9, 58, 4, grey(0)); }
          [1, 1, .5, .5].forEach((l, i) => { c.fillStyle = grey(l); c.beginPath(); c.arc(60, 76 + i * 52, 12, 0, 7); c.fill(); });
          c.strokeStyle = grey(1); c.lineWidth = 7; c.beginPath(); c.arc(60, h - 84, 22, 0, 7); c.stroke(); });
      return box(.72, .78, .66, front, (u, v) => tone((u > .25 && u < .75 && v > .2 && v < .8 && Math.floor(v * 24) % 2 ? .5 : .2) - .08 * v), () => tone(.5)); },
  };
  const wing = (x, y, z) => [(x - 98) / 62, (100 - y) / 62, z];
  const plane = [[58, tri(wing(30, 40, .5), wing(160, 100, 0), wing(50, 100, -.12), 1)], [42, tri(wing(60, 108, -.12), wing(160, 104, 0), wing(50, 160, .5), .5)]];
  // In the order the app reads them. Each starts its own sequence, so one shape can change alone.
  return ['phone', 'plane', 'tv', 'chat', 'parcel', 'server'].map((name) => {
    step = 0; seed = 7;
    return fill(name === 'plane' ? plane : SHAPES[name]());
  });
};
