/** `edit`: the person changed something here. `sync`: designs changed because of the account. */
export type Change = 'edit' | 'sync';

const listeners = new Set<(change: Change) => void>();
const otherTabs = new BroadcastChannel('vebien-changes');
otherTabs.onmessage = ({ data }: MessageEvent<Change>) => listeners.forEach((listener) => listener(data));

export function announce(change: Change): void {
  listeners.forEach((listener) => listener(change));
  otherTabs.postMessage(change);
}

export function onChange(listener: (change: Change) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
