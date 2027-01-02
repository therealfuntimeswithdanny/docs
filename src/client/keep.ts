// Keeps the app on this device (serviceWorker.ts), once someone signed in has
// opened it. `updated`: a newer version than the one on screen is ready.

// A tab can stay open for days, so it asks now and then whether there is one.
const ASK_MS = 30 * 60_000;
// Developing, it would show what was built before. Tests ask for it.
const TRY_KEY = 'docs:keep-app';

export function keepApp(updated: () => void) {
  if (!('serviceWorker' in navigator)) return;
  const local = ['127.0.0.1', '[::1]', 'localhost'].includes(window.location.hostname);
  try { if (local && !localStorage.getItem(TRY_KEY)) return; } catch { return; }
  let had = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) updated(); had = true; });
  void navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then((registration) => {
    let asked = Date.now();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible' || Date.now() - asked < ASK_MS) return;
      asked = Date.now();
      void registration.update().catch(() => { /* next time */ });
    });
  }).catch(() => { /* it works without */ });
}
