// Settings' Custom domains section (public/app/settings.html): add a domain,
// see the DNS records it needs, check it and remove it. Its words are in the
// HTML.

import type { OAuthSession } from '@atproto/oauth-client-browser';
import { DNS_TARGET, type Domain, type DomainList, looksLikeRoot, MAX_ASK_DOMAINS, txtName, txtValue } from '../../shared/domains.ts';
import { confirmDialog } from '../dialog.ts';
import { errorMessage } from '../store.ts';
import { addDomain, askForDomains, checkDomain, listDomains, removeDomain } from './api.ts';

export async function mountDomainList(section: HTMLElement, session: OAuthSession) {
  const status = section.querySelector<HTMLElement>('[data-domains-status]')!;
  const list = section.querySelector<HTMLElement>('[data-domains-list]')!;
  const form = section.querySelector<HTMLFormElement>('[data-domains-add]')!;
  const input = form.querySelector('input')!;
  const template = document.querySelector<HTMLTemplateElement>('#settings-domain')!;
  const say = (key: string, values: Record<string, string> = {}) => {
    status.textContent = (status.dataset[`text${key}`] ?? '').replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? '');
  };
  let domains: Domain[] = [];
  let used = new Map<string, number>();

  const card = (domain: Domain) => {
    const element = (template.content.cloneNode(true) as DocumentFragment).firstElementChild as HTMLElement;
    const $ = <T extends HTMLElement = HTMLElement>(selector: string) => element.querySelector<T>(selector)!;
    element.dataset.status = domain.status;
    $('[data-domain-name]').textContent = domain.hostname;
    element.querySelectorAll<HTMLElement>('[data-domain-state]').forEach((part) => { part.hidden = part.dataset.domainState !== domain.status; });
    $('[data-domain-count]').textContent = String(used.get(domain.hostname) ?? 0);
    $('[data-domain-txt-name]').textContent = txtName(domain.hostname);
    $('[data-domain-txt-value]').textContent = txtValue(session.did);
    $('[data-domain-cname-name]').textContent = domain.hostname;
    $('[data-domain-target]').textContent = DNS_TARGET;
    $('[data-domain-records]').hidden = domain.status === 'active';
    $('[data-domain-root]').hidden = !looksLikeRoot(domain.hostname) || domain.status === 'active';
    $('[data-domain-check]').addEventListener('click', (event) => {
      void act(event.currentTarget as HTMLButtonElement, 'Checking', { name: domain.hostname }, async () => {
        const checked = await checkDomain(session, domain.hostname);
        domains = domains.map((entry) => (entry.hostname === checked.hostname ? checked : entry));
        say(checked.status === 'active' ? 'Active' : checked.status === 'verified' ? 'Verified' : 'Pending', { name: checked.hostname });
      });
    });
    $('[data-domain-remove]').addEventListener('click', async (event) => {
      const button = event.currentTarget as HTMLButtonElement;
      if (!await confirmDialog(status.dataset.textConfirm!.replace('{name}', domain.hostname))) return;
      void act(button, 'Removing', { name: domain.hostname }, async () => {
        await removeDomain(session, domain.hostname);
        domains = domains.filter((entry) => entry.hostname !== domain.hostname);
        say('Removed', { name: domain.hostname });
      });
    });
    return element;
  };
  // How many they have and may have, and asking for more.
  const box = section.querySelector<HTMLElement>('[data-domains-limit]')!;
  const ask = box.querySelector<HTMLButtonElement>('[data-domains-ask]')!;
  const asking = box.querySelector<HTMLFormElement>('[data-domains-request]')!;
  const wanted = asking.querySelector('input')!, note = asking.querySelector('textarea')!;
  let limits: Pick<DomainList, 'limit' | 'mayAsk' | 'request' | 'admin'> | undefined;
  const words = (key: string, values: Record<string, string | number> = {}) => (box.dataset[`text${key}`] ?? '').replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? ''));
  const showLimit = () => {
    if (!limits) return;
    const { limit, mayAsk, request, admin } = limits;
    const full = domains.length >= limit;
    form.hidden = full;
    box.hidden = false;
    const more = mayAsk && limit < MAX_ASK_DOMAINS;
    box.querySelector('[data-domains-count]')!.textContent = [
      limit ? words('Count', { used: domains.length, limit }) : words('None'), full && limit && more ? words('Full') : '',
      request ? words(request.declined ? 'Declined' : 'Asked', { count: request.domains, day: new Date(request.askedAt).toLocaleDateString(undefined, { month: 'long', day: 'numeric' }) }) : '',
    ].filter(Boolean).join(' ');
    ask.hidden = !more || !asking.hidden;
    ask.textContent = words(!request ? 'Ask' : request.declined ? 'Again' : 'Change');
    wanted.min = String(limit + 1);
    wanted.max = String(MAX_ASK_DOMAINS);
    const manage = section.querySelector<HTMLElement>('[data-domains-manage]')!;
    manage.hidden = !admin;
    manage.querySelector('[data-domains-waiting]')!.textContent = admin?.waiting ? ` (${admin.waiting} waiting)` : '';
  };
  const openAsk = (on: boolean) => { asking.hidden = !on; ask.setAttribute('aria-expanded', String(on)); showLimit(); };
  ask.addEventListener('click', () => {
    wanted.value = String(limits!.request?.domains ?? limits!.limit + 1);
    openAsk(true);
    wanted.focus();
    wanted.select();
  });
  asking.querySelector('[data-domains-cancel]')!.addEventListener('click', () => { openAsk(false); ask.focus(); });
  asking.addEventListener('submit', (event) => {
    event.preventDefault();
    const count = Number(wanted.value);
    void act(asking.querySelector<HTMLButtonElement>('button[type="submit"]')!, '', {}, async () => {
      await askForDomains(session, count, note.value);
      limits!.request = { domains: count, askedAt: Date.now(), declined: false };
      note.value = '';
      openAsk(false);
      say('Sent');
    });
  });
  const render = () => { list.replaceChildren(...domains.map(card)); showLimit(); };

  async function act(button: HTMLButtonElement, key: string, values: Record<string, string>, run: () => Promise<void>) {
    button.disabled = true;
    say(key, values);
    try {
      await run();
      render();
    } catch (error) {
      say('Failed', { error: errorMessage(error) });
    } finally {
      button.disabled = false;
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!input.value.trim()) return;
    void act(form.querySelector('button')!, 'Adding', {}, async () => {
      const added = await addDomain(session, input.value);
      domains = [...domains.filter((entry) => entry.hostname !== added.hostname), added].sort((a, b) => a.hostname.localeCompare(b.hostname));
      input.value = '';
      say('Added', { name: added.hostname });
    });
  });

  say('Loading');
  try {
    const found = await listDomains(session);
    if (!found) { say('Off'); form.hidden = true; return; }
    domains = found.domains;
    limits = found;
    used = found.items.reduce((counts, item) => counts.set(item.hostname, (counts.get(item.hostname) ?? 0) + 1), new Map<string, number>());
    say(domains.length ? 'Ready' : 'None');
    render();
  } catch (error) {
    say('Failed', { error: errorMessage(error) });
  }
}
