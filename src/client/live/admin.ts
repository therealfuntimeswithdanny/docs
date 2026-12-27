import { INCLUDED_HOURS, LIVE_ADMIN_API } from '../../shared/live.ts';
import { loadProfile } from '../auth.ts';
import { confirmDialog } from '../dialog.ts';
import { didOf } from '../groups/people.ts';
import { button, el, type GroupPageOptions, wireHeader } from '../groups/ui.ts';
import { errorMessage } from '../store.ts';
import { forgetApproval, liveCall, LivePermissionError } from './api.ts';

// Who has live editing and how much it may be used. Only for the one account
// the server is set up with (LIVE_ADMIN_DID); to anyone else the page says
// nothing. The server checks that for each call: this page only shows it.

type Admin = { month: string; cap: number; included: number; seconds: number; messages: number; maxMessages: number; creators: Array<{ did: string; addedAt: number; seconds: number }> };

const hours = (seconds: number) => {
  const value = seconds / 3600;
  return value > 0 && value < 0.1 ? 'under 0.1' : value.toLocaleString(undefined, { maximumFractionDigits: value < 100 ? 1 : 0 });
};

export async function mountLiveAdmin(options: GroupPageOptions) {
  const { root, store } = options;
  wireHeader(options);
  const $ = <T extends HTMLElement>(name: string) => root.querySelector<T>(`[data-live-${name}]`)!;
  const status = $('status'), body = $('body');
  const limit = $('limit').querySelector('input')!, handle = $('add').querySelector('input')!;

  const call = async (method: string, path = '', value?: unknown) => {
    const response = await liveCall(store.oauthSession, method, `${LIVE_ADMIN_API}${path}`, value);
    if (!response.ok) throw new Error(response.status === 404 ? 'This page isn\'t available.' : response.status === 503 ? 'Live editing isn\'t set up on this site.' : `That didn't work (${response.status}). Try again.`);
    return response;
  };

  const show = async () => {
    const admin = await (await call('GET')).json() as Admin;
    $('used').textContent = hours(admin.seconds);
    $('cap').textContent = admin.cap.toLocaleString();
    $('included').textContent = admin.included.toLocaleString();
    $<HTMLProgressElement>('bar').value = admin.cap ? Math.min(1, admin.seconds / (admin.cap * 3600)) : 1;
    $('note').textContent = admin.seconds >= admin.cap * 3600 || admin.messages >= admin.maxMessages ? 'The limit is reached. Raise it to turn editing together back on now.' : '';
    if (document.activeElement !== limit) limit.value = String(admin.cap);
    const names = await Promise.all(admin.creators.map(({ did }) => loadProfile(did)));
    $('people-list').replaceChildren(...admin.creators.map(({ did, seconds }, i) => el('li', { class: 'group-row' },
      el('span', { class: 'group-row__name' }, names[i].handle ? `@${names[i].handle}` : did),
      el('small', {}, `${hours(seconds)} hours this month`),
      button('Remove', () => act(async () => {
        if (!await confirmDialog('Anyone editing with them, in their groups or in documents they shared, gets 30 seconds to save. After that, one person edits at a time.', { title: `Turn live editing off for ${names[i].handle ? `@${names[i].handle}` : 'this person'}?`, confirmLabel: 'Turn off', danger: true })) return;
        await call('DELETE', `/creators/${encodeURIComponent(did)}`);
      }), 'button--danger'),
    )), ...(admin.creators.length ? [] : [el('li', { class: 'group-empty' }, 'Nobody yet.')]));
    body.hidden = false;
  };
  const act = async (work: () => Promise<unknown>, done = '') => {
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
  $('add').addEventListener('submit', (event) => {
    event.preventDefault();
    const name = handle.value.trim().replace(/^@/, '').toLowerCase();
    if (!name) return;
    void act(async () => {
      const { did } = await didOf(name);
      await call('PUT', `/creators/${encodeURIComponent(did)}`);
      if (did === store.did) forgetApproval(did);
      handle.value = '';
    }, `Added @${name}. They may need to sign out and in once. Then they can turn on Live editing in Settings, under Alpha, to share a document with friends. In groups they made, it starts the next time they open the group after that.`);
  });

  try { await show(); status.textContent = ''; } catch (error) {
    status.textContent = error instanceof LivePermissionError ? 'Sign out, then sign in again, to open this page.' : errorMessage(error);
  }
}
