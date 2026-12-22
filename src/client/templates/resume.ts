// Remembers that someone pressed "Sign in to use this template", so the page
// can carry on by itself once they're back. It's kept in this tab only, and
// never in the address: a link must not be able to make files in the account
// of whoever opens it.

const KEY = 'docs:use-template';
const FOR_MS = 30 * 60_000;

export function rememberUse(path: string) {
  try { sessionStorage.setItem(KEY, JSON.stringify({ path, at: Date.now() })); } catch { /* they press Create instead */ }
}

// Whether to carry on with the template at `path`. True only once: asking
// forgets it, whatever the answer.
export function takeUse(path: string): boolean {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) || 'null') as { path?: unknown; at?: unknown } | null;
    sessionStorage.removeItem(KEY);
    const age = Date.now() - Number(saved?.at);
    return saved?.path === path && age >= 0 && age < FOR_MS;
  } catch { return false; }
}
