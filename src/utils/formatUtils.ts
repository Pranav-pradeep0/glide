/**
 * Format file size in bytes to human readable string (KB, MB, GB)
 */
export function formatFileSize(size: number): string {
    if (size === 0) {return '0 B';}
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(size) / Math.log(k));
    return parseFloat((size / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

/**
 * Format duration in seconds to MM:SS or HH:MM:SS
 */
/** A clock time as the device shows it: "22:41" or "10:41 PM". */
export function clockOf(d: Date, h24: boolean): string {
    const m = String(d.getMinutes()).padStart(2, '0');
    if (h24) { return `${String(d.getHours()).padStart(2, '0')}:${m}`; }
    const h = d.getHours() % 12 || 12;
    return `${h}:${m} ${d.getHours() < 12 ? 'AM' : 'PM'}`;
}

export function formatDuration(seconds: number): string {
    if (!seconds || seconds < 0) {return '00:00';}
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);

    if (h > 0) {
        return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    }
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

/** "6:12", "1:02:05": a position without the leading zero ("from 6:12" on the Resume button). */
export const clockTime = (seconds: number) => formatDuration(seconds).replace(/^0(?=\d:)/, '');
