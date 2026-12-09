// Subtitles from addons in the player (docs/addons.md 8.3, screen S7). Pure; tested.
import { FilenameParser } from '@/utils/FilenameParser';
import type { Subtitle } from './types';

/**
 * Languages addons name (ISO 639-1, 639-2/B and /T; OpenSubtitles adds `pob`, `zht`), with the
 * code page older subtitle files in that language usually use when they aren't UTF-8.
 */
const LANGS: [name: string, codes: string, codePage?: string][] = [
    ['English', 'en eng'], ['Spanish', 'es spa'], ['French', 'fr fre fra'], ['German', 'de ger deu'],
    ['Italian', 'it ita'], ['Portuguese', 'pt por'], ['Portuguese (Brazil)', 'pb pob pt-br'],
    ['Dutch', 'nl dut nld'], ['Swedish', 'sv swe'], ['Danish', 'da dan'], ['Norwegian', 'no nor nob'],
    ['Finnish', 'fi fin'], ['Indonesian', 'id ind'], ['Malay', 'ms may msa'], ['Catalan', 'ca cat'],
    ['Czech', 'cs cze ces', 'windows-1250'], ['Slovak', 'sk slo slk', 'windows-1250'],
    ['Polish', 'pl pol', 'windows-1250'], ['Hungarian', 'hu hun', 'windows-1250'],
    ['Croatian', 'hr hrv scr', 'windows-1250'], ['Slovenian', 'sl slv', 'windows-1250'],
    ['Romanian', 'ro rum ron', 'windows-1250'], ['Bosnian', 'bs bos', 'windows-1250'],
    ['Albanian', 'sq alb sqi', 'windows-1250'],
    ['Russian', 'ru rus', 'windows-1251'], ['Ukrainian', 'uk ukr', 'windows-1251'],
    ['Bulgarian', 'bg bul', 'windows-1251'], ['Serbian', 'sr srp scc', 'windows-1251'],
    ['Macedonian', 'mk mac mkd', 'windows-1251'], ['Belarusian', 'be bel', 'windows-1251'],
    ['Greek', 'el gre ell', 'windows-1253'], ['Turkish', 'tr tur', 'windows-1254'],
    ['Hebrew', 'he heb', 'windows-1255'], ['Arabic', 'ar ara', 'windows-1256'],
    ['Persian', 'fa per fas', 'windows-1256'], ['Urdu', 'ur urd', 'windows-1256'],
    ['Estonian', 'et est', 'windows-1257'], ['Latvian', 'lv lav', 'windows-1257'],
    ['Lithuanian', 'lt lit', 'windows-1257'], ['Vietnamese', 'vi vie', 'windows-1258'],
    ['Thai', 'th tha', 'windows-874'], ['Chinese', 'zh chi zho ze zh-cn', 'GBK'],
    ['Chinese (Traditional)', 'zt zht zh-tw', 'Big5'], ['Japanese', 'ja jpn', 'Shift_JIS'],
    ['Korean', 'ko kor', 'EUC-KR'], ['Hindi', 'hi hin'], ['Bengali', 'bn ben'], ['Tamil', 'ta tam'],
    ['Telugu', 'te tel'], ['Malayalam', 'ml mal'], ['Kannada', 'kn kan'], ['Marathi', 'mr mar'],
];
const BY_CODE = new Map(LANGS.flatMap(([name, codes, codePage]) =>
    codes.split(' ').map(c => [c, { name, codePage }] as const)));

const lookup = (lang: string) => BY_CODE.get(lang.trim().toLowerCase());

/** `rus` → "Russian"; unknown codes as given. */
export const languageName = (lang: string) => lookup(lang)?.name ?? lang.trim();

/** The charset to read a non-UTF-8 file in that language with; undefined: windows-1252. */
export const codePage = (lang: string) => lookup(lang)?.codePage;

/**
 * The label or the file name says it's for the deaf and hard of hearing: SDH, CC, HI or
 * "hearing impaired". "hi" alone is also Hindi's code, so it doesn't count in a Hindi file.
 */
export function isSdhSubtitle(s: Pick<Subtitle, 'url' | 'lang' | 'label'>): boolean {
    const file = decodeURIComponent(s.url.split(/[?#]/)[0].split('/').pop() ?? '');
    const text = `${s.label ?? ''} ${file}`;
    if (/hearing[\s._-]*impaired|\b(sdh|cc)\b/i.test(text)) { return true; }
    return lookup(s.lang)?.name !== 'Hindi' && /(^|[^a-z])hi([^a-z]|$)/i.test(text);
}

/**
 * What to ask subtitle addons for a film from the phone, a share or Telegram: `tt…` for films,
 * `tt…:{season}:{episode}` for episodes (from the file name). Null without an IMDb id.
 */
export function localVideoId(imdbId: string | undefined, fileName: string): { type: 'movie' | 'series'; id: string } | null {
    if (!imdbId || !/^tt\d+$/.test(imdbId)) { return null; }
    const { season, episode } = FilenameParser.parse(fileName);
    return season !== undefined && episode !== undefined
        ? { type: 'series', id: `${imdbId}:${season}:${episode}` }
        : { type: 'movie', id: imdbId };
}

/** One choice in the player's "Addons" tab. */
export interface AddonSubtitleEntry {
    /** Unique; also the name the loaded subtitle goes by ("English · OpenSubtitles"). */
    name: string;
    /** The label, else the language; repeats of one addon are numbered ("English 2"). */
    title: string;
    addonName: string;
    url: string;
    /** Charset for a non-UTF-8 file (`codePage`). */
    codePage?: string;
    sdh: boolean;
    /** The language code the addon gave. */
    lang?: string;
}

/** The addons' answers as the panel lists them: user order kept, same file only once. */
export function subtitleEntries(subs: (Subtitle & { addonName: string })[]): AddonSubtitleEntry[] {
    const seenUrls = new Set<string>();
    const titles = new Map<string, number>();
    return subs.flatMap(s => {
        if (!s.url || seenUrls.has(s.url)) { return []; }
        seenUrls.add(s.url);
        const base = s.label?.trim() || languageName(s.lang) || 'Subtitle';
        const n = (titles.get(`${s.addonName}\n${base}`) ?? 0) + 1;
        titles.set(`${s.addonName}\n${base}`, n);
        const title = n > 1 ? `${base} ${n}` : base;
        return [{ name: `${title} · ${s.addonName}`, title, addonName: s.addonName, url: s.url, codePage: codePage(s.lang), sdh: isSdhSubtitle(s), lang: s.lang }];
    });
}
