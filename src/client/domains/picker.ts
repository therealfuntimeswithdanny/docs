// The Custom domain part of the Share and Send dialogs: which of your domains
// serves this file, and at what address.

import type { OAuthSession } from '@atproto/oauth-client-browser';
import { customUrl, type DomainItem, type DomainList, type ItemKind } from '../../shared/domains.ts';
import { draftEscapeHtml as esc } from '../html.ts';
import { errorMessage } from '../store.ts';
import { SETTINGS_PATH } from '../routes.ts';
import { confirmDialog } from '../dialog.ts';
import { deleteDomainItem, listDomains, putDomainItem, SlugTakenError } from './api.ts';

type PickerOptions = { session: OAuthSession; kind: ItemKind; rkey: string; box: HTMLElement; onChange: () => void };

export function createDomainPicker({ session, kind, rkey, box, onChange }: PickerOptions) {
  let list: DomainList | undefined;
  let item: DomainItem | undefined;
  let loading = false;

  box.innerHTML = `
    <h2 class="share-dialog__heading">Custom domain <span class="beta-tag beta-tag--alpha">Alpha</span></h2>
    <p class="domain-pick__none" data-domain-none hidden><a href="${SETTINGS_PATH}#custom-domains" target="_blank" rel="noopener">Add a domain in Settings</a> to use your own address.</p>
    <div class="domain-pick__row" data-domain-row hidden>
      <select class="domain-pick__select" data-domain-select aria-label="Custom domain"></select>
      <span aria-hidden="true">/</span>
      <input class="domain-pick__slug" data-domain-slug maxlength="100" autocomplete="off" spellcheck="false" aria-label="Address on the domain">
      <button type="button" class="button" data-domain-save>Save</button>
    </div>
    <p class="share-dialog__status" data-domain-note role="status"></p>`;
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => box.querySelector<T>(selector)!;
  const select = $<HTMLSelectElement>('[data-domain-select]');
  const slug = $<HTMLInputElement>('[data-domain-slug]');
  const save = $<HTMLButtonElement>('[data-domain-save]');
  const note = (text: string, isError = false) => {
    $('[data-domain-note]').textContent = text;
    $('[data-domain-note]').classList.toggle('is-error', isError);
  };
  const active = () => list?.domains.find((domain) => domain.hostname === item?.hostname)?.status === 'active';

  const render = () => {
    const usable = list?.domains.filter((domain) => domain.status !== 'pending') ?? [];
    $('[data-domain-none]').hidden = !list || usable.length > 0;
    $('[data-domain-row]').hidden = !usable.length;
    select.innerHTML = `<option value="">No custom domain</option>${usable.map((domain) =>
      `<option value="${esc(domain.hostname)}">${esc(domain.hostname)}${domain.status === 'active' ? '' : ' (not ready)'}</option>`).join('')}`;
    select.value = item?.hostname ?? '';
    slug.value = item?.slug ?? '';
    slug.placeholder = `${kind}/${rkey}`;
    slug.disabled = !select.value;
  };
  select.addEventListener('change', () => { slug.disabled = !select.value; });

  save.addEventListener('click', async () => {
    save.disabled = true;
    note('Saving…');
    try {
      if (select.value) {
        item = await putDomainItem(session, kind, rkey, select.value, slug.value).catch(async (error) => {
          if (!(error instanceof SlugTakenError) || !await confirmDialog('That address is used by another of your files. Use it here instead?')) throw error;
          return putDomainItem(session, kind, rkey, select.value, slug.value, true);
        });
      }
      else { await deleteDomainItem(session, kind, rkey); item = undefined; }
      render();
      note(!item ? 'Not on a custom domain.' : active() ? `Served at ${customUrl(item)}` : 'Saved. It will work once the domain is ready (check it in Settings).');
      onChange();
    } catch (error) {
      note(errorMessage(error), true);
    } finally {
      save.disabled = false;
    }
  });

  return {
    // Read again each time the dialog opens: domains change in Settings.
    async load() {
      if (loading) return;
      loading = true;
      try {
        list = await listDomains(session);
        box.hidden = !list;
        item = list?.items.find((entry) => entry.kind === kind && entry.rkey === rkey);
        note('');
        render();
      } catch (error) {
        list = undefined;
        item = undefined;
        box.hidden = false;
        render();
        note(errorMessage(error), true);
      } finally {
        loading = false;
        onChange();
      }
    },
    // The file's address on its domain, once that domain works.
    url: (): string | undefined => (item && active() ? customUrl(item) : undefined),
  };
}
