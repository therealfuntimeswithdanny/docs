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

// Shows the parts of a page whose feature is on, and each one's tag.
export function showFeatures(within: ParentNode) {
  within.querySelectorAll<HTMLElement>('[data-feature]').forEach((element) => { element.hidden = !featureOn(element.dataset.feature as FeatureId); });
  within.querySelectorAll<HTMLElement>('[data-stage]').forEach((element) => { element.innerHTML = stageTag(element.dataset.stage as FeatureId); });
}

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

export const sameFeatures = (a: Settings, b: Settings) => [...a.features].sort().join() === [...b.features].sort().join();

// The same, without waiting when a copy is kept in this browser: it's checked
// meanwhile, and `changed` is called if it was out of date, as when something
// was turned on from another device.
export async function openSettings(store: DocsStore, changed: (now: Settings, before: Settings) => void): Promise<void> {
  const kept = readCache(store.did);
  if (!kept) { await loadSettings(store); return; }
  current = kept;
  applyTheme(kept.theme);
  checkSettings(store, (now) => {
    // Only once it's kept, or the page would start over again and again.
    const stored = readCache(store.did);
    if (stored && sameFeatures(stored, now)) changed(now, kept);
  });
}

export function checkSettings(store: DocsStore, changed: (now: Settings) => void) {
  const before = current;
  void store.getSettings().then((record) => {
    // Changed here since then: that's newer.
    if (current !== before) return;
    const now = settingsFrom(record);
    if (JSON.stringify(now) === JSON.stringify(before)) return;
    current = now;
    writeCache(store.did, now);
    applyTheme(now.theme);
    changed(now);
  }).catch(() => { /* the copy will do */ });
}

// Changes are saved one after another, so quick ones land in order.
let saving: Promise<void> = Promise.resolve();

// Changes the settings now and saves that. They're read again first, and this
// stops if they can't be: saving over settings that never loaded would undo
// what was changed on another device. If it fails, the previous settings come
// back and the error is thrown.
export function changeSettings(store: DocsStore, change: (settings: Settings) => Settings): Promise<void> {
  const previous = current;
  const shown = change(previous);
  current = shown;
  applyTheme(shown.theme);
  const run = saving.then(async () => {
    try {
      const next = change(settingsFrom(await store.getSettings()));
      await store.putSettings({
        theme: next.theme,
        features: next.features,
        ...(next.dateOrder ? { dateOrder: next.dateOrder } : {}),
        ...Object.fromEntries([...HIDE_TEMPLATES, ...HIDE_CURSORS].filter((key) => next[key]).map((key) => [key, true])),
        updatedAt: new Date().toISOString(),
      });
      writeCache(store.did, next);
      if (current === shown) { current = next; applyTheme(next.theme); }
    } catch (error) {
      if (current === shown) { current = previous; applyTheme(previous.theme); }
      throw error;
    }
  });
  saving = run.catch(() => {});
  return run;
}

// Turns a feature on from outside Settings.
export const turnOn = (store: DocsStore, id: FeatureId): Promise<void> => changeSettings(store, (settings) => withFeature(settings, id, true));
