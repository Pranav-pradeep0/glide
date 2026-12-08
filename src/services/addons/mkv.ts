// What a Matroska file really holds, read from its first bytes (docs/ux-overhaul.md §4): addons'
// labels can be wrong ("4K" on a 1080p file, "Blu-ray HEVC" on an H.264 web copy, a dub with no
// language named). Only the track list is read; a file cut off before it ends gives nothing. Pure.

export interface FileFacts {
    /** `4K`, `1080p` … from the picture's real size. */
    quality?: string;
    /** `HEVC`, `H.264` or `AV1`: the tag names the labels use. */
    codec?: string;
    hdr?: boolean;
    /** Dolby Vision with no HDR10 or HLG picture under it (profile 5): wrong colours on other screens. */
    dvOnly?: boolean;
    /** ISO 639-1 audio languages, in track order. */
    audio?: string[];
    /** No index (Matroska without Cues the player can find): it can't be skipped through or resumed. */
    noIndex?: boolean;
    /** The video's length, minutes, from its header: a cut copy (a TV edit) runs well short of the film. */
    minutes?: number;
}

const SEGMENT = 0x18538067, TRACKS = 0x1654AE6B, CLUSTER = 0x1F43B675, ENTRY = 0xAE, TYPE = 0x83, CODEC = 0x86;
const INFO = 0x1549A966, SCALE = 0x2AD7B1, DURATION = 0x4489;
const SEEK_HEAD = 0x114D9B74, SEEK = 0x4DBB, SEEK_ID = 0x53AB, CUES = 0x1C53BB6B;
const LANG = 0x22B59C, BCP47 = 0x22B59D, VIDEO = 0xE0, WIDTH = 0xB0, HEIGHT = 0xBA, COLOUR = 0x55B0, TRANSFER = 0x55BA;

const CODECS: Record<string, string> = { 'V_MPEGH/ISO/HEVC': 'HEVC', 'V_MPEG4/ISO/AVC': 'H.264', V_AV1: 'AV1' };
// Matroska's three-letter codes for the languages the labels know (streams.ts LANG_ROWS).
const ISO2: Record<string, string> = {
    eng: 'en', spa: 'es', fre: 'fr', fra: 'fr', ger: 'de', deu: 'de', ita: 'it', por: 'pt', rus: 'ru', ukr: 'uk',
    hin: 'hi', tam: 'ta', tel: 'te', mal: 'ml', kan: 'kn', ben: 'bn', jpn: 'ja', kor: 'ko', chi: 'zh', zho: 'zh',
    ara: 'ar', tur: 'tr', pol: 'pl', swe: 'sv', dut: 'nl', nld: 'nl',
};

/** Quality from the picture's size; wide films are short, so the width decides too (1920×800 is 1080p). */
export const qualityOfSize = (w: number, h: number) =>
    w >= 3200 || h >= 1800 ? '4K' : w >= 2200 || h >= 1300 ? '1440p' : w >= 1800 || h >= 1000 ? '1080p' : w >= 1100 || h >= 650 ? '720p' : 'SD';

/** An EBML number at `at`: [value, length]. An ID keeps its marker bit; a size of all ones is unknown (-1). */
function vint(b: Uint8Array, at: number, id: boolean): [number, number] | undefined {
    const first = b[at];
    if (!first) { return undefined; }
    let len = 1;
    while (!(first & (0x80 >> (len - 1)))) { len++; }
    if (at + len > b.length) { return undefined; }
    let v = id ? first : first & (0xFF >> len);
    let ones = v === 0xFF >> len;
    for (let i = 1; i < len; i++) { v = v * 256 + b[at + i]; ones = ones && b[at + i] === 0xFF; }
    return [ones && !id ? -1 : v, len];
}

function* children(b: Uint8Array, start: number, end: number) {
    let at = start;
    while (at < end) {
        const id = vint(b, at, true);
        const size = id && vint(b, at + id[1], false);
        if (!id || !size) { return; }
        const from = at + id[1] + size[1];
        const to = size[0] < 0 ? end : from + size[0];
        yield { id: id[0], from, to: Math.min(to, end), whole: to <= end };
        at = to;
    }
}

const uint = (b: Uint8Array, from: number, to: number) => b.subarray(from, to).reduce((v, x) => v * 256 + x, 0);
const text = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, to)).replace(/\0+$/, '');

/**
 * The track list, and whether the file has an index. The player (Media3) finds the Cues only through
 * the SeekHead, or before the first Cluster; without either it can't seek, so a resume starts over.
 * Unknown when the first bytes don't say (a SeekHead pointing to another, or cut off).
 */
export function readMkv(b: Uint8Array): FileFacts {
    if (b[0] !== 0x1A || b[1] !== 0x45 || b[2] !== 0xDF || b[3] !== 0xA3) { return {}; }
    let facts: FileFacts = {};
    let index: boolean | undefined;
    let chained = false;
    let minutes: number | undefined;
    for (const top of children(b, 0, b.length)) {
        if (top.id !== SEGMENT) { continue; }
        for (const el of children(b, top.from, top.to)) {
            if (el.id === SEEK_HEAD && el.whole && index === undefined) {
                const listed = [...children(b, el.from, el.to)].filter(e => e.id === SEEK)
                    .flatMap(e => [...children(b, e.from, e.to)].filter(f => f.id === SEEK_ID).map(f => uint(b, f.from, f.to)));
                chained = !listed.includes(CUES) && listed.includes(SEEK_HEAD);
                index = listed.includes(CUES) ? true : chained ? undefined : false;
            }
            if (el.id === CUES) { index = true; }
            if (el.id === INFO && el.whole) { minutes = mkvMinutes(b, el.from, el.to); }
            if (el.id === CLUSTER) { if (!chained) { index ??= false; } break; }
            if (el.id === TRACKS) {
                if (!el.whole) { break; }
                facts = tracks(b, el.from, el.to);
            }
        }
        break;
    }
    if (minutes) { facts = { ...facts, minutes }; }
    return index === false ? { ...facts, noIndex: true } : facts;
}

/** Segment Info's Duration (a float, in TimestampScale units: nanoseconds, 1 ms by default) in minutes. */
function mkvMinutes(b: Uint8Array, from: number, to: number): number | undefined {
    let scale = 1e6, dur: number | undefined;
    for (const f of children(b, from, to)) {
        if (f.id === SCALE) { scale = uint(b, f.from, f.to); }
        const view = new DataView(b.buffer, b.byteOffset + f.from, f.to - f.from);
        if (f.id === DURATION && view.byteLength === 8) { dur = view.getFloat64(0); }
        if (f.id === DURATION && view.byteLength === 4) { dur = view.getFloat32(0); }
    }
    return dur ? dur * scale / 6e10 : undefined;
}

function tracks(b: Uint8Array, from: number, to: number): FileFacts {
    const out: FileFacts = {};
    const audio: string[] = [];
    for (const entry of children(b, from, to)) {
        if (entry.id !== ENTRY) { continue; }
        let type = 0, codec = '', lang = 'eng', w = 0, h = 0, transfer: number | undefined;
        for (const f of children(b, entry.from, entry.to)) {
            if (f.id === TYPE) { type = uint(b, f.from, f.to); }
            if (f.id === CODEC) { codec = text(b, f.from, f.to); }
            if (f.id === LANG) { lang = text(b, f.from, f.to); }
            if (f.id === BCP47) { lang = text(b, f.from, f.to).split('-')[0]; }
            if (f.id === VIDEO) {
                for (const v of children(b, f.from, f.to)) {
                    if (v.id === WIDTH) { w = uint(b, v.from, v.to); }
                    if (v.id === HEIGHT) { h = uint(b, v.from, v.to); }
                    if (v.id === COLOUR) {
                        for (const c of children(b, v.from, v.to)) { if (c.id === TRANSFER) { transfer = uint(b, c.from, c.to); } }
                    }
                }
            }
        }
        if (type === 1 && !out.quality && w && h) {
            out.quality = qualityOfSize(w, h);
            out.codec = CODECS[codec];
            // PQ (HDR10) or HLG; Dolby Vision names its config box. Neither written: unknown, the label stands.
            const dv = /dv[cv]C/.test(text(b, entry.from, entry.to));
            out.hdr = dv || transfer === 16 || transfer === 18 ? true : transfer !== undefined ? false : undefined;
            if (dv && transfer !== 16 && transfer !== 18) { out.dvOnly = true; }
        }
        const code = lang.length === 2 ? lang : ISO2[lang];
        if (type === 2 && code && !audio.includes(code)) { audio.push(code); }
    }
    if (audio.length) { out.audio = audio; }
    return out;
}

/** MP4 boxes in [from, to): type, contents and real end; a box cut off at `to` is still given, for what's there. */
function* boxes(b: Uint8Array, from: number, to: number) {
    let at = from;
    while (at + 8 <= to) {
        let size = uint(b, at, at + 4);
        const type = text(b, at + 4, at + 8);
        let start = at + 8;
        if (size === 1) { size = uint(b, at + 8, at + 16); start = at + 16; }
        if (size === 0) { size = to - at; }
        if (size < 8) { return; }
        yield { type, from: start, to: Math.min(at + size, to), end: at + size };
        at += size;
    }
}
const child = (b: Uint8Array, box: { from: number; to: number }, path: string[]): { from: number; to: number } | undefined => {
    let cur: { from: number; to: number } | undefined = box;
    for (const type of path) {
        let found: { from: number; to: number } | undefined;
        for (const x of boxes(b, cur.from, cur.to)) { if (x.type === type) { found = x; break; } }
        if (!found) { return undefined; }
        cur = found;
    }
    return cur;
};
const MP4_CODECS: Record<string, string> = { avc1: 'H.264', avc3: 'H.264', hvc1: 'HEVC', hev1: 'HEVC', dvh1: 'HEVC', dvhe: 'HEVC', av01: 'AV1' };

/**
 * Where an MP4's index goes on past what was read: the next track's place in the file and the
 * index's end. A film's video track is megabytes long, so its audio tracks start far past 64 KB.
 */
export interface More { at: number; end: number }
export type Mp4Facts = FileFacts & { more?: More };

/**
 * What an MP4 file really holds, from its first bytes when its index (moov) comes first: the video
 * track's picture size and codec, and the audio languages of the tracks that fit in what was read;
 * `more` when tracks are left ([readMp4At] reads each from its own place).
 */
export function readMp4(b: Uint8Array): Mp4Facts {
    for (const x of boxes(b, 0, b.length)) {
        if (x.type === 'moov') { return tracksMp4(b, x.from, x.to, 0, x.end, mp4Minutes(b, x)); }
        if (x.type === 'mdat') { return {}; }
    }
    return {};
}

/** The movie header's (mvhd) length: version 0 has 32-bit times, version 1 64-bit. */
function mp4Minutes(b: Uint8Array, moov: { from: number; to: number }): FileFacts {
    const h = child(b, moov, ['mvhd']);
    if (!h) { return {}; }
    const v1 = b[h.from] === 1;
    const at = h.from + (v1 ? 20 : 12);
    if (at + (v1 ? 12 : 8) > h.to) { return {}; }
    const scale = uint(b, at, at + 4), dur = uint(b, at + 4, at + (v1 ? 12 : 8));
    return scale && dur ? { minutes: dur / scale / 60 } : {};
}

/** The tracks in `b`, read from the file at `facts.more.at`, added to what was known. */
export const readMp4At = (b: Uint8Array, facts: Mp4Facts): Mp4Facts => {
    const { more, ...known } = facts;
    return more ? tracksMp4(b, 0, Math.min(b.length, more.end - more.at), more.at, more.end, known) : facts;
};

/** Tracks in b[from, to); `base`: b's place in the file, `end`: the index's end in the file. */
function tracksMp4(b: Uint8Array, from: number, to: number, base: number, end: number, known: FileFacts): Mp4Facts {
    const out: Mp4Facts = { ...known };
    const audio = [...(known.audio ?? [])];
    let next = from;
    for (const trak of boxes(b, from, to)) {
        next = trak.end;
        if (trak.type !== 'trak') { continue; }
        const hdlr = child(b, trak, ['mdia', 'hdlr']);
        const kind = hdlr && hdlr.from + 12 <= hdlr.to ? text(b, hdlr.from + 8, hdlr.from + 12) : '';
        if (kind === 'vide' && !out.quality) {
            const tkhd = child(b, trak, ['tkhd']);
            const at = tkhd && (b[tkhd.from] === 1 ? tkhd.from + 88 : tkhd.from + 76);
            if (!tkhd || !at || at + 8 > tkhd.to) { continue; }
            const w = uint(b, at, at + 2), h = uint(b, at + 4, at + 6);
            if (!w || !h) { continue; }
            out.quality = qualityOfSize(w, h);
            const stsd = child(b, trak, ['mdia', 'minf', 'stbl', 'stsd']);
            const entry = stsd && stsd.from + 16 <= stsd.to ? text(b, stsd.from + 12, stsd.from + 16) : '';
            out.codec = MP4_CODECS[entry];
            // Dolby Vision's own sample entries: profile 5, no HDR10 picture under it.
            if (entry === 'dvh1' || entry === 'dvhe') { out.hdr = true; out.dvOnly = true; }
        }
        if (kind === 'soun') {
            const mdhd = child(b, trak, ['mdia', 'mdhd']);
            const at = mdhd && (b[mdhd.from] === 1 ? mdhd.from + 32 : mdhd.from + 20);
            if (!mdhd || !at || at + 2 > mdhd.to) { continue; }
            const packed = uint(b, at, at + 2);
            const lang = String.fromCharCode(((packed >> 10) & 31) + 0x60, ((packed >> 5) & 31) + 0x60, (packed & 31) + 0x60);
            const code = ISO2[lang];
            if (code && !audio.includes(code)) { audio.push(code); }
        }
    }
    if (audio.length) { out.audio = audio; }
    // The last track ran past what was read and the index goes on: read on from there.
    if (next >= to && base + next < end) { out.more = { at: base + next, end }; }
    return out;
}

/** What the file really holds, Matroska or MP4, from its first bytes. */
export const readFacts = (b: Uint8Array): Mp4Facts => (b[0] === 0x1A ? readMkv(b) : readMp4(b));
