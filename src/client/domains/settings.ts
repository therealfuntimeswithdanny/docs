// Settings' Custom domains section (public/app/settings.html): add a domain,
// see the DNS records it needs, check it and remove it. Its words are in the
// HTML.

import type { OAuthSession } from '@atproto/oauth-client-browser';
import { DNS_TARGET, type Domain, looksLikeRoot, txtName, txtValue } from '../../shared/domains.ts';
import { confirmDialog } from '../dialog.ts';
import { errorMessage } from '../store.ts';
import { addDomain, checkDomain, listDomains, removeDomain } from './api.ts';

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
  const render = () => list.replaceChildren(...domains.map(card));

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
    used = found.items.reduce((counts, item) => counts.set(item.hostname, (counts.get(item.hostname) ?? 0) + 1), new Map<string, number>());
    say(domains.length ? 'Ready' : 'None');
    render();
  } catch (error) {
    say('Failed', { error: errorMessage(error) });
  }
}
