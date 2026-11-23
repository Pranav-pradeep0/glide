// Addon addresses (docs/addons.md 3.1). Pure; RN's URL is too thin to lean on, so plain strings.

export type LinkResult = { url: string } | { error: 'invalid' | 'legacy' };

/** Pasted text → the manifest link: `stremio://` read as https, `/manifest.json` added once. */
export function normalizeLink(input: string): LinkResult {
    let link = input.trim();
    if (/^stremio:\/\//i.test(link)) {
        link = 'https://' + link.slice('stremio://'.length);
    }
    if (/^ipfs:/i.test(link) || /\/stremio\/v1(\/|$)/i.test(link)) {
        return { error: 'legacy' };
    }
    if (!/^https?:\/\/[^/?#\s]+/i.test(link) || /\s/.test(link)) {
        return { error: 'invalid' };
    }
    if (!/\/manifest\.json$/i.test(link)) {
        link = link.replace(/\/+$/, '') + '/manifest.json';
    }
    return { url: link };
}

/**
 * The addon link in text shared to Glide (9.2a): the first `…/manifest.json` or `stremio://` link.
 * Other text → undefined, and Glide ignores it.
 */
export function sharedAddonLink(text: string): string | undefined {
    return /(?:https?|stremio):\/\/[^\s"'<>]*?\/manifest\.json|stremio:\/\/[^\s"'<>]+/i.exec(text)?.[0];
}

/** The manifest link minus `/manifest.json`; every request goes under it. */
export function baseOf(manifestUrl: string): string {
    return manifestUrl.replace(/\/manifest\.json$/i, '');
}

/** Host only (sign-in details before `@` dropped): the one part of a link the UI shows. */
export function hostOf(url: string): string {
    const authority = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]*)/i.exec(url)?.[1] ?? '';
    return authority.slice(authority.lastIndexOf('@') + 1).toLowerCase();
}

function originOf(url: string): string {
    return /^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i.exec(url)?.[0] ?? '';
}

/** Path parts: percent-encoded, but `:` kept as is, as Stremio's docs write episode ids. */
export function encodePart(part: string): string {
    return encodeURIComponent(part).replace(/%3A/gi, ':');
}

/** `{base}/{resource}/{type}/{id}[/{extra}].json`; empty extra values are left out. */
export function resourceUrl(
    base: string,
    resource: string,
    type: string,
    id: string,
    extra: Record<string, string | number | undefined> = {},
): string {
    const query = Object.entries(extra)
        .filter(([, v]) => v !== undefined && v !== '')
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
        .join('&');
    return `${base}/${encodePart(resource)}/${encodePart(type)}/${encodePart(id)}${query ? '/' + query : ''}.json`;
}

/** An image path from a manifest (may be relative, `/logo.svg`) made absolute; non-web → undefined. */
export function resolveAsset(base: string, path: unknown): string | undefined {
    if (typeof path !== 'string' || !path.trim()) { return undefined; }
    const p = path.trim();
    if (/^https?:\/\//i.test(p)) { return p; }
    if (p.startsWith('//')) { return 'https:' + p; }
    if (/^[a-z][a-z0-9+.-]*:/i.test(p)) { return undefined; }
    return p.startsWith('/') ? originOf(base) + p : `${base}/${p}`;
}

/** For logs: host plus the path after the (secret) config prefix. Never log a raw addon link. */
export function redact(url: string, base?: string): string {
    if (base && url.startsWith(base)) {
        return `${hostOf(base)}/…${url.slice(base.length)}`;
    }
    return hostOf(url) || '?';
}
