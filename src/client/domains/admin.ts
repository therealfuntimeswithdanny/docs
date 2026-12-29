// The Custom domains part of the admin page (live/admin.ts): who asked for more
// domains, and each person's limit. The server checks that it's them.

import type { OAuthSession } from '@atproto/oauth-client-browser';
import { type DomainOverview, INCLUDED_DOMAINS } from '../../shared/domains.ts';
import { loadProfile } from '../auth.ts';
import { promptDialog } from '../dialog.ts';
import { button, el } from '../groups/ui.ts';
import { eachOf, errorMessage } from '../store.ts';
import { declineDomains, domainOverview, limitDomains } from './api.ts';

const MOST = 1000;
const domainsOf = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'domain' : 'domains'}`;

export async function mountDomainAdmin(section: HTMLElement, session: OAuthSession) {
  const $ = <T extends HTMLElement = HTMLElement>(name: string) => section.querySelector<T>(`[data-domain-${name}]`)!;
  const status = $('status');
  const names = new Map<string, string>();
  const nameOf = (did: string) => names.get(did) ?? did;
  const nameTag = (did: string) => el('span', { class: 'group-row__name', 'data-name': did }, nameOf(did));
  const loadNames = (dids: string[]) => eachOf([...new Set(dids)].filter((did) => !names.has(did)), async (did) => {
    const { handle } = await loadProfile(did);
    if (!handle) return;
    names.set(did, `@${handle}`);
    for (const tag of section.querySelectorAll<HTMLElement>('[data-name]')) if (tag.dataset.name === did) tag.textContent = `@${handle}`;
  });

  // `work` gives false when nothing was done.
  const act = async (work: () => Promise<unknown>, done: string) => {
    status.textContent = '';
    try { const did = await work(); await show(); if (did !== false) status.textContent = done; } catch (error) { status.textContent = errorMessage(error); }
  };
  const change = (did: string, now: number) => act(async () => {
    const typed = await promptDialog('How many domains they can have. 0 means they can\'t add any. The ones they have keep working.', String(now), { title: `Limit for ${nameOf(did)}`, confirmLabel: 'Save', inputMode: 'numeric' });
    if (typed === null) return false;
    if (!/^\d+$/.test(typed.trim()) || Number(typed) > MOST) throw new Error(`Type a whole number of domains, up to ${MOST.toLocaleString()}.`);
    return limitDomains(session, did, Number(typed));
  }, 'Saved.');

  const request = ({ did, domains, note, askedAt, used, has }: DomainOverview['requests'][number]) => el('li', { class: 'group-row live-admin__request' },
    nameTag(did),
    el('small', {}, `Asked for ${domainsOf(domains)} on ${new Date(askedAt).toLocaleDateString()}. Has ${used.toLocaleString()} of ${has.toLocaleString()}.`),
    ...(note ? [el('p', { class: 'live-admin__note' }, note)] : []),
    el('span', { class: 'live-admin__actions' },
      button(`Give ${domainsOf(domains)}`, () => act(() => limitDomains(session, did, domains), `${nameOf(did)} can have ${domainsOf(domains)} now.`), 'button--primary'),
      button('Another amount', () => change(did, domains)),
      button('Decline', () => act(() => declineDomains(session, did), 'Declined.'), 'button--danger')),
  );
  const person = (each: number) => ({ did, used, limit }: DomainOverview['people'][number]) => el('li', { class: 'group-row' },
    nameTag(did),
    el('small', {}, limit === 0 ? `Can't add any. Has ${used.toLocaleString()}.` : `${used.toLocaleString()} of ${domainsOf(limit ?? each)}${limit === undefined ? '' : ', set by you'}`),
    el('span', { class: 'live-admin__actions' },
      button('Change limit', () => change(did, limit ?? each)),
      ...(limit === undefined ? [] : [button(`Back to ${each}`, () => act(() => limitDomains(session, did, null), `${nameOf(did)} has the usual limit again.`))])),
  );

  async function show() {
    const all = await domainOverview(session);
    // Not set up on this site.
    if (!all) return;
    $('each').textContent = String(all.each);
    $('total').textContent = all.total.toLocaleString();
    $('included').textContent = INCLUDED_DOMAINS.toLocaleString();
    $('requests').replaceChildren(...(all.requests.length ? all.requests.map(request) : [el('li', { class: 'group-empty' }, 'Nobody is waiting for more domains.')]));
    $('people').replaceChildren(...all.people.map(person(all.each)));
    section.hidden = false;
    void loadNames([...all.requests, ...all.people].map(({ did }) => did));
  }

  try { await show(); } catch (error) { section.hidden = false; status.textContent = errorMessage(error); }
  // The rest of the page has loaded above it by now.
  if (!section.hidden && window.location.hash === `#${section.id}`) section.scrollIntoView();
}
