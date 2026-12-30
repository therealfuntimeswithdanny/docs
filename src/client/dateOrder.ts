import { changeSettings, currentSettings } from './features.ts';
import { type DateOrder, localOrder } from './sheets/dates.ts';
import type { DocsStore } from './store.ts';

// Which way around the signed-in person types dates: as they chose, or as is
// usual where they are.
let here: DateOrder | undefined;
export const dateOrder = (): DateOrder => here ?? currentSettings().dateOrder ?? localOrder(typeof navigator === 'undefined' ? undefined : navigator.language);
// It holds here even if it can't be saved.
export function setDateOrder(store: DocsStore, order: DateOrder): Promise<void> {
  here = order;
  return changeSettings(store, (settings) => ({ ...settings, dateOrder: order }));
}
