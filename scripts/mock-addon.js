#!/usr/bin/env node
// A local addon server for device tests and store screenshots (docs/addons.md 9.4).
//   node scripts/mock-addon.js [port] [folder]  (default 7000; folder: local copies of the films,
//                                                by file name, served instead of archive.org)
// Then add http://<pc-ip>:7000/<variant>/manifest.json in Glide. Variants:
//   films   rows (Blender open movies + a series), details, every kind of source
//   slow    sources only, every answer after 25 s (longer than Glide waits)
//   fail    a row and sources that answer 500
//   html    a row and sources that answer an HTML page (like a Cloudflare check)
//   subs    subtitles: UTF-8 SRT, cp1251 SRT, ASS
//   setup   needs setting up on its website first
//   adult   marked adult
//   pwa     a website's own manifest.json, not an addon
//   live    live TV: channels whose feed is Big Buck Bunny as a looping live HLS window (needs
//           its headers), a dead feed, and a programme-guide row Glide should skip
//   fallback  a "Fallback tests" row of its own (docs/ux-overhaul.md §6): each title's bad
//           sources rank above one that works. Dead link; Never starts (15 s); Slow link
//           (150 KB/s, the 10 s check); Three bad sources (dead, placeholder, never answers:
//           3 tries, then the list); Keeps buffering (fast for ~30 MB, then 60 KB/s: the prompt)
// Every request is printed. Tests import `handle` and call it without a socket.
'use strict';
const http = require('http');

// Blender open movies (CC BY), checked 2026-11-23.
const FILMS = [
    {
        id: 'gm:bbb', name: 'Big Buck Bunny', releaseInfo: '2008', genres: ['Animation'],
        poster: 'https://upload.wikimedia.org/wikipedia/commons/c/c5/Big_buck_bunny_poster_big.jpg',
        video: 'https://archive.org/download/BigBuckBunny_124/Content/big_buck_bunny_720p_surround.mp4',
        description: 'A giant rabbit takes revenge on three bullying rodents.',
    },
    {
        id: 'gm:sintel', name: 'Sintel (trailer)', releaseInfo: '2010', genres: ['Animation'],
        poster: 'https://upload.wikimedia.org/wikipedia/commons/8/8f/Sintel_poster.jpg',
        video: 'https://download.blender.org/durian/trailer/sintel_trailer-720p.mp4',
        description: 'A girl searches for her baby dragon.',
    },
    {
        id: 'gm:ed', name: 'Elephants Dream', releaseInfo: '2006', genres: ['Animation'],
        video: 'https://download.blender.org/ED/elephantsdream-720-h264-st-aac.mov',
        description: 'Two men explore a strange machine world. (No poster: tests the fallback.)',
    },
    {
        id: 'gm:tos', name: 'Tears of Steel', releaseInfo: '2012', genres: ['Live action'],
        video: 'https://download.blender.org/demo/movies/ToS/tears_of_steel_720p.mov',
        description: 'Scientists try to save the world in Amsterdam.',
    },
];
const PAGE = 2; // small pages so paging is exercised

const SHOW = {
    id: 'gm:show', type: 'series', name: 'Blender Open Movies', releaseInfo: '2006–2012',
    poster: FILMS[0].poster, genres: ['Animation'],
    description: 'Each episode is one Blender open movie.',
};
// Season 0 (specials) last in the UI; ids `gm:show:{season}:{episode}` with ':' unencoded.
const EPISODES = [
    [0, 1, FILMS[1]], [1, 1, FILMS[0]], [1, 2, FILMS[2]], [2, 1, FILMS[3]],
].map(([season, episode, f]) => ({
    id: `gm:show:${season}:${episode}`, title: f.name, season, episode,
    released: `${f.releaseInfo}-01-01T00:00:00.000Z`, overview: f.description, film: f,
}));

// Live channels (docs/addons.md 8.6). Feeds in list order: Glide tries the next one once when a feed fails.
const CHANNELS = [
    { id: 'gm:ch1', name: 'Mock channel 1', poster: FILMS[0].poster, feeds: ['live', 'dead'],
      description: 'Big Buck Bunny on a loop. Its feed needs its headers.' },
    { id: 'gm:ch2', name: 'Mock channel 2', poster: FILMS[1].poster, feeds: ['dead', 'live'],
      description: 'Its first feed is dead: Glide should switch to the second.' },
    { id: 'gm:ch3', name: 'Mock channel 3', feeds: ['dead'],
      description: 'Only a dead feed: the error card. (No logo: tests the fallback.)' },
];
const channelPreview = c => ({
    id: c.id, type: 'tv', name: c.name, posterShape: 'square', description: c.description, ...(c.poster && { poster: c.poster }),
});

// Big Buck Bunny as HLS (Mux's public test copy, checked 2026-11-26): 63 segments of 10 s, then a
// short last one, left out so every segment is 10 s and the window is plain arithmetic.
const HLS_BASE = 'https://test-streams.mux.dev/x36xhzz/url_0/';
const SEG_S = 10;
const SEGS = 63;
const WINDOW = 18; // 3 minutes kept, so there is room to fall behind and "Go live"

/** A live playlist at `nowMs`: the window slides one segment every 10 s and loops the film. */
function livePlaylist(nowMs) {
    const first = Math.floor(nowMs / 1000 / SEG_S);
    const lines = ['#EXTM3U', '#EXT-X-VERSION:3', `#EXT-X-TARGETDURATION:${SEG_S}`,
        `#EXT-X-MEDIA-SEQUENCE:${first}`, `#EXT-X-DISCONTINUITY-SEQUENCE:${Math.floor(first / SEGS)}`];
    for (let n = first; n < first + WINDOW; n++) {
        if (n > first && n % SEGS === 0) { lines.push('#EXT-X-DISCONTINUITY'); }
        lines.push(`#EXTINF:${SEG_S}.000,`, `${HLS_BASE}url_${462 + (n % SEGS)}/193039199_mp4_h264_aac_hd_7.ts`);
    }
    return `${lines.join('\n')}\n`;
}

function feedsFor(origin, c) {
    const slug = c.id.slice(3);
    return c.feeds.map(f => (f === 'live'
        ? { name: 'Mock\nHD', description: 'Live feed (needs its headers)', url: `${origin}/live/hls/${slug}.m3u8`,
            behaviorHints: { notWebReady: true, proxyHeaders: { request: { 'X-Glide-Mock': 'yes', Referer: `${origin}/` } } } }
        : { name: 'Mock\nSD', description: 'Dead feed', url: `${origin}/live/dead/${slug}.m3u8` }));
}

const preview = f => ({
    id: f.id, type: 'movie', name: f.name, releaseInfo: f.releaseInfo, genres: f.genres,
    description: f.description, ...(f.poster && { poster: f.poster }),
});

const manifest = (id, name, extra) => ({
    id: `glide.mock.${id}`, version: '1.0.0', name, description: `Glide test addon: ${name}.`,
    types: ['movie', 'series'], idPrefixes: ['gm:'], catalogs: [], resources: [], ...extra,
});

const MANIFESTS = {
    films: manifest('films', 'Mock films', {
        logo: '/logo.png',
        resources: ['catalog', 'meta', 'stream'],
        catalogs: [
            { type: 'movie', id: 'blender', name: 'Open movies',
              extra: [{ name: 'genre', options: ['Animation', 'Live action'] }, { name: 'search' }, { name: 'skip' }] },
            { type: 'series', id: 'shows', name: 'Open series' },
            { type: 'movie', id: 'find', name: 'Find', extra: [{ name: 'search', isRequired: true }] },
        ],
        behaviorHints: { configurable: true },
    }),
    slow: manifest('slow', 'Mock slow', { resources: ['stream'] }),
    fail: manifest('fail', 'Mock failing', {
        resources: ['catalog', 'stream'], catalogs: [{ type: 'movie', id: 'broken', name: 'Broken row' }],
    }),
    html: manifest('html', 'Mock HTML', {
        resources: ['catalog', 'stream'], catalogs: [{ type: 'movie', id: 'challenge', name: 'Challenge row' }],
    }),
    subs: manifest('subs', 'Mock subtitles', {
        resources: [{ name: 'subtitles', types: ['movie', 'series'], idPrefixes: ['gm:', 'tt'] }],
    }),
    setup: manifest('setup', 'Mock setup', { behaviorHints: { configurable: true, configurationRequired: true } }),
    adult: manifest('adult', 'Mock adult', {
        resources: ['catalog'], catalogs: [{ type: 'movie', id: 'adult', name: 'Adult row' }],
        behaviorHints: { adult: true },
    }),
    fallback: manifest('fallback', 'Mock fallback', {
        types: ['movie'], idPrefixes: ['gf:'],
        resources: ['catalog', 'meta', 'stream'], catalogs: [{ type: 'movie', id: 'tests', name: 'Fallback tests' }],
    }),
    live: manifest('live', 'Mock live', {
        types: ['tv'],
        resources: ['catalog', 'meta', 'stream'],
        catalogs: [
            { type: 'tv', id: 'channels', name: 'Channels' },
            { type: 'tv', id: 'guide', name: 'Guide', extra: [{ name: 'date', isRequired: true }] },
        ],
    }),
};

const json = (body, status = 200) => ({ status, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const redirect = location => ({ status: 302, headers: { Location: location }, body: '' });
const HTML = '<!DOCTYPE html><html><head><title>Just a moment...</title></head><body>Checking your browser</body></html>';

function streamsFor(origin, film) {
    const direct = { name: 'Mock\n1080p', description: `${film.name}\n💾 1.2 GB HEVC 5.1`, url: film.video,
        behaviorHints: { bingeGroup: 'mock|1080p', filename: `${film.name}.mp4` } };
    return [
        direct,
        { name: 'Mock\n720p', description: 'Redirects to the file', url: `${origin}/films/go/${film.id}`,
          behaviorHints: { bingeGroup: 'mock|720p' } },
        { name: 'Mock\nSD', description: 'Needs its headers', url: `${origin}/films/guarded/${film.id}`,
          behaviorHints: { proxyHeaders: { request: { 'X-Glide-Mock': 'yes', Referer: `${origin}/` } } } },
        { name: 'Mock\n4K', description: 'Not ready yet (placeholder video)', url: `${origin}/films/resolve/${film.id}` },
        { name: 'Mock\n1080p', description: 'With its own subtitles', url: film.video,
          subtitles: [{ id: 'own', url: `${origin}/subs/file/en.srt`, lang: 'eng' }] }, // same url: dropped as duplicate
        { name: 'Torrent', infoHash: '0123456789abcdef0123456789abcdef01234567', fileIdx: 0 },
        { name: 'YouTube', ytId: 'aqz-KE-bpKQ' },
        { name: 'Blender', title: 'About the project', externalUrl: 'https://studio.blender.org/films/' },
    ];
}

/** A throttled link's speed, bytes/s: far below what a 1 GB film of 10 minutes needs. */
const SLOW_BPS = 150_000;
/**
 * "Keeps buffering": this much at full speed (about a minute of Big Buck Bunny: 62 MB, 10 min), then
 * a crawl below its ~100 KB/s. Its label says its real size, so the 10 s speed check passes on a
 * ~1 MB/s line to archive.org.
 */
const STALL_AFTER = 6e6;
const STALL_BPS = 60_000;
const BAD = {
    dead: ['2.0 GB', 'Dead link (404)'],
    resolve: ['1.6 GB', 'Resolves to a placeholder clip'],
    hang: ['1.4 GB', 'Never answers'],
    slow: ['1.0 GB', `Slow link (${SLOW_BPS / 1000} KB/s)`],
    stalls: ['62 MB', 'Fast for a minute, then crawls'],
};
const TESTS = [
    { id: 'gf:dead', name: 'Dead link', film: FILMS[3], plan: ['dead'],
      description: 'Its best source is gone: Glide plays the next one at once.' },
    { id: 'gf:hang', name: 'Never starts', film: FILMS[1], plan: ['hang'],
      description: 'Its best source never answers: after 15 seconds Glide tries the next.' },
    { id: 'gf:slow', name: 'Slow link', film: FILMS[2], plan: ['slow'],
      description: 'Its best source plays, but too slowly: after 10 seconds Glide tries the next.' },
    { id: 'gf:three', name: 'Three bad sources', film: FILMS[0], plan: ['dead', 'resolve', 'hang'],
      description: 'Dead, not ready, never answers: after 3 tries Glide opens the source list.' },
    { id: 'gf:stalls', name: 'Keeps buffering', film: FILMS[0], plan: ['stalls'],
      description: 'Plays well for about a minute, then crawls: Glide asks to switch.' },
];
const testPreview = t => ({
    id: t.id, type: 'movie', name: t.name, description: t.description, genres: ['Tests'], ...(t.film.poster && { poster: t.film.poster }),
});

/** Bad links first (bigger, so they rank first), then the real file at 720p. */
function fallbackStreams(origin, t) {
    return [
        ...t.plan.map(kind => ({ name: 'Mock\n1080p', description: `${BAD[kind][1]}\n💾 ${BAD[kind][0]}`,
            url: `${origin}/fallback/${kind}/${encodeURIComponent(t.id)}` })),
        { name: 'Mock\n720p', description: 'Works\n💾 300 MB', url: t.film.video },
    ];
}

function handleFallback(origin, route) {
    if (/^catalog\/movie\/tests/.test(route)) { return json({ metas: TESTS.map(testPreview) }); }
    const m = /^(meta|stream)\/movie\/([^/]+)\.json$/.exec(route) ?? /^(dead|resolve|hang|slow|stalls)\/(.+)$/.exec(route);
    const t = m && TESTS.find(x => x.id === decodeURIComponent(m[2]));
    if (!t) { return { status: 404, headers: {}, body: 'Not found' }; }
    switch (m[1]) {
        case 'meta': return json({ meta: { ...testPreview(t), behaviorHints: { defaultVideoId: t.id } } });
        case 'stream': return json({ streams: fallbackStreams(origin, t) });
        case 'dead': return { status: 404, headers: {}, body: 'Gone' };
        case 'resolve': return redirect(`${origin}/videos/downloading_v3.mp4`);
        case 'hang': return { status: 200, headers: { 'Content-Type': 'video/mp4' }, body: '', delayMs: 10 * 60_000 };
        case 'slow': return { status: 200, headers: {}, body: '', throttle: { url: t.film.video, bps: SLOW_BPS } };
        default: return { status: 200, headers: {}, body: '', throttle: { url: t.film.video, bps: STALL_BPS, fastBytes: STALL_AFTER } };
    }
}

const filmById = id => FILMS.find(f => f.id === id) ?? EPISODES.find(e => e.id === id)?.film;

// Subtitle files. cp1251 bytes are built by hand: Node can't encode it.
const SRT_EN = '1\n00:00:01,000 --> 00:00:04,000\nHello from the mock addon.\n\n2\n00:00:05,000 --> 00:00:08,000\n[door creaks]\n';
const RU = '1\n00:00:01,000 --> 00:00:04,000\nПривет от тестового дополнения.\n';
const cp1251 = s => Buffer.from([...s].map(ch => {
    const c = ch.codePointAt(0);
    if (c < 0x80) { return c; }
    if (c >= 0x410 && c <= 0x44f) { return c - 0x410 + 0xc0; }
    return c === 0x401 ? 0xa8 : c === 0x451 ? 0xb8 : 0x3f;
}));
const ASS = '[Script Info]\nScriptType: v4.00+\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize\nStyle: Default,Arial,20\n\n[Events]\nFormat: Layer, Start, End, Style, Text\nDialogue: 0,0:00:01.00,0:00:04.00,Default,{\\i1}Hello in ASS.{\\i0}\n';

function handleLive(origin, route, headers, now) {
    if (route.startsWith('dead/')) { return { status: 404, headers: {}, body: 'Gone' }; }
    if (route.startsWith('hls/')) {
        if (headers['x-glide-mock'] !== 'yes') { return { status: 403, headers: {}, body: 'Missing header' }; }
        return { status: 200, headers: { 'Content-Type': 'application/vnd.apple.mpegurl' }, body: livePlaylist(now) };
    }
    const cat = /^catalog\/tv\/([^/]+?)(?:\/[^/]*)?\.json$/.exec(route);
    if (cat) { return json({ metas: cat[1] === 'channels' ? CHANNELS.map(channelPreview) : [] }); }
    const meta = /^meta\/tv\/([^/]+)\.json$/.exec(route);
    if (meta) {
        const c = CHANNELS.find(x => x.id === decodeURIComponent(meta[1]));
        // A programme guide in `videos`: Glide ignores it (no guide in this release).
        return json({ meta: c ? { ...channelPreview(c), videos: [{ id: `${c.id}:now`, title: 'On now', released: '2026-11-26T00:00:00.000Z' }] } : {} });
    }
    const st = /^stream\/tv\/([^/]+)\.json$/.exec(route);
    if (st) {
        const c = CHANNELS.find(x => x.id === decodeURIComponent(st[1]));
        return json({ streams: c ? feedsFor(origin, c) : [] });
    }
    return { status: 404, headers: {}, body: 'Not found' };
}

/** Answer one request: { status, headers, body, delayMs? }. `now`: the live window's clock. */
function handle(method, rawUrl, headers = {}, now = Date.now()) {
    const origin = `http://${headers.host || 'localhost:7000'}`;
    const path = rawUrl.split('?')[0];
    const [, variant, ...rest] = path.split('/');
    const route = rest.join('/');

    if (variant === 'pwa' && route === 'manifest.json') {
        return json({ name: 'Some website', short_name: 'Site', start_url: '/', display: 'standalone', icons: [] });
    }
    if (variant === 'videos') {
        // Where a resolver sends a source that isn't ready (docs/addons.md 4.1).
        return { status: 200, headers: { 'Content-Type': 'video/mp4' }, body: Buffer.alloc(16) };
    }
    const m = MANIFESTS[variant];
    if (!m) { return { status: 404, headers: {}, body: 'Not found' }; }
    if (route === 'manifest.json') { return json(m); }
    if (route === 'logo.png' || route === 'configure') { return { status: 200, headers: { 'Content-Type': 'text/plain' }, body: variant }; }

    if (variant === 'slow') { return { ...json({ streams: streamsFor(origin, FILMS[0]).slice(0, 1) }), delayMs: 25_000 }; }
    if (variant === 'fail') { return json({ err: 'boom' }, 500); }
    if (variant === 'html') { return { status: 200, headers: { 'Content-Type': 'text/html' }, body: HTML }; }
    if (variant === 'adult') { return json({ metas: [] }); }
    if (variant === 'live') { return handleLive(origin, route, headers, now); }
    if (variant === 'fallback') { return handleFallback(origin, route); }

    if (variant === 'subs') {
        if (route === 'file/en.srt') { return { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' }, body: SRT_EN }; }
        if (route === 'file/ru-cp1251.srt') { return { status: 200, headers: { 'Content-Type': 'text/plain' }, body: cp1251(RU) }; }
        if (route === 'file/en.ass') { return { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' }, body: ASS }; }
        const sub = /^subtitles\/(movie|series)\/([^/]+?)(?:\/([^/]*))?\.json$/.exec(route);
        if (!sub) { return json({ subtitles: [] }); }
        return json({
            subtitles: [
                { id: 'en', url: `${origin}/subs/file/en.srt`, lang: 'eng' },
                { id: 'ru', url: `${origin}/subs/file/ru-cp1251.srt`, lang: 'rus' },
                { id: 'ass', url: `${origin}/subs/file/en.ass`, lang: 'eng', label: 'English SDH (ASS)' },
            ],
            cacheMaxAge: 600,
        });
    }

    // films
    const go = /^(go|guarded|resolve)\/(.+)$/.exec(route);
    if (go) {
        const film = filmById(decodeURIComponent(go[2]));
        if (!film) { return { status: 404, headers: {}, body: '' }; }
        if (go[1] === 'resolve') { return redirect(`${origin}/videos/downloading_v3.mp4`); }
        if (go[1] === 'guarded' && headers['x-glide-mock'] !== 'yes') { return { status: 403, headers: {}, body: 'Missing header' }; }
        return redirect(film.video);
    }

    const cat = /^catalog\/([^/]+)\/([^/]+?)(?:\/([^/]*))?\.json$/.exec(route);
    if (cat) {
        const extra = Object.fromEntries(new URLSearchParams(cat[3] || ''));
        if (cat[2] === 'shows') { return json({ metas: [SHOW] }); }
        let list = FILMS;
        if (extra.genre) { list = list.filter(f => f.genres.includes(extra.genre)); }
        if (extra.search) { list = list.filter(f => f.name.toLowerCase().includes(extra.search.toLowerCase())); }
        if (cat[2] === 'find' && !extra.search) { return json({ metas: [] }); }
        const skip = Number(extra.skip || 0);
        return json({ metas: list.slice(skip, skip + PAGE).map(preview), cacheMaxAge: 60 });
    }

    const meta = /^meta\/([^/]+)\/([^/]+)\.json$/.exec(route);
    if (meta) {
        const id = decodeURIComponent(meta[2]);
        if (id === SHOW.id) {
            return json({ meta: { ...SHOW, videos: EPISODES.map(e => ({ ...e, film: undefined })) } });
        }
        const f = FILMS.find(x => x.id === id);
        return json({ meta: f ? { ...preview(f), behaviorHints: { defaultVideoId: f.id } } : {} });
    }

    const st = /^stream\/([^/]+)\/([^/]+)\.json$/.exec(route);
    if (st) {
        const film = filmById(decodeURIComponent(st[2]));
        return json({ streams: film ? streamsFor(origin, film) : [] });
    }
    return { status: 404, headers: {}, body: 'Not found' };
}

module.exports = { handle, livePlaylist, FILMS, EPISODES, CHANNELS };

/** Relays `url` (ranges too) at `bps`, so the player measures a slow link; the file's first `fastBytes` at full speed. */
async function throttle(req, res, { url, bps, fastBytes = 0 }) {
    const abort = new AbortController();
    req.on('close', () => abort.abort());
    try {
        const up = localCopy(url, req.headers.range)
            ?? await fetch(url, { headers: req.headers.range ? { range: req.headers.range } : {}, signal: abort.signal });
        const headers = { 'Content-Type': up.headers.get('content-type') || 'video/mp4', 'Accept-Ranges': 'bytes' };
        for (const h of ['content-length', 'content-range']) { if (up.headers.get(h)) { headers[h] = up.headers.get(h); } }
        res.writeHead(up.status, headers);
        let at = Number(/bytes=(\d+)/.exec(req.headers.range ?? '')?.[1] ?? 0);
        let start = Date.now();
        let sent = 0;
        for await (const chunk of up.body) {
            at += chunk.length;
            if (at <= fastBytes) { start = Date.now(); } else { sent += chunk.length; }
            const wait = (sent / bps) * 1000 - (Date.now() - start);
            if (wait > 0) { await new Promise(r => setTimeout(r, wait)); }
            if (!res.write(chunk)) { await new Promise(r => res.once('drain', r)); }
        }
        res.end();
    } catch {
        res.destroy();
    }
}

/** With a folder given, a film with the same file name is read from disk: no archive.org speed in the test. */
let LOCAL_DIR = null;
function localCopy(url, range) {
    const fs = require('fs');
    const file = LOCAL_DIR && require('path').join(LOCAL_DIR, url.split('/').pop());
    if (!file || !fs.existsSync(file)) { return null; }
    const size = fs.statSync(file).size;
    const m = /bytes=(\d*)-(\d*)/.exec(range ?? '');
    const start = m ? Number(m[1] || 0) : 0;
    const end = m && m[2] ? Number(m[2]) : size - 1;
    const h = { 'content-type': 'video/mp4', 'content-length': String(end - start + 1), ...(m && { 'content-range': `bytes ${start}-${end}/${size}` }) };
    return { status: m ? 206 : 200, headers: { get: k => h[k] }, body: fs.createReadStream(file, { start, end }) };
}

if (require.main === module) {
    LOCAL_DIR = process.argv[3] ?? null;
    const port = Number(process.argv[2]) || 7000;
    http.createServer((req, res) => {
        const answer = handle(req.method, req.url, req.headers);
        if (answer.throttle) {
            console.log(`${new Date().toISOString().slice(11, 19)} ${req.method} ${req.url} -> throttled ${req.headers.range ?? ''}`);
            throttle(req, res, answer.throttle);
            return;
        }
        const send = () => {
            res.writeHead(answer.status, answer.headers);
            res.end(answer.body);
            console.log(`${new Date().toISOString().slice(11, 19)} ${req.method} ${req.url} -> ${answer.status}`
                + (answer.delayMs ? ` after ${answer.delayMs / 1000}s` : ''));
        };
        answer.delayMs ? setTimeout(send, answer.delayMs) : send();
    }).listen(port, () => {
        const ips = Object.values(require('os').networkInterfaces()).flat()
            .filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
        console.log(`Mock addons on port ${port}. In Glide add, e.g.:`);
        for (const ip of ips) { console.log(`  http://${ip}:${port}/films/manifest.json`); }
    });
}
