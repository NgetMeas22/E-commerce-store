import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};
/** true after hydration; avoids SSR/client mismatches for portals and storage-driven UI. */
export const useMounted = () => useSyncExternalStore(subscribe, () => true, () => false);
