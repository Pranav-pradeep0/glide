/* eslint-env browser, es2021 */
// The shapes the dots fold into. Each dot is 8 numbers: x, y, z, light, u, v, kind, size.
// kind: 0 plain light, 1 coloured by the shape's first picture, 2 by its second, 3 the plane's trail.
// The chat, parcel and server are Glide's own dot art (scripts/qr-dots/shapes.js in the app).
// Also runs as a worker, so building tens of thousands of dots never holds the page up.
(() => {
  const PHONE = { hw: .4616, hh: 1, r: .145, sw: .4366, sh: .975, sr: .121, deep: .1 };
  const WIDE = { hw: 1, hh: .4616, r: .145, sw: .975, sh: .4366, sr: .121, deep: .1 };
  const TV = { hw: 1.297, hh: .737, r: .03, sw: 1.28, sh: .72, sr: .016, deep: .07 };

  const WALL = { hw: 3.2, hh: 1.8, r: .001, sw: 3.2, sh: 1.8, sr: .001, deep: 0, bare: 1 };

  // The app's own startup sign (logo_morph_bar1/2.xml): two upright bars with slanted ends. Corner by corner
  // each bar becomes a wing: top left the tail, top right the nose, both bottom corners the wing's third point.
  // `u` runs across a bar and `v` down it. Gives x, y and the place in the bar's picture.
  self.glideBar = (second, u, v) => {
    const x = (second ? 99.9 : 46.25) + 34.1 * u, y = 40 + 15 * u + v * (120 - 30 * u);
    return [(x - 98) / 62, (100 - y) / 62, (second ? .5 : .52) + (u - .5) * .147, .06 + (y - 40) / 120 * .86];
  };

  self.glideDevices = { phone: PHONE, wide: WIDE, tv: TV, wall: WALL };
  self.glideShape = (name, COUNT) => {
    let step = 0, seed = 7;
    const fat = Math.sqrt(30000 / COUNT);  // fewer dots, bigger dots
    const even = () => { step += 1; return [(step * .7548776662) % 1, (step * .5698402910) % 1]; };
    const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const paint = (w, h, art) => {
      const s = self.OffscreenCanvas ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
      const c = s.getContext('2d', { willReadFrequently: true });
      c.fillStyle = '#000'; c.fillRect(0, 0, w, h); art(c, w, h);
      const d = c.getImageData(0, 0, w, h).data;
      return (u, v) => d[(Math.min(h - 1, Math.floor(v * h)) * w + Math.min(w - 1, Math.floor(u * w))) * 4] / 255;
    };
    const grey = (l, a = 1) => { const k = Math.floor(l * 255); return `rgba(${k},${k},${k},${a})`; };
    const fade = (c, x0, y0, x1, y1, stops) => { const g = c.createLinearGradient(x0, y0, x1, y1); stops.forEach(([p, l, a]) => g.addColorStop(p, grey(l, a))); return g; };
    const card = (c, x, y, w, h, r, f) => { c.beginPath(); c.roundRect(x, y, w, h, r); c.fillStyle = f; c.fill(); };
    const inside = (px, py, w, h, r) => {
      const qx = Math.abs(px) - w + r, qy = Math.abs(py) - h + r;
      return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) <= r;
    };
    const screen = (art, x, y, w, h, r, z, look) => () => {
      for (;;) {
        const [s, t] = even(), px = (s * 2 - 1) * w, py = (t * 2 - 1) * h;
        if (!inside(px, py, w, h, r)) continue;
        const l = art ? art(s, 1 - t) : 1;
        if ((step * .6180339887) % 1 < .3 + .7 * l) return look ? look(x + px, y + py, z, l, s, 1 - t) : [x + px, y + py, z, l ** 1.15];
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
    const tri = (a, b, c, l) => () => { let [u, v] = even(); if (u + v > 1) { u = 1 - u; v = 1 - v; } return [0, 1, 2].map((i) => a[i] + u * (b[i] - a[i]) + v * (c[i] - a[i])).concat(l); };

    // Sorted into columns, so a dot's neighbours stay its neighbours from shape to shape.
    const pack = (dots) => {
      while (dots.length < COUNT) { const from = dots[Math.floor(rand() * dots.length)], p = from.slice(); p[3] = 0; p.bar = from.bar; dots.push(p); }
      dots.sort((p, q) => p[0] - q[0]);
      const col = COUNT / 60, out = new Float32Array(COUNT * 8);
      for (let i = 0; i < 60; i++) {
        dots.slice(Math.round(i * col), Math.round((i + 1) * col)).sort((p, q) => p[1] - q[1])
          .forEach((p, k) => { const at = (Math.round(i * col) + k) * 8; const v = name === 'pause' ? p.bar : p; for (let j = 0; j < 8; j++) out[at + j] = v[j] ?? (j === 7 ? 1 : 0); });
      }
      return out;
    };
    const fill = (parts) => {
      const total = parts.reduce((s, p) => s + p[0], 0), out = [];
      parts.forEach(([share, sample], i) => { const n = i === parts.length - 1 ? COUNT - out.length : Math.round(COUNT * share / total); for (let k = 0; k < n; k++) out.push(sample()); });
      return pack(out);
    };
    // Even rows of dots over a flat area, as many as fit in `n`; `keep` says which are inside.
    const rows = (x0, y0, x1, y1, area, n, make) => {
      const gap = Math.sqrt(area / n / .866), out = [];
      let odd = 0;
      for (let y = y0 + gap / 2; y < y1; y += gap * .866, odd ^= 1) for (let x = x0 + (odd ? gap : gap / 2); x < x1; x += gap) { const p = make(x, y, gap); if (p) out.push(p); }
      return out;
    };

    // A device: its picture in even rows, then the metal round it.
    const device = (d) => {
      const n = Math.round(COUNT * .86);
      const dots = rows(-d.sw, -d.sh, d.sw, d.sh, 4 * d.sw * d.sh, n, (x, y, gap) =>
        inside(x, y, d.sw, d.sh, d.sr) && [x, y, .002, 1, (x / d.sw + 1) / 2, (1 - y / d.sh) / 2, 1, gap * .92]);
      const rest = COUNT - dots.length;
      for (let i = 0; i < rest; i++) {
        const [px, py, nx, ny] = round(d.hw, d.hh, d.r, i / rest * .99999), back = i % 4 === 3 ? 1 : i % 4 === 1 ? .5 : 0;
        dots.push([px, py, -d.deep * back, (back ? .3 : .75) * lit(nx, ny), 0, 0, 0, .0065 * fat]);
      }
      return pack(dots.slice(0, COUNT));
    };

    if (name === 'phone') return device(PHONE);
    if (name === 'wide') return device(WIDE);
    if (name === 'tv') return device(TV);

    if (name === 'plane' || name === 'pause') {
      // The logo's two wings in the logo's own units, tips lifted. Loose dots leave at the tail.
      const at = (x, y, z) => [(x - 98) / 62, (100 - y) / 62, z];
      const cut = (p, a, b, c) => { const s = (q, m, n) => (q[0] - n[0]) * (m[1] - n[1]) - (m[0] - n[0]) * (q[1] - n[1]), e = [s(p, a, b), s(p, b, c), s(p, c, a)]; return e.every((v) => v >= 0) || e.every((v) => v <= 0); };
      const wing = (a, b, c, za, zb, zc, n, kind, uv) => {
        const area = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
        const det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
        return rows(30, 40, 160, 160, area, n, (x, y, gap) => {
          if (!cut([x, y], a, b, c)) return null;
          const i = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / det, j = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / det;
          const loose = Math.max(0, .42 - (x - 30) / 130) / .42;
          const dot = [...at(x, y, i * za + j * zb + (1 - i - j) * zc), rand() < loose ** 1.5 * .8 ? 1 + loose : 1, ...uv(x, y), kind, gap / 62 * .9];
          const v = 1 - i - j, [bx, by, bu, bv] = self.glideBar(kind === 2, j / Math.max(1e-6, 1 - v), v); // the same dot in the pause sign
          dot.bar = [bx, by, 0, 1, bu, bv, kind, gap / 62 * .95];
          return dot;
        });
      };
      const n = COUNT * .74;
      const dots = [
        ...wing([30, 40], [160, 100], [50, 100], .42, 0, -.1, n * .56, 1, (x, y) => [.52 + (x - 86) / 112, .4 + (y - 82) / 63]),
        ...wing([60, 108], [160, 104], [50, 160], -.1, 0, .42, n * .44, 2, (x, y) => [.35 + (x - 80) / 102, .66 + (y - 124) / 60]),
      ];
      while (dots.length < COUNT) {
        const lane = Math.floor(rand() * 17) / 16, y = 62 + lane * 78, top = y < 104;
        dots.push([...at(50 + rand() * 18, y + (rand() - .5) * 1.2, .2 * Math.abs(lane - .5)), .9, rand(), lane, 3, .0125 * fat]);
        dots[dots.length - 1].bar = [top ? -.5 : .3, 0, 0, 0, 0, 0, 0, .004];
      }
      return pack(dots.slice(0, COUNT));
    }

    if (name === 'wall') {
      const out = rows(-3.2, -1.8, 3.2, 1.8, 6.4 * 3.6, COUNT, (x, y, gap) => [x, y, 0, 1, x / 6.4 + .5, .5 - y / 3.6, 1, gap * .9]);
      return pack(out.slice(0, COUNT));
    }

    // A box seen from above its left corner. Its faces are even rows of dots; `paintAt` colours them.
    const box = (w, h, d, faces) => {
      const p = (x, y, z) => [x * w, y * h, z * d], out = [], n = COUNT * .93;
      const [A, B, C, D, E, F, G] = [p(-1, 1, 1), p(1, 1, 1), p(1, -1, 1), p(-1, -1, 1), p(1, 1, -1), p(1, -1, -1), p(-1, 1, -1)];
      const sides = [[A, B, D, 2 * w, 2 * h, faces[0]], [B, E, C, 2 * d, 2 * h, faces[1]], [G, E, A, 2 * w, 2 * d, faces[2]]], area = sides.reduce((s, f) => s + f[3] * f[4], 0);
      sides.forEach(([o, r, b, wide, high, at]) => out.push(...rows(0, 0, wide, high, wide * high, n * wide * high / area, (x, y, gap) => {
        const u = x / wide, v = y / high, [l, tu = 0, tv = 0, kind = 0] = at(u, v);
        return l > .02 && [...[0, 1, 2].map((i) => o[i] + (r[i] - o[i]) * u + (b[i] - o[i]) * v), l, tu, tv, kind, gap * .82];
      })));
      [[A, B], [B, C], [C, D], [D, A], [A, G], [G, E], [E, F], [F, C], [B, E]].forEach(([a, b]) => { const line = edge(a, b, .8); for (let i = 0; i < COUNT * .0072; i++) out.push([...line(), 0, 0, 0, .0085]); });
      return pack(out.slice(0, COUNT));
    };
    if (name === 'chat') {
      const line = paint(560, 170, (c, w, h) => { c.fillStyle = grey(.2); c.fillRect(0, 0, w, h); card(c, 48, 44, 420, 28, 14, grey(1)); card(c, 48, 98, 280, 28, 14, grey(.7)); });
      const film = (x, y, z, l, u, v) => {
        const px = (u - .5) * 1.54, py = v - .5, r = Math.hypot(px, py), play = px > -.06 && px < .1 && Math.abs(py) < (.1 - px) * .6;
        if (play || (r > .165 && r < .19)) return [x, y, .03, 1, 0, 0, 0, .013 * fat];
        return [x, y, z, r < .165 ? .3 : 1, .5 + (u - .5) * .865, v, 1, .013 * fat];
      };
      return fill([[62, screen(null, -.1, .27, 1.0, .65, .16, .002, film)], [9, rim(-.1, .27, 1.03, .68, .19, .022)], [3, side(-.1, .27, 1.03, .68, .19, .12)], [2, side(-.1, .27, 1.03, .68, .19, .12, true)],
        [14, screen(line, .47, -.74, .56, .17, .15, .14)], [5, rim(.47, -.74, .59, .2, .18, .018, .138)], [1.6, side(.47, -.74, .59, .2, .18, .12, true, .138)],
        [2.4, tri([-1.11, -.2, 0], [-1.11, -.62, 0], [-.72, -.41, 0], .8)], [.8, edge([-1.12, -.2, 0], [-1.12, -.63, 0])], [.8, edge([-1.12, -.63, 0], [-.72, -.41, 0])], [1.2, tri([1.05, -.72, .13], [1.13, -1.02, .13], [.84, -.94, .13], .9)]]);
    }
    if (name === 'parcel') {
      // The film shows on the box; tape and label stay white.
      const front = paint(400, 400, (c, w, h) => { card(c, 172, 0, 56, 112, 3, grey(.95)); card(c, 44, 236, 180, 120, 12, grey(.95));
        c.fillStyle = '#000'; c.beginPath(); c.moveTo(74, 264); c.lineTo(116, 296); c.lineTo(74, 328); c.fill(); [270, 294, 318].forEach((y, i) => card(c, 136, y - 4, i === 2 ? 40 : 66, 11, 5, grey(0))); });
      const label = (u, v) => v > .59 && v < .89 && u > .11 && u < .56;
      return box(.72, .64, .72, [
        (u, v) => front(u, v) > .5 ? [1] : label(u, v) ? [0] : [.8, .235 + u * .53, .06 + v * .84, 1],
        (u, v) => [.42, .765 - u * .4, .06 + v * .84, 1],
        (u, v) => Math.abs(u - .5) < .07 ? [Math.abs(u - .5) < .006 ? 0 : 1] : [.34, .235 + u * .53, .3 - v * .24, 1],
      ]);
    }
    // A home server: a film behind each of its four drives.
    const front = paint(520, 560, (c, w, h) => {
      for (let i = 0; i < 4; i++) card(c, 112, 34 + i * 125, 372, 108, 14, grey(1));
      c.fillStyle = grey(.5); [1, 1, .4, .4].forEach((l, i) => { c.fillStyle = grey(l === 1 ? .5 : .2); c.beginPath(); c.arc(56, 70 + i * 48, 12, 0, 7); c.fill(); });
      c.strokeStyle = grey(.5); c.lineWidth = 8; c.beginPath(); c.arc(56, h - 78, 22, 0, 7); c.stroke(); });
    return box(.74, .78, .62, [
      (u, v) => { const l = front(u, v); if (l < .1) return [.07]; if (l < .9) return [l * 2]; const i = Math.floor((v * 560 - 34) / 125), x = (u * 520 - 112) / 372, y = ((v * 560 - 34) % 125) / 108; return [1, .2965 + x * .407, .04 + (i * 125 + y * 108) / 483 * .92, 1]; },
      (u, v) => [u > .22 && u < .78 && v > .18 && v < .82 && Math.floor(v * 26) % 2 ? .34 : .1],
      () => [.16],
    ]);
  };
  if (!self.document) self.onmessage = ({ data: [name, count] }) => { const dots = self.glideShape(name, count); self.postMessage([name, dots], [dots.buffer]); };
})();
