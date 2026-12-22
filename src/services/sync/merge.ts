// "Sync from device": the rules for joining the phone's copy to what the TV has
// (the table in docs/after-addons.md section 9). Nothing of the TV's is ever dropped. Pure.
import type { SmbServer } from '@/services/SmbService';
import type { VideoHistoryEntry } from '@/types';
import type { SyncAddon, SyncShare } from './payload';

type History = Map<string, VideoHistoryEntry>;

/** Same as videoHistoryStore's MAX_HISTORY_ENTRIES (a test holds them together): past it, saving drops the oldest. */
export const HISTORY_ROOM = 500;

const played = (e: VideoHistoryEntry) => e.viewCount > 0 || e.lastPausedPosition > 0;

/** Addons the TV doesn't have, in the phone's order; one already there stays as it is. */
export function newAddons(have: { id: string }[], sent: SyncAddon[]): SyncAddon[] {
    const ids = new Set(have.map(a => a.id));
    return sent.filter(a => !ids.has(a.manifest.id) && !!ids.add(a.manifest.id));
}

/** The entry watched last wins. `now`: a phone whose clock runs ahead must not win for days. */
export function mergeWatched(tv: History, sent: VideoHistoryEntry[], now: number): { history: History; changed: number } {
    const history = new Map(tv);
    let changed = 0;
    let room = HISTORY_ROOM - [...tv.values()].filter(e => !e.saved).length;
    const newest = sent.map(e => ({ ...e, lastWatchedTime: Math.min(e.lastWatchedTime, now) }))
        .sort((a, b) => b.lastWatchedTime - a.lastWatchedTime);
    for (const e of newest) {
        const own = history.get(e.videoPath);
        if (!own) {
            // A full history would make room by dropping the TV's oldest, so the phone's oldest stay behind instead.
            if (room <= 0) { continue; }
            room -= 1;
            history.set(e.videoPath, e);
        } else if (e.lastWatchedTime > own.lastWatchedTime || (own.saved && !played(own))) {
            // Saved for later but never played here: its time is when it was saved, not watched.
            history.set(e.videoPath, joined(own, e));
        } else {
            continue;
        }
        changed += 1;
    }
    return { history, changed };
}

/** The phone's place and choices; the TV's own picture and sound settings, bookmarks and Saved mark stay. */
function joined(own: VideoHistoryEntry, sent: VideoHistoryEntry): VideoHistoryEntry {
    const { saved, hideFromRecents, brightness, volumeLeveler, videoEnhancement, resizeMode } = own;
    const extra = sent.bookmarks.filter(b => !own.bookmarks.some(o => o.id === b.id || Math.abs(o.timestamp - b.timestamp) < 2));
    return {
        ...sent,
        saved, hideFromRecents, brightness, volumeLeveler, videoEnhancement, resizeMode,
        viewCount: Math.max(own.viewCount, sent.viewCount),
        bookmarks: [...own.bookmarks, ...extra].sort((a, b) => a.timestamp - b.timestamp),
    };
}

/** Saved titles are added; one the TV has watched keeps its place and becomes saved. */
export function mergeSaved(tv: History, sent: VideoHistoryEntry[], now: number): { history: History; added: number } {
    const history = new Map(tv);
    let added = 0;
    for (const e of sent) {
        const own = history.get(e.videoPath);
        if (own?.saved) { continue; }
        history.set(e.videoPath, own ? { ...own, saved: true } : { ...e, saved: true, lastWatchedTime: Math.min(e.lastWatchedTime, now) });
        added += 1;
    }
    return { history, added };
}

const lower = (s: string) => s.toLowerCase();

/**
 * Shares the TV doesn't have, after its own. Logins are kept per computer, so a new share on one the
 * TV already signs in to takes that login; an empty one would break the shares it has there.
 */
export function mergeShares(tv: SmbServer[], sent: SyncShare[]): { servers: SmbServer[]; added: SmbServer[] } {
    const servers = [...tv];
    const added: SmbServer[] = [];
    for (const s of sent) {
        const sameHost = servers.filter(o => lower(o.host) === lower(s.host));
        if (sameHost.some(o => lower(o.share) === lower(s.share))) { continue; }
        const login = tv.find(o => lower(o.host) === lower(s.host));
        const server: SmbServer = login
            ? { ...login, share: s.share }
            : { host: s.host, share: s.share, user: s.user, domain: s.domain, secret: '' };
        servers.push(server);
        added.push(server);
    }
    return { servers, added };
}

/** Signed in as someone, but without the password: it is asked for when the share is opened. */
export const needsPassword = (s: SmbServer) => !!s.user && !s.secret;
