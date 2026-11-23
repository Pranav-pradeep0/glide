// A shared addon link (9.2a) can arrive before there is a screen to open it on: a cold start
// from the share sheet, or during onboarding. It waits here, the newest one only.

/** `open` returns false while it can't open the Add sheet yet; `flush` retries once it can. */
export function linkHandoff(open: (link: string) => boolean) {
    let pending: string | undefined;
    return {
        offer(link: string) {
            pending = open(link) ? undefined : link;
        },
        flush() {
            if (pending !== undefined && open(pending)) { pending = undefined; }
        },
    };
}
