import { useSyncExternalStore } from 'react';
import { network, onNetworkChange, type Network } from '@/native/GlideNative';

// One reading shared by every screen, updated when Android says the connection changed.
let now: Network = network();
const subscribe = (changed: () => void) => {
    const take = (net: Network) => {
        if (net.kind === now.kind && net.metered === now.metered) { return; }
        now = net;
        changed();
    };
    // It may have changed while nothing listened.
    take(network());
    return onNetworkChange(take);
};

/** The connection now (Wi-Fi, mobile data…); re-renders when it changes. */
export const useNetwork = () => useSyncExternalStore(subscribe, () => now);
