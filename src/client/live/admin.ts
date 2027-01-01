import { DEFAULT_USER_HOURS, INCLUDED_HOURS, LIVE_ADMIN_API, type LiveOverview } from '../../shared/live.ts';
import { loadProfile } from '../auth.ts';
import { confirmDialog, promptDialog } from '../dialog.ts';
import { mountDomainAdmin } from '../domains/admin.ts';
import { wireHeader } from '../groups/header.ts';
import { didOf } from '../groups/people.ts';
import { button, el, type GroupPageOptions } from '../groups/ui.ts';
import { eachOf, errorMessage } from '../store.ts';
import { liveCall, LivePermissionError } from './api.ts';
import { hoursOf, resetDay, share } from './hours.ts';

// Everyone's live editing: what's been used this month, who asked for more, and
// each person's limit. Only for the one account the server is set up with
// (LIVE_ADMIN_DID), who also answers requests for custom domains here; to anyone else the page says nothing. The server checks
// that for each call: this page only shows it.

const AT_ONCE = 50;
const MAX_HOURS = 10_000;

export async function mountLiveAdmin(options: GroupPageOptions) {
  const { root, store } = options;
  wireHeader(options);
  const $ = <T extends HTMLElement>(name: string) => root.querySelector<T>(`[data-live-${name}]`)!;
  const status = $('status'), body = $('body');
  const limit = $('limit').querySelector('input')!, usual = $('default').querySelector('input')!;
  const [handle, amount] = $('person').querySelectorAll('input');
  let shown = AT_ONCE;

  const call = async (method: string, path = '', value?: unknown) => {
    const response = await liveCall(store.oauthSession, method, `${LIVE_ADMIN_API}${path}`, value);
    if (!response.ok) throw new Error(response.status === 404 ? 'This page isn\'t available.' : response.status === 503 ? 'Live editing isn\'t set up on this site.' : `That didn't work (${response.status}). Try again.`);
    return response;
  };

  // Names come a few at a time, after the list is there.
  const names = new Map<string, string>();
  const nameOf = (did: string) => names.get(did) ?? did;
  const nameTag = (did: string) => el('span', { class: 'group-row__name', 'data-name': did }, nameOf(did));
  const loadNames = (dids: string[]) => eachOf(dids.filter((did) => !names.has(did)), async (did) => {
    const { handle: name } = await loadProfile(did);
    if (!name) return;
    names.set(did, `@${name}`);
    for (const tag of root.querySelectorAll<HTMLElement>('[data-name]')) if (tag.dataset.name === did) tag.textContent = `@${name}`;
  });

  const setLimit = (did: string, hours: number | null) => call('PUT', `/people/${encodeURIComponent(did)}`, { hours });
  // Asks for a number of hours. Nothing back: cancelled.
  const askHours = async (did: string, now: number) => {
    const typed = await promptDialog('Hours a month, from now on. 0 turns it off for them. If they\'ve already used that many this month, it stops now, with 30 seconds to save.', String(now), { title: `Limit for ${nameOf(did)}`, confirmLabel: 'Save', inputMode: 'numeric' });
    if (typed === null) return undefined;
    if (!/^\d+$/.test(typed.trim()) || Number(typed) > MAX_HOURS) throw new Error(`Type a whole number of hours, up to ${MAX_HOURS.toLocaleString()}.`);
    return Number(typed);
  };
  const change = (did: string, now: number) => act(async () => {
    const hours = await askHours(did, now);
    if (hours === undefined) return false;
    await setLimit(did, hours);
    return true;
  }, 'Saved.');

  const request = ({ did, hours, note, askedAt, seconds, has }: LiveOverview['requests'][number]) => el('li', { class: 'group-row live-admin__request' },
    nameTag(did),
    el('small', {}, `Asked for ${hours.toLocaleString()} hours a month on ${new Date(askedAt).toLocaleDateString()}. Used ${hoursOf(seconds)} of ${has.toLocaleString()}.`),
    ...(note ? [el('p', { class: 'live-admin__note' }, note)] : []),
    el('span', { class: 'live-admin__actions' },
      button(`Give ${hours.toLocaleString()} hours`, () => act(() => setLimit(did, hours), `${nameOf(did)} has ${hours.toLocaleString()} hours a month now.`), 'button--primary'),
      button('Another amount', () => change(did, hours)),
      button('Decline', () => act(() => call('DELETE', `/requests/${encodeURIComponent(did)}`), 'Declined.'), 'button--danger')),
  );
  const person = (each: number) => ({ did, seconds, hours }: LiveOverview['people'][number]) => {
    const has = hours ?? each;
    return el('li', { class: 'group-row' },
      nameTag(did),
      el('small', {}, has ? `${hoursOf(seconds)} of ${has.toLocaleString()} hours${hours === undefined ? '' : ', set by you'}` : 'Turned off by you'),
      el('progress', { max: '1', value: String(share(seconds, has)), 'aria-label': 'Hours used this month' }),
      el('span', { class: 'live-admin__actions' },
        button('Change limit', () => change(did, has)),
        ...(hours === undefined ? [] : [button(`Back to ${each}`, () => act(() => setLimit(did, null), `${nameOf(did)} has the usual ${each} hours again.`))])),
    );
  };

  const show = async () => {
    const all = await (await call('GET')).json() as LiveOverview;
    const { month, seconds, cap, each, requests, people } = all;
    $('used').textContent = hoursOf(seconds);
    $('cap').textContent = cap.toLocaleString();
    $('included').textContent = all.included.toLocaleString();
    $('reset').textContent = resetDay(month);
    for (const tag of root.querySelectorAll('[data-live-each]')) tag.textContent = String(each);
    $<HTMLProgressElement>('bar').value = share(seconds, cap);
    $('note').textContent = seconds >= cap * 3600 || all.messages >= all.maxMessages ? 'The limit is reached. Raise it to turn editing together back on now.' : '';
    if (document.activeElement !== limit) limit.value = String(cap);
    if (document.activeElement !== usual) usual.value = String(each);
    $('said').hidden = each === DEFAULT_USER_HOURS;
    $('reset-all').hidden = !people.some(({ hours }) => hours);
    $('requests').replaceChildren(...(requests.length ? requests.map(request) : [el('li', { class: 'group-empty' }, 'Nobody is waiting.')]));
    const some = people.slice(0, shown);
    $('people').replaceChildren(...(some.length ? some.map(person(each)) : [el('li', { class: 'group-empty' }, 'Nobody has used it yet.')]));
    $('more').hidden = people.length <= shown;
    body.hidden = false;
    void loadNames([...requests, ...some].map(({ did }) => did));
  };
  // `work` gives false when nothing was done.
  const act = async (work: () => Promise<unknown>, done: string) => {
    status.textContent = '';
    try { const did = await work(); await show(); if (did !== false) status.textContent = done; } catch (error) { status.textContent = errorMessage(error); }
  };

  $('limit').addEventListener('submit', (event) => {
    event.preventDefault();
    const value = Number(limit.value);
    void act(async () => {
      if (value > INCLUDED_HOURS && !await confirmDialog(`That's more than the ${INCLUDED_HOURS} hours Cloudflare's paid plan includes. Past those it charges extra.`, { title: `Set the limit to ${value.toLocaleString()} hours?`, confirmLabel: 'Set it' })) return false;
      await call('PUT', '/cap', { hours: value });
      limit.blur();
      return true;
    }, 'Saved.');
  });
  $('default').addEventListener('submit', (event) => {
    event.preventDefault();
    const hours = Number(usual.value);
    void act(async () => {
      if (!hours && !await confirmDialog('Nobody can edit together then, except people you gave a limit of their own.', { title: 'Turn live editing off by default?', confirmLabel: 'Turn it off' })) return false;
      await call('PUT', '/default', { hours });
      usual.blur();
      return true;
    }, `The default is ${hours.toLocaleString()} hours a month now.`);
  });
  $('reset-all').addEventListener('click', () => void act(async () => {
    if (!await confirmDialog('This removes every limit you set for someone, higher or lower. People you turned it off for stay off.', { title: 'Put everyone on the default?', confirmLabel: 'Put everyone on it' })) return false;
    await call('DELETE', '/people');
    return true;
  }, 'Everyone has the default now.'));
  $('person').addEventListener('submit', (event) => {
    event.preventDefault();
    const name = handle.value.trim().replace(/^@/, '').toLowerCase(), hours = Number(amount.value);
    if (!name) return;
    void act(async () => {
      await setLimit((await didOf(name)).did, hours);
      handle.value = '';
      amount.value = '';
    }, `@${name} has ${hours.toLocaleString()} hours a month now.`);
  });
  $('more').addEventListener('click', () => { shown += AT_ONCE; void act(async () => false, ''); });

  try { await show(); status.textContent = ''; } catch (error) {
    status.textContent = error instanceof LivePermissionError ? 'Sign out, then sign in again, to open this page.' : errorMessage(error);
    return;
  }
  await mountDomainAdmin(root.querySelector<HTMLElement>('[data-domain-admin]')!, store.oauthSession);
}
