import config from '../../app.config.json' with { type: 'json' };
import {
  DEFAULT_SETTINGS, type FeatureId, HIDE_CURSORS, HIDE_TEMPLATES, isEnabled, type Settings, settingsFrom, stagesFrom, type Theme, withFeature,
} from '../shared/features.ts';
import type { DocsStore } from './store.ts';

// The signed-in person's settings, loaded once when the app starts (see
// boot.ts) and read by every page through featureOn(). A copy is kept in
// localStorage, so a PDS that can't be reached doesn't hide what they turned on.
// The theme also has a copy of its own, which /theme.js applies before the
// stylesheet loads, so the page doesn't flash the wrong colors.

export const STAGES = stagesFrom(config.features);
export const THEME_KEY = 'docs:theme';
const cacheKey = (did: string) => `docs:settings:${did}`;

let current: Settings = DEFAULT_SETTINGS;

export const currentSettings = () => current;

// The Alpha or Beta tag shown beside a feature's name, if it has one.
export const stageTag = (id: FeatureId) => (STAGES[id] === 'alpha' ? '<span class="beta-tag beta-tag--alpha">Alpha</span>'
  : STAGES[id] === 'beta' ? '<span class="beta-tag">Beta</span>' : '');
export const featureOn = (id: FeatureId) => isEnabled(id, STAGES, current);

export function applyTheme(theme: Theme) {
  if (theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  try {
    if (theme === 'system') localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, theme);
  } catch { /* best effort */ }
}

function readCache(did: string): Settings | undefined {
  try {
    const text = localStorage.getItem(cacheKey(did));
    return text ? settingsFrom(JSON.parse(text)) : undefined;
  } catch { return undefined; }
}

function writeCache(did: string, settings: Settings) {
  try { localStorage.setItem(cacheKey(did), JSON.stringify(settings)); } catch { /* best effort */ }
}

export async function loadSettings(store: DocsStore): Promise<Settings> {
  try {
    current = settingsFrom(await store.getSettings());
    writeCache(store.did, current);
  } catch {
    current = readCache(store.did) ?? DEFAULT_SETTINGS;
  }
  applyTheme(current.theme);
  return current;
}

// The same for the file lists, which open with the copy kept in this browser
// rather than wait, and check it meanwhile. `changed` is called if other
// features turn out to be on, as when one was turned on from another device.
export async function openSettings(store: DocsStore, changed: () => void): Promise<void> {
  const kept = readCache(store.did);
  if (!kept) { await loadSettings(store); return; }
  current = kept;
  applyTheme(kept.theme);
  void store.getSettings().then((record) => {
    // Saved here since then: that's newer.
    if (current !== kept) return;
    const now = settingsFrom(record);
    current = now;
    writeCache(store.did, now);
    applyTheme(now.theme);
    const on = ({ features }: Settings) => [...features].sort().join();
    // Only once it's kept, or the page would start over again and again.
    const stored = readCache(store.did);
    if (on(now) !== on(kept) && stored && on(stored) === on(now)) changed();
  }).catch(() => { /* the copy will do */ });
}

// Saves run one after another, so quick changes land in order.
let saving: Promise<void> = Promise.resolve();

// Apply new settings now and save them. If saving fails, the previous settings
// come back and the error is thrown.
export function saveSettings(store: DocsStore, next: Settings): Promise<void> {
  const previous = current;
  current = next;
  applyTheme(next.theme);
  const run = saving.then(async () => {
    try {
      await store.putSettings({
        theme: next.theme,
        features: next.features,
        ...(next.dateOrder ? { dateOrder: next.dateOrder } : {}),
        ...Object.fromEntries([...HIDE_TEMPLATES, ...HIDE_CURSORS].filter((key) => next[key]).map((key) => [key, true])),
        updatedAt: new Date().toISOString(),
      });
      writeCache(store.did, next);
    } catch (error) {
      if (current === next) { current = previous; applyTheme(previous.theme); }
      throw error;
    }
  });
  saving = run.catch(() => {});
  return run;
}

// Turns a feature on from outside Settings. The settings are read again first,
// and this stops if they can't be: saving over settings that never loaded
// would reset the theme and everything else that was turned on.
export async function turnOn(store: DocsStore, id: FeatureId): Promise<void> {
  await changeSettings(store, (settings) => withFeature(settings, id, true));
}
export async function changeSettings(store: DocsStore, change: (settings: Settings) => Settings): Promise<void> {
  await saveSettings(store, change(settingsFrom(await store.getSettings())));
}
