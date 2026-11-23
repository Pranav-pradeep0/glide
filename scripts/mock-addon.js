#!/usr/bin/env node
// A local addon server for device tests and store screenshots (docs/addons.md 9.4).
//   node scripts/mock-addon.js [port]          (default 7000)
// Then add http://<pc-ip>:7000/<variant>/manifest.json in Glide. Variants:
//   films   rows (Blender open movies + a series), details, every kind of source
//   slow    sources only, every answer after 25 s (longer than Glide waits)
//   fail    a row and sources that answer 500
//   html    a row and sources that answer an HTML page (like a Cloudflare check)
//   subs    subtitles: UTF-8 SRT, cp1251 SRT, ASS
//   setup   needs setting up on its website first
//   adult   marked adult
//   pwa     a website's own manifest.json, not an addon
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

/** Answer one request: { status, headers, body, delayMs? }. */
function handle(method, rawUrl, headers = {}) {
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

module.exports = { handle, FILMS, EPISODES };

if (require.main === module) {
    const port = Number(process.argv[2]) || 7000;
    http.createServer((req, res) => {
        const answer = handle(req.method, req.url, req.headers);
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
