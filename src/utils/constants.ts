import { BUILD_ENV } from '@/native/GlideNative';
import { IS_TV } from '@/utils/tv';

export const VIDEO_EXTENSIONS = [
    '.mp4', '.mkv', '.avi', '.mov', '.flv',
    '.webm', '.m4v', '.3gp', '.mpeg', '.mpg',
];

export const SUBTITLE_EXTENSIONS = ['.srt', '.vtt', '.ass', '.ssa'];

export const SUBTITLE_COLORS = [
    { name: 'White', value: '#FFFFFF' },
    { name: 'Yellow', value: '#FFFF00' },
    { name: 'Cyan', value: '#00FFFF' },
    { name: 'Green', value: '#00FF00' },
    { name: 'Orange', value: '#FF9500' },
    { name: 'Pink', value: '#FF6B9D' },
    { name: 'Purple', value: '#AF52DE' },
    { name: 'Blue', value: '#007AFF' },
    { name: 'Red', value: '#FF3B30' },
    { name: 'Gray', value: '#8E8E93' },
];

/**
 * Addons (docs/addons.md). One switch for the whole feature, so a build without it is one line
 * (decision 14). Off: no Settings section, no screens, shared links ignored.
 */
export const ADDONS_ENABLED = false;

// Glide's Worker (proxy/): AI recap, plus SubDL and OMDb lookups, whose API keys it holds so
// they never ship in the APK. With no proxy configured, those features are simply unavailable.
const configuredAiProxyUrl = (BUILD_ENV.AI_PROXY_URL || '').trim().replace(/\/+$/, '');
export const AI_PROXY_URL = configuredAiProxyUrl.startsWith('https://') ? configuredAiProxyUrl : '';
// Not on TV (owner, 2026-10-23): Continue watching there is Resume and Start over.
export const RECAP_AVAILABLE = AI_PROXY_URL.length > 0 && !IS_TV;

// SubDL search goes through the proxy; downloads are public and need no key.
export const SUBDL_API_URL = AI_PROXY_URL && `${AI_PROXY_URL}/v1/subdl`;
export const SUBDL_DOWNLOAD_URL = 'https://dl.subdl.com';

// OMDB (1,000 free requests/day, shared by every install).
export const OMDB_API_URL = AI_PROXY_URL && `${AI_PROXY_URL}/v1/omdb`;

// Served by GitHub Pages from the public repo; the Play listing links the same page.
export const PRIVACY_POLICY_URL = 'https://pranav-pradeep0.github.io/glide/privacy';
