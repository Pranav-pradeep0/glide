/** Positions at the opening second or final second are starts/finishes, not resumes. */
const RESUME_EDGE_GUARD_SECONDS = 1;

export function getResumablePosition(
    position: number | null | undefined,
    duration: number | null | undefined
): number | null {
    if (typeof position !== 'number'
        || typeof duration !== 'number'
        || !Number.isFinite(position)
        || !Number.isFinite(duration)
        || duration <= 0
        || position <= RESUME_EDGE_GUARD_SECONDS
        || position >= duration - RESUME_EDGE_GUARD_SECONDS) {
        return null;
    }

    return position;
}

/** Watched to the end (or marked so): no resume prompt, a full progress bar, not "Continue watching". */
export function isFinished(position: number, duration: number): boolean {
    return duration > 0 && position >= duration - RESUME_EDGE_GUARD_SECONDS;
}

/** "11 min": a length in whole minutes, at least 1 (board: episode rows, the Resume button). */
export const minutesLabel = (seconds: number) => `${Math.max(1, Math.round(seconds / 60))} min`;

/** "6 min left" while partly watched; undefined otherwise. */
export function minutesLeft(position: number, duration: number): string | undefined {
    return getResumablePosition(position, duration) === null ? undefined : `${minutesLabel(duration - position)} left`;
}

/** The Resume button's ring: how far in, 0–1; undefined when there's nothing to resume. */
export function resumeProgress(position: number, duration: number): number | undefined {
    return getResumablePosition(position, duration) === null ? undefined : position / duration;
}
