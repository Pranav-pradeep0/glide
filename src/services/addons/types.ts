// Shapes of the addon format (docs/addons.md section 3), after parse.ts has normalised them.

export type Resource = 'catalog' | 'meta' | 'stream' | 'subtitles' | string;

/** A manifest resource; plain strings in the manifest become this with no types/prefixes. */
export interface ResourceSpec {
    name: Resource;
    /** Absent: the manifest's `types`. */
    types?: string[];
    /** Absent: the manifest's `idPrefixes` (absent there too: any id). */
    idPrefixes?: string[];
}

export interface CatalogExtra {
    name: string;
    isRequired: boolean;
    options?: string[];
}

export interface Catalog {
    type: string;
    id: string;
    name: string;
    extra: CatalogExtra[];
}

export interface Manifest {
    id: string;
    name: string;
    version: string;
    description: string;
    resources: ResourceSpec[];
    types: string[];
    idPrefixes?: string[];
    catalogs: Catalog[];
    /** Absolute (relative logos are resolved against the base). */
    logo?: string;
    background?: string;
    adult: boolean;
    configurable: boolean;
    configurationRequired: boolean;
}

export type PosterShape = 'poster' | 'square' | 'landscape';

export interface MetaPreview {
    id: string;
    type: string;
    name: string;
    poster?: string;
    posterShape: PosterShape;
    releaseInfo?: string;
    imdbRating?: string;
    genres: string[];
    description?: string;
    background?: string;
    logo?: string;
    /** `imdb_id`, when the addon gave one (used to bridge ids, 5.3). */
    imdbId?: string;
}

export interface MetaLink {
    name: string;
    category: string;
    url: string;
}

export interface Video {
    id: string;
    title: string;
    season?: number;
    episode?: number;
    released?: string;
    thumbnail?: string;
    overview?: string;
    /** Sources carried by the video itself: no addon is asked (3.3). */
    streams?: Stream[];
    /** IMDb id of the episode or its show, with IMDb's own season/episode (Kitsu gives these). */
    imdbId?: string;
    imdbSeason?: number;
    imdbEpisode?: number;
}

export interface Meta extends MetaPreview {
    released?: string;
    runtime?: string;
    links: MetaLink[];
    videos: Video[];
    defaultVideoId?: string;
}

export interface Stream {
    url?: string;
    externalUrl?: string;
    /** Android TV intent for `externalUrl` sources (WatchHub). */
    androidTvUrl?: string;
    /** Kept only to drop the source; Glide never plays these (decision 2). */
    kind: 'url' | 'external' | 'other';
    name?: string;
    description?: string;
    subtitles: Subtitle[];
    headers?: Record<string, string>;
    bingeGroup?: string;
    filename?: string;
    videoSize?: number;
    videoHash?: string;
}

export interface Subtitle {
    id: string;
    url: string;
    lang: string;
    label?: string;
}

/** What the player gets for an addon play (8.1): history, next episode and subtitles use it. */
export interface AddonPlayContext {
    addonId: string;
    /** The source's addon, as the switch notice names it. */
    addonName?: string;
    type: string;
    metaId: string;
    videoId: string;
    /** The title's length as its addon gives it ("167 min"): ranks backups before the player knows it. */
    runtime?: string;
    title: string;
    poster?: string;
    /** Behind the player's messages: an episode's own still, else the title's wide picture (never the tall poster). */
    background?: string;
    season?: number;
    episode?: number;
    /** The episode's name, for the Resuming line. */
    episodeTitle?: string;
    bingeGroup?: string;
    quality?: string;
    /** The release group (`FLUX`), for the play record (docs/ux-overhaul.md §5). */
    releaseGroup?: string;
    /** From the source: shown in the player's Addons tab and sent to subtitle addons (8.3). */
    subtitles?: Subtitle[];
    /** The link played: Last played is this copy, not another of the same group (a mirror). */
    url?: string;
    filename?: string;
    videoSize?: number;
    videoHash?: string;
    /** Size in bytes (the addon's number or its label): the 10 s speed check (docs/ux-overhaul.md §6). */
    bytes?: number;
    /** "4K HEVC": named when this device can't play it. */
    format?: string;
    /** The source's tags (HDR, 5.1, WEB-DL …): the error card's "Try instead" row. */
    tags?: string[];
    /** A stream, not a file, as its link test found: the player opens it as one ([Source.kind]). */
    kind?: 'hls' | 'dash';
    /** The next sources, best first, tried when this one fails to start (§6, a channel's feeds 8.6). Memory only, like the headers. */
    fallback?: FallbackSource[];
    /** Which try this is (1 = the one picked), of how many sources, and why the one before failed. */
    tries?: { n: number; of: number; why?: FailReason };
    /** The server just left for being slow, in this play: a second slow one means the connection is. */
    slowServer?: string;
}

/** Why a source failed to start (§6). */
export type FailReason = 'error' | 'notReady' | 'noFrame' | 'slow';

/** Everything in a play that belongs to its source: a fallback replaces all of it. */
export type SourceFields = Pick<AddonPlayContext,
    'addonId' | 'addonName' | 'bingeGroup' | 'quality' | 'releaseGroup' | 'subtitles' | 'filename' | 'url' | 'videoSize' | 'videoHash' | 'bytes' | 'format' | 'tags' | 'kind'>;

export interface FallbackSource extends SourceFields {
    url: string;
    headers?: Record<string, string>;
}

/** A row on Discover: one catalogue of one addon. */
export interface Row {
    addonId: string;
    addonName: string;
    catalog: Catalog;
    /** `${type}/${catalogId}`, the key `hiddenRows` uses. */
    key: string;
}

/** An addon ready to be asked: enabled, allowed, link decrypted. */
export interface ActiveAddon {
    id: string;
    base: string;
    manifest: Manifest;
    hiddenRows: string[];
}
