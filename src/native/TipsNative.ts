import { NativeEventEmitter, NativeModules } from 'react-native';

/** Tips through Google Play (tips/*.kt). Undefined in a build without them. */
const native = NativeModules.TipsModule as
    | { state: () => Promise<TipsState>; open: () => void; buy: (id: string) => void; thanked: () => void }
    | undefined;

export type TipOutcome = 'cancelled' | 'offline' | 'declined' | 'unfinished' | 'failed';

/** Tips.kt TipState. */
export interface TipsState {
    /** Google Play can sell tips here: Settings shows the row. */
    offered: boolean;
    /** Smallest first, with Google Play's own price text. */
    products: { id: string; price: string }[];
    loading: boolean;
    loadFailed: boolean;
    buying: string | null;
    outcome: TipOutcome | null;
    pending: string[];
    thanks: boolean;
    supported: boolean;
}

/** The latest state now, then after each change. Returns unsubscribe. */
export function watchTips(handle: (state: TipsState) => void): () => void {
    if (!native) { return () => {}; }
    let live = true;
    let changed = false;
    const sub = new NativeEventEmitter(NativeModules.TipsModule).addListener('GlideTips', (state: unknown) => {
        changed = true;
        handle(state as TipsState);
    });
    // A change that arrives first is newer than this answer.
    native.state().then(state => { if (live && !changed) { handle(state); } }).catch(() => {});
    return () => {
        live = false;
        sub.remove();
    };
}

/** The tip page opened, or its Try again. */
export const openTips = () => native?.open();
export const buyTip = (id: string) => native?.buy(id);
/** The thank-you was seen: it isn't shown again for this payment. */
export const tipThanked = () => native?.thanked();

export interface TipRow { id: string; price: string | null; busy: boolean; pending: boolean; disabled: boolean }

/** What the tip page shows for a state. The words are the page's. */
export function tipsView(state: TipsState): {
    page: 'tips' | 'thanks' | 'noPrices';
    rows: TipRow[];
    status: TipOutcome | 'pending' | null;
} {
    const { products, buying, pending } = state;
    // Before the first load starts, too: "no prices" only once it has failed.
    const page = state.thanks ? 'thanks' : products.length || !state.loadFailed ? 'tips' : 'noPrices';
    const rows = products.length
        ? products.map(({ id, price }) => ({
              id,
              price,
              busy: buying === id,
              pending: pending.includes(id),
              disabled: buying !== null || pending.includes(id),
          }))
        : ['tip_small', 'tip_medium', 'tip_large'].map(id => ({ id, price: null, busy: false, pending: false, disabled: true }));
    const status = buying ? null : state.outcome ?? (pending.length ? 'pending' : null);
    return { page, rows, status };
}
