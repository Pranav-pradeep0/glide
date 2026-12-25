/* eslint-env browser, es2021 */
// The shot list: what floats over the sea at each point of the scroll, where the camera is, and which
// words are up. One unit of `t` is one screen of scrolling.
(() => {
  const F = window.glideFilm;
  if (!F) return;
  const { gl, canvas, root, query, small, clamp, mix, ease, span, mul, pose, undo, set, image, film, none } = F;
  const D = window.glideDevices;
  // The height with a phone browser's bars tucked away. It stays the same while they come and go, so one
  // screen of scrolling always means the same distance.
  const high = () => canvas.clientHeight || innerHeight;
  const tall = () => innerWidth / innerHeight < .8;

  // Keyed values: [[t, value], …], eased between keys.
  const key = (keys, t) => {
    if (t <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) if (t < keys[i][0]) {
      const [a, x] = keys[i - 1], [b, y] = keys[i], k = (t - a) / (b - a), e = k * k * (3 - 2 * k);
      return Array.isArray(x) ? x.map((v, j) => mix(v, y[j], e)) : mix(x, y, e);
    }
    return keys[keys.length - 1][1];
  };
  const FULL = [0, 0, 1, 1];
  const cropTo = (p, aspect) => { const a = p.w ? p.w / p.h : aspect; return a > aspect ? [(1 - aspect / a) / 2, 0, aspect / a, 1] : [0, (1 - a / aspect) / 2, 1, a / aspect]; };

  const CARD = { phone: [D.phone.sw, D.phone.sh, 0, .5], wide: [D.wide.sw, D.wide.sh, 0, 1], tv: [D.tv.sw, D.tv.sh, 0, 1.3], plane: [0, 0, 1, 1.1], chat: [.95, .65, 2, 1], parcel: [.7, .66, 2, .8], server: [.7, .75, 2, .8], wall: [3.2, 1.8, 0, 3.2], pause: [1, .8, 2, 1] };
  const ACROSS = { phone: 160, wide: 345, tv: 350, wall: 380 };  // how many dots wide a picture is
  const lodOf = (p, shape, crop) => p && p.w ? Math.max(0, Math.log2(p.w * crop[2] * (small ? 1.25 : 1) / (ACROSS[shape] || 300)) - .35) : 0;

  // ---------------------------------------------------------------- one frame
  const bind = (list) => list.forEach((p, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, (p && p.ready ? p : none).t); });
  const perspective = (fov, aspect) => { const f = 1 / Math.tan(fov / 2), n = .05, z = 80; return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (z + n) / (n - z), -1, 0, 0, 2 * z * n / (n - z), 0]); };
  const lookAt = (e, c, roll) => {
    const z = norm([e[0] - c[0], e[1] - c[1], e[2] - c[2]]), up = [Math.sin(roll), Math.cos(roll), 0], x = norm(cross(up, z)), y = cross(z, x), dot = (a) => -(a[0] * e[0] + a[1] * e[1] + a[2] * e[2]);
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, dot(x), dot(y), dot(z), 1]);
  };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };

  const SINK = .3;                          // how high over the water a phone starts to come apart
  const draw = (s) => {
    const { W, H, targets: T } = F;
    const view = mul(perspective(s.fov, W / H), lookAt(s.eye, s.look, s.roll || 0)), focal = H / 2 / Math.tan(s.fov / 2);
    const A = s.A, B = s.B || s.A, mA = pose(A.pose), mB = pose(B.pose), m = s.morph || 0, weight = [1 - ease(m), ease(m)];
    const shared = { view, eye: s.eye, time: s.time, focal, sharp: Math.hypot(...s.eye.map((v, i) => v - mix(A.pose[i], B.pose[i], m))), size: [W, H],
      crop0: A.crop || FULL, crop1: A.crop1 || FULL, crop2: B.crop || FULL, crop3: B.crop1 || FULL, board: [A.board ? 1 : 0, B.board ? 1 : 0], turn: [A.turn || 0, B.turn || 0],
      lods: [A, A, B, B].map((x, i) => lodOf(x.pics[i % 2], x.shape, (i % 2 ? x.crop1 : x.crop) || FULL)) };
    const pics = [A.pics[0], A.pics[1], B.pics[0], B.pics[1]];

    gl.bindFramebuffer(gl.FRAMEBUFFER, T.main.f); gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);

    // The sea
    bind(pics);
    const foot = (x) => x.shape === 'phone' ? .07 : x.shape === 'wide' || x.shape === 'plane' ? .28 : x.shape === 'tv' ? .12 : -.035, surface = { ...shared, add: 0, fat: .34, footA: foot(A), footB: foot(B), drift: s.drift, power: [weight[0] * (A.power ?? 1) * s.gather * (1 - (s.near || 0) * .93), weight[1] * (B.power ?? 1) * (1 - (s.near || 0) * .93)], floorLight: s.floor ?? 1, undoA: undo(mA, A.pose[6]), undoB: undo(mB, B.pose[6]),
      cardA: CARD[A.shape].map((v, i) => i === 3 ? v * A.pose[6] : v), cardB: CARD[B.shape].map((v, i) => i === 3 ? v * B.pose[6] : v), midA: A.pose.slice(0, 3), midB: B.pose.slice(0, 3), calm: s.calm || [0, 0, 0, 0], ...s.rings };
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.bindBuffer(gl.ARRAY_BUFFER, F.random); for (let i = 0; i < 5; i++) gl.disableVertexAttribArray(i);
    set(F.water, surface); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); set(F.sea, surface);
    // Three sizes of grain, finest close by, each handing over where the next one looks just as small.
    const far = F.SEA_Z * F.SEA_GAP, wide = (gap, end) => Math.min(460, Math.ceil((end * W / H + 1.5) / gap));
    [[small ? .022 : .024, -1, 0, 4, 6.4], [.048, 4, 6.4, 7.5, 11.5], [F.SEA_GAP, 7.5, 11.5, far * .5, far]].forEach(([gap, ...reach], i) => {
      const x = i < 2 ? wide(gap, reach[3]) : F.SEA_X, z = Math.ceil(reach[3] / gap);
      set(F.sea, { gap, grid: [x, z], reach }); gl.drawArrays(gl.POINTS, 0, x * z);
    });
    set(F.dust, { ...shared, add: 0, drift: s.drift, amount: s.gather * (1 - (s.near || 0)), power: [weight[0] * (A.power ?? 1), weight[1]], cardA: CARD[A.shape], cardB: CARD[B.shape], midA: A.pose.slice(0, 3), midB: B.pose.slice(0, 3) });
    gl.drawArrays(gl.POINTS, 0, small ? 110 : 320);

    const jet = A.shape === 'plane' ? mA : null;
    if (jet && s.shed > .01) { set(F.shed, { ...shared, add: 0, pose_: jet, size_: A.pose[6], amount: s.shed }); gl.drawArrays(gl.POINTS, 0, small ? 1600 : 4200); }

    // Devices, and any other picture that is still
    const fine = (x) => (ACROSS[x.shape] || 300) * (small ? .79 : 1), frame = (x) => x.board && D[x.shape] ? [D[x.shape].hw, D[x.shape].hh] : [0, 0], fly = { morph: m, side: s.side || 0, fall: s.style && s.style[1] > .5 ? 1 : 0, touch: s.touch || [9, 9, 0, 0], size: [W, H] };
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    for (const [x, at, second] of [[A, mA, 0], [B, mB, 1]]) {
      const g = D[x.shape]; if (!x.board || !g || second && m <= 0 || !second && m >= 1) continue;
      const { b, strip } = F.slabOf(x.shape); bind(x.pics.map((p, i) => p || x.pics[1 - i]));
      set(F.slab, { ...fly, tiles: fine(x), view, pose_: at, second, tall_: g.hh / g.hw, body: [g.hw, g.hh, g.r, g.bare || 0], glass: [g.sw, g.sh, g.sr, 0], cropP: x.crop || FULL, cropQ: x.crop1 || FULL, swap: x.turn || 0, light: x.show ?? 1, time: s.time, crumb: x.shape === 'wide' ? s.crumb || 0 : 0, lip: s.lip || 9, band: s.band || .13, sink: x.shape === 'phone' ? SINK : 0 });
      gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(0); gl.enableVertexAttribArray(1); for (let i = 2; i < 5; i++) gl.disableVertexAttribArray(i);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
      if (!g.bare) { set(F.slab, { edge: 1 }); gl.drawArrays(gl.TRIANGLE_STRIP, 0, strip); }
      set(F.slab, { edge: 0 }); gl.drawArrays(gl.TRIANGLE_STRIP, strip, 4);
    }

    // The chat, the parcel and the server
    const solid = (x) => x.shape === 'chat' || x.shape === 'parcel' || x.shape === 'server';
    for (const [x, at, second] of [[A, mA, 0], [B, mB, 1]]) {
      if (!solid(x) || second && m <= 0 || !second && m >= 1) continue;
      gl.enable(gl.CULL_FACE); for (let i = 3; i < 5; i++) gl.disableVertexAttribArray(i);
      for (const f of F.facesOf(x.shape)) {
        bind([x.pics[0], f.pic]); gl.bindBuffer(gl.ARRAY_BUFFER, f.b); [[3, 0], [2, 12], [2, 20]].forEach(([n, o], k) => { gl.enableVertexAttribArray(k); gl.vertexAttribPointer(k, n, gl.FLOAT, false, 28, o); });
        for (let k = f.layers; k >= 0; k--) { set(F.face, { ...fly, view, pose_: at, second, light: x.show ?? 1, back: k * .015 }); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
      }
      gl.disable(gl.CULL_FACE);
    }

    // The wings, the farther one first
    for (const [x, at, second] of [[A, mA, 0], [B, mB, 1]]) {
      if (x.shape !== 'plane' && x.shape !== 'pause' || second && (s.tidy || m <= 0) || !second && m >= 1 && !s.tidy) continue;
      set(F.wing, { ...fly, view, pose_: at, fold: s.tidy ? m : x.shape === 'pause' ? 1 : 0, whole: s.tidy ? 1 : 0, second, light: x.show ?? 1 });
      const depth = ({ mid: p }) => { const w = [0, 1, 2].map((i) => at[i] * p[0] + at[4 + i] * p[1] + at[8 + i] * p[2] + at[12 + i]); return view[3] * w[0] + view[7] * w[1] + view[11] * w[2]; };
      F.wings.map((w, i) => ({ w, i, d: depth(w) })).sort((p, q) => q.d - p.d).forEach(({ w, i }) => {
        set(F.wing, { deep: i ? 1.75 : 1.1 }); bind([x.pics[i]]); gl.bindBuffer(gl.ARRAY_BUFFER, w.b); [[3, 0], [2, 12], [2, 20], [2, 28]].forEach(([n, o], k) => { gl.enableVertexAttribArray(k); gl.vertexAttribPointer(k, n, gl.FLOAT, false, 36, o); }); gl.disableVertexAttribArray(4);
        gl.drawArrays(gl.TRIANGLES, 0, w.n);
      });
    }

    // Grains leaving the film's edges
    if (s.crumb > .01 && A.shape === 'wide') {
      const g = D.wide; bind(pics); for (let i = 0; i < 5; i++) gl.disableVertexAttribArray(i);
      set(F.crumb, { ...shared, add: 0, poseA: mA, glass: [g.sw, s.lip, g.sh, 0], sink: 0, shape: 0, band: s.band, amount: s.crumb * clamp(1 - m * 3) * 1.1 }); gl.drawArrays(gl.POINTS, 0, small ? 16000 : 52000);
    }

    // Grains sinking from a phone's foot into the water
    [[A, mA, 1 - m * 2.5], [B, mB, m * 2.5 - 1.5]].forEach(([x, at, k], i) => {
      if (x.shape !== 'phone' || k <= .01 || i && m <= 0) return;
      bind(pics); for (let j = 0; j < 5; j++) gl.disableVertexAttribArray(j);
      set(F.crumb, { ...shared, add: 0, poseA: at, glass: [D.phone.sw, D.phone.sh, D.phone.sh, 0], sink: SINK, shape: i, amount: clamp(k) }); gl.drawArrays(gl.POINTS, 0, small ? 3500 : 9000);
    });

    // The cloud
    if ((A.show ?? 1) > .003 || (B.show ?? 1) > .003 && m > 0) {
      bind(pics);
      set(F.body, { ...shared, add: 1, poseA: mA, poseB: mB, scale: [A.pose[6], B.pose[6]], show: [A.show ?? 1, B.show ?? 1], ...fly, tiles: [fine(A), fine(B)], frames: [...frame(A), ...frame(B)], winged: [A, B].map((x) => x.shape === 'plane' ? 1 : x.shape === 'pause' ? 2 : 0), solid: [A, B].map((x) => solid(x) ? 1 : 0), style: s.style || [0, 0, 0], mid: [0, 1, 2].map((i) => mix(A.pose[i], B.pose[i], .5)), tidy: s.tidy ? 1 : 0, calm: s.calm || [0, 0, 0, 0], pulse: s.pulse || 0, rush: s.rush || 0, kick: s.kick || [0, 0], gather: s.gather, touch: s.touch || [9, 9, 0, 0] });
      [[A.shape, 0], [B.shape, 2]].forEach(([n, i]) => { gl.bindBuffer(gl.ARRAY_BUFFER, F.shape(n)); [i, i + 1].forEach((k, j) => { gl.enableVertexAttribArray(k); gl.vertexAttribPointer(k, 4, gl.FLOAT, false, 32, j * 16); }); });
      gl.bindBuffer(gl.ARRAY_BUFFER, F.random); gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.POINTS, 0, F.BODY);
    }

    // Light spilling out of the bright parts
    gl.disable(gl.BLEND); for (let i = 0; i < 5; i++) gl.disableVertexAttribArray(i);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, T.main.f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, T.flat.f); gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    const pass = (from, to, k, knee) => { gl.bindFramebuffer(gl.FRAMEBUFFER, to.f); gl.viewport(0, 0, to.w, to.h); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, from.t); set(F.blur, { step_: [k / to.w, k / to.h], knee }); gl.drawArrays(gl.TRIANGLES, 0, 3); };
    pass(T.flat, T.a2, .9, .02); pass(T.a2, T.a, 1.3, 0); pass(T.a, T.b2, .9, 0); pass(T.b2, T.b, 1.4, 0); pass(T.b, T.c2, .9, 0); pass(T.c2, T.c, 1.5, 0); pass(T.c, T.c2, 1.5, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
    [T.flat, T.a, T.b, T.c2].forEach((x, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, x.t); });
    const c = [0, 1, 2].map((i) => mix(A.pose[i], B.pose[i], weight[1])), w = view[3] * c[0] + view[7] * c[1] + view[11] * c[2] + view[15];
    const beam = [0, 1].map((i) => (view[i] * c[0] + view[4 + i] * c[1] + view[8 + i] * c[2] + view[12 + i]) / w * .5 + .5);
    set(F.last, { beam: [...beam, s.beam || 0], bloom: s.bloom ?? .9, time: s.time, shade: s.shade || [0, 1, 0, 0] }); gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  Object.assign(F, { SOLID: ['chat', 'parcel', 'server'], draw, key, cropTo, tall, FULL });

  // ---------------------------------------------------------------- the shot list
  // Poses are [x, y, z, turn, tip, roll, size]; `w` for wide windows, `n` for narrow ones (phones).
  const cloudy = { sprite: () => film('friends').w ? film('friends') : image('sprite'), bunny: () => film('bunny') };
  const plane = () => [cloudy.sprite(), cloudy.bunny()];
  const flat = (w, n) => ({ w: [[0, w]], n: [[0, n]] });
  const STOPS = [
    { shape: 'plane', style: [0, 0, 1.6], in: 0, out: .4, pics: plane, side: 1, kick: [.5, .5], pose: { w: [[0, [.72, 2.06, 0, -.36, .1, .12, 1.5]], [.4, [.72, 2.08, 0, -.3, .12, .14, 1.5]], [1.4, [2.2, 2.3, -.6, -.2, -.3, .3, 1.4]]], n: [[0, [-.02, 2.2, 0, -.42, .1, .3, .92]], [.4, [0, 2.2, 0, -.36, .12, .3, .92]], [1.4, [.8, 2.6, -.6, -.2, -.3, .4, .9]]] } },
    { shape: 'phone', in: 1.35, out: 2.15, side: 0, kick: [-.3, .5], pose: { w: [[1.35, [1.15, 1.22, 0, -.34, 0, 0, 1.62]], [2.15, [1.15, 1.22, 0, -.12, 0, 0, 1.62]]], n: [[1.35, [0, .93, 0, -.2, 0, 0, 1.25]], [2.15, [0, .93, 0, .1, 0, 0, 1.25]]] },
      device: { name: 'phone', P: () => image('home') } },
    { shape: 'plane', style: [1, 0, 0], in: 2.75, out: 2.8, pics: plane, side: 1, kick: [-.3, .2], pose: { w: [[2.15, [1.6, 1.9, .2, 2.5, .1, -.05, 1.1]], [2.8, [.1, 2, .5, 2.75, .25, -.16, 1.2]], [3.4, [-1.6, 1.6, 0, 2.9, .1, -.1, 1]]], n: [[2.15, [.6, 1.9, 0, 2.5, .1, -.05, .7]], [2.8, [0, 2, .3, 2.75, .25, -.16, .72]], [3.4, [-.6, 1.6, 0, 2.9, .1, -.1, .6]]] } },
    { shape: 'chat', style: [1, 0, 0], glow: .03, in: 3.4, out: 3.8, side: 1, kick: [.2, .6], pics: () => [film('bunny')], pose: { w: [[3.25, [1.3, 1.62, -.6, -.55, .1, 0, 1.2]], [3.8, [1.3, 1.62, -.6, -.25, .06, 0, 1.2]]], n: [[3.25, [0, 1.05, 0, -.5, .1, 0, .64]], [3.8, [0, 1.05, 0, -.2, .06, 0, .64]]] } },
    { shape: 'phone', style: [0, 1, 0], in: 4.45, out: 5.3, side: 0, kick: [-.4, .5], pose: { w: [[4.45, [1.15, 1.22, 0, -.34, 0, 0, 1.62]], [5.3, [1.15, 1.22, 0, -.14, 0, 0, 1.62]]], n: [[4.45, [0, .93, 0, .2, 0, 0, 1.25]], [5.3, [0, .93, 0, -.08, 0, 0, 1.25]]] },
      device: { name: 'phone', P: () => image('telegram') } },
    { shape: 'parcel', style: [0, 0, 2.6], glow: .03, in: 6.1, out: 6.5, side: 1, pics: () => [image('cosmos')], kick: [.2, .6], pose: { w: [[5.95, [-1.5, 1.2, -1.2, -.75, .46, 0, 1.3]], [6.5, [-1.5, 1.2, -1.2, -.25, .4, 0, 1.3]]], n: [[5.95, [-.04, .74, 0, -1, .34, 0, .68]], [6.5, [-.04, .74, 0, -.6, .28, 0, .68]]] } },
    { shape: 'phone', style: [0, 1, 0], in: 7.15, out: 8, side: 0, kick: [.3, .5], pose: { w: [[7.15, [-1.15, 1.22, 0, .36, 0, 0, 1.62]], [8, [-1.15, 1.22, 0, .14, 0, 0, 1.62]]], n: [[7.15, [0, .93, 0, -.2, 0, 0, 1.25]], [8, [0, .93, 0, .08, 0, 0, 1.25]]] },
      device: { name: 'phone', P: () => image('discover') } },
    { shape: 'server', style: [0, 0, 3.4], glow: .08, in: 8.75, out: 9.4, side: 1, pics: () => [cloudy.sprite()], kick: [.4, .5], pose: { w: [[8.6, [-1.55, 1.38, -.9, -.85, .24, 0, 1.36]], [9.4, [-1.55, 1.38, -.9, -.45, .2, 0, 1.36]]], n: [[8.6, [-.04, .8, 0, -.75, .26, 0, .68]], [9.4, [-.04, .8, 0, -.4, .2, 0, .68]]] } },
    { shape: 'phone', style: [1, 0, 0], in: 10.1, out: 10.95, side: 0, kick: [-.4, .5], pose: { w: [[10.1, [1.15, 1.22, 0, -.34, 0, 0, 1.62]], [10.95, [1.15, 1.22, 0, -.14, 0, 0, 1.62]]], n: [[10.1, [0, .93, 0, .2, 0, 0, 1.25]], [10.95, [0, .93, 0, -.08, 0, 0, 1.25]]] },
      device: { name: 'phone', P: () => image('recents') } },
    { shape: 'wide', style: [0, 1, 0], in: 11.7, out: 14.7, side: 0, kick: [.1, .7], wide: true, pose: { w: [[11.7, [0, 1.12, 0, -.2, 0, 0, 1.75]], [12.65, [0, 1.12, 0, 0, 0, 0, 1.75]], [13.45, [0, 1.3, 0, 0, 0, 0, 1.75]]], n: [[11.7, [0, 1.35, 0, -.2, 0, 0, .74]], [12.65, [0, 1.35, 0, 0, 0, 0, .74]], [13.45, [0, 1.35, 0, 0, 0, 0, .74]]] },
      device: { name: 'wide' } },
    { shape: 'tv', style: [0, 0, 2], in: 15.5, out: 16.9, side: 0, kick: [0, .7], pose: { w: [[15.5, [0, 1.06, 0, .16, 0, 0, 1.4]], [16.9, [0, 1.06, 0, -.06, 0, 0, 1.4]]], n: [[15.5, [.52, .92, 0, .1, 0, 0, 1.02]], [16.9, [-.5, .92, 0, -.06, 0, 0, 1.02]]] },
      device: { name: 'tv', P: () => image('tvhome'), Q: () => image('tv'), swap: [16.05, 16.45] } },
    // The ending is the opening again: the TV gathers into the pause sign, play is pressed, and the plane glides up to its place.
    { shape: 'plane', in: 17.85, out: 99, pics: plane, glide: [18.35, 19.95], pose: { w: [[18.35, [-.1, 1.62, 0, -.35, .1, .06, 1.2]], [19.95, [0, 2.12, 0, -.5, .16, .12, 1.4]], [21, [.4, 2.3, .3, -.3, .1, .2, 1.45]]], n: [[18.35, [-.02, 1.6, 0, -.35, .1, .1, .74]], [19.95, [.05, 2.2, 0, -.5, .16, .24, .9]], [21, [.2, 2.35, 0, -.3, .1, .32, .9]]] } },
  ];
  const END = 20.3;                         // screens of scrolling; the page's height in style.css is one more
  const FOV = .63, HALF = Math.tan(FOV / 2);

  // The film scene: how close the camera stands. The film always fills the window's width.
  const closeUp = (s) => tall() ? .8732 * s / .56 / (2 * HALF) : .9 * s / (HALF * innerWidth / innerHeight);

  // The height over the water just below the words that go with a scene.
  const under = (t, s) => {
    const low = Math.max(...words.filter((w) => w.box && w.to > s.in + .2 && w.from < s.out - .2 && w.from > 0).map((w) => w.bottom));
    return heightAt(low + 18);
  };
  const heightAt = (px) => {  // a point on the screen, as a height over the water at the shapes' distance
    return 1.36 + (.5 - px / high()) * 2 * HALF * (tall() ? 5.2 : 5.2 * Math.max(1, 1.5 / (innerWidth / innerHeight)));
  };

  // The film's own thuds, in seconds into its clip: the boulder, the log, the log falling over.
  // The patterns were read off the soundtrack's own low notes: [on, off, on, …] in milliseconds. A phone's motor only
  // turns on and off, so a longer buzz is a harder thump, and the shorter ones after it are the ground still shaking.
  const THUDS = [
    { at: 1.09, hard: 1, buzz: [120, 45, 40, 35, 55, 45, 18] },
    { at: 2.88, hard: .75, buzz: [85, 20, 44, 26, 30, 40, 16] },
    { at: 4.775, hard: .5, buzz: [45] }];
  const thud = (t) => { const now = t > 11.8 && t < 13.5 ? film('thud').v.currentTime : 0; return THUDS.reduce((k, { at, hard }) => { const d = now - at; return d >= 0 && d < .9 ? Math.max(k, hard * Math.exp(-d * 4.5)) : k; }, 0); };

  const scene = (t, time, extra) => {
    const n = tall(), side = n ? 'n' : 'w';
    let i = STOPS.length - 1; while (i > 0 && t < STOPS[i].in) i--;
    const a = STOPS[i], b = STOPS[i + 1] && t > a.out ? STOPS[i + 1] : null, m = b ? span(t, a.out, b.in) : 0;
    const actor = (s) => {
      const p = key(s.pose[side], t).slice(), d = s.device;
      if (s.glide) { const u = span(t, ...s.glide), dip = Math.sin(Math.PI * u) ** 2, lean = Math.sin(2 * Math.PI * u) * Math.sin(Math.PI * u), k = n ? .45 : 1; p[0] += lean * .45 * k; p[1] -= dip * .3 * k; p[2] += dip * .7 * k; p[3] += lean * .22; p[4] += lean * .2; p[5] -= lean * .2; } // a dip towards you, then up
      p[1] += Math.sin(time * .8 + s.in) * (d ? .008 : .035); p[3] += Math.sin(time * .5 + s.in) * .03 + extra.pointer[0] * (d ? .13 : .08); p[4] += (d ? 0 : Math.sin(time * .63) * .03) - extra.pointer[1] * (d ? .06 : .03);
      if (n && s.shape === 'plane' && (s.in < 1 || s.out > 90)) { // fills the room between the logo and the headline
        const w = words[s.in < 1 ? 0 : words.length - 2], tip = heightAt(w.top - 22), fit = clamp((heightAt(74) - tip) / 1.63, .5, 1.12) / .92, k = s.in < 1 ? 1 - ease(span(t, .5, 1.3)) : ease(span(t, 19.1, 19.9));
        p[1] = mix(p[1], tip + 1.18 * .92 * fit + p[1] - 2.2, k); p[6] = mix(p[6], p[6] * fit, k);
      }
      if (s.wide) { const k = 1 - span(t, 12.55, 13.25); p[3] += extra.pointer[0] * .14; p[4] -= extra.pointer[1] * .12; p[3] *= k; p[4] *= k; p[1] = mix(key(s.pose[side], t)[1], p[1], k);
        const j = extra.jolt * p[6] / 1.75; p[0] += Math.sin(extra.clock * 88) * .022 * j; p[1] += Math.sin(extra.clock * 71 + 1) * .016 * j; p[5] += Math.sin(extra.clock * 79) * .009 * extra.jolt; }
      if (d && d.name === 'tv' && !n) { p[6] = Math.min(p[6], (under(t, s) - .07) / 2 / D.tv.hh); p[1] = .07 + D.tv.hh * p[6]; } // the whole set, between the words and the water
      else if (d && (n && d.name === 'phone' || d.name === 'tv')) p[1] = Math.min(p[1], under(t, s) - D[d.name].hh * p[6]); // clear of the words above it
      if (!d) return { shape: s.shape, pose: p, pics: s.pics ? s.pics() : [], show: 1 };
      let P, Q, turn;
      if (s.wide) {
        const early = t < 13.15; P = early ? image('player') : film('thud'); Q = early ? film('thud') : film('glider'); turn = early ? span(t, 11.75, 12) : span(t, 13.25, 13.75);
      } else { P = d.P(); Q = d.Q ? d.Q() : P; turn = d.swap ? span(t, ...d.swap) : 0; }
      const g = D[d.name], crop = (x) => s.wide ? cropTo(x, g.sw / g.sh) : FULL;
      return { shape: s.shape, pose: p, pics: [P, Q], crop: crop(P), crop1: crop(Q), board: true, turn, show: s.wide ? 1 + extra.jolt * .35 : 1 };
    };
    const A = actor(a), B = b ? actor(b) : null;

    const lit = (a.device ? 1 - m : 0) + (b && b.device ? m : 0);

    // Camera
    const near = ease(span(t, 12.6, 13.45)) * (1 - ease(span(t, 14.65, 15.45)));
    const dist = n ? 5.2 : 5.2 * Math.max(1, 1.5 / (innerWidth / innerHeight));
    const s = n ? .74 : 1.75, d = closeUp(s), aim = n ? .15 * s : -.03 * s, level = n ? 1.35 - .11 * 2 * HALF * d : 1.3;
    // Nothing comes loose while a film is on show: there the phone leans, and then the film shifts, with the pointer.
    const showing = (a.wide ? 1 - m : 0) + (b && b.wide ? m : 0), hand = extra.touch || [9, 9, 0, 0];
    const eye = [mix(extra.pointer[0] * .22, aim + extra.pointer[0] * .12, near), mix(.98 + extra.pointer[1] * .12, level + extra.pointer[1] * .06, near), mix(dist, d, near)];
    const look = [mix(0, aim, near), mix(1.36, level, near), 0];
    const flying = b ? Math.sin(Math.PI * m) : 0;
    const crumb = ease(span(near, .8, 1)), lip = n ? .4366 : Math.min(.4366, HALF * d / s); // the edges only come apart once the film's sides have left the window
    const band = n ? .13 : clamp(HALF * d / s * 1.12 - lip, .05, .13); // little room above and below: only a thin edge
    return { time, near, crumb, lip, band, beam: mix(mix(a.glow || .16, (b || a).glow || .16, m), .045, lit) * (1 - near), rings: extra.rings, rush: Math.min(1, Math.abs(extra.speed)), fov: FOV + Math.min(.07, Math.abs(extra.speed) * .035), eye, look, roll: flying * .035 * (a.side ? 1 : -1) + clamp(extra.speed, -1, 1) * .012, A, B, morph: m, side: a.side, kick: a.kick, style: b ? a.style : null, gather: extra.gather, touch: [hand[0], hand[1], hand[2] * (1 - showing), 0],
      drift: [Math.sin(t * .5) * .8, time * .16 + t * 2.4], bloom: mix(mix(.3, .22, lit), .14, near), floor: 1 - near, calm: extra.calm,
      shade: near > 0 ? (n ? [.3 * near, .8, 0, 0] : [.72 * near, .3, 0, 0]) : [0, 1, 0, 0] };
  };

  // The app's startup animation: the pause sign's two bars fold, corner by corner, into the plane's wings.
  // `p` is 1 at pause and 0 at play. The curve is the app's own (fast out, slow in).
  const fold = (x) => { let a = 0, b = 1; for (let i = 0; i < 22; i++) { const t = (a + b) / 2; if (1.2 * t * (1 - t) ** 2 + .6 * t * t * (1 - t) + t ** 3 < x) a = t; else b = t; } return 3 * a * a * (1 - a) + a ** 3; };
  const SIGN = 2.45;                        // when the opening presses play
  const folded = (s, p, y) => {
    const P = s.A.pose, n = tall(), k = 1 - fold(1 - p), up = [P[0] + .33 * P[6] * (n ? .82 : .74), y || (n ? P[1] : 1.86), P[2], P[3] * .35, P[4] * .3, 0, P[6] * (n ? .82 : .74)], at = P.map((v, i) => mix(v, up[i], k));
    return { ...s, A: { ...s.A, pose: at }, B: { shape: 'pause', pose: at, pics: s.A.pics, show: 1 }, morph: k, tidy: true, style: null };
  };
  // The ending: `p` is 1 while the pause sign stands there, and 0 once play has been pressed.
  const ending = (s, p, t) => {
    const last = s.B && s.A.shape === 'tv' ? s.B : s.A; if (last.shape !== 'plane') return s;
    const sign = p > 0 ? folded({ ...s, A: last }, p, tall() ? 1.55 : 1.5) : null;
    if (last === s.B) return sign ? { ...s, B: sign.B } : s;
    return { ...(sign || s), shed: (1 - p) * span(t, 18.35, 18.6) * (1 - .8 * ease(span(t, 19.5, 20.1))) };
  };
  // The opening: a film fills the window as dots, gathers into a pause sign, and then someone presses play.
  // The opening fills the window, so it has its own large picture; the moving one is for the wings. A phone sees only the middle half.
  const OPENING = tall() ? { name: 'opening-small', crop: [-.5, 0, 2, 1] } : { name: 'opening', crop: FULL };
  const opening = (time, s) => {
    if (time > SIGN) return folded(s, 1 - span(time, SIGN, SIGN + .85));
    const sign = folded(s, 1).B, m = span(time, 1.15, 2); // the film is left whole for a moment first, or nobody gets to see it
    const p = [0, 1.36, 0, 0, 0, 0, tall() ? 1.02 : Math.max(1, innerWidth / innerHeight / 1.72)], k = ease(span(time, 0, 1.1));
    return { ...s, beam: .02 + .14 * m, style: [0, 0, .45], shade: [0, 1, .78 * (1 - ease(span(time, 1.5, 2.1))), .62], gather: 1, B: sign, A: { shape: 'wall', pose: p, pics: [image(OPENING.name)], crop: OPENING.crop, board: true, show: ease(span(time, 0, .4)), power: ease(span(time, .1, .6)) }, morph: m, side: 0, kick: [0, .1], look: [s.look[0], 1.36, 0], eye: [s.eye[0], mix(1.3, s.eye[1], ease(m)), s.eye[2] - .3 * (1 - k)] };
  };

  // ---------------------------------------------------------------- words
  const words = [...document.querySelectorAll('[data-from]')].map((el) => ({ el, from: +el.dataset.from, to: +el.dataset.to, on: null }));
  const say = (t) => {
    let calm = null;
    for (const w of words) {
      const o = Math.min(span(t, w.from, w.from + .22), 1 - span(t, w.to - .22, w.to));
      if (o !== w.o) { w.el.style.opacity = o; w.el.style.visibility = o > 0 ? 'visible' : 'hidden'; w.el.style.setProperty('--push', `${(t < (w.from + w.to) / 2 ? 1 - o : o - 1) * 26}px`); w.o = o; }
      if (o > 0 && w.box) calm = [w.box[0], w.box[1], w.box[2], w.box[3] * (o > .05 ? 1 : 0)];
    }
    return calm;
  };
  let hidden = 0;                           // how much of a phone's picture the browser's bars cover while they show
  const measure = () => {
    F.fit(); const scenes = words.map((w) => w.el).filter((el) => el.localName === 'section');
    scenes.forEach((el) => { el.style.height = '100svh'; }); hidden = tall() ? Math.max(0, high() - scenes[0].clientHeight) : 0; // always measured as if the bars show
    words.forEach((w) => { w.el.style.setProperty('--push', '0px'); w.o = null; const inner = w.el.querySelector('div, span'), r = inner.getBoundingClientRect(); w.box = [(r.left + r.width / 2) / innerWidth * 2 - 1, 1 - (r.top + r.height / 2) / high() * 2, r.width / innerWidth + .06, r.height / high() + .06]; w.bottom = r.bottom; w.top = r.top; });
    scenes.forEach((el) => { el.style.height = ''; });
  };

  // ---------------------------------------------------------------- running
  const start = async () => {
    root.classList.add('live'); if (query.has('bare')) root.classList.add('bare');
    measure();
    // The opening waits for its picture. Only a very slow connection goes on without it.
    const need = [image(scrollY < high() * .3 ? OPENING.name : 'sprite').wait, null]; image('sprite'); film('bunny').play(true); film('friends').play(true);
    const shapesIn = Promise.all(['wall', 'pause', 'plane'].map(F.want));
    need[1] = shapesIn; await Promise.race([Promise.all(need), new Promise((r) => setTimeout(r, 9000))]);
    // The rest arrives while the opening plays, in the order it is needed.
    const later = ['phone', 'home', 'chat', 'telegram', 'parcel', 'discover', 'server', 'recents', 'wide', 'player', '#thud', '#glider', 'tv', 'tvhome', '=tv'];
    const fetchNext = () => { const x = later.shift(); if (!x) return; if (F.SOLID.includes(x)) F.facesOf(x); if (x[0] === '#') film(x.slice(1)); else if (x[0] === '=') image(x.slice(1)); else if (CARD[x]) F.want(x); else image(x); setTimeout(() => (window.requestIdleCallback || setTimeout)(fetchNext), 60); };
    let going = false; const go = () => { if (!going) { going = true; fetchNext(); } };
    setTimeout(go, 1200); addEventListener('scroll', go, { passive: true, once: true });

    const fixed = query.get('t');           // ?t=6.8 holds one moment, for checking
    let now = 0, begin = performance.now(), last = begin, at = fixed !== null ? +fixed : scrollY / high(), frame = 0, slow = 0, count = 0, hopeless = 0, lift = 0, lit = false, behind = false;
    // Rings on the water: one where each shape lands, and one wherever the water is touched.
    const rings = [0, 1, 2, 3].map(() => ({ x: 0, z: 0, born: -99, size: 0 })); let pressed = false, wasLate = -1, turn = 0, landed = -1, speed = 0, stirred = 0;
    const drop = (x, z, size) => { rings[turn++ % 4] = { x, z, born: now, size }; };
    const touchWater = (e, size) => {
      const y = 1 - e.clientY / high() * 2, down = (.98 - 1.36) / 5.2 - y * HALF; if (down < .05 || at > 12.55 && at < 15.45) return; // above the horizon
      const far = .98 / down, x = (e.clientX / innerWidth * 2 - 1) * HALF * innerWidth / high() * far; if (far < 9) drop(x, 5.2 - far, size);
    };
    addEventListener('pointerdown', (e) => touchWater(e, 1), { passive: true });
    const pointer = [0, 0], aim = [0, 0], touch = [9, 9, 0, 0]; let push = 0, moved = 0;
    if (at > .3) begin -= 9000;
    // Pause: the plane opens into the pause sign and everything in the scene stops, until play or a scroll.
    let hit = 0, held = 1; const still_ = query.has('bare');
    let playing = true, sign = 0, world = at > .3 ? 9 : 0; const button = document.getElementById('hold');
    const press = (on) => { if (playing === on) return; playing = on; button.setAttribute('aria-label', on ? 'Pause the animation' : 'Play the animation'); if (on) drop(tall() ? 0 : .7, .3, 1.3); };
    button.addEventListener('click', () => { if (now > SIGN + 1) press(!playing); });
    // The film's sound, and on a phone the thuds in your hand, once they are asked for.
    const feel = document.getElementById('feel'), shaker = !!navigator.vibrate && matchMedia('(pointer: coarse)').matches, buzz = (p) => { if (shaker) navigator.vibrate(p); };
    const LEAD = .065;                      // a motor starts this much after it is told to
    let felt = false, due = [], heard = 0;
    feel.hidden = !shaker; // only where there is something to feel
    const label = () => { feel.textContent = felt ? 'Turn vibration off' : 'Tap to feel it'; };
    const quiet = () => { due.forEach(clearTimeout); due = []; buzz(0); };
    feel.addEventListener('click', () => {
      const v = film('thud').v; felt = !felt; label(); quiet(); v.muted = !felt; if (felt) { v.currentTime = 0; heard = 0; v.play().catch(() => { v.muted = true; felt = false; label(); }); }
    }); label();
    // Each thud is set off by the film's own clock, so it lands with the picture and the sound.
    const shake = (t) => {
      const v = film('thud').v, on = felt && t > 11.7 && t < 13.5 && !v.paused; if (felt) v.volume = clamp(Math.min(span(t, 11.6, 11.85), 1 - span(t, 13.1, 13.7)));
      if (!on) { if (due.length) quiet(); heard = v.currentTime; return; }
      const c = v.currentTime; if (c < heard - .5) heard = -1; // round again
      for (const { at, buzz: p } of THUDS) { const start = at - LEAD; if (start > heard && start <= c + .1) { const wait = (start - c) * 1000; if (wait > -60) due.push(setTimeout(() => { if (felt && !v.paused) buzz(p); }, Math.max(0, wait))); } }
      heard = Math.max(heard, c + .1);
    };
    const mouse = matchMedia('(hover: hover)').matches;
    if (mouse) { addEventListener('pointermove', (e) => { if (e.pointerType === 'touch') return; aim[0] = e.clientX / innerWidth * 2 - 1; aim[1] = 1 - e.clientY / high() * 2; push = 1; moved = now; if (now - stirred > 1.1) { stirred = now; touchWater(e, .4); } }, { passive: true }); document.addEventListener('pointerleave', () => { push = 0; aim[0] = aim[1] = 0; }); }
    // Too slow, or the graphics were taken away: the page with still pictures instead.
    const give = () => { cancelAnimationFrame(frame); root.classList.remove('live'); words.forEach((w) => { w.el.style.opacity = w.el.style.visibility = ''; w.o = null; }); };
    const tick = (stamp) => {
      frame = requestAnimationFrame(tick);
      const dt = Math.min(stamp - last, 100); last = stamp; now = Math.max(0, (stamp - begin) / 1000);
      sign = clamp(sign + (playing ? -dt : dt) / 700); if (at > .3) press(true);
      const running = now < 1.15 ? 1 : now < SIGN ? 1 - span(now, 1.5, 1.95) : now < SIGN + 1 ? span(now, SIGN, SIGN + 1) : 1 - sign, flow = at > .3 ? 1 : running; world += dt / 1000 * flow;
      const before = at, goal = fixed !== null ? +fixed : clamp(scrollY / high(), 0, END + 3), opens = fixed === null && at < .3 && now < SIGN + .85;
      // Scrolled during the opening: it is still played to the end, twice as fast, and then the page catches up.
      if (opens && goal > .02) { begin -= dt; behind = true; }
      if (!opens) at += (goal - at) * (1 - Math.exp(-dt * (behind ? .004 : .0085))); if (Math.abs(goal - at) < .0004) at = goal;
      if (Math.abs(goal - at) < .3 || goal > 4) behind = behind && opens; if (!opens && !behind) at = clamp(at, goal - .6, goal + .6); // a hard flick can't leave the picture behind
      if (fixed === null && goal > before && at > 16.9 && before < 19.95) at = Math.min(at, Math.max(before, 16.9) + dt * .00095); // but the ending is always seen, however fast you get there
      speed += ((at - before) / Math.max(dt, 1) * 1000 - speed) * (1 - Math.exp(-dt * .006));
      const here = STOPS.findIndex((s) => at >= s.in - .1 && at <= s.out); // a shape has just come down on the water
      if (here !== landed) { landed = here; const s = STOPS[here]; if (s && now > 5 && s.shape !== 'plane') { const p = key(s.pose[tall() ? 'n' : 'w'], at); drop(p[0], p[2] + .1, .7); } }
      const k = 1 - Math.exp(-dt * .005); pointer[0] += (aim[0] - pointer[0]) * k; pointer[1] += (aim[1] - pointer[1]) * k;
      if (touch[2] < .04) { touch[0] = aim[0]; touch[1] = aim[1]; }
      touch[0] += (aim[0] - touch[0]) * k * 2; touch[1] += (aim[1] - touch[1]) * k * 2; push *= Math.exp(-Math.max(0, now - moved - .5) * dt * .004); touch[2] += (push - touch[2]) * k * (push > touch[2] ? 1.6 : .55); // it closes again once the pointer rests
      const t = Math.min(at, 21);
      film('friends').play(t < 1.3 && flow > .5 || t > 1.9 && t < 3.6 || t > 7.7 && t < 10 || t > 16.75 && held < .5);
      film('bunny').play(t < 1.3 && flow > .5 && now > SIGN || t > 1.9 && t < 4.45 || t > 16.75 && held < .5);
      if (t > 9.7 && t < 13.95) film('thud').play(t > 11.7 && t < 13.85, true);
      shake(t);
      if (t > 12.1 && t < 15.65) film('glider').play(t > 13.2 && t < 15.55);
      if (held === 1 && t >= 18.35 && t < 20) drop(0, .2, 1); held = clamp(held + (t < 18.35 ? dt : -dt) / 700); // play is pressed, in the app's own time however fast the scroll
      const calm = say(t);
      // The film stands a little higher on a phone, always by the same amount: enough for the words under it when the browser's bars show.
      // Nothing here follows the bars as they move. The browser reports that only once the finger lifts, so it would look late.
      const up = Math.round(hidden * .45 * ease(span(t, 13, 13.6)) * (1 - ease(span(t, 14.75, 15.4)))); if (up !== lift) { lift = up; root.style.setProperty('--lift', `${-up}px`); }
      const jolt = still_ ? 0 : thud(t); if (jolt > hit + .2 && at < 13.2) drop(0, .1, 1.9); hit = jolt;
      const wet = {}; rings.forEach((g, i) => { const age = now - g.born; wet['ring' + i] = [g.x, g.z, .1 + age * 1.5, age < 4 ? g.size * Math.exp(-age * .95) * span(age, 0, .12) : 0]; });
      let s = scene(t, world, { pointer, touch, gather: 1, calm, rings: wet, speed, jolt, clock: now });
      if (now < SIGN + .95 && at < .4) s = opening(now, s); else if (sign > 0 && t <= .4) s = folded(s, sign); else if (t > 16.8) s = ending(s, held, t);
      if (now > SIGN && !pressed) { pressed = true; if (at < .3) drop(tall() ? 0 : .7, .3, 1.4); }
      const late = 1 - ease(span(t, 13.95, 14.35)), sub = document.getElementById('sub'); if (late !== wasLate) { wasLate = late; sub.style.setProperty('--late', late.toFixed(3)); sub.firstElementChild.textContent = late > .02 ? `${(late * 2.4).toFixed(1)} s late` : 'In sync'; }
      draw(s); if (!lit && (now > .45 || at > .3)) { lit = true; root.classList.add('lit'); } // the button's light comes after the picture it comes from
      // Fewer pixels when a device can't keep up.
      if (fixed === null && document.visibilityState === 'visible' && dt < 99 && now > 5) { slow += dt; if (++count === 45) { if (slow / count > 23 && F.quality > .5) { F.quality *= .82; F.fit(); } else if (slow / count > 60 && ++hopeless > 2) return give(); slow = count = 0; } }
      window.glideAt = at;
    };
    frame = requestAnimationFrame(tick);
    window.glideReady = true;
    let width = innerWidth;
    addEventListener('resize', () => { if (innerWidth !== width || !small) { width = innerWidth; measure(); } else F.fit(); });
    document.addEventListener('visibilitychange', () => { cancelAnimationFrame(frame); if (document.hidden) { quiet(); film('thud').v.pause(); } else { last = performance.now(); frame = requestAnimationFrame(tick); } });
    canvas.addEventListener('webglcontextlost', give);
    // Keyboard: a link that is off screen brings its scene with it.
    document.addEventListener('focusin', (e) => { const w = words.find((x) => x.el.contains(e.target)); if (w && w.o < 1) scrollTo(0, (w.from < 1 ? 0 : Math.min(w.from + .5, END)) * high()); });
  };
  document.fonts.ready.then(start);
})();
