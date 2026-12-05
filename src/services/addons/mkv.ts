// What a Matroska file really holds, read from its first bytes (docs/ux-overhaul.md §4): addons'
// labels can be wrong ("4K" on a 1080p file, "Blu-ray HEVC" on an H.264 web copy, a dub with no
// language named). Only the track list is read; a file cut off before it ends gives nothing. Pure.

export interface FileFacts {
    /** `4K`, `1080p` … from the picture's real size. */
    quality?: string;
    /** `HEVC`, `H.264` or `AV1`: the tag names the labels use. */
    codec?: string;
    hdr?: boolean;
    /** ISO 639-1 audio languages, in track order. */
    audio?: string[];
}

const SEGMENT = 0x18538067, TRACKS = 0x1654AE6B, CLUSTER = 0x1F43B675, ENTRY = 0xAE, TYPE = 0x83, CODEC = 0x86;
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

export function readMkv(b: Uint8Array): FileFacts {
    if (b[0] !== 0x1A || b[1] !== 0x45 || b[2] !== 0xDF || b[3] !== 0xA3) { return {}; }
    for (const top of children(b, 0, b.length)) {
        if (top.id !== SEGMENT) { continue; }
        for (const el of children(b, top.from, top.to)) {
            if (el.id === CLUSTER) { return {}; }
            if (el.id === TRACKS) { return el.whole ? tracks(b, el.from, el.to) : {}; }
        }
    }
    return {};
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
        }
        const code = lang.length === 2 ? lang : ISO2[lang];
        if (type === 2 && code && !audio.includes(code)) { audio.push(code); }
    }
    if (audio.length) { out.audio = audio; }
    return out;
}
